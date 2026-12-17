-- =====================================================================
-- Caronas Itamaraty: "Usar minha localização"
-- Guarda a posição (latitude e longitude) aproximada do centro de cada
-- cidade. O app usa o GPS do aparelho para escolher sozinho a cidade
-- cadastrada mais perto em "Saindo de". A posição da pessoa NÃO é guardada.
-- Lugares sem posição (povoados, lugares escritos) continuam funcionando,
-- só não entram na busca pelo GPS. O moderador pode completar depois.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

alter table public.lugar add column if not exists latitude  numeric(8,5);
alter table public.lugar add column if not exists longitude numeric(8,5);

update public.lugar l set latitude = d.lat, longitude = d.lon
from (values
  ('Teolândia', -13.6089, -39.4928),
  ('Wenceslau Guimarães', -13.6944, -39.4805),
  ('Gandu', -13.7515, -39.4887),
  ('Piraí do Norte', -13.7654, -39.3821),
  ('Itamari', -13.7849, -39.6773),
  ('Apuarema', -13.8591, -39.7404),
  ('Jequié', -13.8632, -40.0602),
  ('Jitaúna', -14.0172, -39.8741),
  ('Ibirataia', -14.0669, -39.6363),
  ('Ipiaú', -14.1329, -39.7347),
  ('Barra do Rocha', -14.2038, -39.6010),
  ('Ubatã', -14.2095, -39.5190),
  ('Gongogi', -14.3204, -39.4698),
  ('Ubaitaba', -14.3041, -39.3313),
  ('Ibirapitanga', -14.1590, -39.3739),
  ('Itamaraty', -14.0188, -39.4370),
  ('Igrapiúna', -13.8248, -39.1591),
  ('Camamu', -13.9463, -39.1238),
  ('Itabuna', -14.7876, -39.2781),
  ('Ilhéus', -14.7936, -39.0464),
  ('Valença', -13.3703, -39.0731),
  ('Salvador', -12.9714, -38.5014)
) as d(nome, lat, lon)
where l.nome = d.nome;

-- Conferência: deve mostrar quantos lugares têm posição (22 se rodou o 14)
select count(*) as lugares_com_posicao from public.lugar where latitude is not null;
