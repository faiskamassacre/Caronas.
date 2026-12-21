-- =====================================================================
-- Lite Caronas: BUSCA NO MURAL
-- (Bloco 2 — REQ-F5-03)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Pode rodar de novo sem problema. Nenhum dado é apagado.
--
-- O que muda:
--   O Mural ganha uma caixa de busca. Ela procura, sem ligar para acento
--   nem maiúscula, em: cidades da viagem (saída, chegada e paradas),
--   nome de quem publicou e observações públicas.
--   NUNCA procura telefone, e-mail, documento ou mensagens do chat.
--   A busca respeita as mesmas regras de quem pode ver o quê
--   (bloqueados e suspensos continuam escondidos).
--
-- Para desfazer: veja o bloco "COMO VOLTAR ATRÁS" no fim do arquivo.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists unaccent with schema extensions;
grant usage on schema extensions to authenticated;

-- Texto sem acento e em minúsculas ("São José" -> "sao jose")
create or replace function public.sem_acento(t text) returns text
language sql immutable parallel safe set search_path = public, extensions as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, '')));
$$;

-- Prepara o que a pessoa digitou para usar no "like" (tira % e _ especiais)
create or replace function public.padrao_de_busca(t text) returns text
language sql immutable parallel safe as $$
  select '%' || replace(replace(replace(public.sem_acento(trim(t)), '\', '\\'), '%', '\%'), '_', '\_') || '%';
$$;

-- Viagens que batem com a busca. "security invoker": vale a regra normal
-- de quem pode ver cada viagem (o app ainda filtra data, vagas etc.).
create or replace function public.buscar_viagens(p_texto text) returns setof public.viagem
language sql stable security invoker set search_path = public as $$
  select v.* from viagem v
  where char_length(trim(coalesce(p_texto, ''))) < 2
     or exists (select 1 from lugar l
                where l.id = any (array[v.origem, v.destino] || v.paradas)
                  and public.sem_acento(l.nome) like public.padrao_de_busca(p_texto))
     or public.sem_acento(v.observacoes) like public.padrao_de_busca(p_texto)
     or public.sem_acento(v.ponto_encontro) like public.padrao_de_busca(p_texto)
     or exists (select 1 from perfil p
                where p.id = v.motorista and public.sem_acento(p.nome) like public.padrao_de_busca(p_texto));
$$;

create or replace function public.buscar_pedidos(p_texto text) returns setof public.pedido_mural
language sql stable security invoker set search_path = public as $$
  select m.* from pedido_mural m
  where char_length(trim(coalesce(p_texto, ''))) < 2
     or exists (select 1 from lugar l
                where l.id in (m.origem, m.destino)
                  and public.sem_acento(l.nome) like public.padrao_de_busca(p_texto))
     or public.sem_acento(m.observacoes) like public.padrao_de_busca(p_texto)
     or exists (select 1 from perfil p
                where p.id = m.passageiro and public.sem_acento(p.nome) like public.padrao_de_busca(p_texto));
$$;

revoke execute on function public.buscar_viagens(text), public.buscar_pedidos(text) from public, anon;
grant execute on function public.buscar_viagens(text), public.buscar_pedidos(text) to authenticated;
grant execute on function public.sem_acento(text), public.padrao_de_busca(text) to authenticated;

-- Índices para o mural paginado (20 por vez) continuar rápido
create index if not exists viagem_mural_idx on public.viagem (data_hora, id) where cancelada_em is null;
create index if not exists viagem_recentes_idx on public.viagem (criada_em desc, id desc) where cancelada_em is null;
create index if not exists pedido_mural_idx on public.pedido_mural (data, id) where situacao = 'aberto';
create index if not exists pedido_recentes_idx on public.pedido_mural (criado_em desc, id desc) where situacao = 'aberto';

-- ---------------------------------------------------------------------
-- Grava no registro de scripts e confere. Deve mostrar "tudo certo".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('30-busca-mural') on conflict (script) do nothing;

select case when
      public.sem_acento('São JOSÉ') = 'sao jose'
  and exists (select 1 from pg_proc where proname = 'buscar_viagens')
  and exists (select 1 from pg_proc where proname = 'buscar_pedidos')
  and exists (select 1 from public.banco_versao where script = '30-busca-mural')
  then 'tudo certo' else 'faltou algo' end as resultado;

-- =====================================================================
-- COMO VOLTAR ATRÁS (só se precisar; não rode junto com o resto)
-- =====================================================================
-- drop function if exists public.buscar_viagens(text);
-- drop function if exists public.buscar_pedidos(text);
-- (sem essas funções, a caixa de busca do Mural mostra "Não consegui carregar";
--  o resto do Mural continua funcionando)
