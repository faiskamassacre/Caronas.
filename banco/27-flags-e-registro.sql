-- =====================================================================
-- Lite Caronas: FLAGS, "LEVA PRA MIM?" DESLIGADO E "NÃO APARECEU"
-- (Fase 0.5, pacote 3 — decisões D-13 mínima, D-10 e D-04 mitigação)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Pode rodar de novo sem problema. Nenhum dado é apagado.
--
-- O que muda:
--   1. Registro do moderador: toda mudança de flag e todo "Não apareceu"
--      desfeito fica gravado (quem, quando, o quê, motivo). Ninguém apaga.
--   2. Flags: o moderador liga e desliga funções do app pelo painel.
--   3. "Leva pra mim?" começa DESLIGADO: ninguém publica nem pega coisa
--      nova; quem já combinou uma entrega continua até o fim; o histórico fica.
--   4. "Nunca cancela / Cancela com frequência" deixa de aparecer para
--      os outros; o moderador pode desfazer um "Não apareceu" com motivo.
--
-- Para desfazer: veja o bloco "COMO VOLTAR ATRÁS" no fim do arquivo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Registro do moderador (só acrescenta; não muda nem apaga)
-- ---------------------------------------------------------------------
create table if not exists public.registro_moderacao (
  id         bigint generated always as identity primary key,
  quando     timestamptz not null default now(),
  quem       uuid,   -- id do moderador (sem ligação: o registro fica mesmo se a conta sumir)
  acao       text not null,
  alvo       text not null,
  antes      text,
  depois     text,
  motivo     text not null check (char_length(trim(motivo)) >= 3)
);
create index if not exists registro_moderacao_quando on public.registro_moderacao (quando desc);
alter table public.registro_moderacao enable row level security;
revoke all on public.registro_moderacao from anon, authenticated;
grant select on public.registro_moderacao to authenticated;
drop policy if exists "registro: moderador lê" on public.registro_moderacao;
create policy "registro: moderador lê" on public.registro_moderacao for select to authenticated
  using (public.eh_moderador());

-- Nem as funções do banco conseguem mudar ou apagar uma linha do registro
create or replace function public.registro_nao_muda() returns trigger
language plpgsql as $$
begin
  raise exception 'O registro do moderador não pode ser mudado nem apagado.';
end;
$$;
drop trigger if exists registro_moderacao_nao_muda on public.registro_moderacao;
create trigger registro_moderacao_nao_muda before update or delete on public.registro_moderacao
  for each row execute function public.registro_nao_muda();

-- ---------------------------------------------------------------------
-- 2. Flags (funções do app que o moderador liga e desliga)
-- ---------------------------------------------------------------------
create table if not exists public.funcionalidade (
  nome        text primary key,
  ligada      boolean not null,
  descricao   text not null,
  mudada_em   timestamptz not null default now()
);
alter table public.funcionalidade enable row level security;
revoke all on public.funcionalidade from anon, authenticated;
grant select on public.funcionalidade to anon, authenticated;
drop policy if exists "funcionalidade: todos leem" on public.funcionalidade;
create policy "funcionalidade: todos leem" on public.funcionalidade for select to anon, authenticated
  using (true);

-- "Leva pra mim?" começa desligado (se já existir, não muda o que está)
insert into public.funcionalidade (nome, ligada, descricao)
values ('leva_pra_mim', false, 'Leva pra mim? (mandar coisas com quem vai viajar)')
on conflict (nome) do nothing;

create or replace function public.funcionalidade_ligada(p_nome text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select ligada from funcionalidade where nome = p_nome), false);
$$;
grant execute on function public.funcionalidade_ligada(text) to anon, authenticated;

-- Só o moderador muda, sempre com motivo, e fica no registro na mesma hora
create or replace function public.mudar_funcionalidade(p_nome text, p_ligada boolean, p_motivo text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  f funcionalidade;
begin
  if not eh_moderador() then raise exception 'Só o moderador pode fazer isso.'; end if;
  if p_ligada is null then raise exception 'Escolha ligar ou desligar.'; end if;
  if char_length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  select * into f from funcionalidade where nome = p_nome for update;
  if f.nome is null then raise exception 'Essa função não existe.'; end if;
  if f.ligada = p_ligada then return case when p_ligada then 'ligada' else 'desligada' end; end if;
  update funcionalidade set ligada = p_ligada, mudada_em = now() where nome = p_nome;
  insert into registro_moderacao (quem, acao, alvo, antes, depois, motivo)
  values (auth.uid(), 'mudar_funcionalidade', p_nome,
          case when f.ligada then 'ligada' else 'desligada' end,
          case when p_ligada then 'ligada' else 'desligada' end,
          trim(p_motivo));
  return case when p_ligada then 'ligada' else 'desligada' end;
end;
$$;
revoke execute on function public.mudar_funcionalidade(text, boolean, text) from public, anon;
grant execute on function public.mudar_funcionalidade(text, boolean, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. "Leva pra mim?" desligado (D-10)
-- ---------------------------------------------------------------------
-- Coisas "aberta" somem do mural para os outros (quem mandou ainda vê e cancela)
drop policy if exists "encomenda: quem pode ler" on public.encomenda;
create policy "encomenda: quem pode ler" on public.encomenda for select to authenticated
  using (remetente = auth.uid() or motorista = auth.uid()
         or (situacao = 'aberta' and public.funcionalidade_ligada('leva_pra_mim')
             and not public.escondido_para_mim(remetente)));

-- O banco recusa coisa nova e recusa pegar coisa aberta enquanto estiver desligado.
-- Entregar, cancelar e avaliar o que já foi combinado continuam funcionando.
create or replace function public.conferir_leva_pra_mim() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'INSERT' or (old.situacao = 'aberta' and new.situacao = 'aceita'))
     and not funcionalidade_ligada('leva_pra_mim') then
    raise exception 'O "Leva pra mim?" está desligado por enquanto.';
  end if;
  return new;
end;
$$;
drop trigger if exists encomenda_leva_pra_mim on public.encomenda;
create trigger encomenda_leva_pra_mim before insert or update on public.encomenda
  for each row execute function public.conferir_leva_pra_mim();

-- ---------------------------------------------------------------------
-- 4. "Não apareceu" (D-04, mitigação até existir contestação)
-- ---------------------------------------------------------------------
-- O nível de cancelamento vira dado interno: só o moderador lê.
revoke select on public.nivel_cancelamento from authenticated;

-- Lista dos "Não apareceu" dos últimos 60 dias (só para o moderador)
create or replace function public.lista_nao_apareceu()
returns table (reserva bigint, data_hora timestamptz, origem bigint, destino bigint,
               motorista uuid, motorista_nome text, passageiro uuid, passageiro_nome text,
               faltou uuid, faltou_nome text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not eh_moderador() then raise exception 'Só o moderador pode ver isso.'; end if;
  return query
    select r.id, v.data_hora, v.origem, v.destino,
           v.motorista, pm.nome, r.passageiro, pp.nome, r.faltou, pf.nome
    from reserva r
    join viagem v on v.id = r.viagem
    left join perfil pm on pm.id = v.motorista
    left join perfil pp on pp.id = r.passageiro
    left join perfil pf on pf.id = r.faltou
    where r.situacao = 'nao_apareceu' and v.data_hora > now() - interval '60 days'
    order by v.data_hora desc;
end;
$$;
revoke execute on function public.lista_nao_apareceu() from public, anon;
grant execute on function public.lista_nao_apareceu() to authenticated;

-- Desfazer: a reserva volta a "confirmada", com motivo e registro
create or replace function public.desfazer_nao_apareceu(p_reserva bigint, p_motivo text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  r reserva;
begin
  if not eh_moderador() then raise exception 'Só o moderador pode fazer isso.'; end if;
  if char_length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  select * into r from reserva where id = p_reserva for update;
  if r.id is null then raise exception 'Essa reserva não existe.'; end if;
  if r.situacao <> 'nao_apareceu' then raise exception 'Essa reserva não está marcada como "Não apareceu".'; end if;
  update reserva set situacao = 'aceita', faltou = null where id = r.id;
  insert into registro_moderacao (quem, acao, alvo, antes, depois, motivo)
  values (auth.uid(), 'desfazer_nao_apareceu', 'reserva ' || r.id,
          'nao_apareceu (faltou: ' || coalesce(r.faltou::text, '?') || ')', 'aceita', trim(p_motivo));
  return 'desfeito';
end;
$$;
revoke execute on function public.desfazer_nao_apareceu(bigint, text) from public, anon;
grant execute on function public.desfazer_nao_apareceu(bigint, text) to authenticated;

-- ---------------------------------------------------------------------
-- Grava no registro de scripts e confere. Deve mostrar "tudo certo".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('27-flags-e-registro') on conflict (script) do nothing;

select case when
      to_regclass('public.registro_moderacao') is not null
  and exists (select 1 from public.funcionalidade where nome = 'leva_pra_mim')
  and exists (select 1 from pg_trigger where tgname = 'encomenda_leva_pra_mim')
  and not has_table_privilege('authenticated', 'public.nivel_cancelamento', 'SELECT')
  and exists (select 1 from pg_proc where proname = 'desfazer_nao_apareceu')
  and exists (select 1 from public.banco_versao where script = '27-flags-e-registro')
  then 'tudo certo' else 'faltou algo' end as resultado;

-- =====================================================================
-- COMO VOLTAR ATRÁS (só se precisar; não rode junto com o resto)
-- =====================================================================
-- Religar o "Leva pra mim?": pelo painel do moderador (fica no registro).
-- Selo de cancelamento de volta: grant select on public.nivel_cancelamento to authenticated;
-- Sem trava no banco: drop trigger if exists encomenda_leva_pra_mim on public.encomenda;
--   drop policy if exists "encomenda: quem pode ler" on public.encomenda;
--   create policy "encomenda: quem pode ler" on public.encomenda for select to authenticated
--     using (remetente = auth.uid() or motorista = auth.uid()
--            or (situacao = 'aberta' and not public.escondido_para_mim(remetente)));
-- As tabelas registro_moderacao e funcionalidade podem ficar; não atrapalham.
