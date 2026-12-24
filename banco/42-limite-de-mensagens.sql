-- =====================================================================
-- Lite Caronas: LIMITE DE 40 MENSAGENS EM 5 MINUTOS (LC-08.2.2)
-- Cole tudo no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- Antes: 1) faça e confira uma cópia do banco
--        2) rode 42-previa.sql, que só lê
--
-- O que muda:
--   1. Cada pessoa pode enviar 40 mensagens em 5 minutos, somando todas as
--      conversas e aparelhos. Antes eram 30 em 10 minutos.
--      A vaga volta quando a mensagem mais antiga completa 5 minutos. Tentativa
--      recusada não conta e não aumenta a espera.
--   2. Quando recusa, o banco diz o motivo e quanto falta, contado por ele.
--   3. Dois envios ao mesmo tempo da mesma pessoa esperam a vez, até em conversas
--      diferentes: nunca passam 41.
--   4. Quem enviou uma foto que não virou mensagem pode apagar essa foto. Foto
--      que está em alguma mensagem ninguém apaga pelo app.
--
-- Não mudam: quem pode conversar, bloqueios, a ordem das mensagens, os avisos, as
-- não lidas do script 41, nem nenhuma mensagem já enviada.
-- Funciona com o app v81 e com o v82. Para conferir: 42-conferir.sql.
-- Para desfazer: 42-voltar.sql
-- =====================================================================
begin;
set local lock_timeout = '10s';

do $$
begin
  if to_regclass('public.banco_versao') is null
     or not exists (select 1 from public.banco_versao where script = '41-mensagens-nao-lidas') then
    raise exception 'PAROU SEM MUDAR NADA: falta o script 41-mensagens-nao-lidas. Mande um print desta mensagem no chat.';
  end if;
  if (select pg_get_userbyid(relowner) from pg_class where oid = 'public.mensagem'::regclass) <> current_user then
    raise exception 'PAROU SEM MUDAR NADA: rode este arquivo no SQL Editor do Supabase, com o usuário postgres.';
  end if;
  if (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'enviar_mensagem') <> 1
     or to_regprocedure('public.enviar_mensagem(bigint, text, text)') is null then
    raise exception 'PAROU SEM MUDAR NADA: a função enviar_mensagem não é a esperada. Mande um print desta mensagem no chat.';
  end if;
end $$;

-- Para achar depressa os últimos envios de uma pessoa
create index if not exists mensagem_autor_criada on public.mensagem (autor, criada_em desc);

-- ---------------------------------------------------------------------
-- 1. Enviar
-- ---------------------------------------------------------------------
create or replace function public.enviar_mensagem(p_reserva bigint, p_texto text, p_foto text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  c_maximo constant int := 40;
  c_janela constant interval := interval '300 seconds';
  eu     uuid := auth.uid();
  motivo text;
  limpo  text := trim(coalesce(p_texto, ''));
  agora  timestamptz;
  livre  timestamptz;
  falta  int;
  nova   bigint;
begin
  -- Um envio de cada vez por pessoa. Quem esperou a vez já conta o que o outro gravou.
  -- A vez da conversa (ordenar_mensagem) vem sempre depois desta, então um não trava o outro.
  if eu is not null then
    perform pg_advisory_xact_lock(hashtextextended('autor:' || eu, 0));
  end if;

  motivo := public.motivo_sem_conversa(p_reserva);
  if motivo is not null then raise exception '%', motivo; end if;
  if p_foto is not null and p_foto !~ ('^' || p_reserva || '/[A-Za-z0-9_-]+\.jpg$') then
    raise exception 'Foto inválida.';
  end if;
  if limpo = '' and p_foto is null then raise exception 'Escreva a mensagem.'; end if;
  if char_length(limpo) > 500 then raise exception 'Mensagem muito grande (no máximo 500 letras).'; end if;

  -- O relógio de agora, e não o do começo do pedido, que pode ter esperado a vez
  agora := clock_timestamp();
  -- Com 40 ou mais na janela, a vaga volta quando a 40ª mais recente sair dela
  select m.criada_em + c_janela into livre
  from mensagem m
  where m.autor = eu and m.criada_em > agora - c_janela
  order by m.criada_em desc
  offset c_maximo - 1 limit 1;
  if livre is not null then
    falta := greatest(1, ceil(extract(epoch from livre - agora) * 1000))::int;
    -- O app v82 lê o "detail". O v81 mostra a frase.
    raise exception 'Você atingiu % mensagens em 5 minutos. Pode enviar de novo em %.',
      c_maximo, to_char(make_interval(secs => ceil(falta / 1000.0)), 'MI:SS')
      using detail = json_build_object('motivo', 'limite_de_mensagens', 'falta_ms', falta)::text;
  end if;

  insert into mensagem (reserva, autor, texto, foto, criada_em)
  values (p_reserva, eu, limpo, p_foto, agora) returning id into nova;
  return nova;
end;
$$;
revoke execute on function public.enviar_mensagem(bigint, text, text) from public, anon;
grant execute on function public.enviar_mensagem(bigint, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Foto que subiu, mas a mensagem foi recusada
-- ---------------------------------------------------------------------
create or replace function public.foto_sem_mensagem(p_caminho text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and not exists (
    select 1 from mensagem m
    where m.reserva::text = split_part(p_caminho, '/', 1) and m.foto = p_caminho);
$$;
revoke execute on function public.foto_sem_mensagem(text) from public, anon;
grant execute on function public.foto_sem_mensagem(text) to authenticated;

drop policy if exists "conversas: quem enviou apaga foto sem mensagem" on storage.objects;
create policy "conversas: quem enviou apaga foto sem mensagem" on storage.objects for delete to authenticated
  using (bucket_id = 'conversas' and owner_id = auth.uid()::text and public.foto_sem_mensagem(name));

insert into public.banco_versao (script) values ('42-limite-de-mensagens') on conflict (script) do nothing;
notify pgrst, 'reload schema';
commit;

-- Conferência: deve mostrar "tudo certo"
select case when
      (select prosrc like '%limite_de_mensagens%' from pg_proc where oid = 'public.enviar_mensagem(bigint,text,text)'::regprocedure)
  and has_function_privilege('authenticated', 'public.enviar_mensagem(bigint,text,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.enviar_mensagem(bigint,text,text)', 'EXECUTE')
  and to_regclass('public.mensagem_autor_criada') is not null
  and exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'conversas: quem enviou apaga foto sem mensagem')
  and exists (select 1 from public.banco_versao where script = '42-limite-de-mensagens')
  then 'tudo certo' else 'faltou algo' end as resultado;
