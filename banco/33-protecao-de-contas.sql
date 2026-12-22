-- =====================================================================
-- Lite Caronas: PROTEÇÃO DE CONTAS (LC-03)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Antes, rode 33-antes-copia.sql (cópia de segurança).
-- Pode rodar de novo sem problema. Nenhum dado é apagado nem mudado.
--
-- O que muda:
--   1. No app, a conta só é excluída pelo botão "Excluir minha conta", que
--      confere as viagens confirmadas antes. Nenhuma tela muda.
--   2. Essa conferência espera a vez: se alguém aceita uma vaga no mesmo
--      instante, a exclusão enxerga a viagem confirmada.
--   3. A mesma conferência vale para o painel do Supabase
--      (Authentication > Users): com viagem confirmada, ele não exclui.
--      Antes, a pessoa cancela em Minhas viagens, ou você suspende a conta
--      no painel do moderador (as viagens futuras são canceladas com aviso).
--   4. Se uma conta suspensa for excluída, os dados dela são apagados e
--      fica só um código, sem nome, e-mail ou telefone, por até 12 meses.
--      Se a mesma pessoa voltar com o mesmo login, a conta nova já nasce
--      suspensa e aparece em "Contas suspensas" no painel, onde o moderador
--      pode reativar. O código é apagado nessa hora ou no fim do prazo.
--
-- Para desfazer: rode 33-voltar.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Conferência antes de mudar qualquer coisa
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.banco_versao') is null
     or not exists (select 1 from public.banco_versao where script = '25-travas') then
    raise exception 'PAROU SEM MUDAR NADA: o script 25-travas não aparece no registro. Mande um print desta mensagem no chat.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Perfil: cada um cria e muda o seu; apagar só pela exclusão da conta
-- ---------------------------------------------------------------------
drop policy if exists "perfil: apaga o seu" on public.perfil;
revoke delete on public.perfil from anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Códigos das contas suspensas que foram excluídas
--    Ninguém lê nem escreve pelo app: só as funções abaixo.
-- ---------------------------------------------------------------------
create table if not exists public.suspensao_guardada (
  id        bigint generated always as identity primary key,
  codigos   text[] not null check (cardinality(codigos) > 0),
  vale_ate  timestamptz not null
);
alter table public.suspensao_guardada enable row level security;
revoke all on public.suspensao_guardada from public, anon, authenticated;

-- Senha usada para fazer os códigos (criada aqui; não precisa copiar)
create table if not exists public.suspensao_chave (
  id     int primary key default 1 check (id = 1),
  senha  text not null
);
alter table public.suspensao_chave enable row level security;
revoke all on public.suspensao_chave from public, anon, authenticated;
insert into public.suspensao_chave (id, senha)
values (1, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (id) do nothing;

-- Transforma o número do login do Google em código. Sem login do Google, usa o e-mail.
create or replace function public.codigos_do_login(p_pessoa uuid) returns text[]
language sql stable security definer set search_path = public as $$
  with externos as (
    select i.provider || ':' || (i.identity_data ->> 'sub') as login
    from auth.identities i
    where i.user_id = p_pessoa and i.provider not in ('email', 'phone')
      and i.identity_data ->> 'sub' is not null
  ),
  logins as (
    select login from externos
    union
    select 'email:' || lower(u.email) from auth.users u
    where u.id = p_pessoa and coalesce(u.email, '') <> '' and not exists (select 1 from externos)
  )
  select coalesce(array_agg(encode(sha256(convert_to(c.senha || ':' || l.login, 'UTF8')), 'hex')), '{}')
  from logins l cross join suspensao_chave c;
$$;
revoke execute on function public.codigos_do_login(uuid) from public, anon, authenticated;

-- Ao excluir uma conta suspensa (pelo app ou pelo painel do Supabase): guarda o código
create or replace function public.guardar_suspensao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_codigos text[];
begin
  if exists (select 1 from perfil where id = old.id and suspenso) then
    v_codigos := codigos_do_login(old.id);
    if cardinality(v_codigos) > 0 then
      -- Um dia a menos: a limpeza roda uma vez por dia e o prazo prometido é de até 12 meses
      insert into suspensao_guardada (codigos, vale_ate)
      values (v_codigos, now() + interval '12 months' - interval '1 day');
    end if;
  end if;
  return old;
end;
$$;
revoke execute on function public.guardar_suspensao() from public, anon, authenticated;

-- A tabela auth.users é do Supabase: aqui só criamos o gatilho, se ainda não existir
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'conta_guardar_suspensao'
                 and tgrelid = 'auth.users'::regclass) then
    create trigger conta_guardar_suspensao before delete on auth.users
      for each row execute function public.guardar_suspensao();
  end if;
end $$;

-- Ao fazer o cadastro: se o login tem código guardado, a conta nasce suspensa.
-- O nome do gatilho vem depois de "perfil_campos_protegidos" na ordem alfabética,
-- que é a ordem em que rodam: aquele zera o campo "suspenso" e este decide por último.
create or replace function public.devolver_suspensao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from suspensao_guardada
  where codigos && codigos_do_login(new.id) and vale_ate > now();
  if found then
    new.suspenso := true;
  end if;
  return new;
end;
$$;
revoke execute on function public.devolver_suspensao() from public, anon, authenticated;

drop trigger if exists perfil_devolver_suspensao on public.perfil;
create trigger perfil_devolver_suspensao before insert on public.perfil
  for each row execute function public.devolver_suspensao();

-- Uma vez por dia, apaga os códigos vencidos
create or replace function public.limpar_suspensoes_vencidas() returns void
language sql security definer set search_path = public as $$
  delete from suspensao_guardada where vale_ate <= now();
$$;
revoke execute on function public.limpar_suspensoes_vencidas() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'limpar-suspensoes';
select cron.schedule('limpar-suspensoes', '15 6 * * *', 'select public.limpar_suspensoes_vencidas()');

-- ---------------------------------------------------------------------
-- 3. Conta com viagem confirmada não é excluída, por nenhum caminho
-- ---------------------------------------------------------------------
-- Trava as viagens da pessoa e depois o perfil, e só então confere. Quem estiver
-- aceitando ou cancelando uma vaga termina primeiro, e a conferência já vê o
-- resultado. A ordem (viagem antes do perfil) é a mesma das outras funções.
create or replace function public.tem_viagem_confirmada(p_pessoa uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from viagem v
  where v.data_hora > now() - interval '12 hours'
    and (v.motorista = p_pessoa
         or exists (select 1 from reserva r where r.viagem = v.id and r.passageiro = p_pessoa))
  order by v.id for update;
  perform 1 from perfil where id = p_pessoa for update;

  return exists (
    select 1 from reserva r join viagem v on v.id = r.viagem
    where r.situacao = 'aceita'
      and v.cancelada_em is null
      and v.data_hora > now() - interval '12 hours'
      and (r.passageiro = p_pessoa or v.motorista = p_pessoa)
  );
end;
$$;
revoke execute on function public.tem_viagem_confirmada(uuid) from public, anon, authenticated;

-- Pelo app
create or replace function public.excluir_minha_conta() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Precisa estar logado.';
  end if;
  if tem_viagem_confirmada(auth.uid()) then
    raise exception 'Você tem viagem confirmada marcada. Cancele em Minhas viagens antes de excluir a conta.';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke execute on function public.excluir_minha_conta() from public, anon;
grant execute on function public.excluir_minha_conta() to authenticated;

-- Pelo painel do Supabase: apagar o login apaga o perfil junto, e é aqui que para.
-- Quando para, nada é apagado: nem o login, nem o perfil, nem as viagens.
create or replace function public.conferir_exclusao_do_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tem_viagem_confirmada(old.id) then
    raise exception 'Essa pessoa tem viagem confirmada. Ela pode cancelar em Minhas viagens, ou você suspende a conta no painel do moderador. Se a viagem já saiu, espere 12 horas.';
  end if;
  return old;
end;
$$;
revoke execute on function public.conferir_exclusao_do_perfil() from public, anon, authenticated;

drop trigger if exists perfil_conferir_exclusao on public.perfil;
create trigger perfil_conferir_exclusao before delete on public.perfil
  for each row execute function public.conferir_exclusao_do_perfil();

-- ---------------------------------------------------------------------
-- Grava no registro de scripts e confere. Deve mostrar "tudo certo".
-- Também diz se algum script de 25 a 32 não aparece no registro.
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('33-protecao-de-contas') on conflict (script) do nothing;

select case when
      not has_table_privilege('authenticated', 'public.perfil', 'DELETE')
  and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'perfil' and cmd in ('DELETE', 'ALL'))
  and not has_table_privilege('authenticated', 'public.suspensao_guardada', 'SELECT')
  and not has_table_privilege('authenticated', 'public.suspensao_chave', 'SELECT')
  and exists (select 1 from pg_trigger where tgname = 'conta_guardar_suspensao' and tgenabled = 'O')
  and exists (select 1 from pg_trigger where tgname = 'perfil_devolver_suspensao' and tgenabled = 'O')
  and exists (select 1 from pg_trigger where tgname = 'perfil_conferir_exclusao' and tgenabled = 'O')
  and exists (select 1 from pg_proc where proname = 'excluir_minha_conta' and prosrc like '%tem_viagem_confirmada%')
  and exists (select 1 from cron.job where jobname = 'limpar-suspensoes')
  then 'tudo certo' else 'faltou algo' end
  || coalesce('. ATENÇÃO, não aparecem no registro: ' || (
       select string_agg(e.s, ', ' order by e.s)
       from unnest(array['25-travas', '26-preco-livre', '27-flags-e-registro', '28-bloqueio-e-termos',
                         '29-segredo-push', '30-busca-mural', '31-paradas-e-ofertas', '32-trecho-da-reserva']) e(s)
       where not exists (select 1 from public.banco_versao b where b.script = e.s)
     ), '') as resultado;
