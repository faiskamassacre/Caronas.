-- =====================================================================
-- Caronas Itamaraty: alerta de viagem ("Me avise quando tiver viagem")
-- A pessoa guarda uma rota (e, se quiser, um dia). Quando um motorista
-- publica uma viagem que serve, o app manda um aviso (e o aviso no
-- celular, se estiver ligado). Ninguém vê o alerta dos outros.
-- Bairros e lugares contam pela cidade: um alerta "São Raimundo → Itabuna"
-- serve para uma viagem "Governador Valadares → Itabuna".
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

create table if not exists public.alerta_viagem (
  id         bigint generated always as identity primary key,
  quem       uuid not null default auth.uid() references public.perfil(id) on delete cascade,
  origem     bigint references public.lugar(id) on delete cascade,          -- vazio = qualquer lugar
  destino    bigint not null references public.lugar(id) on delete cascade,
  data       date,                                                           -- vazio = qualquer dia
  criado_em  timestamptz not null default now()
);
create index if not exists alerta_viagem_destino on public.alerta_viagem (destino);
create index if not exists alerta_viagem_quem on public.alerta_viagem (quem);

alter table public.alerta_viagem enable row level security;

drop policy if exists "alerta: dono lê" on public.alerta_viagem;
create policy "alerta: dono lê" on public.alerta_viagem for select to authenticated
  using (quem = auth.uid());
drop policy if exists "alerta: dono cria" on public.alerta_viagem;
create policy "alerta: dono cria" on public.alerta_viagem for insert to authenticated
  with check (quem = auth.uid() and public.conta_ativa());
drop policy if exists "alerta: dono apaga" on public.alerta_viagem;
create policy "alerta: dono apaga" on public.alerta_viagem for delete to authenticated
  using (quem = auth.uid());

revoke all on public.alerta_viagem from anon;
grant select, insert, delete on public.alerta_viagem to authenticated;

-- Cidade de um lugar (o próprio lugar, se for cidade)
create or replace function public.cidade_do_lugar(p bigint) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(cidade_de_referencia, id) from lugar where id = p;
$$;

-- Confere o alerta antes de guardar: dia não passou, rota não é igual,
-- no máximo 10 alertas por pessoa; apaga os alertas de dias que já passaram
create or replace function public.conferir_alerta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from alerta_viagem
   where quem = new.quem and data < (now() at time zone 'America/Bahia')::date;
  if new.data is not null and new.data < (now() at time zone 'America/Bahia')::date then
    raise exception 'Esse dia já passou.';
  end if;
  if new.origem is not null and cidade_do_lugar(new.origem) = cidade_do_lugar(new.destino) then
    raise exception 'Saída e chegada ficam na mesma cidade.';
  end if;
  if exists (select 1 from alerta_viagem
             where quem = new.quem and destino = new.destino
               and origem is not distinct from new.origem and data is not distinct from new.data) then
    raise exception 'Você já tem esse alerta.';
  end if;
  if (select count(*) from alerta_viagem where quem = new.quem) >= 10 then
    raise exception 'Você já tem 10 alertas. Apague um para criar outro.';
  end if;
  return new;
end;
$$;

drop trigger if exists alerta_conferir on public.alerta_viagem;
create trigger alerta_conferir
  before insert on public.alerta_viagem
  for each row execute function public.conferir_alerta();

-- Viagem nova: avisa quem tem alerta que ela atende.
-- Roda depois do aviso de pedidos (viagem_avisar), e não avisa de novo
-- quem já recebeu aviso dessa viagem.
create or replace function public.avisar_alerta_viagem() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
  dia date := (new.data_hora at time zone 'America/Bahia')::date;
begin
  for a in
    select al.quem from alerta_viagem al
    join perfil pe on pe.id = al.quem and not pe.suspenso
    where cidade_do_lugar(al.destino) = cidade_do_lugar(new.destino)
      and (al.origem is null or cidade_do_lugar(al.origem) = cidade_do_lugar(new.origem))
      and (al.data is null or al.data = dia)
      and al.quem <> new.motorista
      and not exists (select 1 from bloqueio b
                      where (b.quem_bloqueou = al.quem and b.quem_foi_bloqueado = new.motorista)
                         or (b.quem_bloqueou = new.motorista and b.quem_foi_bloqueado = al.quem))
      and not exists (select 1 from aviso av
                      where av.para_quem = al.quem and av.link = 'viagem.html?id=' || new.id)
    group by al.quem
  loop
    perform criar_aviso(a.quem, 'alerta_viagem',
      'Saiu uma viagem que você queria: ' || texto_da_viagem(new) || '. Toque para ver.',
      'viagem.html?id=' || new.id);
  end loop;
  return new;
end;
$$;

drop trigger if exists viagem_avisar_alerta on public.viagem;
create trigger viagem_avisar_alerta
  after insert on public.viagem
  for each row execute function public.avisar_alerta_viagem();

-- Conferência: deve mostrar "alertas 0" na primeira vez
select 'alertas' as tabela, count(*) from public.alerta_viagem;
