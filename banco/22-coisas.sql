-- =====================================================================
-- Lite Caronas: "Leva pra mim?" (mandar uma coisa com quem já vai viajar)
--   - quem quer mandar publica a coisa (foto opcional, tamanho, quem recebe)
--   - o motorista vê no Mural, aba Coisas, e toca em "Eu levo"
--   - o motorista toca em "Entreguei"; depois os dois se avaliam
-- O telefone de quem recebe fica guardado à parte: só quem mandou e o
-- motorista que vai levar conseguem ver.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------
create table if not exists public.encomenda (
  id             bigint generated always as identity primary key,
  remetente      uuid not null references public.perfil(id) on delete cascade,
  origem         bigint not null references public.lugar(id),
  destino        bigint not null references public.lugar(id),
  data           date not null,
  descricao      text not null check (char_length(descricao) between 2 and 80),
  tamanho        text not null check (tamanho in ('pequeno', 'medio', 'grande')),
  foto           text check (char_length(foto) <= 400),
  quem_recebe    text not null check (char_length(quem_recebe) between 2 and 60),
  onde_entregar  text check (char_length(onde_entregar) <= 120),
  valor          numeric(7,2) check (valor >= 0),
  motorista      uuid references public.perfil(id) on delete set null,
  situacao       text not null default 'aberta' check (situacao in ('aberta', 'aceita', 'entregue', 'cancelada')),
  aceita_em      timestamptz,
  entregue_em    timestamptz,
  criada_em      timestamptz not null default now(),
  check (origem <> destino)
);
create index if not exists encomenda_rota on public.encomenda (origem, destino, data);
create index if not exists encomenda_remetente on public.encomenda (remetente);
create index if not exists encomenda_motorista on public.encomenda (motorista);

-- Telefone de quem recebe (separado, nunca aparece no mural)
create table if not exists public.encomenda_contato (
  encomenda  bigint primary key references public.encomenda(id) on delete cascade,
  telefone   text not null check (telefone ~ '^[0-9]{10,13}$')
);

-- Avaliação também pode ser de uma coisa entregue
alter table public.avaliacao add column if not exists encomenda bigint references public.encomenda(id) on delete set null;
create unique index if not exists avaliacao_encomenda_uma_vez on public.avaliacao (encomenda, quem_avaliou) where encomenda is not null;

alter table public.encomenda enable row level security;
alter table public.encomenda_contato enable row level security;

-- Lê: quem mandou, o motorista que vai levar, e todos (no mural) enquanto está aberta
drop policy if exists "encomenda: quem pode ler" on public.encomenda;
create policy "encomenda: quem pode ler" on public.encomenda for select to authenticated
  using (remetente = auth.uid() or motorista = auth.uid()
         or (situacao = 'aberta' and not public.escondido_para_mim(remetente)));
-- Escrever: só pelas funções abaixo. Telefone: só pela função contatos_da_encomenda.

revoke all on public.encomenda, public.encomenda_contato from anon, authenticated;
grant select on public.encomenda to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ---------------------------------------------------------------------
-- 2. Preço sugerido pelo tamanho (pequeno = metade da vaga, médio = uma
--    vaga, grande = uma vaga e meia). O máximo segue a mesma regra das caronas.
-- ---------------------------------------------------------------------
create or replace function public.preco_da_coisa(p_origem bigint, p_destino bigint, p_tamanho text)
returns table (sugerido numeric, teto numeric)
language sql stable set search_path = public as $$
  select s.v,
         case when p.teto is not null then round(s.v * c.teto_multiplicador) end
  from preco_sugerido(p_origem, p_destino) p,
       configuracao c,
       lateral (select greatest(2, round(p.sugerido *
                 case p_tamanho when 'pequeno' then 0.5 when 'grande' then 1.5 else 1 end)) as v) s
  where c.id = 1;
$$;
grant execute on function public.preco_da_coisa(bigint, bigint, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Publicar
-- ---------------------------------------------------------------------
create or replace function public.publicar_coisa(
  p_origem bigint, p_destino bigint, p_data date, p_descricao text, p_tamanho text,
  p_foto text, p_quem_recebe text, p_telefone text, p_onde text, p_valor numeric)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_teto numeric;
  v_id bigint;
begin
  if not conta_ativa() then raise exception 'Faça o cadastro antes de mandar uma coisa.'; end if;
  if p_origem is null or p_destino is null then raise exception 'Escolha de onde sai e para onde vai.'; end if;
  if p_origem = p_destino then raise exception 'A saída e o destino precisam ser diferentes.'; end if;
  if p_data is null or p_data < (now() at time zone 'America/Bahia')::date then raise exception 'Esse dia já passou.'; end if;
  if char_length(trim(coalesce(p_descricao, ''))) < 2 then raise exception 'Escreva o que é a coisa.'; end if;
  if char_length(trim(coalesce(p_quem_recebe, ''))) < 2 then raise exception 'Escreva o nome de quem vai receber.'; end if;
  if coalesce(p_telefone, '') !~ '^[0-9]{10,13}$' then raise exception 'Escreva o telefone de quem vai receber, com DDD.'; end if;
  if p_valor < 0 then raise exception 'O valor não pode ser negativo.'; end if;
  if p_foto is not null and p_foto !~ '^https://' then raise exception 'Foto inválida.'; end if;
  select teto into v_teto from preco_da_coisa(p_origem, p_destino, p_tamanho);
  if v_teto is not null and p_valor > v_teto then raise exception 'O valor passou do máximo de R$ %.', reais(v_teto); end if;
  if (select count(*) from encomenda where remetente = auth.uid() and situacao = 'aberta') >= 10 then
    raise exception 'Você já tem 10 coisas esperando no mural. Cancele alguma antes.';
  end if;

  insert into encomenda (remetente, origem, destino, data, descricao, tamanho, foto, quem_recebe, onde_entregar, valor)
  values (auth.uid(), p_origem, p_destino, p_data, trim(p_descricao), p_tamanho, p_foto,
          trim(p_quem_recebe), nullif(trim(coalesce(p_onde, '')), ''), p_valor)
  returning id into v_id;
  insert into encomenda_contato (encomenda, telefone) values (v_id, p_telefone);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. "Eu levo", "Entreguei", desistir e cancelar
-- ---------------------------------------------------------------------
create or replace function public.texto_da_coisa(e encomenda) returns text
language sql stable security definer set search_path = public as $$
  select '"' || e.descricao || '" (' || (select nome from lugar where id = e.origem) || ' → '
      || (select nome from lugar where id = e.destino) || ', ' || to_char(e.data, 'DD/MM') || ')';
$$;

create or replace function public.levar_coisa(p_encomenda bigint) returns text
language plpgsql security definer set search_path = public as $$
declare
  e encomenda;
begin
  if not conta_ativa() then raise exception 'Faça o cadastro antes.'; end if;
  select * into e from encomenda where id = p_encomenda for update;
  if e.id is null or escondido_para_mim(e.remetente) then raise exception 'Esse pedido não existe mais.'; end if;
  if e.remetente = auth.uid() then raise exception 'Esse pedido é seu.'; end if;
  if e.situacao <> 'aberta' then raise exception 'Alguém já vai levar essa coisa.'; end if;
  if e.data < (now() at time zone 'America/Bahia')::date then raise exception 'O dia desse pedido já passou.'; end if;
  update encomenda set situacao = 'aceita', motorista = auth.uid(), aceita_em = now() where id = e.id;
  perform criar_aviso(e.remetente, 'coisa', primeiro_nome(auth.uid()) || ' vai levar ' || texto_da_coisa(e) || '.', 'minhas-viagens.html');
  return 'aceita';
end;
$$;

create or replace function public.entreguei_coisa(p_encomenda bigint) returns text
language plpgsql security definer set search_path = public as $$
declare
  e encomenda;
begin
  select * into e from encomenda where id = p_encomenda for update;
  if e.id is null or e.motorista is distinct from auth.uid() then raise exception 'Você não está levando essa coisa.'; end if;
  if e.situacao <> 'aceita' then raise exception 'Essa coisa não está mais com você.'; end if;
  update encomenda set situacao = 'entregue', entregue_em = now() where id = e.id;
  perform criar_aviso(e.remetente, 'coisa_entregue', primeiro_nome(auth.uid()) || ' entregou ' || texto_da_coisa(e) || '. Toque para avaliar.', 'minhas-viagens.html');
  return 'entregue';
end;
$$;

-- Quem mandou cancela (aberta ou aceita). O motorista desiste (volta para o mural).
create or replace function public.cancelar_coisa(p_encomenda bigint) returns text
language plpgsql security definer set search_path = public as $$
declare
  e encomenda;
begin
  select * into e from encomenda where id = p_encomenda for update;
  if e.id is null then raise exception 'Esse pedido não existe mais.'; end if;
  if e.remetente = auth.uid() then
    if e.situacao not in ('aberta', 'aceita') then raise exception 'Não dá para cancelar agora.'; end if;
    update encomenda set situacao = 'cancelada' where id = e.id;
    perform criar_aviso(e.motorista, 'coisa_cancelada', primeiro_nome(auth.uid()) || ' cancelou ' || texto_da_coisa(e) || '. Não precisa mais levar.', 'minhas-viagens.html');
    return 'cancelada';
  elsif e.motorista = auth.uid() then
    if e.situacao <> 'aceita' then raise exception 'Não dá para desistir agora.'; end if;
    update encomenda set situacao = 'aberta', motorista = null, aceita_em = null where id = e.id;
    perform criar_aviso(e.remetente, 'coisa_cancelada', primeiro_nome(auth.uid()) || ' não vai mais levar ' || texto_da_coisa(e) || '. Seu pedido voltou para o mural.', 'minhas-viagens.html');
    return 'desistiu';
  end if;
  raise exception 'Esse pedido não é seu.';
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Telefones: só para quem mandou e para o motorista (depois do "Eu levo")
-- ---------------------------------------------------------------------
create or replace function public.contatos_da_coisa(p_encomenda bigint)
returns table (remetente text, motorista text, quem_recebe text)
language sql stable security definer set search_path = public as $$
  select (select telefone_whatsapp from contato where perfil = e.remetente),
         (select telefone_whatsapp from contato where perfil = e.motorista),
         (select telefone from encomenda_contato where encomenda = e.id)
  from encomenda e
  where e.id = p_encomenda
    and e.situacao in ('aberta', 'aceita', 'entregue')
    and (e.remetente = auth.uid() or (e.motorista = auth.uid() and e.situacao in ('aceita', 'entregue')));
$$;

-- ---------------------------------------------------------------------
-- 6. Avaliar depois de entregue (uma vez cada, até 8 dias depois)
-- ---------------------------------------------------------------------
create or replace function public.avaliar_coisa(p_encomenda bigint, p_estrelas int) returns void
language plpgsql security definer set search_path = public as $$
declare
  e encomenda;
  v_outra uuid;
begin
  if not conta_ativa() then raise exception 'Faça o cadastro antes.'; end if;
  if p_estrelas is null or p_estrelas < 1 or p_estrelas > 5 then raise exception 'Escolha de 1 a 5 estrelas.'; end if;
  select * into e from encomenda where id = p_encomenda;
  if e.id is null or e.situacao <> 'entregue' then raise exception 'Só dá para avaliar depois da entrega.'; end if;
  if e.remetente = auth.uid() then v_outra := e.motorista;
  elsif e.motorista = auth.uid() then v_outra := e.remetente;
  else raise exception 'Esse pedido não é seu.'; end if;
  if v_outra is null then raise exception 'Essa pessoa não está mais no app.'; end if;
  if now() > e.entregue_em + interval '8 days' then raise exception 'O prazo para avaliar já passou.'; end if;
  if exists (select 1 from avaliacao where encomenda = e.id and quem_avaliou = auth.uid()) then
    raise exception 'Você já avaliou.';
  end if;
  insert into avaliacao (encomenda, quem_avaliou, quem_foi_avaliado, estrelas)
  values (e.id, auth.uid(), v_outra, p_estrelas);
end;
$$;

-- Ninguém de fora chama as funções; quem está logado chama
revoke execute on function public.publicar_coisa(bigint, bigint, date, text, text, text, text, text, text, numeric),
  public.levar_coisa(bigint), public.entreguei_coisa(bigint), public.cancelar_coisa(bigint),
  public.contatos_da_coisa(bigint), public.avaliar_coisa(bigint, int), public.texto_da_coisa(encomenda) from public, anon;
grant execute on function public.publicar_coisa(bigint, bigint, date, text, text, text, text, text, text, numeric),
  public.levar_coisa(bigint), public.entreguei_coisa(bigint), public.cancelar_coisa(bigint),
  public.contatos_da_coisa(bigint), public.avaliar_coisa(bigint, int) to authenticated;

-- ---------------------------------------------------------------------
-- 7. Fotos das coisas: pasta pública "coisas", cada um na sua subpasta
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('coisas', 'coisas', true, 307200, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 307200, allowed_mime_types = array['image/jpeg'];

drop policy if exists "coisas: dono envia" on storage.objects;
drop policy if exists "coisas: dono apaga" on storage.objects;
drop policy if exists "coisas: dono lê" on storage.objects;
create policy "coisas: dono envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'coisas' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "coisas: dono apaga" on storage.objects for delete to authenticated
  using (bucket_id = 'coisas' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "coisas: dono lê" on storage.objects for select to authenticated
  using (bucket_id = 'coisas' and (storage.foldername(name))[1] = auth.uid()::text);

-- Conferência: deve mostrar "tudo certo"
select case when exists (select 1 from pg_tables where tablename = 'encomenda')
             and exists (select 1 from storage.buckets where id = 'coisas')
       then 'tudo certo' else 'algo faltou' end as resultado;
