-- =====================================================================
-- Lite Caronas: PRÉVIA DO SCRIPT 42 (só leitura, não muda nada)
-- Cole no SQL Editor do Supabase e toque em "Run".
-- Não mostra nome, texto nem telefone de ninguém.
--
-- "pode_aplicar" tem que ser "sim". As outras colunas são só para registro:
-- anote mensagens_guardadas e leituras_guardadas para comparar depois.
-- =====================================================================
select
  case
    when not exists (select 1 from public.banco_versao where script = '41-mensagens-nao-lidas') then 'NÃO: falta o script 41'
    when to_regprocedure('public.enviar_mensagem(bigint, text, text)') is null
      or (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'enviar_mensagem') <> 1
      then 'NÃO: a função enviar_mensagem não é a esperada'
    when not exists (select 1 from information_schema.columns
                     where table_schema = 'storage' and table_name = 'objects' and column_name = 'owner_id')
      then 'NÃO: as fotos deste projeto não têm a coluna owner_id'
    else 'sim'
  end                                                                              as pode_aplicar,
  case
    when (select prosrc from pg_proc where oid = to_regprocedure('public.enviar_mensagem(bigint, text, text)')) like '%limite_de_mensagens%'
      then '40 em 5 minutos (o 42 já está aplicado)'
    when (select prosrc from pg_proc where oid = to_regprocedure('public.enviar_mensagem(bigint, text, text)')) like '%''10 minutes'') >= 30%'
      then '30 em 10 minutos'
    else 'outro: mande um print'
  end                                                                              as limite_em_uso,
  (select count(*) from public.mensagem)                                           as mensagens_guardadas,
  (select count(*) from public.leitura_conversa)                                   as leituras_guardadas,
  (select count(*) from (select autor from public.mensagem
     where criada_em > now() - interval '300 seconds' group by autor having count(*) >= 40) x) as pessoas_no_limite_agora;
