-- =====================================================================
-- Lite Caronas: PUBLICAR SEM REPETIR E ACEITAR O VALOR CERTO (LC-08.1)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Rode ANTES do merge do PR: a versão antiga do app continua funcionando.
-- Pode rodar de novo sem problema. Nenhum dado é apagado nem mudado.
--
-- ANTES: tenha uma cópia do banco feita hoje e confira se ela abre.
--
-- O que muda:
--   1. Cada publicação de viagem leva um número de envio. Se a resposta se
--      perder e o app mandar de novo, o banco devolve a MESMA viagem.
--   2. Aceitar confere o valor, as vagas e o trecho que a pessoa viu na tela.
--      Se algo mudou, não confirma e pede para olhar de novo.
--   3. Os avisos de reserva dizem o trecho, o valor por vaga e o total.
--
-- Viagens repetidas que já existem continuam como estão.
-- Para desfazer: 39-voltar.sql
-- =====================================================================
begin;

do $$
begin
  if to_regclass('public.banco_versao') is null
     or not exists (select 1 from public.banco_versao where script = '32-trecho-da-reserva')
     or not exists (select 1 from public.banco_versao where script = '36-preparar') then
    raise exception 'PAROU SEM MUDAR NADA: rode antes os arquivos 32 e 36-preparar.';
  end if;
  -- As funções novas e avisar_reserva precisam do mesmo dono, senão os avisos ficam sem permissão
  if (select pg_get_userbyid(proowner) from pg_proc where oid = 'public.avisar_reserva()'::regprocedure) <> current_user then
    raise exception 'PAROU SEM MUDAR NADA: rode este arquivo no SQL Editor do Supabase, com o usuário postgres.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Um número por publicação
-- ---------------------------------------------------------------------
-- Tabela só do banco: o app não lê nem escreve aqui. No lugar dos dados da
-- viagem fica um resumo embaralhado (md5), que só serve para comparar.
create table if not exists public.envio_viagem (
  motorista  uuid not null references public.perfil(id) on delete cascade,
  chave      uuid not null,
  resumo     text not null,
  viagem     bigint references public.viagem(id) on delete cascade,
  criado_em  timestamptz not null default now(),
  primary key (motorista, chave)
);
create index if not exists envio_viagem_viagem on public.envio_viagem (viagem);
alter table public.envio_viagem enable row level security;
revoke all on public.envio_viagem from public, anon, authenticated;

-- Devolve { id, repetida, igual, cancelada }:
--   repetida = essa conta já publicou com esse número (nada foi criado agora)
--   igual    = os dados são os mesmos daquela vez
create or replace function public.publicar_viagem(
  p_envio uuid, p_veiculo_tipo text, p_veiculo_modelo text, p_veiculo_cor text,
  p_origem bigint, p_destino bigint, p_paradas bigint[], p_data_hora timestamptz,
  p_vagas int, p_ponto_encontro text, p_preco numeric, p_leva_carga boolean, p_observacoes text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_resumo text;
  v_envio envio_viagem;
  v_veiculo bigint;
  v_id bigint;
begin
  if not conta_ativa() then raise exception 'Sua conta não pode publicar viagens.'; end if;
  if p_envio is null then raise exception 'Faltou o número do envio. Atualize o app e tente de novo.'; end if;

  v_resumo := md5(jsonb_build_array(p_veiculo_tipo, p_veiculo_modelo, p_veiculo_cor, p_origem, p_destino,
    coalesce(p_paradas, '{}'), extract(epoch from p_data_hora), p_vagas, p_ponto_encontro,
    p_preco::numeric(7,2), coalesce(p_leva_carga, false), p_observacoes)::text);

  -- Dois envios iguais ao mesmo tempo: o segundo espera aqui o primeiro terminar
  insert into envio_viagem (motorista, chave, resumo) values (auth.uid(), p_envio, v_resumo)
  on conflict (motorista, chave) do nothing;
  if not found then
    select * into v_envio from envio_viagem where motorista = auth.uid() and chave = p_envio;
    return jsonb_build_object('id', v_envio.viagem, 'repetida', true, 'igual', v_envio.resumo = v_resumo,
      'cancelada', exists (select 1 from viagem where id = v_envio.viagem and cancelada_em is not null));
  end if;

  -- Cada pessoa tem um veículo; ele é atualizado
  insert into veiculo (dono, tipo, modelo, cor) values (auth.uid(), p_veiculo_tipo, p_veiculo_modelo, p_veiculo_cor)
  on conflict (dono) do update set tipo = excluded.tipo, modelo = excluded.modelo, cor = excluded.cor
  returning id into v_veiculo;

  insert into viagem (motorista, veiculo, origem, destino, paradas, data_hora, vagas_total, vagas_livres,
                      ponto_encontro, preco_vaga, leva_carga, observacoes)
  values (auth.uid(), v_veiculo, p_origem, p_destino, coalesce(p_paradas, '{}'), p_data_hora, p_vagas, p_vagas,
          p_ponto_encontro, p_preco, coalesce(p_leva_carga, false), p_observacoes)
  returning id into v_id;

  update envio_viagem set viagem = v_id where motorista = auth.uid() and chave = p_envio;
  return jsonb_build_object('id', v_id, 'repetida', false, 'igual', true, 'cancelada', false);
end;
$$;
revoke execute on function public.publicar_viagem(uuid, text, text, text, bigint, bigint, bigint[], timestamptz, int, text, numeric, boolean, text) from public, anon;
grant execute on function public.publicar_viagem(uuid, text, text, text, bigint, bigint, bigint[], timestamptz, int, text, numeric, boolean, text) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Aceitar só o que a pessoa viu
-- ---------------------------------------------------------------------
create or replace function public.aceitar_reserva(p_reserva bigint, p_valor numeric, p_vagas int, p_origem bigint, p_destino bigint)
returns text
language plpgsql security definer set search_path = public as $$
declare
  r reserva;
  v viagem;
  pd pedido_mural;
  v_meu_lado text;
  v_igual boolean;
begin
  if not conta_ativa() then raise exception 'Sua conta não pode fazer isso.'; end if;
  -- Trava na mesma ordem de responder_reserva: viagem, pedido, reserva
  select * into r from reserva where id = p_reserva;
  if r.id is null then raise exception 'Essa reserva não existe.'; end if;
  select * into v from viagem where id = r.viagem for update;
  if r.pedido_mural is not null then
    select * into pd from pedido_mural where id = r.pedido_mural for update;
  end if;
  select * into r from reserva where id = p_reserva for update;
  if r.id is null then raise exception 'Essa reserva não existe.'; end if;

  if v.motorista = auth.uid() then v_meu_lado := 'motorista';
  elsif r.passageiro = auth.uid() then v_meu_lado := 'passageiro';
  else raise exception 'Essa reserva não é sua.';
  end if;

  v_igual := r.valor_proposto is not distinct from p_valor
    and r.vagas is not distinct from p_vagas
    and coalesce(r.origem, pd.origem, v.origem) is not distinct from p_origem
    and coalesce(r.destino, pd.destino, v.destino) is not distinct from p_destino;

  -- A mesma confirmação de novo (a resposta anterior se perdeu): não repete nada
  if r.situacao = 'aceita' and r.proposto_por <> v_meu_lado and v_igual then return 'aceita'; end if;
  if r.situacao not in ('pendente', 'contraproposta') then
    raise exception 'Essa proposta não está mais aberta. Veja a situação em Minhas viagens.';
  end if;
  if not v_igual or r.proposto_por = v_meu_lado then
    raise exception 'A proposta mudou. Confira o valor e o trecho antes de confirmar.';
  end if;
  return responder_reserva(p_reserva, 'aceitar');
end;
$$;
revoke execute on function public.aceitar_reserva(bigint, numeric, int, bigint, bigint) from public, anon;
grant execute on function public.aceitar_reserva(bigint, numeric, int, bigint, bigint) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Avisos com trecho, valor por vaga e total
-- ---------------------------------------------------------------------
-- 'R$ 12,00 por vaga, total de R$ 24,00' (o total só quando há mais de uma vaga)
create or replace function public.texto_do_valor(p_valor numeric, p_vagas int) returns text
language sql immutable set search_path = public as $$
  select case when p_valor is null then 'a combinar'
    else 'R$ ' || translate(to_char(p_valor, 'FM999,999,990.00'), ',.', '.,') || ' por vaga' ||
      case when p_vagas > 1 then ', total de R$ ' || translate(to_char(p_valor * p_vagas, 'FM999,999,990.00'), ',.', '.,') else '' end
  end;
$$;
revoke execute on function public.texto_do_valor(numeric, int) from public, anon, authenticated;

create or replace function public.avisar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  viagem_txt text;
  vagas_txt text;
  trecho_txt text := '';
  valor_txt text := ' Valor: ' || texto_do_valor(new.valor_proposto, new.vagas) || '.';
  link text := 'minhas-viagens.html';
begin
  select * into v from viagem where id = new.viagem;
  viagem_txt := texto_da_viagem(v);
  vagas_txt := new.vagas || case when new.vagas = 1 then ' vaga' else ' vagas' end;
  -- Só fala do trecho quando a pessoa não vai na viagem inteira
  if coalesce(new.origem, v.origem) <> v.origem or coalesce(new.destino, v.destino) <> v.destino then
    trecho_txt := ' Trecho: ' || (select nome from lugar where id = coalesce(new.origem, v.origem)) || ' → ' ||
                  (select nome from lugar where id = coalesce(new.destino, v.destino)) || '.';
  end if;

  if tg_op = 'INSERT' then
    if new.proposto_por = 'passageiro' then
      perform criar_aviso(v.motorista, 'reserva_pedida',
        primeiro_nome(new.passageiro) || ' pediu ' || vagas_txt || ' na sua viagem ' || viagem_txt || '.' || trecho_txt || valor_txt, link);
    else
      perform criar_aviso(new.passageiro, 'reserva_oferecida',
        primeiro_nome(v.motorista) || ' ofereceu ' || vagas_txt || ' para você: ' || viagem_txt || '.' || trecho_txt || valor_txt, link);
    end if;
    return new;
  end if;

  if new.situacao is not distinct from old.situacao
     and new.contrapropostas_feitas is not distinct from old.contrapropostas_feitas then
    return new;
  end if;

  if new.situacao = 'aceita' then
    perform criar_aviso(v.motorista, 'reserva_aceita',
      primeiro_nome(new.passageiro) || ' aceitou. Reserva confirmada: ' || viagem_txt || '.' || trecho_txt || valor_txt || ' Combine pelo WhatsApp.', link);
    perform criar_aviso(new.passageiro, 'reserva_aceita',
      primeiro_nome(v.motorista) || ' aceitou. Sua vaga está confirmada: ' || viagem_txt || '.' || trecho_txt || valor_txt || ' Combine pelo WhatsApp.', link);

  elsif new.situacao = 'contraproposta' then
    perform criar_aviso(case when new.proposto_por = 'motorista' then new.passageiro else v.motorista end,
      'reserva_contraproposta',
      'Você recebeu uma contraproposta: ' || viagem_txt || '.' || trecho_txt || ' ' ||
      vagas_txt || '.' || valor_txt, link);

  elsif new.situacao = 'recusada' and current_setting('caronas.motivo', true) = 'lotou' then
    perform criar_aviso(new.passageiro, 'reserva_recusada',
      'A viagem lotou antes da sua reserva ser aceita: ' || viagem_txt || '. Procure outra carona no mural.', 'mural.html?tipo=viagens');

  elsif new.situacao = 'recusada' and current_setting('caronas.motivo', true) = 'pedido_atendido' then
    perform criar_aviso(v.motorista, 'reserva_recusada',
      primeiro_nome(new.passageiro) || ' já conseguiu carona com outra pessoa. Sua oferta foi encerrada: ' || viagem_txt || '.', link);

  elsif new.situacao = 'recusada' and current_setting('caronas.motivo', true) = 'pedido_cancelado' then
    perform criar_aviso(v.motorista, 'reserva_recusada',
      primeiro_nome(new.passageiro) || ' cancelou o pedido de carona. Sua oferta foi encerrada: ' || viagem_txt || '.', link);

  elsif new.situacao = 'recusada' then
    perform criar_aviso(v.motorista, 'reserva_recusada', 'A reserva foi recusada: ' || viagem_txt || '.', link);
    perform criar_aviso(new.passageiro, 'reserva_recusada', 'A reserva foi recusada: ' || viagem_txt || '.', link);

  elsif new.situacao = 'cancelada' then
    -- Avisa quem NÃO cancelou (também quando o moderador suspende uma conta)
    if new.cancelada_por = v.motorista then
      perform criar_aviso(new.passageiro, 'reserva_cancelada',
        primeiro_nome(v.motorista) || ' cancelou: ' || viagem_txt || '. Procure outra carona no mural.', 'mural.html?tipo=viagens');
    else
      perform criar_aviso(v.motorista, 'reserva_cancelada',
        primeiro_nome(new.passageiro) || ' cancelou a reserva: ' || viagem_txt || '. A vaga voltou para o mural.', link);
    end if;

  elsif new.situacao = 'nao_apareceu' then
    perform criar_aviso(new.faltou, 'nao_apareceu',
      'Marcaram que você não apareceu: ' || viagem_txt || '. Isso conta no seu nível de cancelamento.', link);
  end if;
  return new;
end;
$$;
revoke execute on function public.avisar_reserva() from public, anon, authenticated;

insert into public.banco_versao (script) values ('39-publicar-e-aceitar') on conflict (script) do nothing;

commit;

-- Faz a API enxergar as funções novas na hora
notify pgrst, 'reload schema';

select case when
      to_regclass('public.envio_viagem') is not null
  and not has_table_privilege('authenticated', 'public.envio_viagem', 'SELECT')
  and not has_table_privilege('anon', 'public.envio_viagem', 'SELECT')
  and (select count(*) from pg_proc where proname in ('publicar_viagem', 'aceitar_reserva', 'texto_do_valor') and pronamespace = 'public'::regnamespace) = 3
  and exists (select 1 from pg_proc where proname = 'avisar_reserva' and prosrc like '%valor_txt%')
  and exists (select 1 from public.banco_versao where script = '39-publicar-e-aceitar')
  then 'tudo certo' else 'faltou algo' end as resultado;
