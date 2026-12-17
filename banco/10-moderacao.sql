-- =====================================================================
-- Caronas Itamaraty: denúncia, bloqueio e painel do moderador (etapa 10)
-- As tabelas e regras de "denuncia" e "bloqueio" já existem (etapa 2).
-- Aqui entram: uma denúncia aberta por pessoa, as ações do moderador
-- (arquivar, avisar, suspender, reativar) e a lista de denúncias do painel.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

-- Cada pessoa só tem uma denúncia aberta contra a mesma pessoa
create unique index if not exists denuncia_uma_aberta
  on public.denuncia (quem_denunciou, quem_foi_denunciado)
  where situacao = 'aberta';

-- ---------------------------------------------------------------------
-- Denunciar (mensagem amigável se já houver denúncia aberta)
-- ---------------------------------------------------------------------
create or replace function public.denunciar(p_pessoa uuid, p_motivo text, p_viagem bigint default null)
returns text
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.conta_ativa() then raise exception 'Entre no app para denunciar.'; end if;
  if p_pessoa = auth.uid() then raise exception 'Você não pode denunciar a si mesmo.'; end if;
  if p_motivo not in ('comportamento', 'golpe', 'perfil_falso', 'outro') then raise exception 'Escolha um motivo.'; end if;
  if not exists (select 1 from perfil where id = p_pessoa) then raise exception 'Essa pessoa não existe mais.'; end if;
  if exists (select 1 from denuncia where quem_denunciou = auth.uid() and quem_foi_denunciado = p_pessoa and situacao = 'aberta') then
    raise exception 'Você já denunciou essa pessoa. O moderador vai analisar.';
  end if;
  insert into denuncia (quem_denunciou, quem_foi_denunciado, viagem, motivo)
  values (auth.uid(), p_pessoa, p_viagem, p_motivo);
  return 'enviada';
end;
$$;

-- ---------------------------------------------------------------------
-- Ação do moderador sobre todas as denúncias abertas de uma pessoa
--   arquivar  : não era nada; a pessoa volta aos murais
--   avisar    : manda um aviso para a pessoa e fecha as denúncias
--   suspender : a conta não entra mais; viagens e reservas futuras são canceladas
--   reativar  : desfaz a suspensão
-- ---------------------------------------------------------------------
create or replace function public.moderar(p_pessoa uuid, p_acao text, p_texto text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  situacao_nova text;
begin
  if not public.eh_moderador() then raise exception 'Só o moderador pode fazer isso.'; end if;
  if p_pessoa = auth.uid() then raise exception 'Você não pode moderar a sua própria conta.'; end if;
  if not exists (select 1 from perfil where id = p_pessoa) then raise exception 'Essa pessoa não existe mais.'; end if;

  if p_acao = 'arquivar' then
    situacao_nova := 'arquivada';

  elsif p_acao = 'avisar' then
    situacao_nova := 'avisado';
    insert into aviso (para_quem, tipo, texto)
    values (p_pessoa, 'moderacao', coalesce(nullif(trim(p_texto), ''),
      'O moderador recebeu reclamações sobre você. Siga as regras do app para não ter a conta suspensa.'));

  elsif p_acao = 'suspender' then
    situacao_nova := 'suspenso';
    update perfil set suspenso = true where id = p_pessoa;

    -- Viagens futuras dela: cancela (pedidos atendidos voltam a ficar abertos)
    update pedido_mural set situacao = 'aberto'
    where situacao = 'atendido'
      and id in (select r.pedido_mural from reserva r join viagem v on v.id = r.viagem
                 where v.motorista = p_pessoa and v.data_hora > now() and v.cancelada_em is null
                   and r.situacao = 'aceita' and r.pedido_mural is not null);
    update reserva r set situacao = 'cancelada', cancelada_por = p_pessoa, cancelada_em = now()
    from viagem v
    where v.id = r.viagem and v.motorista = p_pessoa and v.data_hora > now() and v.cancelada_em is null
      and r.situacao in ('pendente', 'contraproposta', 'aceita');
    update viagem set cancelada_em = now()
    where motorista = p_pessoa and data_hora > now() and cancelada_em is null;

    -- Reservas futuras dela como passageira: cancela e devolve as vagas
    update viagem v set vagas_livres = least(v.vagas_total, v.vagas_livres + x.vagas)
    from (select r.viagem, sum(r.vagas) as vagas from reserva r join viagem v2 on v2.id = r.viagem
          where r.passageiro = p_pessoa and r.situacao = 'aceita' and v2.data_hora > now()
          group by r.viagem) x
    where v.id = x.viagem;
    update reserva r set situacao = 'cancelada', cancelada_por = p_pessoa, cancelada_em = now()
    from viagem v
    where v.id = r.viagem and r.passageiro = p_pessoa and v.data_hora > now()
      and r.situacao in ('pendente', 'contraproposta', 'aceita');

    -- Pedidos abertos dela saem do mural
    update pedido_mural set situacao = 'cancelado' where passageiro = p_pessoa and situacao = 'aberto';

  elsif p_acao = 'reativar' then
    update perfil set suspenso = false where id = p_pessoa;
    return 'reativada';

  else
    raise exception 'Ação desconhecida.';
  end if;

  update denuncia set situacao = situacao_nova, analisada_em = now()
  where quem_foi_denunciado = p_pessoa and situacao = 'aberta';
  return situacao_nova;
end;
$$;

revoke execute on function public.denunciar(uuid, text, bigint), public.moderar(uuid, text, text) from public, anon;
grant execute on function public.denunciar(uuid, text, bigint), public.moderar(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Ajuste da conferência da viagem (etapa 4): o teto do preço e o veículo
-- só são conferidos quando mudam. Assim o moderador pode mudar o valor
-- por km sem travar o cancelamento das viagens que já existiam.
-- ---------------------------------------------------------------------
create or replace function public.conferir_viagem() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_teto numeric;
  v_tipo text;
begin
  -- Na criação: viagem no futuro e todas as vagas livres
  if tg_op = 'INSERT' then
    if new.data_hora < now() - interval '1 hour' then
      raise exception 'A data e a hora da viagem já passaram.';
    end if;
    new.vagas_livres := new.vagas_total;
    new.cancelada_em := null;
    new.criada_em := now();
  end if;

  -- Veículo tem que ser do próprio motorista; moto leva uma pessoa só
  if new.veiculo is not null and (tg_op = 'INSERT' or new.veiculo is distinct from old.veiculo
                                  or new.vagas_total is distinct from old.vagas_total) then
    select tipo into v_tipo from veiculo where id = new.veiculo and dono = new.motorista;
    if v_tipo is null then
      raise exception 'Esse veículo não é seu.';
    end if;
    if v_tipo = 'moto' and new.vagas_total > 1 then
      raise exception 'Moto leva no máximo 1 passageiro.';
    end if;
  end if;

  -- Paradas não podem repetir a origem nem o destino
  new.paradas := array(select distinct p from unnest(new.paradas) p
                       where p <> new.origem and p <> new.destino);

  -- Preço não pode passar do teto (se a rota estiver na tabela).
  -- Só confere quando o preço ou a rota mudam: assim, se o moderador baixar
  -- o valor por km, ainda dá para cancelar as viagens que já existiam.
  if tg_op = 'INSERT' or new.preco_vaga is distinct from old.preco_vaga
     or new.origem is distinct from old.origem or new.destino is distinct from old.destino then
    select teto into v_teto from preco_sugerido(new.origem, new.destino);
    if v_teto is not null and new.preco_vaga > v_teto then
      raise exception 'O preço passou do teto de R$ %.', replace(to_char(v_teto, 'FM999990.00'), '.', ',');
    end if;
  end if;

  return new;
end;
$$;

