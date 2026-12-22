-- =====================================================================
-- Lite Caronas: LIGAR A LIMPEZA DE 12 MESES (LC-05)
-- ATENÇÃO: a partir daqui o banco apaga registros vencidos sozinho, e o
-- que for apagado não volta. Só rode depois de:
--   1. ver o resultado do 35-previa.sql no banco de verdade;
--   2. fazer e testar uma cópia de segurança dos dados e das fotos;
--   3. decidir as duas perguntas abaixo.
-- Do jeito que está, este arquivo não liga nada: troque NAO por SIM.
-- Para desligar: 35-desligar.sql.
-- =====================================================================
do $$
declare
  confirmo text := 'NAO';   -- troque por SIM para ligar

  -- Decisões. false = continua guardado.
  apagar_em_aberto                 boolean := false;  -- pedidos e reservas que ninguém respondeu
  apagar_historico_de_outra_pessoa boolean := false;  -- viagens com reserva confirmada ou conversa (D-12)
begin
  if confirmo <> 'SIM' then
    raise exception 'NADA MUDOU: a limpeza continua como estava. Para ligar, troque NAO por SIM no começo do arquivo.';
  end if;
  if to_regclass('public.limpeza_12m_estado') is null then
    raise exception 'NADA MUDOU: rode antes o 35-limpeza-12-meses.sql.';
  end if;
  if not exists (select 1 from cron.job where jobname = 'limpar-fotos') then
    raise exception 'NADA MUDOU: a limpeza de fotos (script 34) não está ligada.';
  end if;

  update public.limpeza_12m_estado
  set ligada = true,
      tambem_apagar = array_remove(array[
        case when apagar_em_aberto then 'em_aberto' end,
        case when apagar_historico_de_outra_pessoa then 'historico_de_outra_pessoa' end], null)
  where id = 1;

  -- De madrugada, a cada 10 minutos: das 3h05 às 5h55 no horário de São Paulo (o agendador usa UTC)
  perform cron.unschedule(jobid) from cron.job where jobname = 'limpar-12-meses';
  perform cron.schedule('limpar-12-meses', '5-55/10 6-8 * * *', 'select public.limpar_12_meses()');
end $$;

select 'LIGADA. Também apaga: ' || coalesce(nullif(array_to_string(tambem_apagar, ', '), ''), 'nada além do normal') as resultado
from public.limpeza_12m_estado where id = 1 and ligada;
