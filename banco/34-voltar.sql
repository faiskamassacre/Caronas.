-- =====================================================================
-- Lite Caronas: DESFAZER O SCRIPT 34 (só se algo der errado)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Desliga a limpeza automática. Nenhuma foto é apagada e as proteções do
-- script 33 continuam iguais. Fotos já apagadas não voltam.
--
-- As anotações já feitas ficam guardadas: se rodar o 34 de novo, a
-- limpeza continua de onde parou.
-- =====================================================================
select cron.unschedule(jobid) from cron.job where jobname = 'limpar-fotos';

-- Apagar a função leva junto o gatilho dela
drop function if exists public.anotar_fotos_da_conta() cascade;
drop function if exists public.anotar_fotos_da_conversa() cascade;
drop function if exists public.conferir_limpeza_das_fotos();
drop function if exists public.pedir_limpeza_das_fotos(boolean);
drop function if exists public.fotos_para_limpar();
notify pgrst, 'reload schema';

delete from public.banco_versao where script = '34-limpeza-de-fotos';

select case when
      not exists (select 1 from pg_trigger where tgname in ('conta_anotar_fotos', 'reserva_anotar_fotos'))
  and not exists (select 1 from cron.job where jobname = 'limpar-fotos')
  and exists (select 1 from pg_trigger where tgname = 'perfil_conferir_exclusao' and tgenabled = 'O')
  then 'voltou ao que era antes do 34' else 'faltou algo' end as resultado;
