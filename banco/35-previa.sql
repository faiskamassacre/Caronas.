-- =====================================================================
-- Lite Caronas: PRÉVIA DA LIMPEZA DE 12 MESES (LC-05)
-- Só lê. Não apaga, não muda, não cria nada e não liga nenhum agendamento.
-- Funciona sozinha: pode rodar antes de instalar o 35-limpeza-12-meses.sql.
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
--
-- Cada linha mostra dois números:
--   hoje       = o que já passou do prazo agora
--   simulação  = como seria daqui a 13 meses, se nada mudasse até lá
-- Motivos e detalhes com zero nos dois números não aparecem.
-- O resultado só tem contagens: nenhum nome, contato, mensagem ou número
-- de registro. Pode mandar um print.
-- =====================================================================

-- Trava extra: se algum comando daqui tentasse gravar, o banco recusaria
set transaction read only;

with
  parametros (cenario, agora) as (
    values ('hoje', now() at time zone 'America/Sao_Paulo'),
           ('simulacao', (now() at time zone 'America/Sao_Paulo') + interval '13 months')
  ),
  -- [critério] igual em 35-previa.sql e em 35-limpeza-12-meses.sql: se mudar um, mude o outro
  viagens as (
    -- Viagens vencidas e os motivos para guardar cada uma (sem motivo = pode apagar)
    select p.cenario, v.id, array_remove(array[
      -- Denúncia em aberto da viagem, da conversa ou entre as pessoas dela
      case when exists (
        select 1 from public.denuncia d
        where d.situacao = 'aberta'
          and (d.viagem = v.id
               or d.mensagem in (select m.id from public.mensagem m where m.reserva = any (r.ids))
               or (d.quem_foi_denunciado = any (r.pessoas)
                   and (d.quem_denunciou is null or d.quem_denunciou = any (r.pessoas))))
      ) then 'denuncia_aberta' end,
      -- Algo ligado à viagem (reserva, mensagem, avaliação, denúncia) ainda não fez 12 meses
      case when u.ultima + interval '12 months'
                + case when extract(day from u.ultima) <> extract(day from u.ultima + interval '12 months')
                       then interval '1 day' else interval '0' end >= p.agora
        then 'vinculo_recente' end,
      -- Datas que não combinam: publicada, reservada ou cancelada depois da saída, ou saída
      -- diferente da que foi guardada nos termos combinados
      case when not isfinite(v.data_hora) or v.criada_em > v.data_hora + interval '1 hour'
                or v.cancelada_em > v.data_hora or r.data_estranha
        then 'data_ambigua' end,
      case when r.em_aberto then 'em_aberto' end,
      -- Outra pessoa teve reserva confirmada ou conversa nesta viagem (decisão D-12)
      case when r.confirmada or m.quantas > 0 then 'historico_de_outra_pessoa' end
    ], null) as motivos
    from parametros p
    cross join public.viagem v
    cross join lateral (select v.data_hora at time zone 'America/Sao_Paulo' as saida) s
    cross join lateral (
      select coalesce(array_agg(x.id), '{}') as ids,
             array_agg(x.passageiro) || v.motorista as pessoas,
             max(greatest(x.criada_em, x.cancelada_em)) as ultima,
             coalesce(bool_or(x.situacao in ('pendente', 'contraproposta')), false) as em_aberto,
             coalesce(bool_or(x.situacao in ('aceita', 'nao_apareceu') or x.termos_aceitos is not null), false) as confirmada,
             coalesce(bool_or(x.criada_em > v.data_hora
               or coalesce(x.termos_aceitos, x.termos_pedidos) ->> 'data_hora'
                  <> to_char(v.data_hora at time zone 'America/Bahia', 'YYYY-MM-DD"T"HH24:MI')), false) as data_estranha
      from public.reserva x where x.viagem = v.id
    ) r
    cross join lateral (
      select count(*) as quantas, max(x.criada_em) as ultima
      from public.mensagem x where x.reserva = any (r.ids)
    ) m
    cross join lateral (
      select greatest(r.ultima, m.ultima,
        (select max(a.criada_em) from public.avaliacao a where a.reserva = any (r.ids)),
        (select max(greatest(d.criada_em, d.analisada_em)) from public.denuncia d
         where d.viagem = v.id or d.mensagem in (select x.id from public.mensagem x where x.reserva = any (r.ids)))
      ) at time zone 'America/Sao_Paulo' as ultima
    ) u
    -- Prazo: 12 meses de calendário depois da saída, no horário de São Paulo. No limite exato, fica.
    -- Saída em 29 de fevereiro: o prazo vai até 1º de março, porque o dia 29 não existe no outro ano.
    where s.saida + interval '12 months'
          + case when extract(day from s.saida) <> extract(day from s.saida + interval '12 months')
                 then interval '1 day' else interval '0' end < p.agora
  ),
  pedidos as (
    -- Pedidos vencidos: contam pelo dia pedido. Se há reserva ligada, valem também os motivos da viagem dela
    select p.cenario, d.id, array_remove(array[
      case when l.recente then 'vinculo_recente' end,
      case when not isfinite(d.data) or (d.criado_em at time zone 'America/Sao_Paulo')::date > d.data
        then 'data_ambigua' end,
      case when d.situacao = 'aberto' then 'em_aberto' end
    ], null) || array(
      select unnest(v.motivos) from viagens v join public.reserva x on x.viagem = v.id
      where x.pedido_mural = d.id and v.cenario = p.cenario
    ) as motivos
    from parametros p
    cross join public.pedido_mural d
    cross join lateral (
      select exists (
        select 1 from public.reserva x
        where x.pedido_mural = d.id
          and not exists (select 1 from viagens v where v.id = x.viagem and v.cenario = p.cenario)
      ) as recente
    ) l
    where d.data + interval '12 months'
          + case when extract(day from d.data) <> extract(day from d.data + interval '12 months')
                 then interval '1 day' else interval '0' end < date_trunc('day', p.agora)
  )
  -- [fim do critério]
  , decisoes (ordem, nome, liberados) as (
    values (1, 'configuração inicial', '{}'::text[]),
           (2, 'liberando também o que está em aberto', '{em_aberto}'),
           (3, 'liberando também o histórico de outra pessoa', '{historico_de_outra_pessoa}'),
           (4, 'liberando os dois', '{em_aberto,historico_de_outra_pessoa}')
  ),
  -- O que está ligado a cada viagem vencida
  efeitos as (
    select v.cenario, v.id, v.motivos,
      (select count(*) from public.reserva r where r.viagem = v.id) as reservas,
      (select count(*) from public.mensagem m join public.reserva r on r.id = m.reserva where r.viagem = v.id) as mensagens,
      (select count(*) from storage.objects o join public.reserva r on split_part(o.name, '/', 1) = r.id::text
       where o.bucket_id = 'conversas' and r.viagem = v.id) as fotos,
      (select count(*) from public.avaliacao a join public.reserva r on r.id = a.reserva where r.viagem = v.id) as avaliacoes,
      (select count(*) from public.denuncia d
       where d.viagem = v.id or d.mensagem in (select m.id from public.mensagem m join public.reserva r on r.id = m.reserva
                                               where r.viagem = v.id)) as denuncias,
      (select count(*) from public.registro_moderacao g join public.reserva r on g.alvo = 'reserva ' || r.id
       where r.viagem = v.id) as registros
    from viagens v
  ),
  motivos (ordem, codigo, nome) as (
    values (1, 'denuncia_aberta', 'denúncia em aberto'),
           (2, 'vinculo_recente', 'vínculo com menos de 12 meses'),
           (3, 'data_ambigua', 'datas que não combinam'),
           (4, 'em_aberto', 'ainda em aberto (pedido ou reserva sem resposta)'),
           (5, 'historico_de_outra_pessoa', 'histórico de outra pessoa (D-12)')
  ),
  linhas (ordem, texto, cenario, numero) as (
    select 100, 'NO BANCO: viagens', p.cenario, (select count(*) from public.viagem) from parametros p
    union all select 101, 'NO BANCO: reservas', p.cenario, (select count(*) from public.reserva) from parametros p
    union all select 102, 'NO BANCO: pedidos', p.cenario, (select count(*) from public.pedido_mural) from parametros p
    union all
    select 200, 'VENCIDAS (mais de 12 meses): viagens', p.cenario, (select count(*) from efeitos e where e.cenario = p.cenario) from parametros p
    union all
    select 201, 'VENCIDAS: reservas dessas viagens', p.cenario, (select coalesce(sum(e.reservas), 0) from efeitos e where e.cenario = p.cenario) from parametros p
    union all
    select 202, 'VENCIDOS: pedidos', p.cenario, (select count(*) from pedidos d where d.cenario = p.cenario) from parametros p
    union all
    -- Cada registro aparece uma vez só, no primeiro motivo da lista
    select 300 + m.ordem, 'GUARDADAS, ' || m.nome || ': viagens', p.cenario,
      (select count(*) from efeitos e where e.cenario = p.cenario
        and m.codigo = (select x.codigo from motivos x where x.codigo = any (e.motivos) order by x.ordem limit 1))
    from parametros p cross join motivos m
    union all
    select 310 + m.ordem, 'GUARDADAS, ' || m.nome || ': reservas', p.cenario,
      (select coalesce(sum(e.reservas), 0) from efeitos e where e.cenario = p.cenario
        and m.codigo = (select x.codigo from motivos x where x.codigo = any (e.motivos) order by x.ordem limit 1))
    from parametros p cross join motivos m
    union all
    select 320 + m.ordem, 'GUARDADOS, ' || m.nome || ': pedidos', p.cenario,
      (select count(*) from pedidos d where d.cenario = p.cenario
        and m.codigo = (select x.codigo from motivos x where x.codigo = any (d.motivos) order by x.ordem limit 1))
    from parametros p cross join motivos m
    union all
    select 400 + 10 * c.ordem + x.n, 'APAGARIA (' || c.nome || '): ' || x.nome, p.cenario, x.numero
    from parametros p cross join decisoes c
    cross join lateral (
      select count(*) as viagens, coalesce(sum(e.reservas), 0) as reservas, coalesce(sum(e.mensagens), 0) as mensagens,
             coalesce(sum(e.fotos), 0) as fotos, coalesce(sum(e.avaliacoes), 0) as avaliacoes,
             coalesce(sum(e.denuncias), 0) as denuncias, coalesce(sum(e.registros), 0) as registros
      from efeitos e where e.cenario = p.cenario and e.motivos <@ c.liberados
    ) t
    cross join lateral (values
      (1, 'viagens', t.viagens),
      (2, 'reservas', t.reservas),
      (3, 'pedidos', (select count(*) from pedidos d where d.cenario = p.cenario and d.motivos <@ c.liberados)),
      (4, 'mensagens (junto com a reserva)', t.mensagens),
      (5, 'fotos de conversa (pela fila de fotos)', t.fotos),
      (6, 'avaliações que ficam, sem a ligação com a viagem', t.avaliacoes),
      (7, 'denúncias encerradas que ficam, sem a ligação', t.denuncias),
      (8, 'linhas do registro do moderador que citam a reserva (ficam)', t.registros)
    ) x (n, nome, numero)
    union all
    select 500, 'FORA DA ROTINA: "Leva pra mim?" com mais de 12 meses', p.cenario,
      (select count(*) from public.encomenda e where e.data + interval '12 months' < date_trunc('day', p.agora)) from parametros p
  )
select previa from (
  select ordem, texto || ': hoje ' || max(numero) filter (where cenario = 'hoje')
         || ' | simulação ' || max(numero) filter (where cenario = 'simulacao') as previa
  from linhas group by ordem, texto
  -- Para caber na tela: motivos e detalhes zerados nos dois números não aparecem
  having max(numero) > 0 or ordem < 300 or (ordem > 400 and ordem % 10 <= 3)
  union all
  select 900, 'Mês em que vence a primeira viagem do banco: ' || coalesce(
    (select to_char(min(data_hora at time zone 'America/Sao_Paulo') + interval '12 months', 'MM/YYYY') from public.viagem), 'nenhuma')
  union all
  select 901, 'Limpeza instalada: ' || case when to_regclass('public.limpeza_12m_estado') is null
    then 'não' else 'sim (rode 35-conferir.sql para ver se está ligada)' end
  union all
  select 902, 'Cópia de segurança copia_lc03 ainda no banco: ' || case when to_regnamespace('copia_lc03') is null then 'não' else 'sim' end
  union all
  select 903, 'Agendamentos existentes: ' || coalesce((select string_agg(jobname, ', ' order by jobname) from cron.job), 'nenhum')
) t
order by ordem;
