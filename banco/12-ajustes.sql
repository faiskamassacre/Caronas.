-- =====================================================================
-- Caronas Itamaraty: ajustes depois do teste completo
-- 1. Preço de povoado: se existe uma rota direta (ex.: Japomirim ↔ Itamaraty),
--    ela vale; senão, usa a cidade a que o povoado pertence (como antes).
-- 2. Oferta para um pedido do mural: o máximo é o do trecho do passageiro
--    (ex.: Itamaraty → Ubaitaba), não o da viagem inteira (Itamaraty → Itabuna).
-- 3. Quando a viagem lota, os pedidos de vaga que não cabem mais são recusados
--    sozinhos, e a pessoa recebe o aviso "a viagem lotou".
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

create or replace function public.preco_sugerido(p_origem bigint, p_destino bigint)
returns table (distancia_km numeric, sugerido numeric, teto numeric)
language sql stable set search_path = public as $$
  select r.distancia_km,
         greatest(1, round(r.distancia_km * c.valor_por_km)),
         round(greatest(1, round(r.distancia_km * c.valor_por_km)) * c.teto_multiplicador, 2)
  from configuracao c,
       lateral (
         -- rota direta entre os dois lugares escolhidos
         select distancia_km, 1 as ordem from rota
         where lugar_a = least(p_origem, p_destino) and lugar_b = greatest(p_origem, p_destino)
         union all
         -- senão, a rota entre as cidades de referência
         select distancia_km, 2 from rota
         where lugar_a = least(cidade_de(p_origem), cidade_de(p_destino))
           and lugar_b = greatest(cidade_de(p_origem), cidade_de(p_destino))
         order by ordem
         limit 1
       ) r
  where c.id = 1;
$$;
grant execute on function public.preco_sugerido(bigint, bigint) to anon, authenticated;

-- Máximo por vaga: o do trecho do pedido (se houver e a rota existir), senão o da viagem
create or replace function public.teto_do_trecho(p_viagem bigint, p_pedido bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select p.teto from pedido_mural pd, preco_sugerido(pd.origem, pd.destino) p where pd.id = p_pedido),
    teto_da_viagem(p_viagem));
$$;
revoke execute on function public.teto_do_trecho(bigint, bigint) from public, anon;
grant execute on function public.teto_do_trecho(bigint, bigint) to authenticated;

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
  v_teto := teto_do_trecho(v.id, pd.id);
  if v_teto is not null and p_valor > v_teto then raise exception 'O valor passou do máximo para esse trecho: R$ %.', reais(v_teto); end if;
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
    v_teto := teto_do_trecho(v.id, r.pedido_mural);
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

-- Avisos das reservas, agora com o aviso "a viagem lotou" (etapa 11)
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
