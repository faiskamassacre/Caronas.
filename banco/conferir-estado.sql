-- =====================================================================
-- Lite Caronas: CONFERIR O ESTADO DO BANCO (só lê, não muda nada)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Aparece uma tabela: cada linha diz se um script (01 a 24) parece ter
-- rodado ("sim" / "NÃO") e alguns números úteis para as correções.
-- Aparece uma coluna só. Tire print de todas as linhas e mande no chat.
-- =====================================================================
with
fn as (
  select p.proname as nome, pg_get_functiondef(p.oid) as corpo
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
),
tem_fn as (select nome from fn),
col as (
  select table_name || '.' || column_name as nome
  from information_schema.columns where table_schema = 'public'
),
trg as (select tgname as nome from pg_trigger where not tgisinternal),
pol as (select policyname as nome from pg_policies where schemaname = 'public' and tablename = 'viagem'),
itens(ordem, item, ok) as (
  values
  (1,  '01 estrutura (tabelas e regras)',   to_regclass('public.reserva') is not null and exists (select 1 from tem_fn where nome = 'escondido_para_mim')),
  (2,  '02 dados iniciais (configuração)',  to_regclass('public.configuracao') is not null),
  (3,  '03 permissões',                     has_table_privilege('authenticated', 'public.lugar', 'SELECT')),
  (4,  '04 cadastro (excluir conta)',       exists (select 1 from tem_fn where nome = 'excluir_minha_conta')),
  (5,  '05 viagem',                         exists (select 1 from trg where nome = 'viagem_conferir')),
  (6,  '06 pedido',                         exists (select 1 from trg where nome = 'pedido_conferir')),
  (7,  '07 reservas',                       exists (select 1 from col where nome = 'reserva.observacoes')),
  (8,  '08 cancelamento',                   exists (select 1 from col where nome = 'reserva.cancelamento_conta')),
  (9,  '09 avaliação',                      to_regclass('public.nota_perfil') is not null),
  (10, '10 moderação',                      exists (select 1 from tem_fn where nome = 'moderar')),
  (11, '11 avisos',                         exists (select 1 from tem_fn where nome = 'criar_aviso')),
  (12, '12 ajustes',                        exists (select 1 from tem_fn where nome = 'teto_do_trecho')),
  (13, '13 push',                           exists (select 1 from trg where nome = 'aviso_push')),
  (14, '14 cidades da região',              (select count(*) from public.lugar where tipo = 'cidade') >= 20),
  (15, '15 lugar próprio',                  exists (select 1 from tem_fn where nome = 'criar_lugar')),
  (16, '16 localização',                    exists (select 1 from col where nome = 'lugar.latitude')),
  (17, '17 alerta',                         to_regclass('public.alerta_viagem') is not null),
  (18, '18 chat',                           to_regclass('public.mensagem') is not null),
  (19, '19 paradas',                        exists (select 1 from fn where nome = 'avisar_alerta_viagem' and corpo like '%paradas%')),
  (20, '20 povoados',                       (select count(*) from public.lugar where tipo = 'povoado') >= 50),
  (21, '21 lembrete',                       exists (select 1 from tem_fn where nome = 'enviar_lembretes')),
  (22, '22 coisas (Leva pra mim?)',         to_regclass('public.encomenda') is not null),
  (23, '23 distância outro lugar',          exists (select 1 from tem_fn where nome = 'km_em_linha_reta')),
  (24, '24 telas novas',                    exists (select 1 from tem_fn where nome = 'aviso_toca_no_celular'))
)
select item || ':  ' || rodou as resultado from (
select 0 as ordem, 'Scripts 01 a 24 que NÃO rodaram' as item,
  coalesce((select string_agg(left(item, 2), ', ' order by ordem) from itens where not ok), 'nenhum, todos rodaram') as rodou
union all
select 90, 'Regra "motorista muda viagem" existe (R1)',
  case when exists (select 1 from pol where nome = 'viagem: motorista muda') then 'sim' else 'não' end
union all
select 91, 'Reservas repetidas ativas (R3, precisa ser 0)',
  (select count(*)::text from (
     select viagem, passageiro from public.reserva
     where situacao in ('pendente', 'contraproposta', 'aceita')
     group by viagem, passageiro having count(*) > 1) d)
union all
select 92, 'Teto do preço (vezes o sugerido)',
  (select teto_multiplicador::text from public.configuracao where id = 1)
union all
select 93, 'Encomendas: abertas / aceitas / total',
  case when to_regclass('public.encomenda') is null then 'tabela não existe'
  else (xpath('/row/t/text()', query_to_xml(
    'select count(*) filter (where situacao = ''aberta'') || '' / '' || count(*) filter (where situacao = ''aceita'') || '' / '' || count(*) as t from public.encomenda',
    false, true, '')))[1]::text end
union all
select 94, 'Pessoas / viagens / reservas aceitas',
  (select count(*) from public.perfil) || ' / ' || (select count(*) from public.viagem) || ' / ' ||
  (select count(*) from public.reserva where situacao = 'aceita')
union all
select 95, 'Tabela de registro de scripts existe',
  case when to_regclass('public.banco_versao') is not null then 'sim' else 'não (normal por enquanto)' end
) t
order by ordem;
