-- =====================================================================
-- Lite Caronas: LIMPEZA DAS FOTOS DE CONTAS EXCLUÍDAS (LC-04.1)
-- Antes, no Supabase, crie a função limpar-fotos (passo a passo no README).
-- Depois cole tudo no SQL Editor e toque em "Run".
-- Não precisa criar, copiar nem colar chave nenhuma.
-- Pode rodar de novo sem problema. Nenhuma foto é apagada por este script.
--
-- O que muda:
--   1. Quando uma conta é excluída de verdade (pelo app ou pelo painel do
--      Supabase), o banco anota quais pastas de fotos ficaram sem dono:
--      a foto do perfil, as fotos de "Leva pra mim?" e as fotos das
--      conversas que sumiram junto com a conta.
--      A anotação faz parte da exclusão: se a exclusão for recusada,
--      nada é anotado e nenhuma foto é apagada.
--   2. A cada 10 minutos, se houver foto anotada, o banco chama a função
--      limpar-fotos. O que falhar é tentado de novo na próxima vez.
--      Não depende do celular da pessoa nem do login dela.
--
-- Não muda nenhuma função, regra ou gatilho do script 33.
-- Para desfazer: rode 34-voltar.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Conferência antes de mudar qualquer coisa
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.banco_versao') is null
     or not exists (select 1 from public.banco_versao where script = '33-protecao-de-contas')
     or not exists (select 1 from pg_trigger where tgname = 'perfil_conferir_exclusao'
                    and tgrelid = 'public.perfil'::regclass and tgenabled = 'O') then
    raise exception 'PAROU SEM MUDAR NADA: falta o script 33-protecao-de-contas, ou ele está numa versão antiga. Mande um print desta mensagem no chat.';
  end if;
  -- Em projetos antigos, o Supabase não deixava excluir quem ainda tinha fotos
  if exists (select 1 from pg_constraint where contype = 'f'
             and conrelid = 'storage.objects'::regclass and confrelid = 'auth.users'::regclass) then
    raise exception 'PAROU SEM MUDAR NADA: neste projeto o Supabase ainda prende a conta às fotos. Mande um print desta mensagem no chat.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Anotações do que limpar e senha da limpeza
--    Ninguém lê nem escreve pelo app.
-- ---------------------------------------------------------------------
create table if not exists public.limpeza_fotos (
  balde  text not null check (balde in ('fotos', 'coisas', 'conversas')),
  dono   text not null check (dono <> ''),   -- número da conta (fotos, coisas) ou da reserva (conversas)
  desde  timestamptz not null default now(),
  primary key (balde, dono)
);
alter table public.limpeza_fotos enable row level security;
revoke all on public.limpeza_fotos from public, anon, authenticated;

-- Número da última chamada à função, para o 34-conferir.sql
create table if not exists public.limpeza_estado (
  id             int primary key default 1 check (id = 1),
  ultimo_pedido  bigint
);
alter table public.limpeza_estado enable row level security;
-- Senha só de limpeza, criada aqui pelo banco. Ela não abre nenhum dado: só
-- serve para pedir à função limpar-fotos que limpe agora. Ninguém precisa ver.
-- Para trocar:  update public.limpeza_estado set senha = default;
alter table public.limpeza_estado add column if not exists senha text not null
  default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
revoke all on public.limpeza_estado from public, anon, authenticated, service_role;
insert into public.limpeza_estado (id) values (1) on conflict (id) do nothing;

-- Sobra da primeira versão deste script
drop table if exists public.limpeza_chave;

-- ---------------------------------------------------------------------
-- 2. Anotar na mesma operação que exclui: ou acontecem as duas, ou nenhuma
-- ---------------------------------------------------------------------
create or replace function public.anotar_fotos_da_conta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into limpeza_fotos (balde, dono)
  values ('fotos', old.id::text), ('coisas', old.id::text)
  on conflict do nothing;
  return null;
end;
$$;
revoke execute on function public.anotar_fotos_da_conta() from public, anon, authenticated;

-- A tabela auth.users é do Supabase: aqui só criamos o gatilho, se ainda não existir
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'conta_anotar_fotos'
                 and tgrelid = 'auth.users'::regclass) then
    create trigger conta_anotar_fotos after delete on auth.users
      for each row execute function public.anotar_fotos_da_conta();
  end if;
end $$;

-- As conversas somem junto com a reserva
create or replace function public.anotar_fotos_da_conversa() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into limpeza_fotos (balde, dono) values ('conversas', old.id::text)
  on conflict do nothing;
  return null;
end;
$$;
revoke execute on function public.anotar_fotos_da_conversa() from public, anon, authenticated;

drop trigger if exists reserva_anotar_fotos on public.reserva;
create trigger reserva_anotar_fotos after delete on public.reserva
  for each row execute function public.anotar_fotos_da_conversa();

-- ---------------------------------------------------------------------
-- 3. Quais fotos apagar agora (no máximo 200 por vez)
--    Só entra o que foi anotado E continua sem dono: se a conta ou a
--    reserva existir, as fotos dela nunca aparecem aqui.
--    A ordem é sorteada para uma foto com problema não travar as outras.
-- ---------------------------------------------------------------------
create or replace function public.fotos_para_limpar() returns table (balde text, caminho text)
language sql volatile security definer set search_path = public as $$
  select o.bucket_id, o.name
  from limpeza_fotos l
  join storage.objects o on o.bucket_id = l.balde
   and case when l.balde = 'fotos' then o.name = l.dono || '.jpg'
            else starts_with(o.name, l.dono || '/') end
  where case when l.balde = 'conversas'
             then not exists (select 1 from reserva r where r.id::text = l.dono)
             else not exists (select 1 from auth.users u where u.id::text = l.dono) end
  order by random()
  limit 200;
$$;
revoke execute on function public.fotos_para_limpar() from public, anon, authenticated;
grant execute on function public.fotos_para_limpar() to service_role;

-- A função limpar-fotos usa isto para saber se foi o banco que chamou.
-- Responde só sim ou não: a senha guardada nunca sai daqui.
create or replace function public.senha_da_limpeza_confere(p_senha text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from limpeza_estado
                 where id = 1 and sha256(convert_to(senha, 'UTF8')) = sha256(convert_to(p_senha, 'UTF8')));
$$;
revoke execute on function public.senha_da_limpeza_confere(text) from public, anon, authenticated;
grant execute on function public.senha_da_limpeza_confere(text) to service_role;

-- ---------------------------------------------------------------------
-- 4. Chamar a função limpar-fotos
--    Com a senha só de limpeza.
--    Sem nada para limpar, não chama. As anotações ficam 7 dias, que é o
--    maior tempo que um login já aberto pode durar: se um aparelho ainda
--    mandar uma foto depois da exclusão, ela também é apagada.
-- ---------------------------------------------------------------------
create or replace function public.pedir_limpeza_das_fotos(p_testar boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_pedido bigint;
begin
  if not p_testar and not exists (select 1 from fotos_para_limpar()) then
    delete from limpeza_fotos where desde < now() - interval '7 days';
    return;
  end if;
  select net.http_post(
    url := 'https://eqdmpjuhtmdozqjwnbpq.supabase.co/functions/v1/limpar-fotos',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-limpeza-senha', e.senha),
    timeout_milliseconds := 60000
  ) into v_pedido from limpeza_estado e where e.id = 1;
  update limpeza_estado set ultimo_pedido = v_pedido where id = 1;
end;
$$;
revoke execute on function public.pedir_limpeza_das_fotos(boolean) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'limpar-fotos';
select cron.schedule('limpar-fotos', '*/10 * * * *', 'select public.pedir_limpeza_das_fotos()');

-- ---------------------------------------------------------------------
-- 5. Diz se a limpeza está funcionando (usada pelo 34-conferir.sql)
--    Olha a última resposta da função. Se não houver, ou se deu problema,
--    pergunta de novo.
-- ---------------------------------------------------------------------
create or replace function public.conferir_limpeza_das_fotos() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_achou    boolean;
  v_resposta int;
  v_total    int;
begin
  select true, r.status_code into v_achou, v_resposta
  from limpeza_estado c join net._http_response r on r.id = c.ultimo_pedido where c.id = 1;
  select count(*) into v_total from fotos_para_limpar();

  if v_resposta = 200 then
    return 'a função limpar-fotos está funcionando. Fotos esperando limpeza: ' || v_total;
  end if;
  perform pedir_limpeza_das_fotos(true);
  if v_achou is null then
    return 'Perguntei agora para a função. Espere 1 minuto e rode de novo.';
  end if;
  return case v_resposta
      when 404 then 'PROBLEMA: a função limpar-fotos não foi criada, ou está com outro nome.'
      when 401 then 'PROBLEMA: a função recusou a senha. Confira se "Verify JWT" está desligado e se o código colado é o mais novo.'
      when 500 then 'PROBLEMA: a função deu erro. Mande um print desta mensagem no chat.'
      else 'PROBLEMA: a função respondeu ' || coalesce(v_resposta::text, 'nada') || '.' end
    || ' Fotos esperando limpeza: ' || v_total || '. Depois de corrigir, rode duas vezes, com 1 minuto de espera.';
end;
$$;
revoke execute on function public.conferir_limpeza_das_fotos() from public, anon, authenticated;

-- A API do Supabase precisa conhecer as funções novas
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- Grava no registro de scripts e confere. Deve mostrar "tudo certo".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('34-limpeza-de-fotos') on conflict (script) do nothing;

select case when
      not has_table_privilege('authenticated', 'public.limpeza_fotos', 'SELECT')
  and not has_table_privilege('authenticated', 'public.limpeza_estado', 'SELECT')
  and not has_function_privilege('authenticated', 'public.fotos_para_limpar()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.pedir_limpeza_das_fotos(boolean)', 'EXECUTE')
  and not has_table_privilege('service_role', 'public.limpeza_estado', 'SELECT')
  and not has_function_privilege('authenticated', 'public.senha_da_limpeza_confere(text)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.fotos_para_limpar()', 'EXECUTE')
  and has_function_privilege('service_role', 'public.senha_da_limpeza_confere(text)', 'EXECUTE')
  and exists (select 1 from pg_trigger where tgname = 'conta_anotar_fotos' and tgenabled = 'O')
  and exists (select 1 from pg_trigger where tgname = 'reserva_anotar_fotos' and tgenabled = 'O')
  and exists (select 1 from cron.job where jobname = 'limpar-fotos')
  then 'tudo certo. Agora rode 34-conferir.sql' else 'faltou algo' end as resultado;
