-- =====================================================================
-- Caronas Itamaraty: permissões da API (etapa 2)
-- Projetos novos do Supabase podem vir sem permissão de acesso às tabelas
-- pela API. Este arquivo dá as permissões certas; quem filtra linha por
-- linha continua sendo a RLS. Pode rodar mais de uma vez sem problema.
-- =====================================================================

grant usage on schema public to anon, authenticated;

-- Sem login: só lugares, rotas e configuração
grant select on public.lugar, public.rota, public.configuracao to anon;

-- Logado: as regras RLS decidem o que cada um vê e muda
grant select, insert, update, delete on
  public.perfil, public.contato, public.veiculo, public.lugar, public.rota,
  public.configuracao, public.viagem, public.pedido_mural, public.reserva,
  public.avaliacao, public.denuncia, public.bloqueio
to authenticated;

-- Avisos: lê, apaga e só pode mudar o campo "lido"
grant select, delete on public.aviso to authenticated;
grant update (lido) on public.aviso to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- Conferência: deve mostrar 8 lugares, 20 rotas e 1 configuração.
-- Se aparecer 0, rode também o 02-dados-iniciais.sql.
select
  (select count(*) from public.lugar)        as lugares,
  (select count(*) from public.rota)         as rotas,
  (select count(*) from public.configuracao) as configuracao;
