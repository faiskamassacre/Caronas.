-- =====================================================================
-- Lite Caronas: CONFERIR O SCRIPT 42 (só leitura, não muda nada)
-- Cole no SQL Editor do Supabase e toque em "Run". Todas as linhas devem
-- mostrar "certo". Compare as duas últimas com a prévia: podem ter crescido, se
-- alguém enviou mensagem nesse meio-tempo, mas nunca diminuído.
-- =====================================================================
with f as (select prosrc, prosecdef from pg_proc where oid = to_regprocedure('public.enviar_mensagem(bigint, text, text)'))
select * from (values
  (1, 'limite de 40 em 300 segundos', case when (select prosrc like '%c_maximo constant int := 40;%' and prosrc like '%interval ''300 seconds''%' from f) then 'certo' else 'ERRADO' end),
  (2, 'um envio de cada vez por pessoa', case when (select prosrc like '%pg_advisory_xact_lock%' and prosecdef from f) then 'certo' else 'ERRADO' end),
  (3, 'só quem entrou no app envia', case when has_function_privilege('authenticated', 'public.enviar_mensagem(bigint,text,text)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.enviar_mensagem(bigint,text,text)', 'EXECUTE')
      and not has_table_privilege('authenticated', 'public.mensagem', 'INSERT') then 'certo' else 'ERRADO' end),
  (4, 'uma função de envio só', case when (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'enviar_mensagem') = 1 then 'certo' else 'ERRADO' end),
  (5, 'ordem, não lidas e avisos ligados', case when (select count(*) from pg_trigger where tgrelid = 'public.mensagem'::regclass and tgenabled = 'O'
      and tgname in ('mensagem_ordenar', 'mensagem_anotar', 'mensagem_avisar')) = 3 then 'certo' else 'ERRADO' end),
  (6, 'foto em mensagem protegida', case when exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd = 'DELETE'
      and policyname = 'conversas: quem enviou apaga foto sem mensagem' and qual like '%foto_sem_mensagem%') then 'certo' else 'ERRADO' end),
  (7, 'mensagens guardadas', (select count(*)::text from public.mensagem)),
  (8, 'leituras guardadas', (select count(*)::text from public.leitura_conversa))
) x(n, conferencia, resultado) order by n;
