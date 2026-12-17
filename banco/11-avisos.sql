-- =====================================================================
-- Caronas Itamaraty: avisos dentro do app (etapa 11)
-- O banco cria os avisos sozinho:
--   - reserva pedida, oferecida, aceita, recusada, contraproposta,
--     cancelada e "não apareceu" (para a outra pessoa)
--   - destino em comum: viagem nova que serve ao seu pedido,
--     e pedido novo na rota de uma viagem sua
-- E liga o "ao vivo" (Realtime) da tabela de avisos.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

-- Textos curtos de apoio
create or replace function public.primeiro_nome(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(split_part((select nome from perfil where id = p), ' ', 1), 'Alguém');
$$;

create or replace function public.texto_da_viagem(v viagem) returns text
language sql stable security definer set search_path = public as $$
  select (select nome from lugar where id = v.origem) || ' → ' || (select nome from lugar where id = v.destino)
      || ', ' || to_char(v.data_hora at time zone 'America/Bahia', 'DD/MM "às" HH24:MI');
$$;

-- Cria um aviso (ninguém recebe aviso de si mesmo)
create or replace function public.criar_aviso(p_para uuid, p_tipo text, p_texto text, p_link text)
returns void
language sql security definer set search_path = public as $$
  insert into aviso (para_quem, tipo, texto, link)
  select p_para, p_tipo, p_texto, p_link
  where p_para is not null and p_para is distinct from auth.uid();
$$;

-- ---------------------------------------------------------------------
-- Avisos das reservas
-- ---------------------------------------------------------------------
create or replace function public.avisar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  viagem_txt text;
  vagas_txt text;
  link text := 'minhas-viagens.html';
begin
  select * into v from viagem where id = new.viagem;
  viagem_txt := texto_da_viagem(v);
  vagas_txt := new.vagas || case when new.vagas = 1 then ' vaga' else ' vagas' end;

  if tg_op = 'INSERT' then
    if new.proposto_por = 'passageiro' then
      perform criar_aviso(v.motorista, 'reserva_pedida',
        primeiro_nome(new.passageiro) || ' pediu ' || vagas_txt || ' na sua viagem ' || viagem_txt || '.', link);
    else
      perform criar_aviso(new.passageiro, 'reserva_oferecida',
        primeiro_nome(v.motorista) || ' ofereceu ' || vagas_txt || ' para você: ' || viagem_txt || '.', link);
    end if;
    return new;
  end if;

  if new.situacao is not distinct from old.situacao
     and new.contrapropostas_feitas is not distinct from old.contrapropostas_feitas then
    return new;
  end if;

  if new.situacao = 'aceita' then
    perform criar_aviso(v.motorista, 'reserva_aceita',
      primeiro_nome(new.passageiro) || ' aceitou. Reserva confirmada: ' || viagem_txt || '. Combine pelo WhatsApp.', link);
    perform criar_aviso(new.passageiro, 'reserva_aceita',
      primeiro_nome(v.motorista) || ' aceitou. Sua vaga está confirmada: ' || viagem_txt || '. Combine pelo WhatsApp.', link);

  elsif new.situacao = 'contraproposta' then
    perform criar_aviso(case when new.proposto_por = 'motorista' then new.passageiro else v.motorista end,
      'reserva_contraproposta',
      'Você recebeu uma contraproposta de ' ||
      coalesce('R$ ' || replace(to_char(new.valor_proposto, 'FM999990.00'), '.', ','), 'valor a combinar') ||
      ' por vaga: ' || viagem_txt || '.', link);

  elsif new.situacao = 'recusada' then
    perform criar_aviso(v.motorista, 'reserva_recusada', 'A reserva foi recusada: ' || viagem_txt || '.', link);
    perform criar_aviso(new.passageiro, 'reserva_recusada', 'A reserva foi recusada: ' || viagem_txt || '.', link);

  elsif new.situacao = 'cancelada' then
    -- Avisa quem NÃO cancelou (também quando o moderador suspende uma conta)
    if new.cancelada_por = v.motorista then
      perform criar_aviso(new.passageiro, 'reserva_cancelada',
        primeiro_nome(v.motorista) || ' cancelou: ' || viagem_txt || '. Procure outra carona no mural.', 'mural.html?tipo=viagens');
    else
      perform criar_aviso(v.motorista, 'reserva_cancelada',
        primeiro_nome(new.passageiro) || ' cancelou a reserva: ' || viagem_txt || '. A vaga voltou para o mural.', link);
    end if;

  elsif new.situacao = 'nao_apareceu' then
    perform criar_aviso(new.faltou, 'nao_apareceu',
      'Marcaram que você não apareceu: ' || viagem_txt || '. Isso conta no seu nível de cancelamento.', link);
  end if;
  return new;
end;
$$;

drop trigger if exists reserva_avisar on public.reserva;
create trigger reserva_avisar
  after insert or update on public.reserva
  for each row execute function public.avisar_reserva();

-- ---------------------------------------------------------------------
-- Destino em comum
-- ---------------------------------------------------------------------

-- Viagem nova: avisa quem tem pedido aberto que ela atende (mesmo dia)
create or replace function public.avisar_viagem_nova() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p record;
begin
  for p in
    select pm.passageiro from pedido_mural pm
    where pm.situacao = 'aberto'
      and pm.data = (new.data_hora at time zone 'America/Bahia')::date
      and pm.origem = any (array[new.origem] || coalesce(new.paradas, '{}'))
      and pm.destino = any (coalesce(new.paradas, '{}') || array[new.destino])
      and pm.passageiro <> new.motorista
      and not exists (select 1 from bloqueio b
                      where (b.quem_bloqueou = pm.passageiro and b.quem_foi_bloqueado = new.motorista)
                         or (b.quem_bloqueou = new.motorista and b.quem_foi_bloqueado = pm.passageiro))
    group by pm.passageiro
  loop
    perform criar_aviso(p.passageiro, 'destino_comum',
      'Saiu uma viagem para o seu pedido: ' || texto_da_viagem(new) || '. Toque para ver.',
      'viagem.html?id=' || new.id);
  end loop;
  return new;
end;
$$;

drop trigger if exists viagem_avisar on public.viagem;
create trigger viagem_avisar
  after insert on public.viagem
  for each row execute function public.avisar_viagem_nova();

-- Pedido novo: avisa motoristas com viagem nesse dia que passa pela rota
create or replace function public.avisar_pedido_novo() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v record;
begin
  for v in
    select vi.motorista, min(vi.id) as id from viagem vi
    where vi.cancelada_em is null
      and vi.vagas_livres > 0
      and vi.data_hora > now()
      and (vi.data_hora at time zone 'America/Bahia')::date = new.data
      and new.origem = any (array[vi.origem] || coalesce(vi.paradas, '{}'))
      and new.destino = any (coalesce(vi.paradas, '{}') || array[vi.destino])
      and vi.motorista <> new.passageiro
      and not exists (select 1 from bloqueio b
                      where (b.quem_bloqueou = vi.motorista and b.quem_foi_bloqueado = new.passageiro)
                         or (b.quem_bloqueou = new.passageiro and b.quem_foi_bloqueado = vi.motorista))
    group by vi.motorista
  loop
    perform criar_aviso(v.motorista, 'destino_comum',
      primeiro_nome(new.passageiro) || ' precisa de carona na sua rota: ' ||
      (select nome from lugar where id = new.origem) || ' → ' || (select nome from lugar where id = new.destino) ||
      ', ' || to_char(new.data, 'DD/MM') || '. Toque para oferecer vaga.',
      'oferecer.html?pedido=' || new.id);
  end loop;
  return new;
end;
$$;

drop trigger if exists pedido_avisar on public.pedido_mural;
create trigger pedido_avisar
  after insert on public.pedido_mural
  for each row execute function public.avisar_pedido_novo();

-- Ninguém chama essas funções direto pelo app
revoke execute on function public.primeiro_nome(uuid), public.texto_da_viagem(viagem),
  public.criar_aviso(uuid, text, text, text), public.avisar_reserva(),
  public.avisar_viagem_nova(), public.avisar_pedido_novo() from public, anon, authenticated;

-- Avisos com mais de 60 dias são apagados quando chega um aviso novo
create or replace function public.limpar_avisos_velhos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from aviso where para_quem = new.para_quem and criado_em < now() - interval '60 days';
  return new;
end;
$$;
drop trigger if exists aviso_limpar on public.aviso;
create trigger aviso_limpar
  after insert on public.aviso
  for each row execute function public.limpar_avisos_velhos();
revoke execute on function public.limpar_avisos_velhos() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- "Ao vivo": o app recebe o aviso na hora, se estiver aberto
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'aviso') then
    alter publication supabase_realtime add table public.aviso;
  end if;
end;
$$;
