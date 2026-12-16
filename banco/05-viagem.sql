-- =====================================================================
-- Caronas Itamaraty: publicar viagem (etapa 4)
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

-- Cidade usada para a distância: o povoado usa a cidade a que pertence
create or replace function public.cidade_de(lugar_id bigint) returns bigint
language sql stable set search_path = public as $$
  select coalesce(cidade_de_referencia, id) from lugar where id = lugar_id;
$$;

-- Preço sugerido por vaga e teto para uma rota.
-- Se a rota não estiver na tabela, devolve tudo vazio (sem sugestão e sem teto).
create or replace function public.preco_sugerido(p_origem bigint, p_destino bigint)
returns table (distancia_km numeric, sugerido numeric, teto numeric)
language sql stable set search_path = public as $$
  select r.distancia_km,
         greatest(1, round(r.distancia_km * c.valor_por_km)),
         round(greatest(1, round(r.distancia_km * c.valor_por_km)) * c.teto_multiplicador, 2)
  from rota r, configuracao c
  where c.id = 1
    and r.lugar_a = least(cidade_de(p_origem), cidade_de(p_destino))
    and r.lugar_b = greatest(cidade_de(p_origem), cidade_de(p_destino));
$$;
grant execute on function public.cidade_de(bigint), public.preco_sugerido(bigint, bigint) to anon, authenticated;

-- Confere a viagem antes de gravar
create or replace function public.conferir_viagem() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_teto numeric;
  v_tipo text;
begin
  -- Na criação: viagem no futuro e todas as vagas livres
  if tg_op = 'INSERT' then
    if new.data_hora < now() - interval '1 hour' then
      raise exception 'A data e a hora da viagem já passaram.';
    end if;
    new.vagas_livres := new.vagas_total;
    new.cancelada_em := null;
    new.criada_em := now();
  end if;

  -- Veículo tem que ser do próprio motorista; moto leva uma pessoa só
  if new.veiculo is not null then
    select tipo into v_tipo from veiculo where id = new.veiculo and dono = new.motorista;
    if v_tipo is null then
      raise exception 'Esse veículo não é seu.';
    end if;
    if v_tipo = 'moto' and new.vagas_total > 1 then
      raise exception 'Moto leva no máximo 1 passageiro.';
    end if;
  end if;

  -- Paradas não podem repetir a origem nem o destino
  new.paradas := array(select distinct p from unnest(new.paradas) p
                       where p <> new.origem and p <> new.destino);

  -- Preço não pode passar do teto (se a rota estiver na tabela)
  select teto into v_teto from preco_sugerido(new.origem, new.destino);
  if v_teto is not null and new.preco_vaga > v_teto then
    raise exception 'O preço passou do teto de R$ %.', replace(to_char(v_teto, 'FM999990.00'), '.', ',');
  end if;

  return new;
end;
$$;

drop trigger if exists viagem_conferir on public.viagem;
create trigger viagem_conferir
  before insert or update on public.viagem
  for each row execute function public.conferir_viagem();
