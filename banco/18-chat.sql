-- =====================================================================
-- Caronas Itamaraty: conversa dentro do app (chat)
-- - Só abre depois que a reserva é aceita, entre o motorista e o
--   passageiro daquela reserva.
-- - Dá para mandar mensagens até 2 dias depois da viagem. Depois disso
--   a conversa fica só para ler.
-- - Mensagem nova gera um aviso (e o aviso no celular, se estiver ligado).
-- - Uma mensagem pode ser denunciada: o moderador vê só aquela mensagem.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

create table if not exists public.mensagem (
  id         bigint generated always as identity primary key,
  reserva    bigint not null references public.reserva(id) on delete cascade,
  autor      uuid not null references public.perfil(id) on delete cascade,
  texto      text not null check (char_length(texto) between 1 and 500),
  criada_em  timestamptz not null default now()
);
create index if not exists mensagem_reserva on public.mensagem (reserva, criada_em);

-- Denúncia pode apontar uma mensagem
alter table public.denuncia add column if not exists
  mensagem bigint references public.mensagem(id) on delete set null;

alter table public.mensagem enable row level security;

-- Quem participa da reserva lê a conversa; o moderador lê só mensagens denunciadas
drop policy if exists "mensagem: participantes leem" on public.mensagem;
create policy "mensagem: participantes leem" on public.mensagem for select to authenticated
  using (exists (select 1 from reserva r where r.id = mensagem.reserva
                 and public.participa_da_reserva(r.viagem, r.passageiro)));
drop policy if exists "mensagem: moderador lê denunciadas" on public.mensagem;
create policy "mensagem: moderador lê denunciadas" on public.mensagem for select to authenticated
  using (public.eh_moderador() and exists (select 1 from denuncia d where d.mensagem = mensagem.id));

-- Ninguém grava direto: só pela função enviar_mensagem
revoke all on public.mensagem from anon, authenticated;
grant select on public.mensagem to authenticated;

-- Pode mandar mensagem nessa reserva agora? Devolve o motivo quando não pode (ou null)
create or replace function public.motivo_sem_conversa(p_reserva bigint) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  r reserva;
  v viagem;
  outra uuid;
begin
  select * into r from reserva where id = p_reserva;
  if not found then return 'Essa reserva não existe mais.'; end if;
  select * into v from viagem where id = r.viagem;
  if auth.uid() is null or not (auth.uid() = r.passageiro or auth.uid() = v.motorista) then
    return 'Você não faz parte dessa reserva.';
  end if;
  if not public.conta_ativa() then return 'Sua conta está suspensa.'; end if;
  if r.situacao <> 'aceita' then return 'A conversa só funciona com a reserva aceita.'; end if;
  if v.cancelada_em is not null then return 'Essa viagem foi cancelada.'; end if;
  if v.data_hora < now() - interval '2 days' then return 'Essa viagem já passou. A conversa ficou só para ler.'; end if;
  outra := case when auth.uid() = v.motorista then r.passageiro else v.motorista end;
  if exists (select 1 from bloqueio b
             where (b.quem_bloqueou = auth.uid() and b.quem_foi_bloqueado = outra)
                or (b.quem_bloqueou = outra and b.quem_foi_bloqueado = auth.uid())) then
    return 'Não dá para conversar com essa pessoa.';
  end if;
  if exists (select 1 from perfil where id = outra and suspenso) then
    return 'Essa pessoa está suspensa.';
  end if;
  return null;
end;
$$;

create or replace function public.enviar_mensagem(p_reserva bigint, p_texto text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  motivo text;
  limpo text := trim(coalesce(p_texto, ''));
  nova bigint;
begin
  motivo := public.motivo_sem_conversa(p_reserva);
  if motivo is not null then raise exception '%', motivo; end if;
  if limpo = '' then raise exception 'Escreva a mensagem.'; end if;
  if char_length(limpo) > 500 then raise exception 'Mensagem muito grande (no máximo 500 letras).'; end if;
  if (select count(*) from mensagem where autor = auth.uid() and criada_em > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitas mensagens seguidas. Espere um pouco.';
  end if;
  insert into mensagem (reserva, autor, texto) values (p_reserva, auth.uid(), limpo) returning id into nova;
  return nova;
end;
$$;

-- Aviso de mensagem nova para a outra pessoa
-- (se ela já tem um aviso dessa conversa sem ler, não cria outro)
create or replace function public.avisar_mensagem() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r reserva;
  outra uuid;
  v_link text := 'conversa.html?reserva=' || new.reserva;
begin
  select * into r from reserva where id = new.reserva;
  outra := case when new.autor = r.passageiro then (select motorista from viagem where id = r.viagem) else r.passageiro end;
  if exists (select 1 from aviso a where a.para_quem = outra and a.link = v_link and not a.lido) then
    return new;
  end if;
  perform criar_aviso(outra, 'mensagem',
    primeiro_nome(new.autor) || ' mandou mensagem: "' ||
    case when char_length(new.texto) > 60 then left(new.texto, 60) || '…' else new.texto end || '"', v_link);
  return new;
end;
$$;

drop trigger if exists mensagem_avisar on public.mensagem;
create trigger mensagem_avisar
  after insert on public.mensagem
  for each row execute function public.avisar_mensagem();

-- Denunciar uma mensagem (só quem recebeu)
create or replace function public.denunciar_mensagem(p_mensagem bigint, p_motivo text) returns text
language plpgsql security definer set search_path = public as $$
declare
  m mensagem;
  r reserva;
begin
  if auth.uid() is null or not public.conta_ativa() then raise exception 'Entre no app para denunciar.'; end if;
  select * into m from mensagem where id = p_mensagem;
  if not found then raise exception 'Essa mensagem não existe mais.'; end if;
  select * into r from reserva where id = m.reserva;
  if not public.participa_da_reserva(r.viagem, r.passageiro) then raise exception 'Você não faz parte dessa conversa.'; end if;
  if m.autor = auth.uid() then raise exception 'Você não pode denunciar a sua própria mensagem.'; end if;
  if p_motivo not in ('comportamento', 'golpe', 'perfil_falso', 'outro') then raise exception 'Escolha um motivo.'; end if;
  if exists (select 1 from denuncia where quem_denunciou = auth.uid() and mensagem = p_mensagem) then
    raise exception 'Você já denunciou essa mensagem. O moderador vai analisar.';
  end if;
  insert into denuncia (quem_denunciou, quem_foi_denunciado, viagem, motivo, mensagem)
  values (auth.uid(), m.autor, r.viagem, p_motivo, p_mensagem);
  return 'enviada';
end;
$$;

revoke execute on function public.motivo_sem_conversa(bigint), public.enviar_mensagem(bigint, text),
  public.denunciar_mensagem(bigint, text) from public, anon;
grant execute on function public.motivo_sem_conversa(bigint), public.enviar_mensagem(bigint, text),
  public.denunciar_mensagem(bigint, text) to authenticated;

-- Mensagens chegam na hora (Realtime)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'mensagem') then
    alter publication supabase_realtime add table public.mensagem;
  end if;
end;
$$;

-- Conferência: deve mostrar "mensagens 0" na primeira vez
select 'mensagens' as tabela, count(*) from public.mensagem;
