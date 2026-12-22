-- =====================================================================
-- Lite Caronas: DESFAZER O SCRIPT 37 (só se algo der errado)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Precisa ser rodado ANTES de voltar o app para a v74.
-- ATENÇÃO: os campos internos dos perfis voltam a poder ser lidos por quem
-- entrou no app. Nenhum dado é apagado.
-- =====================================================================
grant select on public.perfil to authenticated;
notify pgrst, 'reload schema';
delete from public.banco_versao where script = '37-campos-do-perfil';

select case when has_table_privilege('authenticated', 'public.perfil', 'SELECT')
  then 'voltou ao que era antes do 37' else 'faltou algo' end as resultado;
