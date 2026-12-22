-- =====================================================================
-- Lite Caronas: CONFERIR A LIMPEZA DE 12 MESES (LC-05). Só lê.
-- Mostra se está ligada, o que as decisões permitem e o que já foi feito.
-- =====================================================================
select 'Limpeza: ' || case when ligada then 'LIGADA' else 'DESLIGADA' end
  || '. Agendamento: ' || case when exists (select 1 from cron.job where jobname = 'limpar-12-meses') then 'existe' else 'não existe' end
  || '. Também apaga: ' || coalesce(nullif(array_to_string(tambem_apagar, ', '), ''), 'nada além do normal')
  || '. Já apagou, nos últimos 12 meses: '
  || (select format('%s viagens, %s reservas, %s mensagens e %s pedidos, em %s rodadas, com %s falhas',
        coalesce(sum(viagens), 0), coalesce(sum(reservas), 0), coalesce(sum(mensagens), 0),
        coalesce(sum(pedidos), 0), count(*), coalesce(sum(falhas), 0)) from public.limpeza_12m_registro)
  || coalesce('. Último erro: ' || (select erro from public.limpeza_12m_registro where erro is not null order by id desc limit 1), '')
  as resultado
from public.limpeza_12m_estado where id = 1;
