-- =====================================================================
-- Lite Caronas: DESFAZER O SCRIPT 42 (só se algo der errado)
-- Cole tudo no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- Volta o limite antigo, de 30 mensagens em 10 minutos.
-- O app v81 e o v82 funcionam depois disto: o v82 mostra a frase antiga, sem a
-- contagem. Então a ordem em relação ao app não importa.
--
-- Nada é apagado: mensagens, leituras, avisos e fotos ficam como estão.
-- =====================================================================
begin;
set local lock_timeout = '10s';

do $$
begin
  if to_regprocedure('public.enviar_mensagem(bigint, text, text)') is null then
    raise exception 'PAROU SEM MUDAR NADA: a função enviar_mensagem não está aqui. Mande um print desta mensagem no chat.';
  end if;
  if (select pg_get_userbyid(relowner) from pg_class where oid = 'public.mensagem'::regclass) <> current_user then
    raise exception 'PAROU SEM MUDAR NADA: rode este arquivo no SQL Editor do Supabase, com o usuário postgres.';
  end if;
end $$;

-- Igual à que está no 24-telas-novas.sql
create or replace function public.enviar_mensagem(p_reserva bigint, p_texto text, p_foto text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  motivo text;
  limpo text := trim(coalesce(p_texto, ''));
  nova bigint;
begin
  motivo := public.motivo_sem_conversa(p_reserva);
  if motivo is not null then raise exception '%', motivo; end if;
  if p_foto is not null and p_foto !~ ('^' || p_reserva || '/[A-Za-z0-9_-]+\.jpg$') then
    raise exception 'Foto inválida.';
  end if;
  if limpo = '' and p_foto is null then raise exception 'Escreva a mensagem.'; end if;
  if char_length(limpo) > 500 then raise exception 'Mensagem muito grande (no máximo 500 letras).'; end if;
  if (select count(*) from mensagem where autor = auth.uid() and criada_em > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitas mensagens seguidas. Espere um pouco.';
  end if;
  insert into mensagem (reserva, autor, texto, foto) values (p_reserva, auth.uid(), limpo, p_foto) returning id into nova;
  return nova;
end;
$$;
revoke execute on function public.enviar_mensagem(bigint, text, text) from public, anon;
grant execute on function public.enviar_mensagem(bigint, text, text) to authenticated;

drop policy if exists "conversas: quem enviou apaga foto sem mensagem" on storage.objects;
drop function if exists public.foto_sem_mensagem(text);
drop index if exists public.mensagem_autor_criada;

delete from public.banco_versao where script = '42-limite-de-mensagens';
notify pgrst, 'reload schema';
commit;

select case when
      (select prosrc from pg_proc where oid = 'public.enviar_mensagem(bigint,text,text)'::regprocedure) like '%''10 minutes'') >= 30%'
  and not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'conversas: quem enviou apaga foto sem mensagem')
  and (select count(*) from pg_trigger where tgrelid = 'public.mensagem'::regclass and tgenabled = 'O'
       and tgname in ('mensagem_ordenar', 'mensagem_anotar', 'mensagem_avisar')) = 3
  then 'voltou' else 'faltou algo' end as resultado;
