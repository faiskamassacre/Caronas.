-- =====================================================================
-- Caronas Itamaraty: avisos com o app fechado (notificação no celular)
-- Grátis: usa o "Web Push" do próprio navegador e uma Edge Function do
-- Supabase (funcoes/enviar-push/index.ts), que cabe no plano gratuito.
--
-- Como funciona:
--   1. A pessoa toca em "Ligar avisos no celular" (tela inicial ou perfil).
--      O navegador cria um "endereço de entrega" e o app guarda aqui
--      (tabela push_inscricao).
--   2. Sempre que o banco cria um aviso (etapa 11), ele chama a função
--      enviar-push, que manda a notificação para os aparelhos da pessoa.
--
-- ANTES de rodar este arquivo, crie a função enviar-push no Supabase
-- (passo a passo no README). Cole no SQL Editor e toque em "Run".
-- Pode rodar de novo.
-- =====================================================================

-- Extensão do Supabase que deixa o banco chamar a função pela internet
create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------
-- Chaves de envio (criadas sozinhas pela função na primeira vez).
-- Ninguém do app lê esta tabela: só a função, com a chave secreta.
-- ---------------------------------------------------------------------
create table if not exists public.push_chave (
  id       int primary key default 1 check (id = 1),
  publica  text not null,
  privada  jsonb not null,
  publica_jwk jsonb not null,
  criada_em timestamptz not null default now()
);
alter table public.push_chave enable row level security;
revoke all on public.push_chave from anon, authenticated;

-- ---------------------------------------------------------------------
-- Aparelhos que aceitaram receber avisos
-- ---------------------------------------------------------------------
create table if not exists public.push_inscricao (
  id        bigint generated always as identity primary key,
  pessoa    uuid not null references public.perfil(id) on delete cascade,
  endpoint  text not null unique,
  p256dh    text not null,
  auth      text not null,
  criada_em timestamptz not null default now()
);
create index if not exists push_inscricao_pessoa on public.push_inscricao (pessoa);
alter table public.push_inscricao enable row level security;
revoke all on public.push_inscricao from anon, authenticated;
grant select, delete on public.push_inscricao to authenticated;

drop policy if exists "push: dono vê" on public.push_inscricao;
drop policy if exists "push: dono apaga" on public.push_inscricao;
create policy "push: dono vê" on public.push_inscricao for select to authenticated
  using (pessoa = auth.uid());
create policy "push: dono apaga" on public.push_inscricao for delete to authenticated
  using (pessoa = auth.uid());

-- Guarda o aparelho para a pessoa logada.
-- Se o mesmo aparelho já era de outra conta (tablet emprestado), passa para esta.
create or replace function public.guardar_aparelho_push(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from perfil where id = auth.uid()) then
    raise exception 'Faça o cadastro antes de ligar os avisos.';
  end if;
  if coalesce(p_endpoint, '') !~ '^https://' or length(p_endpoint) > 1000
     or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = ''
     or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'Este aparelho não conseguiu ligar os avisos.';
  end if;
  -- Cada pessoa: no máximo 5 aparelhos (apaga o mais antigo)
  delete from push_inscricao where id in (
    select id from push_inscricao where pessoa = auth.uid() and endpoint <> p_endpoint
    order by criada_em desc offset 4);
  insert into push_inscricao (pessoa, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set pessoa = excluded.pessoa, p256dh = excluded.p256dh, auth = excluded.auth, criada_em = now();
end;
$$;
revoke execute on function public.guardar_aparelho_push(text, text, text) from public, anon;
grant execute on function public.guardar_aparelho_push(text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Cada aviso novo chama a função enviar-push (uma vez só por aviso)
-- ---------------------------------------------------------------------
alter table public.aviso add column if not exists push_enviado boolean not null default false;

create or replace function public.chamar_envio_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Só chama se a pessoa tem algum aparelho ligado
  if exists (select 1 from push_inscricao where pessoa = new.para_quem) then
    perform net.http_post(
      url := 'https://eqdmpjuhtmdozqjwnbpq.supabase.co/functions/v1/enviar-push',
      body := jsonb_build_object('aviso', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
  return new;
exception when others then
  -- Se a notificação falhar, o aviso dentro do app continua valendo
  raise warning 'push não enviado: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.chamar_envio_push() from public, anon, authenticated;

-- A função enviar-push entra com a chave secreta (papel service_role)
grant usage on schema public to service_role;
grant select, insert, update on public.push_chave to service_role;
grant select, delete on public.push_inscricao to service_role;
grant select, update on public.aviso to service_role;

-- Conferência: deve mostrar "tudo certo"
select case when exists (select 1 from pg_trigger where tgname = 'aviso_push')
  then 'tudo certo' else 'faltou algo' end as resultado;

drop trigger if exists aviso_push on public.aviso;
create trigger aviso_push after insert on public.aviso
  for each row execute function public.chamar_envio_push();
