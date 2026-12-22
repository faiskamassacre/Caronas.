-- =====================================================================
-- Lite Caronas: COMO ESTÃO AS FOTOS E OS DADOS VISÍVEIS (LC-06)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Só lê e só mostra contagens: nenhum nome, número de conta ou link.
-- Pode rodar a qualquer hora, antes e depois de cada etapa.
-- =====================================================================
with foto as (   -- o que está escrito no campo de foto de cada perfil
  select p.id::text as dono, p.foto,
         substring(p.foto from '(?:^|/storage/v1/object/public/)fotos/([^?#]+)') as arquivo,
         p.foto like '%/storage/v1/object/public/%' as link_antigo
  from public.perfil p
),
coisa as (
  select e.id, e.foto, substring(e.foto from '(?:^|/storage/v1/object/public/)coisas/([^?#]+)') as arquivo
  from public.encomenda e
),
arq as (select bucket_id as balde, name as nome from storage.objects where bucket_id in ('fotos', 'coisas', 'conversas')),
linhas (ordem, texto, n) as (
  select 10, 'ETAPA 36 preparada', count(*) from public.banco_versao where script = '36-preparar'
  union all select 11, 'ETAPA 37 campos do perfil', count(*) from public.banco_versao where script = '37-campos-do-perfil'
  union all select 12, 'ETAPA 38 fotos só com login', count(*) from public.banco_versao where script = '38-fotos-privadas'
  union all select 13, 'pastas de fotos ainda públicas (conversas nunca pode ser)', count(*) from storage.buckets where public and id in ('fotos', 'coisas', 'conversas')
  union all select 20, 'PERFIS no total', count(*) from foto
  union all select 21, 'perfil sem foto', count(*) from foto where coalesce(foto, '') = ''
  union all select 22, 'perfil com foto do app, escrita como link público antigo', count(*) from foto where arquivo is not null and link_antigo
  union all select 23, 'perfil com foto do app, escrita como caminho', count(*) from foto where arquivo is not null and not link_antigo
  union all select 24, 'perfil com link de fora (conta Google)', count(*) from foto where foto <> '' and arquivo is null
  union all select 25, 'perfil com foto do app, mas o arquivo não existe', count(*) from foto f where arquivo is not null
              and not exists (select 1 from arq where balde = 'fotos' and nome = f.arquivo)
  union all select 26, 'perfil usando o arquivo de outra pessoa', count(*) from foto where arquivo <> dono || '.jpg'
  union all select 30, 'ARQUIVOS na pasta fotos', count(*) from arq where balde = 'fotos'
  union all select 31, 'arquivo de foto sem perfil dono', count(*) from arq where balde = 'fotos'
              and not exists (select 1 from foto where dono || '.jpg' = nome)
  union all select 32, 'arquivo de foto que o perfil não usa', count(*) from arq where balde = 'fotos'
              and exists (select 1 from foto where dono || '.jpg' = nome and arquivo is distinct from nome)
  union all select 40, 'ENCOMENDAS com foto', count(*) from coisa where foto is not null
  union all select 41, 'encomenda com foto, mas o arquivo não existe', count(*) from coisa c where arquivo is not null
              and not exists (select 1 from arq where balde = 'coisas' and nome = c.arquivo)
  union all select 42, 'arquivos na pasta coisas', count(*) from arq where balde = 'coisas'
  union all select 43, 'arquivo de coisa sem perfil dono', count(*) from arq where balde = 'coisas'
              and not exists (select 1 from foto where dono = split_part(nome, '/', 1))
  union all select 44, 'arquivo de coisa que nenhuma encomenda usa', count(*) from arq where balde = 'coisas'
              and not exists (select 1 from coisa where arquivo = nome)
  union all select 50, 'MENSAGENS com foto', count(*) from public.mensagem where foto is not null
  union all select 51, 'mensagem com foto, mas o arquivo não existe', count(*) from public.mensagem m where m.foto is not null
              and not exists (select 1 from arq where balde = 'conversas' and nome = m.foto)
  union all select 52, 'arquivos na pasta conversas', count(*) from arq where balde = 'conversas'
  union all select 53, 'arquivo de conversa sem reserva', count(*) from arq where balde = 'conversas'
              and not exists (select 1 from public.reserva r where r.id::text = split_part(nome, '/', 1))
  union all select 60, 'LUGARES cadastrados por pessoas', count(*) from public.lugar where criado_por is not null
)
select texto || ': ' || n as resultado from linhas order by ordem;
