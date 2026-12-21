-- =====================================================================
-- Lite Caronas: ONDE O PASSAGEIRO EMBARCA E DESCE (LC-02, parte 2)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Rode ANTES do merge do PR: o app antigo continua funcionando com ele.
-- Pode rodar de novo sem problema. Nenhum dado é apagado.
--
-- O que muda:
--   1. Cada reserva guarda o trecho da pessoa: onde embarca e onde desce.
--   2. O banco confere se a viagem passa pelos dois lugares, nessa ordem.
--   3. O aviso para o motorista e o lembrete de 1 hora dizem o trecho.
-- As vagas continuam contando para a viagem inteira.
--
-- Para desfazer: veja o bloco "COMO VOLTAR ATRÁS" no fim do arquivo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Trecho na reserva (vazio = a viagem inteira; reservas antigas ficam assim)
-- ---------------------------------------------------------------------
alter table public.reserva add column if not exists origem  bigint references public.lugar(id);
alter table public.reserva add column if not exists destino bigint references public.lugar(id);

-- ---------------------------------------------------------------------
-- 2. Pedir vaga com trecho
-- ---------------------------------------------------------------------
-- A função ganhou dois campos: apaga a antiga para não existirem duas
drop function if exists public.pedir_vaga(bigint, int, numeric, text);
create or replace function public.pedir_vaga(p_viagem bigint, p_vagas int, p_valor numeric, p_observacoes text default null,
  p_origem bigint default null, p_destino bigint default null)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  v_rota boolean;
  v_id bigint;
  caminho bigint[];
  v_origem bigint;
  v_destino bigint;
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
  -- Trecho: a pessoa embarca num lugar do caminho e desce em outro mais à frente
  -- (sem escolher, vale a viagem inteira)
  caminho := array[v.origem] || v.paradas || array[v.destino];
  v_origem := coalesce(p_origem, v.origem);
  v_destino := coalesce(p_destino, v.destino);
  if array_position(caminho, v_origem) is null or array_position(caminho, v_destino) is null then
    raise exception 'Essa viagem não passa por esse lugar.';
  end if;
  if array_position(caminho, v_origem) >= array_position(caminho, v_destino) then
    raise exception 'Você precisa descer depois do lugar onde embarca.';
  end if;
  if exists (select 1 from reserva where viagem = v.id and passageiro = auth.uid()
             and situacao in ('pendente', 'contraproposta', 'aceita')) then
    raise exception 'Você já tem uma reserva nessa viagem. Veja em Minhas viagens.';
  end if;

  insert into reserva (viagem, passageiro, vagas, valor_proposto, proposto_por, observacoes, origem, destino)
  values (v.id, auth.uid(), p_vagas, p_valor, 'passageiro', nullif(trim(p_observacoes), ''), v_origem, v_destino)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.pedir_vaga(bigint, int, numeric, text, bigint, bigint) from public, anon;
grant execute on function public.pedir_vaga(bigint, int, numeric, text, bigint, bigint) to authenticated;

-- Oferecer vaga: a reserva leva o trecho do pedido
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

  insert into reserva (viagem, passageiro, pedido_mural, vagas, valor_proposto, proposto_por, observacoes, origem, destino)
  values (v.id, pd.passageiro, pd.id, pd.vagas, p_valor, 'motorista', pd.observacoes, pd.origem, pd.destino)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Termos guardados, avisos e lembrete com o trecho certo
-- ---------------------------------------------------------------------
create or replace function public.termos_da_reserva(r public.reserva) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'versao', 1,
    'preco_por_vaga', r.valor_proposto,
    'a_combinar', r.valor_proposto is null,
    'moeda', 'BRL',
    'vagas', r.vagas,
    'data_hora', to_char(v.data_hora at time zone 'America/Bahia', 'YYYY-MM-DD"T"HH24:MI'),
    'fuso', 'America/Bahia',
    'origem', jsonb_build_object('id', coalesce(r.origem, p.origem, v.origem), 'nome', lo.nome),
    'destino', jsonb_build_object('id', coalesce(r.destino, p.destino, v.destino), 'nome', ld.nome),
    'viagem_origem', vo.nome,
    'viagem_destino', vd.nome,
    'ponto_encontro', v.ponto_encontro,
    'proposto_por', r.proposto_por,
    'guardado_em', now()
  )
  from viagem v
  left join pedido_mural p on p.id = r.pedido_mural
  left join lugar lo on lo.id = coalesce(r.origem, p.origem, v.origem)
  left join lugar ld on ld.id = coalesce(r.destino, p.destino, v.destino)
  left join lugar vo on vo.id = v.origem
  left join lugar vd on vd.id = v.destino
  where v.id = r.viagem;
$$;
revoke execute on function public.termos_da_reserva(public.reserva) from public, anon, authenticated;

create or replace function public.avisar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  viagem_txt text;
  vagas_txt text;
  trecho_txt text := '';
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
        primeiro_nome(new.passageiro) || ' pediu ' || vagas_txt || ' na sua viagem ' || viagem_txt || '.' || trecho_txt, link);
    else
      perform criar_aviso(new.passageiro, 'reserva_oferecida',
        primeiro_nome(v.motorista) || ' ofereceu ' || vagas_txt || ' para você: ' || viagem_txt || '.' || trecho_txt, link);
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

create or replace function public.enviar_lembretes() returns void
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  r record;
  aviso_txt text;
begin
  for v in
    select * from viagem
    where cancelada_em is null
      and data_hora > now()
      and data_hora <= now() + interval '65 minutes'
      and exists (select 1 from reserva x where x.viagem = viagem.id and x.situacao = 'aceita')
  loop
    aviso_txt := 'Lembrete: sua viagem sai daqui a pouco. ' || texto_da_viagem(v) ||
      '. Ponto de encontro: ' || coalesce(nullif(v.ponto_encontro, ''), 'a combinar') || '.';

    -- Motorista
    if not v.lembrete_enviado then
      perform criar_aviso(v.motorista, 'lembrete', aviso_txt, 'minhas-viagens.html');
      update viagem set lembrete_enviado = true where id = v.id;
    end if;

    -- Passageiros com vaga aceita
    for r in
      select id, passageiro, origem from reserva
      where viagem = v.id and situacao = 'aceita' and not lembrete_enviado
    loop
      -- Quem embarca no meio do caminho: o ponto de encontro da saída não serve
      perform criar_aviso(r.passageiro, 'lembrete',
        case when coalesce(r.origem, v.origem) = v.origem then aviso_txt
             else 'Lembrete: sua viagem sai daqui a pouco. ' || texto_da_viagem(v) || '. Você embarca em ' ||
                  (select nome from lugar where id = r.origem) || ': combine o ponto e a hora na conversa.' end,
        'minhas-viagens.html');
      update reserva set lembrete_enviado = true where id = r.id;
    end loop;
  end loop;
end;
$$;
revoke execute on function public.enviar_lembretes() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Grava no registro de scripts e confere. Deve mostrar "tudo certo".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('32-trecho-da-reserva') on conflict (script) do nothing;

-- Faz a API enxergar a função nova na hora
notify pgrst, 'reload schema';

select case when
      exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reserva' and column_name = 'destino')
  and (select count(*) from pg_proc where proname = 'pedir_vaga') = 1
  and exists (select 1 from pg_proc where proname = 'pedir_vaga' and pronargs = 6)
  and exists (select 1 from pg_proc where proname = 'avisar_reserva' and prosrc like '%trecho_txt%')
  and exists (select 1 from public.banco_versao where script = '32-trecho-da-reserva')
  then 'tudo certo' else 'faltou algo' end as resultado;

-- =====================================================================
-- COMO VOLTAR ATRÁS (só se precisar; não rode junto com o resto)
-- =====================================================================
-- drop function if exists public.pedir_vaga(bigint, int, numeric, text, bigint, bigint);
-- Depois rode de novo as funções antigas: pedir_vaga e oferecer_vaga estão em
--   26-preco-livre.sql (com o revoke e o grant de pedir_vaga em 07-reservas.sql),
--   termos_da_reserva em 28-bloqueio-e-termos.sql, avisar_reserva em
--   31-paradas-e-ofertas.sql e enviar_lembretes em 21-lembrete.sql.
-- As colunas origem e destino podem ficar; não atrapalham.
