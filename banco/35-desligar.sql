-- =====================================================================
-- Lite Caronas: DESLIGAR A LIMPEZA DE 12 MESES (LC-05)
-- Cole tudo no SQL Editor do Supabase e toque em "Run". Pode rodar a
-- qualquer hora: se houver um lote no meio, ele para no próximo registro.
-- Desligar NÃO traz de volta o que já foi apagado. Para continuar depois,
-- rode 35-ligar.sql: ela segue de onde parou.
-- =====================================================================
update public.limpeza_12m_estado set ligada = false where id = 1;
select cron.unschedule(jobid) from cron.job where jobname = 'limpar-12-meses';

select case when (select not ligada from public.limpeza_12m_estado where id = 1)
             and not exists (select 1 from cron.job where jobname = 'limpar-12-meses')
  then 'DESLIGADA' else 'faltou algo' end as resultado;
