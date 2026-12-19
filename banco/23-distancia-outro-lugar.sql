-- =====================================================================
-- Lite Caronas: distância pela estrada para "Outro lugar"
-- Quando a pessoa cria um lugar e diz que está nele agora, o app guarda a
-- posição APROXIMADA do lugar (arredondada, uns 1 km) e a distância de
-- estrada dele até as cidades (calculada pelo OSRM; sem internet do OSRM,
-- uma estimativa pela linha reta × 1,3). Assim o preço sugerido usa a
-- distância do próprio lugar, e não a da cidade de perto.
-- Só quem criou o lugar pode mandar, uma vez, no mesmo dia em que criou.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

create or replace function public.km_em_linha_reta(lat1 numeric, lon1 numeric, lat2 numeric, lon2 numeric)
returns numeric language sql immutable as $$
  select (12742 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2))))::numeric
$$;

-- p_kms: lista no formato [{"cidade": 12, "km": 34.5}, ...]
create or replace function public.guardar_distancias_do_lugar(p_lugar bigint, p_lat numeric, p_lon numeric, p_kms jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare
  l record;
  c record;
  v_lat numeric := round(p_lat, 2);
  v_lon numeric := round(p_lon, 2);
  v_km numeric;
  v_reta numeric;
  v_feitas int := 0;
  item jsonb;
begin
  if not conta_ativa() then raise exception 'Faça o cadastro antes.'; end if;
  select * into l from lugar where id = p_lugar;
  if l.id is null or l.criado_por is distinct from auth.uid()
     or l.criado_em < now() - interval '1 day' or l.latitude is not null then
    raise exception 'Esse lugar não pode receber posição.';
  end if;
  if v_lat is null or v_lon is null or abs(v_lat) > 90 or abs(v_lon) > 180 then
    raise exception 'Posição inválida.';
  end if;

  -- O lugar tem que ficar perto da cidade escolhida (até 60 km em linha reta)
  select * into c from lugar where id = l.cidade_de_referencia;
  if c.latitude is not null and km_em_linha_reta(v_lat, v_lon, c.latitude, c.longitude) > 60 then
    raise exception 'Esse lugar está longe da cidade escolhida.';
  end if;

  update lugar set latitude = v_lat, longitude = v_lon where id = p_lugar;

  for item in select * from jsonb_array_elements(coalesce(p_kms, '[]'::jsonb)) loop
    select * into c from lugar where id = (item->>'cidade')::bigint and tipo = 'cidade' and latitude is not null;
    if c.id is null then continue; end if;
    v_km := round((item->>'km')::numeric);
    v_reta := km_em_linha_reta(v_lat, v_lon, c.latitude, c.longitude);
    -- A distância de estrada não pode ser menor que a linha reta nem absurda
    if v_km is null or v_km < greatest(1, v_reta * 0.9) or v_km > v_reta * 3 + 15 or v_km > 2000 then continue; end if;
    insert into rota (lugar_a, lugar_b, distancia_km)
    values (least(p_lugar, c.id), greatest(p_lugar, c.id), v_km)
    on conflict (lugar_a, lugar_b) do nothing;
    v_feitas := v_feitas + 1;
  end loop;
  return v_feitas;
end;
$$;
revoke execute on function public.guardar_distancias_do_lugar(bigint, numeric, numeric, jsonb) from public, anon;
grant execute on function public.guardar_distancias_do_lugar(bigint, numeric, numeric, jsonb) to authenticated;

-- Conferência: deve mostrar 1
select count(*) as funcao_criada from pg_proc where proname = 'guardar_distancias_do_lugar';
