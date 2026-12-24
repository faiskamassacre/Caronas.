-- =====================================================================
-- Lite Caronas: MENSAGENS NÃO LIDAS DE VERDADE (LC-08.2.1)
-- Cole tudo no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- Antes: 1) faça e confira uma cópia do banco
--        2) rode 41-previa.sql, que só mostra o que este arquivo vai marcar
--
-- O que muda:
--   1. O banco passa a guardar, para cada pessoa e cada conversa, até qual
--      mensagem ela já leu. A quantidade de não lidas é contada na hora, a
--      partir das mensagens. Não depende mais dos avisos do sino.
--   2. O número das mensagens de uma conversa segue a ordem em que elas ficam
--      prontas. Antes, duas enviadas no mesmo instante podiam trocar de ordem,
--      e a mais lenta podia ser pulada pelo app.
--   3. O app recebe na hora só "a conversa X mudou", e só a própria pessoa
--      recebe. O texto da mensagem não vai nesse recado nem fica repetido.
--
-- Conversas que já existem (só na primeira vez):
--   - sem aviso de mensagem pendente: começam como lidas
--   - com aviso pendente: contam as mensagens recebidas desde aquele aviso
--   Nenhum aviso novo é criado e nenhuma mensagem é mudada.
--
-- Não mudam: quem pode ler e enviar, os avisos, o push, o horário de silêncio.
-- Funciona com o app v80 e com o v81. Para desfazer: 41-voltar.sql
-- =====================================================================
begin;
set local lock_timeout = '10s';

do $$
begin
  if to_regclass('public.banco_versao') is null
     or not exists (select 1 from public.banco_versao where script = '37-campos-do-perfil') then
    raise exception 'PAROU SEM MUDAR NADA: falta o script 37-campos-do-perfil. Mande um print desta mensagem no chat.';
  end if;
  if (select pg_get_userbyid(relowner) from pg_class where oid = 'public.mensagem'::regclass) <> current_user then
    raise exception 'PAROU SEM MUDAR NADA: rode este arquivo no SQL Editor do Supabase, com o usuário postgres.';
  end if;
end $$;

-- Ninguém envia mensagem durante os segundos desta instalação (quem tentar espera a vez)
lock table public.mensagem in share row exclusive mode;

-- ---------------------------------------------------------------------
-- 1. Até onde cada pessoa leu cada conversa
-- ---------------------------------------------------------------------
create table if not exists public.leitura_conversa (
  -- O "ao vivo" manda a chave das linhas apagadas para todo mundo: por isso ela é
  -- um número qualquer, que não diz de quem é a conversa
  id        bigint generated always as identity primary key,
  reserva   bigint not null references public.reserva(id) on delete cascade,
  pessoa    uuid   not null references public.perfil(id) on delete cascade,
  lida_ate  bigint not null default 0,  -- número da última mensagem que apareceu para a pessoa
  ultima    bigint not null default 0,  -- número da última mensagem (é o que acorda o app)
  unique (reserva, pessoa)
);
create index if not exists leitura_conversa_pessoa on public.leitura_conversa (pessoa);
create index if not exists mensagem_reserva_id on public.mensagem (reserva, id);

alter table public.leitura_conversa enable row level security;
drop policy if exists "leitura: cada um vê a sua" on public.leitura_conversa;
create policy "leitura: cada um vê a sua" on public.leitura_conversa for select to authenticated
  using (pessoa = auth.uid());
-- Ninguém grava direto: só pela função marcar_conversa_lida
revoke all on public.leitura_conversa from public, anon, authenticated;
grant select on public.leitura_conversa to authenticated;

-- ---------------------------------------------------------------------
-- 2. Conversas que já existem. Só quando o script entra em uso (ou volta a
--    entrar, depois do 41-voltar): rodar de novo não mexe em leitura nenhuma.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.banco_versao where script = '41-mensagens-nao-lidas') then return; end if;

  insert into public.leitura_conversa as l (reserva, pessoa, ultima, lida_ate)
  select c.reserva, c.pessoa, c.ultima,
         -- Para antes da primeira mensagem recebida desde o aviso pendente
         coalesce((select min(m.id) - 1 from public.mensagem m
                   where m.reserva = c.reserva and m.autor <> c.pessoa and m.criada_em >= c.pendente), c.ultima)
  from (
    select r.id as reserva, p.pessoa,
           (select max(m.id) from public.mensagem m where m.reserva = r.id) as ultima,
           (select min(a.criado_em) from public.aviso a
            where a.para_quem = p.pessoa and a.tipo = 'mensagem' and not a.lido
              and a.link in ('conversa.html?reserva=' || r.id, 'conversas.html?reserva=' || r.id)) as pendente
    from public.reserva r
    join public.viagem v on v.id = r.viagem
    cross join lateral (values (r.passageiro), (v.motorista)) p(pessoa)
  ) c
  where c.ultima is not null
  on conflict (reserva, pessoa) do update
    set ultima = excluded.ultima, lida_ate = greatest(l.lida_ate, excluded.lida_ate);
end $$;

-- ---------------------------------------------------------------------
-- 3. Mensagem nova
-- ---------------------------------------------------------------------
-- Uma de cada vez em cada conversa. O número sai depois que a anterior terminou,
-- então ninguém lê a 12 enquanto a 11 ainda está sendo gravada.
create or replace function public.ordenar_mensagem() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('conversa:' || new.reserva, 0));
  new.id := nextval(pg_get_serial_sequence('public.mensagem', 'id'));
  return new;
end;
$$;
drop trigger if exists mensagem_ordenar on public.mensagem;
create trigger mensagem_ordenar before insert on public.mensagem
  for each row execute function public.ordenar_mensagem();

-- Avisa os aparelhos das duas pessoas que a conversa mudou
create or replace function public.anotar_mensagem() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into leitura_conversa (reserva, pessoa, ultima)
  select r.id, p.pessoa, new.id
  from reserva r join viagem v on v.id = r.viagem
  cross join lateral (values (r.passageiro), (v.motorista)) p(pessoa)
  where r.id = new.reserva
  on conflict (reserva, pessoa) do update set ultima = excluded.ultima;
  return new;
end;
$$;
drop trigger if exists mensagem_anotar on public.mensagem;
create trigger mensagem_anotar after insert on public.mensagem
  for each row execute function public.anotar_mensagem();

revoke execute on function public.ordenar_mensagem(), public.anotar_mensagem() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. O que o app pergunta
-- ---------------------------------------------------------------------
-- Uma linha por conversa de quem está logado. "conferencia" resume a linha num
-- número: a soma delas diz ao app se ele perdeu alguma mudança.
create or replace function public.resumo_das_minhas_conversas()
returns table (reserva bigint, grupo int, saida timestamptz, ultima bigint, lida_ate bigint, nao_lidas bigint, conferencia int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  eu uuid := auth.uid();
begin
  if eu is null or not conta_ativa() then raise exception 'Sua conta não pode ver as conversas agora.'; end if;
  return query
  select c.id, case when not c.aberta then 2 when c.data_hora > now() then 0 else 1 end,
         c.data_hora, c.ultima, c.lida_ate, n.quantas,
         hashtext(concat_ws('|', c.id, c.situacao, extract(epoch from c.data_hora), c.cancelada_em is not null, c.ultima, c.lida_ate))
  from (
    select r.id, r.situacao, v.data_hora, v.cancelada_em, m.id as ultima, coalesce(l.lida_ate, 0) as lida_ate,
           r.situacao = 'aceita' and v.cancelada_em is null and v.data_hora >= now() - interval '2 days' as aberta
    from (select a.id from reserva a where a.passageiro = eu
          union
          select b.id from viagem w join reserva b on b.viagem = w.id where w.motorista = eu) minhas
    join reserva r on r.id = minhas.id
    join viagem v on v.id = r.viagem
    left join leitura_conversa l on l.reserva = r.id and l.pessoa = eu
    left join lateral (select x.id from mensagem x where x.reserva = r.id order by x.id desc limit 1) m on true
    where m.id is not null or (r.situacao = 'aceita' and v.data_hora > now() - interval '60 days')
  ) c
  cross join lateral (
    select count(*) as quantas from mensagem x
    where x.reserva = c.id and x.id > c.lida_ate and x.autor <> eu
  ) n;
end;
$$;

-- O total, para o menu de todas as telas
create or replace function public.minhas_nao_lidas() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('total', coalesce(sum(nao_lidas), 0), 'marca', coalesce(sum(conferencia), 0))
  from resumo_das_minhas_conversas();
$$;

-- A lista de Conversas, na ordem do app: próximas viagens, as que já saíram, as encerradas.
--   p_limite: quantas trazer · p_fora: as que o app já tem · p_so: só estas
-- Sem "security definer": reserva, viagem, perfil e mensagem passam pelas regras de sempre.
create or replace function public.minhas_conversas(p_limite int default 40, p_fora bigint[] default '{}', p_so bigint[] default null)
returns jsonb
language sql stable set search_path = public as $$
  with tudo as materialized (select * from resumo_das_minhas_conversas()),
  servem as (
    select * from tudo where (p_so is null or reserva = any (p_so)) and not reserva = any (coalesce(p_fora, '{}'))
  ),
  pagina as (
    select s.*, row_number() over (order by grupo, case when grupo = 0 then saida end, ultima desc nulls last, saida desc, reserva desc) as lugar
    from servem s
    order by lugar
    limit least(greatest(coalesce(p_limite, 40), 1), 500)
  )
  select jsonb_build_object(
    'total', (select coalesce(sum(nao_lidas), 0) from tudo),
    'marca', (select coalesce(sum(conferencia), 0) from tudo),
    'mais', (select count(*) from servem) > (select count(*) from pagina),
    'conversas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'reserva', jsonb_build_object('id', r.id, 'situacao', r.situacao, 'vagas', r.vagas, 'valor_proposto', r.valor_proposto,
                                      'origem', r.origem, 'destino', r.destino,
                                      'pedido', case when pm.id is not null then jsonb_build_object('origem', pm.origem, 'destino', pm.destino) end),
        'viagem', jsonb_build_object('id', v.id, 'motorista', v.motorista, 'origem', v.origem, 'destino', v.destino,
                                     'data_hora', v.data_hora, 'ponto_encontro', v.ponto_encontro, 'cancelada_em', v.cancelada_em),
        'outra', case when o.id is not null then jsonb_build_object('id', o.id, 'nome', o.nome, 'foto', o.foto) end,
        'ultima', case when m.id is not null then
          jsonb_build_object('id', m.id, 'autor', m.autor, 'texto', m.texto, 'foto', m.foto, 'criada_em', m.criada_em) end,
        'lida_ate', p.lida_ate, 'nao_lidas', p.nao_lidas, 'conferencia', p.conferencia) order by p.lugar)
      from pagina p
      join reserva r on r.id = p.reserva
      join viagem v on v.id = r.viagem
      left join pedido_mural pm on pm.id = r.pedido_mural
      left join perfil o on o.id = case when v.motorista = auth.uid() then r.passageiro else v.motorista end
      left join mensagem m on m.id = p.ultima), '[]'));
$$;

-- Marca como lidas as mensagens até p_ate, que é a última que apareceu na tela.
-- p_desde é a mais antiga que o app carregou: se houver mensagem não lida antes dela, a
-- pessoa ainda não viu tudo, e nada é marcado. A leitura só avança: um aparelho atrasado
-- não desfaz a de outro. Devolve a conversa e o total já atualizados.
create or replace function public.marcar_conversa_lida(p_reserva bigint, p_ate bigint, p_desde bigint default 0)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  eu uuid := auth.uid();
  v_ate bigint;
  v_antes bigint;
begin
  if eu is null or not conta_ativa() then raise exception 'Sua conta não pode ver as conversas agora.'; end if;
  if not exists (select 1 from reserva r join viagem v on v.id = r.viagem
                 where r.id = p_reserva and (r.passageiro = eu or v.motorista = eu)) then
    raise exception 'Você não faz parte dessa reserva.';
  end if;
  -- A mesma vez das mensagens: ou a nova já está contada aqui, ou chega depois e cria o aviso dela
  perform pg_advisory_xact_lock(hashtextextended('conversa:' || p_reserva, 0));

  select max(id) into v_ate from mensagem where reserva = p_reserva and id <= p_ate;
  v_antes := coalesce((select lida_ate from leitura_conversa where reserva = p_reserva and pessoa = eu), 0);
  if v_ate > v_antes and not exists (
       select 1 from mensagem where reserva = p_reserva and id > v_antes and id < p_desde and autor <> eu) then
    insert into leitura_conversa as l (reserva, pessoa, lida_ate, ultima)
    values (p_reserva, eu, v_ate, (select max(id) from mensagem where reserva = p_reserva))
    on conflict (reserva, pessoa) do update set lida_ate = excluded.lida_ate where l.lida_ate < excluded.lida_ate;
    v_antes := v_ate;
  end if;

  -- Leu tudo: o aviso dessa conversa também sai do sino, como antes
  if not exists (select 1 from mensagem where reserva = p_reserva and id > v_antes and autor <> eu) then
    update aviso set lido = true
    where para_quem = eu and tipo = 'mensagem' and not lido
      and link in ('conversa.html?reserva=' || p_reserva, 'conversas.html?reserva=' || p_reserva);
  end if;
  return minhas_conversas(1, '{}', array[p_reserva]);
end;
$$;

revoke execute on function public.resumo_das_minhas_conversas(), public.minhas_nao_lidas(),
  public.minhas_conversas(int, bigint[], bigint[]), public.marcar_conversa_lida(bigint, bigint, bigint) from public, anon;
grant execute on function public.resumo_das_minhas_conversas(), public.minhas_nao_lidas(),
  public.minhas_conversas(int, bigint[], bigint[]), public.marcar_conversa_lida(bigint, bigint, bigint) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Ao vivo: só a tabela de leituras, que cada um só vê a sua
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'leitura_conversa') then
    alter publication supabase_realtime add table public.leitura_conversa;
  end if;
end $$;

insert into public.banco_versao (script) values ('41-mensagens-nao-lidas') on conflict (script) do nothing;
notify pgrst, 'reload schema';
commit;

-- Conferência: deve mostrar "tudo certo"
select case when
      (select count(*) from pg_trigger where tgrelid = 'public.mensagem'::regclass and tgenabled = 'O'
       and tgname in ('mensagem_ordenar', 'mensagem_anotar', 'mensagem_avisar')) = 3
  and has_function_privilege('authenticated', 'public.marcar_conversa_lida(bigint,bigint,bigint)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.marcar_conversa_lida(bigint,bigint,bigint)', 'EXECUTE')
  and not has_table_privilege('authenticated', 'public.leitura_conversa', 'UPDATE')
  and (select relrowsecurity from pg_class where oid = 'public.leitura_conversa'::regclass)
  and exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'leitura_conversa')
  and exists (select 1 from public.banco_versao where script = '41-mensagens-nao-lidas')
  then 'tudo certo' else 'faltou algo' end as resultado;
