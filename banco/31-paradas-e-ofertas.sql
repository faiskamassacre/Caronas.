-- =====================================================================
-- Lite Caronas: ORDEM DAS PARADAS E PEDIDO COM UM MOTORISTA SÓ (LC-02)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Pode rodar de novo sem problema. Nenhum dado é apagado. Nenhuma tela muda.
--
-- O que muda:
--   1. As cidades do caminho ficam na ordem em que o motorista passa.
--      (Antes o banco embaralhava, e a busca por trecho não achava a viagem.)
--      As viagens futuras já publicadas também são arrumadas.
--   2. Um pedido do mural só pode ser confirmado com um motorista. Quando
--      um é aceito, as outras ofertas se fecham e os motoristas são avisados.
--   3. Cancelar um pedido fecha as ofertas que ele recebeu.
--   4. Dois toques ao mesmo tempo (aceitar, cancelar) esperam a vez, em
--      vez de mostrar um erro técnico.
--
-- Para desfazer: veja o bloco "COMO VOLTAR ATRÁS" no fim do arquivo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Paradas na ordem do caminho
-- ---------------------------------------------------------------------
create or replace function public.conferir_viagem() returns trigger
language plpgsql security definer set search_path = public as $$
declare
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

  -- Paradas não podem repetir a origem nem o destino, nem aparecer duas vezes.
  -- A ordem em que chegaram é a ordem do caminho: não pode mudar.
  new.paradas := array(select u.p from unnest(new.paradas) with ordinality u(p, ordem)
                       where u.p <> new.origem and u.p <> new.destino
                       group by u.p order by min(u.ordem));

  return new;
end;
$$;

-- Arruma as viagens que ainda vão sair: ordem pela distância desde a saída,
-- a mesma regra que o app usa. Se faltar alguma distância, não mexe na viagem.
update public.viagem v set paradas = nova.paradas
from (
  select vi.id, array_agg(u.p order by d.km, u.ordem) as paradas
  from public.viagem vi
  cross join lateral unnest(vi.paradas) with ordinality u(p, ordem)
  left join lateral (
    select case when cidade_de(vi.origem) = cidade_de(u.p) then 0 else
      (select ro.distancia_km from public.rota ro
       where ro.lugar_a = least(cidade_de(vi.origem), cidade_de(u.p))
         and ro.lugar_b = greatest(cidade_de(vi.origem), cidade_de(u.p))) end as km
  ) d on true
  where vi.data_hora > now() and vi.cancelada_em is null
  group by vi.id
  having count(*) > 1 and count(d.km) = count(*)
) nova
where v.id = nova.id and v.paradas is distinct from nova.paradas;

-- ---------------------------------------------------------------------
-- 2. Um pedido, um motorista
-- ---------------------------------------------------------------------
create or replace function public.responder_reserva(p_reserva bigint, p_acao text, p_valor numeric default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  r reserva;
  v viagem;
  pd pedido_mural;
  v_meu_lado text;
begin
  if not conta_ativa() then raise exception 'Sua conta não pode fazer isso.'; end if;
  -- Trava sempre na mesma ordem (viagem, pedido, reserva): assim duas pessoas
  -- tocando ao mesmo tempo esperam a vez, sem erro de "deadlock"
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

  if r.situacao not in ('pendente', 'contraproposta') then raise exception 'Essa reserva já foi respondida.'; end if;
  if r.proposto_por = v_meu_lado then raise exception 'Agora é a vez da outra pessoa responder.'; end if;

  if p_acao = 'recusar' then
    update reserva set situacao = 'recusada' where id = r.id;
    return 'recusada';

  elsif p_acao = 'contraproposta' then
    if r.contrapropostas_feitas >= 1 then raise exception 'Já houve uma contraproposta. Agora é aceitar ou recusar.'; end if;
    if p_valor is null or p_valor < 0 then raise exception 'Escreva o novo valor.'; end if;
    update reserva set valor_proposto = p_valor, proposto_por = v_meu_lado,
                       contrapropostas_feitas = contrapropostas_feitas + 1, situacao = 'contraproposta'
    where id = r.id;
    return 'contraproposta';

  elsif p_acao = 'aceitar' then
    if v.cancelada_em is not null then raise exception 'Essa viagem foi cancelada.'; end if;
    if v.data_hora < now() then raise exception 'Essa viagem já saiu.'; end if;
    -- Um pedido do mural só pode ser confirmado com um motorista
    if pd.id is not null and pd.situacao <> 'aberto' then
      raise exception '%', case when pd.situacao = 'atendido'
        then 'Esse pedido já foi confirmado com outra pessoa.' else 'Esse pedido foi cancelado.' end;
    end if;
    if r.vagas > v.vagas_livres then
      raise exception 'Não há mais vagas suficientes. Sobraram %.', v.vagas_livres;
    end if;
    update viagem set vagas_livres = vagas_livres - r.vagas where id = v.id;
    update reserva set situacao = 'aceita' where id = r.id;
    -- Pedidos que não cabem mais nas vagas que sobraram são recusados (com aviso "a viagem lotou")
    perform set_config('caronas.motivo', 'lotou', true);
    update reserva set situacao = 'recusada'
    where viagem = v.id and id <> r.id and situacao in ('pendente', 'contraproposta')
      and vagas > (select vagas_livres from viagem where id = v.id);
    perform set_config('caronas.motivo', '', true);
    if r.pedido_mural is not null then
      update pedido_mural set situacao = 'atendido' where id = r.pedido_mural;
      -- As outras ofertas para esse pedido se fecham (cada motorista recebe um aviso)
      perform set_config('caronas.motivo', 'pedido_atendido', true);
      update reserva set situacao = 'recusada'
      where pedido_mural = r.pedido_mural and id <> r.id and situacao in ('pendente', 'contraproposta');
      perform set_config('caronas.motivo', '', true);
    end if;
    return 'aceita';

  else
    raise exception 'Ação desconhecida.';
  end if;
end;
$$;

-- Cancelar uma reserva: igual, mas o pedido só volta ao mural se não
-- houver outra carona confirmada para ele
create or replace function public.cancelar_reserva(p_reserva bigint) returns text
language plpgsql security definer set search_path = public as $$
declare
  r reserva;
  v viagem;
  pd pedido_mural;
begin
  -- Trava sempre na mesma ordem (viagem, pedido, reserva): assim duas pessoas
  -- tocando ao mesmo tempo esperam a vez, sem erro de "deadlock"
  select * into r from reserva where id = p_reserva;
  if r.id is null then raise exception 'Essa reserva não existe.'; end if;
  select * into v from viagem where id = r.viagem for update;
  if r.pedido_mural is not null then
    select * into pd from pedido_mural where id = r.pedido_mural for update;
  end if;
  select * into r from reserva where id = p_reserva for update;
  if r.id is null then raise exception 'Essa reserva não existe.'; end if;
  if auth.uid() is null or (auth.uid() <> r.passageiro and auth.uid() <> v.motorista) then
    raise exception 'Essa reserva não é sua.';
  end if;
  if r.situacao not in ('pendente', 'contraproposta', 'aceita') then raise exception 'Essa reserva já foi encerrada.'; end if;
  if v.data_hora < now() then raise exception 'A viagem já saiu. Se a outra pessoa não apareceu, use "Não apareceu".'; end if;

  update reserva set situacao = 'cancelada', cancelada_por = auth.uid(), cancelada_em = now(),
                     cancelamento_conta = (r.situacao = 'aceita')
  where id = r.id;

  if r.situacao = 'aceita' then
    update viagem set vagas_livres = least(vagas_total, vagas_livres + r.vagas) where id = v.id;
    if r.pedido_mural is not null then
      -- Só volta ao mural se não houver outra carona confirmada para o mesmo pedido
      update pedido_mural set situacao = 'aberto' where id = r.pedido_mural and situacao = 'atendido'
        and not exists (select 1 from reserva o where o.pedido_mural = r.pedido_mural
                        and o.id <> r.id and o.situacao = 'aceita');
    end if;
  end if;
  return 'cancelada';
end;
$$;

create or replace function public.cancelar_viagem(p_viagem bigint) returns text
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
begin
  select * into v from viagem where id = p_viagem for update;
  if v.id is null or v.motorista <> auth.uid() then raise exception 'Essa viagem não é sua.'; end if;
  if v.cancelada_em is not null then raise exception 'Essa viagem já foi cancelada.'; end if;
  if v.data_hora < now() then raise exception 'Essa viagem já saiu.'; end if;

  -- Pedidos do mural ligados a reservas aceitas voltam a ficar abertos
  update pedido_mural set situacao = 'aberto'
  -- (menos os que têm outra carona confirmada)
  where situacao = 'atendido'
    and id in (select pedido_mural from reserva where viagem = v.id and situacao = 'aceita' and pedido_mural is not null)
    and not exists (select 1 from reserva o where o.pedido_mural = pedido_mural.id
                    and o.viagem <> v.id and o.situacao = 'aceita');

  update reserva set situacao = 'cancelada', cancelada_por = auth.uid(), cancelada_em = now(),
                     cancelamento_conta = (situacao = 'aceita')
  where viagem = v.id and situacao in ('pendente', 'contraproposta', 'aceita');

  update viagem set cancelada_em = now() where id = v.id;
  return 'cancelada';
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Avisos com o motivo certo
-- ---------------------------------------------------------------------
create or replace function public.avisar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  viagem_txt text;
  vagas_txt text;
  link text := 'minhas-viagens.html';
begin
  select * into v from viagem where id = new.viagem;
  viagem_txt := texto_da_viagem(v);
  vagas_txt := new.vagas || case when new.vagas = 1 then ' vaga' else ' vagas' end;

  if tg_op = 'INSERT' then
    if new.proposto_por = 'passageiro' then
      perform criar_aviso(v.motorista, 'reserva_pedida',
        primeiro_nome(new.passageiro) || ' pediu ' || vagas_txt || ' na sua viagem ' || viagem_txt || '.', link);
    else
      perform criar_aviso(new.passageiro, 'reserva_oferecida',
        primeiro_nome(v.motorista) || ' ofereceu ' || vagas_txt || ' para você: ' || viagem_txt || '.', link);
    end if;
    return new;
  end if;

  if new.situacao is not distinct from old.situacao
     and new.contrapropostas_feitas is not distinct from old.contrapropostas_feitas then
    return new;
  end if;

  if new.situacao = 'aceita' then
    perform criar_aviso(v.motorista, 'reserva_aceita',
      primeiro_nome(new.passageiro) || ' aceitou. Reserva confirmada: ' || viagem_txt || '. Combine pelo WhatsApp.', link);
    perform criar_aviso(new.passageiro, 'reserva_aceita',
      primeiro_nome(v.motorista) || ' aceitou. Sua vaga está confirmada: ' || viagem_txt || '. Combine pelo WhatsApp.', link);

  elsif new.situacao = 'contraproposta' then
    perform criar_aviso(case when new.proposto_por = 'motorista' then new.passageiro else v.motorista end,
      'reserva_contraproposta',
      'Você recebeu uma contraproposta de ' ||
      coalesce('R$ ' || replace(to_char(new.valor_proposto, 'FM999990.00'), '.', ','), 'valor a combinar') ||
      ' por vaga: ' || viagem_txt || '.', link);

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

-- ---------------------------------------------------------------------
-- 4. Pedido cancelado fecha as ofertas que estavam esperando
-- ---------------------------------------------------------------------
create or replace function public.fechar_ofertas_do_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('caronas.motivo', 'pedido_cancelado', true);
  update reserva set situacao = 'recusada'
  where pedido_mural = new.id and situacao in ('pendente', 'contraproposta');
  perform set_config('caronas.motivo', '', true);
  return new;
end;
$$;
revoke execute on function public.fechar_ofertas_do_pedido() from public, anon, authenticated;

drop trigger if exists pedido_fechar_ofertas on public.pedido_mural;
create trigger pedido_fechar_ofertas after update on public.pedido_mural
  for each row when (new.situacao = 'cancelado' and old.situacao is distinct from 'cancelado')
  execute function public.fechar_ofertas_do_pedido();

-- Ofertas que ficaram abertas em pedidos já atendidos ou cancelados: fecha agora.
-- (São de antes desta correção; sem aviso, para não confundir ninguém.)
alter table public.reserva disable trigger reserva_avisar;
update public.reserva r set situacao = 'recusada'
from public.pedido_mural p
where p.id = r.pedido_mural and p.situacao in ('atendido', 'cancelado')
  and r.situacao in ('pendente', 'contraproposta');
alter table public.reserva enable trigger reserva_avisar;

-- ---------------------------------------------------------------------
-- Grava no registro de scripts e confere. Deve mostrar "tudo certo".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('31-paradas-e-ofertas') on conflict (script) do nothing;

select case when
      exists (select 1 from pg_proc where proname = 'conferir_viagem' and prosrc like '%with ordinality%')
  and exists (select 1 from pg_proc where proname = 'responder_reserva' and prosrc like '%pedido_atendido%')
  and exists (select 1 from pg_proc where proname = 'cancelar_reserva' and prosrc like '%o.situacao%')
  and exists (select 1 from pg_trigger where tgname = 'pedido_fechar_ofertas')
  and exists (select 1 from pg_trigger where tgname = 'reserva_avisar' and tgenabled = 'O')
  and exists (select 1 from public.banco_versao where script = '31-paradas-e-ofertas')
  then 'tudo certo' else 'faltou algo' end as resultado;

-- =====================================================================
-- COMO VOLTAR ATRÁS (só se precisar; não rode junto com o resto)
-- =====================================================================
-- drop trigger if exists pedido_fechar_ofertas on public.pedido_mural;
-- Depois rode de novo as funções antigas: conferir_viagem e responder_reserva
--   estão em 26-preco-livre.sql, cancelar_reserva e cancelar_viagem em
--   08-cancelamento.sql, e avisar_reserva em 12-ajustes.sql.
-- A ordem das paradas arrumada e as ofertas fechadas não voltam ao que eram.
