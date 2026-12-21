-- =====================================================================
-- Lite Caronas: PREÇO LIVRE (Fase 0.5, pacote 2 — decisão D-03)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Pode rodar de novo sem problema.
--
-- O que muda:
--   - Acaba o teto de 1,5 vez o sugerido. O R$ 0,30 por km continua
--     só como sugestão: dá para combinar mais ou menos.
--   - Continua igual: em rota da tabela o valor é obrigatório; fora dela
--     (zona rural, mesma cidade) pode ficar "a combinar".
--   - A coluna configuracao.teto_multiplicador fica no banco, sem uso.
--
-- Para desfazer: rode as duas linhas "drop function" do item 1 e depois,
-- em ordem, os scripts 10, 12, 15 e 22.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Preço sugerido: devolve "rota_conhecida" no lugar do teto.
--    (Apaga e cria de novo porque o formato da resposta mudou.)
-- ---------------------------------------------------------------------
drop function if exists public.preco_da_coisa(bigint, bigint, text);
drop function if exists public.preco_sugerido(bigint, bigint);

create or replace function public.preco_sugerido(p_origem bigint, p_destino bigint)
returns table (distancia_km numeric, sugerido numeric, rota_conhecida boolean)
language sql stable set search_path = public as $$
  select r.distancia_km,
         greatest(1, round(r.distancia_km * c.valor_por_km)),
         -- rota direta entre os lugares da lista: o valor é obrigatório
         -- (sem ela, pode ficar "a combinar"); não há mais máximo
         r.ordem = 1
  from configuracao c,
       lateral (
         -- rota direta entre os dois lugares escolhidos
         select distancia_km, 1 as ordem from rota
         where lugar_a = least(p_origem, p_destino) and lugar_b = greatest(p_origem, p_destino)
         union all
         -- senão, a rota entre as cidades de perto (só sugestão)
         select distancia_km, 2 from rota
         where lugar_a = least(cidade_de(p_origem), cidade_de(p_destino))
           and lugar_b = greatest(cidade_de(p_origem), cidade_de(p_destino))
         order by ordem
         limit 1
       ) r
  where c.id = 1;
$$;
grant execute on function public.preco_sugerido(bigint, bigint) to anon, authenticated;

create or replace function public.preco_da_coisa(p_origem bigint, p_destino bigint, p_tamanho text)
returns table (sugerido numeric, rota_conhecida boolean)
language sql stable set search_path = public as $$
  select s.v,
         p.rota_conhecida
  from preco_sugerido(p_origem, p_destino) p,
       lateral (select greatest(2, round(p.sugerido *
                 case p_tamanho when 'pequeno' then 0.5 when 'grande' then 1.5 else 1 end)) as v) s
$$;
grant execute on function public.preco_da_coisa(bigint, bigint, text) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Rota conhecida da viagem e do trecho (substituem os tetos)
-- ---------------------------------------------------------------------
create or replace function public.rota_conhecida_da_viagem(p_viagem bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.rota_conhecida from viagem v, preco_sugerido(v.origem, v.destino) p
                   where v.id = p_viagem), false);
$$;
-- Trecho do pedido (se a rota existir) ou a rota da viagem
create or replace function public.rota_conhecida_do_trecho(p_viagem bigint, p_pedido bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.rota_conhecida from pedido_mural pd, preco_sugerido(pd.origem, pd.destino) p
                   where pd.id = p_pedido), false)
      or rota_conhecida_da_viagem(p_viagem);
$$;
revoke execute on function public.rota_conhecida_da_viagem(bigint), public.rota_conhecida_do_trecho(bigint, bigint)
  from public, anon;
grant execute on function public.rota_conhecida_da_viagem(bigint), public.rota_conhecida_do_trecho(bigint, bigint)
  to authenticated;

-- Os tetos antigos ficam só para versões antigas do app ainda abertas:
-- respondem "sem máximo" e não usam mais o teto_multiplicador.
create or replace function public.teto_da_viagem(p_viagem bigint) returns numeric
language sql stable security definer set search_path = public as $$ select null::numeric; $$;
create or replace function public.teto_do_trecho(p_viagem bigint, p_pedido bigint) returns numeric
language sql stable security definer set search_path = public as $$ select null::numeric; $$;

comment on column public.configuracao.teto_multiplicador is
  'DEPRECADA (D-03, banco/26-preco-livre.sql): não é usada por nenhuma função. Mantida só para poder voltar atrás.';

-- ---------------------------------------------------------------------
-- 3. Funções que cobravam o teto, agora sem ele
-- ---------------------------------------------------------------------

-- Conferência da viagem: sem teto de preço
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

  -- Paradas não podem repetir a origem nem o destino
  new.paradas := array(select distinct p from unnest(new.paradas) p
                       where p <> new.origem and p <> new.destino);

  return new;
end;
$$;

-- Pedir vaga: sem máximo; valor obrigatório só em rota conhecida
create or replace function public.pedir_vaga(p_viagem bigint, p_vagas int, p_valor numeric, p_observacoes text default null)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  v_rota boolean;
  v_id bigint;
begin
  if not conta_ativa() then raise exception 'Faça o cadastro antes de pedir vaga.'; end if;
  select * into v from viagem where id = p_viagem;
  if v.id is null or escondido_para_mim(v.motorista) then raise exception 'Essa viagem não existe mais.'; end if;
  if v.motorista = auth.uid() then raise exception 'Essa viagem é sua.'; end if;
  if v.cancelada_em is not null then raise exception 'Essa viagem foi cancelada.'; end if;
  if v.data_hora < now() then raise exception 'Essa viagem já saiu.'; end if;
  if p_vagas is null or p_vagas < 1 or p_vagas > 4 then raise exception 'Peça de 1 a 4 vagas.'; end if;
  if p_vagas > v.vagas_livres then raise exception 'Só sobraram % vaga(s) nessa viagem.', v.vagas_livres; end if;
  if p_valor < 0 then raise exception 'O valor não pode ser negativo.'; end if;
  v_rota := rota_conhecida_da_viagem(v.id);
  -- Sem valor = "a combinar": só quando a rota não está na tabela (zona rural, mesma cidade)
  if p_valor is null and v_rota then raise exception 'Escreva o valor por vaga.'; end if;
  if exists (select 1 from reserva where viagem = v.id and passageiro = auth.uid()
             and situacao in ('pendente', 'contraproposta', 'aceita')) then
    raise exception 'Você já tem uma reserva nessa viagem. Veja em Minhas viagens.';
  end if;

  insert into reserva (viagem, passageiro, vagas, valor_proposto, proposto_por, observacoes)
  values (v.id, auth.uid(), p_vagas, p_valor, 'passageiro', nullif(trim(p_observacoes), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- Oferecer vaga: igual
create or replace function public.oferecer_vaga(p_pedido bigint, p_viagem bigint, p_valor numeric)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  pd pedido_mural;
  v_rota boolean;
  v_id bigint;
begin
  if not conta_ativa() then raise exception 'Faça o cadastro antes de oferecer vaga.'; end if;
  select * into pd from pedido_mural where id = p_pedido;
  if pd.id is null or escondido_para_mim(pd.passageiro) then raise exception 'Esse pedido não existe mais.'; end if;
  if pd.passageiro = auth.uid() then raise exception 'Esse pedido é seu.'; end if;
  if pd.situacao <> 'aberto' then raise exception 'Esse pedido não está mais aberto.'; end if;

  select * into v from viagem where id = p_viagem;
  if v.id is null or v.motorista <> auth.uid() then raise exception 'Escolha uma viagem sua.'; end if;
  if v.cancelada_em is not null or v.data_hora < now() then raise exception 'Essa viagem não está mais aberta.'; end if;
  if pd.vagas > v.vagas_livres then raise exception 'Sua viagem só tem % vaga(s) livre(s).', v.vagas_livres; end if;
  if p_valor < 0 then raise exception 'O valor não pode ser negativo.'; end if;
  v_rota := rota_conhecida_do_trecho(v.id, pd.id);
  -- Sem valor = "a combinar": só quando a rota não tem máximo (zona rural, mesma cidade)
  if p_valor is null and v_rota then raise exception 'Escreva o valor por vaga.'; end if;
  if exists (select 1 from reserva where viagem = v.id and passageiro = pd.passageiro
             and situacao in ('pendente', 'contraproposta', 'aceita')) then
    raise exception 'Você já fez uma oferta para essa pessoa nessa viagem.';
  end if;

  insert into reserva (viagem, passageiro, pedido_mural, vagas, valor_proposto, proposto_por, observacoes)
  values (v.id, pd.passageiro, pd.id, pd.vagas, p_valor, 'motorista', pd.observacoes)
  returning id into v_id;
  return v_id;
end;
$$;

-- Contraproposta: sem máximo
create or replace function public.responder_reserva(p_reserva bigint, p_acao text, p_valor numeric default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  r reserva;
  v viagem;
  v_meu_lado text;
begin
  if not conta_ativa() then raise exception 'Sua conta não pode fazer isso.'; end if;
  select * into r from reserva where id = p_reserva for update;
  if r.id is null then raise exception 'Essa reserva não existe.'; end if;
  -- Trava a viagem para duas pessoas não pegarem a mesma vaga
  select * into v from viagem where id = r.viagem for update;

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
    end if;
    return 'aceita';

  else
    raise exception 'Ação desconhecida.';
  end if;
end;
$$;

-- Leva pra mim?: sem máximo
create or replace function public.publicar_coisa(
  p_origem bigint, p_destino bigint, p_data date, p_descricao text, p_tamanho text,
  p_foto text, p_quem_recebe text, p_telefone text, p_onde text, p_valor numeric)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_id bigint;
begin
  if not conta_ativa() then raise exception 'Faça o cadastro antes de mandar uma coisa.'; end if;
  if p_origem is null or p_destino is null then raise exception 'Escolha de onde sai e para onde vai.'; end if;
  if p_origem = p_destino then raise exception 'A saída e o destino precisam ser diferentes.'; end if;
  if p_data is null or p_data < (now() at time zone 'America/Bahia')::date then raise exception 'Esse dia já passou.'; end if;
  if char_length(trim(coalesce(p_descricao, ''))) < 2 then raise exception 'Escreva o que é a coisa.'; end if;
  if char_length(trim(coalesce(p_quem_recebe, ''))) < 2 then raise exception 'Escreva o nome de quem vai receber.'; end if;
  if coalesce(p_telefone, '') !~ '^[0-9]{10,13}$' then raise exception 'Escreva o telefone de quem vai receber, com DDD.'; end if;
  if p_valor < 0 then raise exception 'O valor não pode ser negativo.'; end if;
  if p_foto is not null and p_foto !~ '^https://' then raise exception 'Foto inválida.'; end if;
  if (select count(*) from encomenda where remetente = auth.uid() and situacao = 'aberta') >= 10 then
    raise exception 'Você já tem 10 coisas esperando no mural. Cancele alguma antes.';
  end if;

  insert into encomenda (remetente, origem, destino, data, descricao, tamanho, foto, quem_recebe, onde_entregar, valor)
  values (auth.uid(), p_origem, p_destino, p_data, trim(p_descricao), p_tamanho, p_foto,
          trim(p_quem_recebe), nullif(trim(coalesce(p_onde, '')), ''), p_valor)
  returning id into v_id;
  insert into encomenda_contato (encomenda, telefone) values (v_id, p_telefone);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Grava no registro e confere. Deve mostrar "tudo certo".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('26-preco-livre') on conflict (script) do nothing;

select case when not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and pg_get_functiondef(p.oid) like '%teto_multiplicador%')
  and exists (select 1 from pg_proc where proname = 'rota_conhecida_da_viagem')
  and exists (select 1 from public.banco_versao where script = '26-preco-livre')
  then 'tudo certo' else 'faltou algo' end as resultado;
