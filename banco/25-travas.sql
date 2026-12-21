-- =====================================================================
-- Lite Caronas: TRAVAS DE SEGURANÇA (Fase 0.5, pacote 1)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Pode rodar de novo sem problema. Nenhuma tela muda.
--
-- O que este arquivo faz:
--   1. Registro de scripts: tabela banco_versao (R12)
--   2. Viagem não pode mais ser mudada nem apagada direto pela internet,
--      só criada; cancelar continua pelo botão de sempre (R1)
--   3. A mesma pessoa não consegue ter duas reservas ativas na mesma
--      viagem, nem apertando duas vezes ao mesmo tempo (R3)
--   4. 3 denúncias não escondem mais ninguém sozinhas; só você, pelo
--      painel do moderador, suspende (R4 / D-07)
--   5. Não dá para excluir a conta com viagem confirmada marcada (D-12 mínimo)
--
-- Para desfazer: veja o bloco "COMO VOLTAR ATRÁS" no fim do arquivo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Conferência antes de mudar qualquer coisa: se já existem reservas
--    repetidas, para aqui e não muda nada (a trava 3 não seria criada).
-- ---------------------------------------------------------------------
do $$
declare
  repetidas int;
begin
  select count(*) into repetidas from (
    select viagem, passageiro from public.reserva
    where situacao in ('pendente', 'contraproposta', 'aceita')
    group by viagem, passageiro having count(*) > 1
  ) d;
  if repetidas > 0 then
    raise exception 'PAROU SEM MUDAR NADA: existem % reserva(s) repetida(s). Mande um print desta mensagem no chat.', repetidas;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Registro de scripts (R12). Cada script novo grava o próprio nome
--    no fim. Só o moderador consegue ler; ninguém muda pelo app.
-- ---------------------------------------------------------------------
create table if not exists public.banco_versao (
  script     text primary key,
  rodado_em  timestamptz not null default now()
);
alter table public.banco_versao enable row level security;
revoke all on public.banco_versao from anon, authenticated;
grant select on public.banco_versao to authenticated;
drop policy if exists "banco_versao: moderador lê" on public.banco_versao;
create policy "banco_versao: moderador lê" on public.banco_versao for select to authenticated
  using (public.eh_moderador());

-- ---------------------------------------------------------------------
-- 2. Viagem: o motorista cria; mudar e apagar só pelas funções do banco
--    (aceitar, cancelar, moderar), que já protegem vagas e reservas (R1).
--    O app nunca mudou nem apagou viagem direto, então nada quebra.
-- ---------------------------------------------------------------------
drop policy if exists "viagem: motorista muda" on public.viagem;
drop policy if exists "viagem: motorista apaga" on public.viagem;
revoke update, delete on public.viagem from authenticated;

-- ---------------------------------------------------------------------
-- 3. Uma reserva ativa por pessoa em cada viagem (R3).
--    O banco recusa a segunda, mesmo em dois toques ao mesmo tempo.
-- ---------------------------------------------------------------------
create unique index if not exists reserva_ativa_unica on public.reserva (viagem, passageiro)
  where situacao in ('pendente', 'contraproposta', 'aceita');

-- ---------------------------------------------------------------------
-- 4. Denúncias não escondem ninguém sozinhas (R4 / D-07).
--    Continua escondendo: quem está suspenso e quem tem bloqueio.
-- ---------------------------------------------------------------------
create or replace function public.escondido_para_mim(outra uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select outra <> auth.uid() and (
       exists (select 1 from perfil where id = outra and suspenso)
    or exists (select 1 from bloqueio
               where (quem_bloqueou = auth.uid() and quem_foi_bloqueado = outra)
                  or (quem_bloqueou = outra and quem_foi_bloqueado = auth.uid()))
  );
$$;

-- ---------------------------------------------------------------------
-- 5. Excluir conta: não deixa se houver viagem confirmada marcada
--    (como passageiro ou motorista), incluindo a que saiu há menos de
--    12 horas. A pessoa cancela em Minhas viagens e depois exclui.
-- ---------------------------------------------------------------------
create or replace function public.excluir_minha_conta() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Precisa estar logado.';
  end if;
  if exists (
    select 1 from reserva r join viagem v on v.id = r.viagem
    where r.situacao = 'aceita'
      and v.cancelada_em is null
      and v.data_hora > now() - interval '12 hours'
      and (r.passageiro = auth.uid() or v.motorista = auth.uid())
  ) then
    raise exception 'Você tem viagem confirmada marcada. Cancele em Minhas viagens antes de excluir a conta.';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke execute on function public.excluir_minha_conta() from public, anon;
grant execute on function public.excluir_minha_conta() to authenticated;

-- ---------------------------------------------------------------------
-- Grava no registro e confere. Deve mostrar "tudo certo".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('25-travas') on conflict (script) do nothing;

select case when
      to_regclass('public.reserva_ativa_unica') is not null
  and not has_table_privilege('authenticated', 'public.viagem', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.viagem', 'DELETE')
  and position('denuncia' in pg_get_functiondef('public.escondido_para_mim(uuid)'::regprocedure)) = 0
  and position('confirmada' in pg_get_functiondef('public.excluir_minha_conta()'::regprocedure)) > 0
  and exists (select 1 from public.banco_versao where script = '25-travas')
  then 'tudo certo' else 'faltou algo' end as resultado;

-- =====================================================================
-- COMO VOLTAR ATRÁS (só se precisar; não rode junto com o resto)
-- =====================================================================
-- 2. grant update, delete on public.viagem to authenticated;
--    create policy "viagem: motorista muda" on public.viagem for update to authenticated
--      using (motorista = auth.uid()) with check (motorista = auth.uid() and public.conta_ativa());
--    create policy "viagem: motorista apaga" on public.viagem for delete to authenticated
--      using (motorista = auth.uid());
-- 3. drop index if exists public.reserva_ativa_unica;
-- 4. e 5. rode de novo a função antiga: escondido_para_mim está em
--    banco/01-estrutura.sql e excluir_minha_conta em banco/04-cadastro.sql.
-- 1. A tabela banco_versao pode ficar; ela não atrapalha nada.
