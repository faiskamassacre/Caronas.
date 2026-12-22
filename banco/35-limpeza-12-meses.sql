-- =====================================================================
-- Lite Caronas: LIMPEZA DE 12 MESES (LC-05) - INSTALA DESLIGADA
-- Antes, rode 35-previa.sql e guarde o resultado.
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Este arquivo NÃO apaga nenhum registro e NÃO cria agendamento.
-- Para ligar existe um passo separado: 35-ligar.sql.
-- Se rodar este arquivo de novo com a limpeza ligada, ela volta a ficar
-- desligada.
--
-- Como a limpeza funciona, depois de ligada:
--   1. Apaga viagens que saíram há mais de 12 meses, com as reservas e
--      mensagens delas, e pedidos cujo dia passou há mais de 12 meses.
--      As fotos das conversas entram na fila do script 34.
--   2. Guarda, sem apagar: denúncia em aberto, vínculo com menos de 12
--      meses, datas que não combinam, o que está em aberto e o histórico
--      de outra pessoa (D-12). Os dois últimos só mudam por decisão.
--   3. Trabalha em lotes pequenos. Antes de apagar, trava os registros e
--      confere tudo de novo. Se um falhar, ele fica para a próxima vez.
--   4. Avaliações, denúncias encerradas e o registro do moderador ficam.
--
-- Não muda nenhuma tabela, regra ou gatilho que já existe.
-- Para desfazer: 35-voltar.sql. O que já foi apagado não volta.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Conferência antes de mudar qualquer coisa
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.banco_versao') is null
     or not exists (select 1 from public.banco_versao where script = '33-protecao-de-contas')
     or not exists (select 1 from public.banco_versao where script = '34-limpeza-de-fotos')
     or not exists (select 1 from pg_trigger where tgname = 'reserva_anotar_fotos'
                    and tgrelid = 'public.reserva'::regclass and tgenabled = 'O') then
    raise exception 'PAROU SEM MUDAR NADA: faltam os scripts 33 ou 34. Mande um print desta mensagem no chat.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Estado da limpeza e registro das rodadas (só contagens)
--    Ninguém lê nem escreve pelo app.
-- ---------------------------------------------------------------------
create table if not exists public.limpeza_12m_estado (
  id             int primary key default 1 check (id = 1),
  ligada         boolean not null default false,
  -- Decisões de produto: o que, além do normal, também pode ser apagado
  tambem_apagar  text[] not null default '{}'
                 check (tambem_apagar <@ array['em_aberto', 'historico_de_outra_pessoa']),
  tamanho_lote   int not null default 50 check (tamanho_lote between 1 and 500)
);
alter table public.limpeza_12m_estado enable row level security;
revoke all on public.limpeza_12m_estado from public, anon, authenticated, service_role;
insert into public.limpeza_12m_estado (id) values (1) on conflict (id) do nothing;

create table if not exists public.limpeza_12m_registro (
  id         bigint generated always as identity primary key,
  quando     timestamptz not null default now(),
  viagens    int not null,
  reservas   int not null,
  mensagens  int not null,
  pedidos    int not null,
  falhas     int not null,
  erro       text   -- só o código do último erro, nunca a mensagem
);
alter table public.limpeza_12m_registro enable row level security;
revoke all on public.limpeza_12m_registro from public, anon, authenticated, service_role;

-- Instalar ou reinstalar deixa sempre desligado
update public.limpeza_12m_estado set ligada = false where id = 1;
select cron.unschedule(jobid) from cron.job where jobname = 'limpar-12-meses';

-- ---------------------------------------------------------------------
-- 2. O que venceu e por que guardar (o mesmo critério da prévia). Só lê.
-- ---------------------------------------------------------------------
create or replace function public.vencidos_12_meses(p_agora timestamp)
returns table (tipo text, id bigint, motivos text[])
language sql stable security definer set search_path = public as $$
with
  parametros (cenario, agora) as (values ('limpeza', p_agora)),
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
select 'viagem', v.id, v.motivos from viagens v
union all
select 'pedido', d.id, d.motivos from pedidos d;
$$;
revoke execute on function public.vencidos_12_meses(timestamp) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Um lote da limpeza. Desligada, não faz nada.
--    p_agora só serve para testes com datas do passado: nunca adianta o prazo.
-- ---------------------------------------------------------------------
create or replace function public.limpar_12_meses(p_agora timestamp default null) returns text
language plpgsql security definer
set search_path = public
-- Se alguém estiver usando o registro, desiste logo e deixa para a próxima vez
set lock_timeout = '500ms'
as $$
declare
  e            limpeza_12m_estado;
  v_sp         timestamp := now() at time zone 'America/Sao_Paulo';
  v_agora      timestamp := least(coalesce(p_agora, v_sp), v_sp);
  v_lote       bigint[];
  v_travadas   bigint[];
  v_id         bigint;
  v_r          int;
  v_m          int;
  v_viagens    int := 0;
  v_reservas   int := 0;
  v_mensagens  int := 0;
  v_pedidos    int := 0;
  v_falhas     int := 0;
  v_erro       text;
begin
  select * into e from limpeza_12m_estado where id = 1;
  if not coalesce(e.ligada, false) then return 'desligada'; end if;
  if not exists (select 1 from pg_trigger where tgname = 'reserva_anotar_fotos'
                 and tgrelid = 'public.reserva'::regclass and tgenabled = 'O') then
    return 'parada: a fila de fotos (script 34) não está ligada';
  end if;
  -- Uma limpeza de cada vez
  if not pg_try_advisory_xact_lock(hashtext('limpar_12_meses')) then return 'já tem outra rodando'; end if;
  -- Denúncia nova espera este lote acabar (menos de um segundo), para não chegar entre conferir e apagar
  begin
    lock table denuncia in share row exclusive mode;
  exception when lock_not_available then
    return 'ocupado: fica para a próxima vez';
  end;

  -- Viagens. A ordem é sorteada para um registro com problema não travar os outros.
  select array_agg(x.id) into v_lote from (
    select c.id from vencidos_12_meses(v_agora) c
    where c.tipo = 'viagem' and c.motivos <@ e.tambem_apagar
    order by random() limit e.tamanho_lote
  ) x;

  -- Trava a viagem e as reservas; o que estiver em uso fica de fora
  select array_agg(x.id) into v_lote from (
    select v.id from viagem v where v.id = any (v_lote) for update skip locked
  ) x;
  select coalesce(array_agg(x.id), '{}') into v_travadas from (
    select r.id from reserva r where r.viagem = any (v_lote) for update skip locked
  ) x;

  -- Com tudo travado, confere de novo
  for v_id in
    select c.id from vencidos_12_meses(v_agora) c
    where c.tipo = 'viagem' and c.id = any (v_lote) and c.motivos <@ e.tambem_apagar
      and not exists (select 1 from reserva r where r.viagem = c.id and r.id <> all (v_travadas))
  loop
    -- Desligaram no meio: para aqui
    exit when not (select ligada from limpeza_12m_estado where id = 1);
    begin
      select count(*) into v_r from reserva where viagem = v_id;
      select count(*) into v_m from mensagem m join reserva r on r.id = m.reserva where r.viagem = v_id;
      delete from viagem where id = v_id;
      v_viagens := v_viagens + 1;
      v_reservas := v_reservas + v_r;
      v_mensagens := v_mensagens + v_m;
    exception when others then
      v_falhas := v_falhas + 1;
      v_erro := sqlstate;
    end;
  end loop;

  -- Pedidos: só os que não têm mais nenhuma reserva ligada
  select array_agg(x.id) into v_lote from (
    select c.id from vencidos_12_meses(v_agora) c
    where c.tipo = 'pedido' and c.motivos <@ e.tambem_apagar
      and not exists (select 1 from reserva r where r.pedido_mural = c.id)
    order by random() limit e.tamanho_lote
  ) x;
  select array_agg(x.id) into v_lote from (
    select d.id from pedido_mural d where d.id = any (v_lote) for update skip locked
  ) x;
  for v_id in
    select c.id from vencidos_12_meses(v_agora) c
    where c.tipo = 'pedido' and c.id = any (v_lote) and c.motivos <@ e.tambem_apagar
      and not exists (select 1 from reserva r where r.pedido_mural = c.id)
  loop
    exit when not (select ligada from limpeza_12m_estado where id = 1);
    begin
      delete from pedido_mural where id = v_id;
      v_pedidos := v_pedidos + 1;
    exception when others then
      v_falhas := v_falhas + 1;
      v_erro := sqlstate;
    end;
  end loop;

  if v_viagens + v_pedidos + v_falhas > 0 then
    insert into limpeza_12m_registro (viagens, reservas, mensagens, pedidos, falhas, erro)
    values (v_viagens, v_reservas, v_mensagens, v_pedidos, v_falhas, v_erro);
  end if;
  delete from limpeza_12m_registro where quando < now() - interval '12 months';
  return format('apagou %s viagens, %s reservas, %s mensagens e %s pedidos; %s falhas',
                v_viagens, v_reservas, v_mensagens, v_pedidos, v_falhas);
end;
$$;
revoke execute on function public.limpar_12_meses(timestamp) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Grava no registro de scripts e confere.
-- Deve mostrar "tudo certo. A limpeza está DESLIGADA".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('35-limpeza-12-meses') on conflict (script) do nothing;

select case when
      (select not ligada from public.limpeza_12m_estado where id = 1)
  and not exists (select 1 from cron.job where jobname = 'limpar-12-meses')
  and not has_table_privilege('authenticated', 'public.limpeza_12m_estado', 'SELECT')
  and not has_table_privilege('authenticated', 'public.limpeza_12m_registro', 'SELECT')
  and not has_function_privilege('authenticated', 'public.limpar_12_meses(timestamp)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.vencidos_12_meses(timestamp)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.limpar_12_meses(timestamp)', 'EXECUTE')
  then 'tudo certo. A limpeza está DESLIGADA' else 'faltou algo' end as resultado;
