-- =====================================================================
-- Lite Caronas: DESFAZER O SCRIPT 41 (só se algo der errado)
-- Cole tudo no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- O app v80 e o v81 funcionam depois disto: o v81 volta a mostrar só que há
-- mensagem nova, sem número. Então a ordem em relação ao app não importa.
--
-- Nada é apagado: mensagens, avisos e a tabela das leituras ficam. Se o 41 for
-- rodado outra vez, cada pessoa continua de onde parou. O que chegar enquanto ele
-- estiver desligado segue a regra das conversas que já existiam (aviso pendente).
-- =====================================================================
begin;
set local lock_timeout = '10s';

do $$
begin
  if to_regclass('public.leitura_conversa') is null then
    raise exception 'PAROU SEM MUDAR NADA: o 41 não está instalado, então não há o que desfazer.';
  end if;
end $$;

drop trigger if exists mensagem_anotar on public.mensagem;
drop trigger if exists mensagem_ordenar on public.mensagem;
drop function if exists public.anotar_mensagem();
drop function if exists public.ordenar_mensagem();
drop function if exists public.marcar_conversa_lida(bigint, bigint, bigint);
drop function if exists public.minhas_conversas(int, bigint[], bigint[]);
drop function if exists public.minhas_nao_lidas();
drop function if exists public.resumo_das_minhas_conversas();

do $$
begin
  if exists (select 1 from pg_publication_tables
             where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'leitura_conversa') then
    alter publication supabase_realtime drop table public.leitura_conversa;
  end if;
end $$;
-- A tabela fica guardada, sem ninguém ler pelo app
revoke all on public.leitura_conversa from public, anon, authenticated;

delete from public.banco_versao where script = '41-mensagens-nao-lidas';
notify pgrst, 'reload schema';
commit;

select case when
      not exists (select 1 from pg_proc where proname in ('minhas_conversas', 'marcar_conversa_lida', 'anotar_mensagem', 'ordenar_mensagem'))
  and exists (select 1 from pg_trigger where tgrelid = 'public.mensagem'::regclass and tgname = 'mensagem_avisar' and tgenabled = 'O')
  and not has_table_privilege('authenticated', 'public.leitura_conversa', 'SELECT')
  then 'voltou' else 'faltou algo' end as resultado;
