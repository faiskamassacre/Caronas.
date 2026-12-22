-- =====================================================================
-- Lite Caronas: DESFAZER O SCRIPT 35 (só se algo der errado)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Desliga e desinstala a limpeza de 12 meses. As proteções dos scripts 33
-- e 34 continuam iguais. O que já foi apagado NÃO volta: para isso é
-- preciso uma cópia de segurança.
-- Se também for desfazer o 34 ou o 33, rode este primeiro.
-- =====================================================================
select cron.unschedule(jobid) from cron.job where jobname = 'limpar-12-meses';
drop function if exists public.limpar_12_meses(timestamp);
drop function if exists public.vencidos_12_meses(timestamp);
drop table if exists public.limpeza_12m_registro;
drop table if exists public.limpeza_12m_estado;
delete from public.banco_versao where script = '35-limpeza-12-meses';

select case when to_regclass('public.limpeza_12m_estado') is null
             and not exists (select 1 from cron.job where jobname = 'limpar-12-meses')
             and exists (select 1 from pg_trigger where tgname = 'reserva_anotar_fotos' and tgenabled = 'O')
  then 'voltou ao que era antes do 35' else 'faltou algo' end as resultado;
