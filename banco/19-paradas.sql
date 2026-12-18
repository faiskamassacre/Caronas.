-- =====================================================================
-- Lite Caronas: lugares no caminho (paradas) também valem para os alertas
-- "Me avise quando tiver viagem".
-- Antes: o alerta só olhava a saída e o destino da viagem.
-- Agora: uma viagem A -> C que passa por B avisa quem pediu B -> C
-- (e também A -> B). A ordem conta: B precisa vir antes de C.
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

create or replace function public.avisar_alerta_viagem() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
  dia date := (new.data_hora at time zone 'America/Bahia')::date;
  -- Caminho da viagem: saída, lugares no caminho (na ordem) e destino
  caminho bigint[] := array[new.origem] || coalesce(new.paradas, '{}') || array[new.destino];
begin
  for a in
    select al.quem from alerta_viagem al
    join perfil pe on pe.id = al.quem and not pe.suspenso
    where exists (
            -- Serve se a viagem passa pela saída do alerta ANTES de passar pelo destino
            select 1
            from unnest(caminho) with ordinality as pega(lugar, ordem),
                 unnest(caminho) with ordinality as deixa(lugar, ordem)
            where cidade_do_lugar(deixa.lugar) = cidade_do_lugar(al.destino)
              and (al.origem is null or cidade_do_lugar(pega.lugar) = cidade_do_lugar(al.origem))
              and pega.ordem < deixa.ordem)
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

-- Conferência: deve mostrar "ok"
select 'ok' as paradas_nos_alertas;
