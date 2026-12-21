-- =====================================================================
-- Lite Caronas: o que as telas novas precisam no banco
-- 1. "Sobre você" (bio), apoio na viagem e som no carro, no perfil
-- 2. Foto na conversa (chat): pasta privada "conversas", só quem está
--    na reserva vê
-- 3. Escolhas de "Avisos no celular": quais avisos tocam no celular e
--    o horário de silêncio. O aviso continua aparecendo dentro do app.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Bio no perfil (aparece no perfil para os outros)
-- ---------------------------------------------------------------------
alter table public.perfil add column if not exists bio text check (char_length(bio) <= 160);
-- Preferências que aparecem no perfil (Acessibilidade > Apoio na viagem e Multimídia > Clima sonoro)
alter table public.perfil add column if not exists apoio text[] not null default '{}'
  check (apoio <@ array['chatTexto', 'ajudaEmbarque', 'cadeiraDobravel']);
alter table public.perfil add column if not exists som_no_carro text
  check (som_no_carro in ('musica', 'som_baixo', 'silencio'));

-- ---------------------------------------------------------------------
-- 2. Foto na conversa
-- ---------------------------------------------------------------------
alter table public.mensagem add column if not exists foto text check (char_length(foto) <= 200);
-- Mensagem pode ser só a foto (sem texto)
alter table public.mensagem drop constraint if exists mensagem_texto_check;
alter table public.mensagem drop constraint if exists mensagem_tem_conteudo;
alter table public.mensagem add constraint mensagem_tem_conteudo
  check (char_length(texto) <= 500 and (char_length(texto) >= 1 or foto is not null));

drop function if exists public.enviar_mensagem(bigint, text);
create or replace function public.enviar_mensagem(p_reserva bigint, p_texto text, p_foto text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  motivo text;
  limpo text := trim(coalesce(p_texto, ''));
  nova bigint;
begin
  motivo := public.motivo_sem_conversa(p_reserva);
  if motivo is not null then raise exception '%', motivo; end if;
  if p_foto is not null and p_foto !~ ('^' || p_reserva || '/[A-Za-z0-9_-]+\.jpg$') then
    raise exception 'Foto inválida.';
  end if;
  if limpo = '' and p_foto is null then raise exception 'Escreva a mensagem.'; end if;
  if char_length(limpo) > 500 then raise exception 'Mensagem muito grande (no máximo 500 letras).'; end if;
  if (select count(*) from mensagem where autor = auth.uid() and criada_em > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitas mensagens seguidas. Espere um pouco.';
  end if;
  insert into mensagem (reserva, autor, texto, foto) values (p_reserva, auth.uid(), limpo, p_foto) returning id into nova;
  return nova;
end;
$$;
revoke execute on function public.enviar_mensagem(bigint, text, text) from public, anon;
grant execute on function public.enviar_mensagem(bigint, text, text) to authenticated;

-- Aviso de mensagem nova: foto sem texto vira "mandou uma foto"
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
    primeiro_nome(new.autor) || case
      when new.texto = '' then ' mandou uma foto 📷'
      else ' mandou mensagem: "' || case when char_length(new.texto) > 60 then left(new.texto, 60) || '…' else new.texto end || '"'
    end, v_link);
  return new;
end;
$$;

-- Pasta privada das fotos da conversa: <reserva>/<nome>.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('conversas', 'conversas', false, 307200, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 307200, allowed_mime_types = array['image/jpeg'];

create or replace function public.participa_da_conversa(p_pasta text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from reserva r
                 where r.id::text = p_pasta and public.participa_da_reserva(r.viagem, r.passageiro));
$$;
revoke execute on function public.participa_da_conversa(text) from public, anon;
grant execute on function public.participa_da_conversa(text) to authenticated;

drop policy if exists "conversas: quem está na reserva envia" on storage.objects;
drop policy if exists "conversas: quem está na reserva vê" on storage.objects;
create policy "conversas: quem está na reserva envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'conversas' and public.motivo_sem_conversa(((storage.foldername(name))[1])::bigint) is null);
create policy "conversas: quem está na reserva vê" on storage.objects for select to authenticated
  using (bucket_id = 'conversas' and public.participa_da_conversa((storage.foldername(name))[1]));

-- ---------------------------------------------------------------------
-- 3. Escolhas de avisos no celular
-- ---------------------------------------------------------------------
create table if not exists public.aviso_preferencia (
  pessoa              uuid primary key references public.perfil(id) on delete cascade,
  novas_caronas       boolean not null default true,   -- alertas de viagem, destino comum
  atualizacoes        boolean not null default true,   -- reservas, cancelamentos, lembrete
  encomendas          boolean not null default true,   -- "Leva pra mim?"
  mensagens           boolean not null default true,   -- conversa
  silencio_ligado     boolean not null default false,
  silencio_inicio     time not null default '22:00',
  silencio_fim        time not null default '07:00',
  mudado_em           timestamptz not null default now()
);
alter table public.aviso_preferencia enable row level security;
drop policy if exists "aviso_preferencia: dono" on public.aviso_preferencia;
create policy "aviso_preferencia: dono" on public.aviso_preferencia for all to authenticated
  using (pessoa = auth.uid()) with check (pessoa = auth.uid());
revoke all on public.aviso_preferencia from anon;
grant select, insert, update, delete on public.aviso_preferencia to authenticated;

-- Esse aviso deve tocar no celular agora?
create or replace function public.aviso_toca_no_celular(p_pessoa uuid, p_tipo text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  p aviso_preferencia;
  agora time := (now() at time zone 'America/Sao_Paulo')::time;
begin
  select * into p from aviso_preferencia where pessoa = p_pessoa;
  if not found then return true; end if;
  if p.silencio_ligado then
    if p.silencio_inicio <= p.silencio_fim then
      if agora >= p.silencio_inicio and agora < p.silencio_fim then return false; end if;
    else
      if agora >= p.silencio_inicio or agora < p.silencio_fim then return false; end if;
    end if;
  end if;
  if p_tipo = 'mensagem' then return p.mensagens; end if;
  if p_tipo like 'coisa%' then return p.encomendas; end if;
  if p_tipo in ('alerta_viagem', 'destino_comum') then return p.novas_caronas; end if;
  if p_tipo like 'reserva%' or p_tipo in ('motorista', 'nao_apareceu', 'lembrete') then return p.atualizacoes; end if;
  return true;
end;
$$;
revoke execute on function public.aviso_toca_no_celular(uuid, text) from public, anon, authenticated;

create or replace function public.chamar_envio_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Só chama se a pessoa tem algum aparelho ligado e quer esse tipo de aviso agora
  if exists (select 1 from push_inscricao where pessoa = new.para_quem)
     and public.aviso_toca_no_celular(new.para_quem, new.tipo) then
    perform net.http_post(
      url := 'https://eqdmpjuhtmdozqjwnbpq.supabase.co/functions/v1/enviar-push',
      body := jsonb_build_object('aviso', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
  return new;
exception when others then
  raise warning 'push não enviado: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.chamar_envio_push() from public, anon, authenticated;

-- Conferência: deve mostrar "tudo certo"
select case when exists (select 1 from information_schema.columns where table_name = 'perfil' and column_name = 'bio')
             and exists (select 1 from information_schema.columns where table_name = 'mensagem' and column_name = 'foto')
             and exists (select 1 from information_schema.tables where table_name = 'aviso_preferencia')
             and exists (select 1 from storage.buckets where id = 'conversas')
  then 'tudo certo' else 'faltou algo' end as resultado;
