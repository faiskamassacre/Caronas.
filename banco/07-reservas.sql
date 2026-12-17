-- =====================================================================
-- Caronas Itamaraty: reservas (etapa 7)
-- Pedir vaga, oferecer vaga, aceitar, recusar e uma contraproposta.
-- Tudo passa por funções do banco, que conferem as regras numa operação só.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

alter table public.reserva add column if not exists observacoes text check (char_length(observacoes) <= 300);

-- Ninguém cria reserva direto na tabela: só pelas funções abaixo
drop policy if exists "reserva: criar pedido ou oferta" on public.reserva;

-- 67.5 vira "67,50" (para as mensagens de erro)
create or replace function public.reais(valor numeric) returns text
language sql immutable as $$ select replace(to_char(valor, 'FM999990.00'), '.', ','); $$;

-- Teto de preço da viagem (null se a rota não estiver na tabela)
create or replace function public.teto_da_viagem(p_viagem bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select p.teto from viagem v, preco_sugerido(v.origem, v.destino) p where v.id = p_viagem;
$$;

-- ---------------------------------------------------------------------
-- Passageiro pede vaga numa viagem
-- ---------------------------------------------------------------------
create or replace function public.pedir_vaga(p_viagem bigint, p_vagas int, p_valor numeric, p_observacoes text default null)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  v_teto numeric;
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
  if p_valor is null or p_valor < 0 then raise exception 'Escreva o valor por vaga.'; end if;
  v_teto := teto_da_viagem(v.id);
  if v_teto is not null and p_valor > v_teto then raise exception 'O valor passou do teto de R$ %.', reais(v_teto); end if;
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

-- ---------------------------------------------------------------------
-- Motorista oferece vaga num pedido do mural, usando uma viagem sua
-- ---------------------------------------------------------------------
create or replace function public.oferecer_vaga(p_pedido bigint, p_viagem bigint, p_valor numeric)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  pd pedido_mural;
  v_teto numeric;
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
  if p_valor is null or p_valor < 0 then raise exception 'Escreva o valor por vaga.'; end if;
  v_teto := teto_da_viagem(v.id);
  if v_teto is not null and p_valor > v_teto then raise exception 'O valor passou do teto de R$ %.', reais(v_teto); end if;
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

-- ---------------------------------------------------------------------
-- Responder: aceitar, recusar ou fazer UMA contraproposta.
-- Quem responde é sempre o outro lado de quem fez a última proposta.
-- Aceitar desconta as vagas na hora, numa operação só.
-- ---------------------------------------------------------------------
create or replace function public.responder_reserva(p_reserva bigint, p_acao text, p_valor numeric default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  r reserva;
  v viagem;
  v_meu_lado text;
  v_teto numeric;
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
    v_teto := teto_da_viagem(v.id);
    if v_teto is not null and p_valor > v_teto then raise exception 'O valor passou do teto de R$ %.', reais(v_teto); end if;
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
    if r.pedido_mural is not null then
      update pedido_mural set situacao = 'atendido' where id = r.pedido_mural;
    end if;
    return 'aceita';

  else
    raise exception 'Ação desconhecida.';
  end if;
end;
$$;

revoke execute on function public.teto_da_viagem(bigint), public.pedir_vaga(bigint, int, numeric, text),
  public.oferecer_vaga(bigint, bigint, numeric), public.responder_reserva(bigint, text, numeric) from public, anon;
grant execute on function public.teto_da_viagem(bigint), public.pedir_vaga(bigint, int, numeric, text),
  public.oferecer_vaga(bigint, bigint, numeric), public.responder_reserva(bigint, text, numeric) to authenticated;
