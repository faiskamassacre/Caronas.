-- =====================================================================
-- Caronas Itamaraty: cada pessoa pode escrever o próprio lugar
-- Para zonas rurais: se o lugar não está na lista, a pessoa escolhe
-- "Outro lugar", escreve o nome (fazenda, povoado, ponto) e diz de qual
-- cidade fica perto. O lugar entra na lista para todo mundo, e o preço
-- sugerido usa a distância da cidade de perto.
-- O moderador recebe um aviso e pode trocar o nome ou apagar no painel.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

alter table public.lugar add column if not exists criado_por uuid references public.perfil(id) on delete set null;
alter table public.lugar add column if not exists criado_em timestamptz not null default now();

-- Mesmo nome com letras maiúsculas/minúsculas diferentes conta como o mesmo lugar
create unique index if not exists lugar_nome_sem_caixa on public.lugar (lower(nome));

create or replace function public.criar_lugar(p_nome text, p_cidade bigint)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_nome text := regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  v_id bigint;
  v_cidade text;
  m record;
begin
  if not conta_ativa() then raise exception 'Faça o cadastro antes de criar um lugar.'; end if;
  if length(v_nome) < 3 or length(v_nome) > 50 then
    raise exception 'Escreva o nome do lugar (de 3 a 50 letras).';
  end if;
  if v_nome !~ '[[:alpha:]]' then raise exception 'Escreva o nome do lugar com letras.'; end if;

  -- Já existe? Usa o que já está na lista
  select id into v_id from lugar where lower(nome) = lower(v_nome);
  if v_id is not null then return v_id; end if;

  select nome into v_cidade from lugar where id = p_cidade and tipo = 'cidade';
  if v_cidade is null then raise exception 'Escolha de qual cidade o lugar fica perto.'; end if;

  -- Contra abuso: no máximo 5 lugares novos por pessoa por dia
  if (select count(*) from lugar where criado_por = auth.uid() and criado_em > now() - interval '1 day') >= 5 then
    raise exception 'Você já criou 5 lugares hoje. Tente amanhã ou fale com o moderador.';
  end if;

  insert into lugar (nome, tipo, cidade_de_referencia, criado_por)
  values (v_nome, 'povoado', p_cidade, auth.uid())
  returning id into v_id;

  -- Avisa os moderadores
  for m in select id from perfil where eh_moderador and not suspenso loop
    perform criar_aviso(m.id, 'lugar_novo',
      primeiro_nome(auth.uid()) || ' criou o lugar "' || v_nome || '" (perto de ' || v_cidade || '). Confira o nome no painel.',
      'moderador.html');
  end loop;
  return v_id;
end;
$$;
revoke execute on function public.criar_lugar(text, bigint) from public, anon;
grant execute on function public.criar_lugar(text, bigint) to authenticated;

-- Moderador apaga um lugar (só se nenhuma viagem ou pedido usa)
create or replace function public.apagar_lugar(p_lugar bigint)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not eh_moderador() then raise exception 'Só o moderador pode apagar lugares.'; end if;
  if exists (select 1 from viagem where origem = p_lugar or destino = p_lugar or p_lugar = any(paradas))
     or exists (select 1 from pedido_mural where origem = p_lugar or destino = p_lugar) then
    raise exception 'Esse lugar está em viagens ou pedidos. Troque o nome em vez de apagar.';
  end if;
  if exists (select 1 from lugar where cidade_de_referencia = p_lugar) then
    raise exception 'Tem lugares perto dessa cidade. Não dá para apagar.';
  end if;
  delete from lugar where id = p_lugar;
end;
$$;
revoke execute on function public.apagar_lugar(bigint) from public, anon;
grant execute on function public.apagar_lugar(bigint) to authenticated;

-- ---------------------------------------------------------------------
-- Preço em zona rural: o motorista e o passageiro combinam.
--   - Lugar escrito pela pessoa (ou povoado) em outra cidade: o app mostra
--     uma sugestão pela rota da cidade de perto, mas sem máximo.
--   - Dentro da mesma cidade (sem rota): "valor a combinar".
-- Sem máximo, o valor pode ficar em branco = "a combinar".
-- ---------------------------------------------------------------------
create or replace function public.preco_sugerido(p_origem bigint, p_destino bigint)
returns table (distancia_km numeric, sugerido numeric, teto numeric)
language sql stable set search_path = public as $$
  select r.distancia_km,
         greatest(1, round(r.distancia_km * c.valor_por_km)),
         -- máximo só vale na rota direta entre os lugares da lista
         case when r.ordem = 1
              then round(greatest(1, round(r.distancia_km * c.valor_por_km)) * c.teto_multiplicador, 2) end
  from configuracao c,
       lateral (
         -- rota direta entre os dois lugares escolhidos
         select distancia_km, 1 as ordem from rota
         where lugar_a = least(p_origem, p_destino) and lugar_b = greatest(p_origem, p_destino)
         union all
         -- senão, a rota entre as cidades de perto (só sugestão)
         select distancia_km, 2 from rota
         where lugar_a = least(cidade_de(p_origem), cidade_de(p_destino))
           and lugar_b = greatest(cidade_de(p_origem), cidade_de(p_destino))
         order by ordem
         limit 1
       ) r
  where c.id = 1;
$$;
grant execute on function public.preco_sugerido(bigint, bigint) to anon, authenticated;

create or replace function public.pedir_vaga(p_viagem bigint, p_vagas int, p_valor numeric, p_observacoes text default null)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  v_teto numeric;
  v_id bigint;
begin
  if not conta_ativa() then raise exception 'Faça o cadastro antes de pedir vaga.'; end if;
  select * into v from viagem where id = p_viagem;
  if v.id is null or escondido_para_mim(v.motorista) then raise exception 'Essa viagem não existe mais.'; end if;
  if v.motorista = auth.uid() then raise exception 'Essa viagem é sua.'; end if;
  if v.cancelada_em is not null then raise exception 'Essa viagem foi cancelada.'; end if;
  if v.data_hora < now() then raise exception 'Essa viagem já saiu.'; end if;
  if p_vagas is null or p_vagas < 1 or p_vagas > 4 then raise exception 'Peça de 1 a 4 vagas.'; end if;
  if p_vagas > v.vagas_livres then raise exception 'Só sobraram % vaga(s) nessa viagem.', v.vagas_livres; end if;
  if p_valor < 0 then raise exception 'O valor não pode ser negativo.'; end if;
  v_teto := teto_da_viagem(v.id);
  -- Sem valor = "a combinar": só quando a rota não tem máximo (zona rural, mesma cidade)
  if p_valor is null and v_teto is not null then raise exception 'Escreva o valor por vaga.'; end if;
  if v_teto is not null and p_valor > v_teto then raise exception 'O valor passou do teto de R$ %.', reais(v_teto); end if;
  if exists (select 1 from reserva where viagem = v.id and passageiro = auth.uid()
             and situacao in ('pendente', 'contraproposta', 'aceita')) then
    raise exception 'Você já tem uma reserva nessa viagem. Veja em Minhas viagens.';
  end if;

  insert into reserva (viagem, passageiro, vagas, valor_proposto, proposto_por, observacoes)
  values (v.id, auth.uid(), p_vagas, p_valor, 'passageiro', nullif(trim(p_observacoes), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.oferecer_vaga(p_pedido bigint, p_viagem bigint, p_valor numeric)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  pd pedido_mural;
  v_teto numeric;
  v_id bigint;
begin
  if not conta_ativa() then raise exception 'Faça o cadastro antes de oferecer vaga.'; end if;
  select * into pd from pedido_mural where id = p_pedido;
  if pd.id is null or escondido_para_mim(pd.passageiro) then raise exception 'Esse pedido não existe mais.'; end if;
  if pd.passageiro = auth.uid() then raise exception 'Esse pedido é seu.'; end if;
  if pd.situacao <> 'aberto' then raise exception 'Esse pedido não está mais aberto.'; end if;

  select * into v from viagem where id = p_viagem;
  if v.id is null or v.motorista <> auth.uid() then raise exception 'Escolha uma viagem sua.'; end if;
  if v.cancelada_em is not null or v.data_hora < now() then raise exception 'Essa viagem não está mais aberta.'; end if;
  if pd.vagas > v.vagas_livres then raise exception 'Sua viagem só tem % vaga(s) livre(s).', v.vagas_livres; end if;
  if p_valor < 0 then raise exception 'O valor não pode ser negativo.'; end if;
  v_teto := teto_do_trecho(v.id, pd.id);
  -- Sem valor = "a combinar": só quando a rota não tem máximo (zona rural, mesma cidade)
  if p_valor is null and v_teto is not null then raise exception 'Escreva o valor por vaga.'; end if;
  if v_teto is not null and p_valor > v_teto then raise exception 'O valor passou do máximo para esse trecho: R$ %.', reais(v_teto); end if;
  if exists (select 1 from reserva where viagem = v.id and passageiro = pd.passageiro
             and situacao in ('pendente', 'contraproposta', 'aceita')) then
    raise exception 'Você já fez uma oferta para essa pessoa nessa viagem.';
  end if;

  insert into reserva (viagem, passageiro, pedido_mural, vagas, valor_proposto, proposto_por, observacoes)
  values (v.id, pd.passageiro, pd.id, pd.vagas, p_valor, 'motorista', pd.observacoes)
  returning id into v_id;
  return v_id;
end;
$$;

-- Conferência: deve mostrar "tudo certo"
select case when exists (select 1 from pg_proc where proname = 'criar_lugar')
  then 'tudo certo' else 'faltou algo' end as resultado;
