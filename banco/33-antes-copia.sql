-- =====================================================================
-- Lite Caronas: CÓPIA DE SEGURANÇA ANTES DO SCRIPT 33
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Só copia: não muda nem apaga nada do app.
--
-- Guarda as tabelas do app, e o texto das funções e regras, numa área
-- separada do mesmo banco (copia_lc03), que o app não consegue ler.
-- Não copia os logins do Google nem as fotos, e não protege contra a
-- perda do projeto inteiro do Supabase.
--
-- A cópia tem dados pessoais. Quando estiver tudo bem (uns 7 dias),
-- apague com:   drop schema copia_lc03 cascade;
-- =====================================================================
do $$
declare
  t record;
begin
  if to_regnamespace('copia_lc03') is not null then
    raise exception 'A cópia já existe. Nada foi mudado.';
  end if;
  create schema copia_lc03;
  revoke all on schema copia_lc03 from public;

  -- As chaves e os aparelhos dos avisos no celular ficam de fora
  for t in select tablename from pg_tables
           where schemaname = 'public' and tablename not in ('push_chave', 'push_inscricao')
  loop
    execute format('create table copia_lc03.%I as table public.%I', t.tablename, t.tablename);
  end loop;

  create table copia_lc03.lc03_funcoes as
    select p.oid::regprocedure::text as nome, pg_get_functiondef(p.oid) as texto
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f';
  create table copia_lc03.lc03_regras as
    select * from pg_policies where schemaname in ('public', 'storage');
end $$;

select 'cópia pronta: ' ||
  (select count(*) from copia_lc03.perfil) || ' pessoas, ' ||
  (select count(*) from copia_lc03.viagem) || ' viagens, ' ||
  (select count(*) from copia_lc03.reserva) || ' reservas' as resultado;
