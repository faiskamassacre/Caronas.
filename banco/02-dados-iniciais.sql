-- =====================================================================
-- Caronas Itamaraty: dados iniciais (etapa 2)
-- Rode DEPOIS do 01-estrutura.sql.
-- =====================================================================

-- Valor por km e teto (R$ 0,30 por km por passageiro; teto = 1,5 vez o sugerido)
insert into public.configuracao (id, valor_por_km, teto_multiplicador) values (1, 0.30, 1.5)
on conflict (id) do nothing;

-- Cidades (os povoados você acrescenta depois, pelo painel do moderador)
insert into public.lugar (nome, tipo) values
  ('Itamaraty', 'cidade'),
  ('Ibirapitanga', 'cidade'),
  ('Ubaitaba', 'cidade'),
  ('Gandu', 'cidade'),
  ('Itabuna', 'cidade'),
  ('Ilhéus', 'cidade'),
  ('Valença', 'cidade'),
  ('Salvador', 'cidade')
on conflict (nome) do nothing;

-- Distâncias por estrada, em km.
-- ATENÇÃO: são valores APROXIMADOS. Confira cada um (Google Maps, por exemplo)
-- e corrija o número aqui antes de rodar, ou depois no painel do moderador.
insert into public.rota (lugar_a, lugar_b, distancia_km)
select least(a.id, b.id), greatest(a.id, b.id), d.km
from (values
  ('Itamaraty',    'Ibirapitanga',  15),
  ('Itamaraty',    'Ubaitaba',      40),
  ('Itamaraty',    'Gandu',         60),
  ('Itamaraty',    'Itabuna',      115),
  ('Itamaraty',    'Ilhéus',       135),
  ('Ibirapitanga', 'Ubaitaba',      30),
  ('Ibirapitanga', 'Gandu',         45),
  ('Ibirapitanga', 'Itabuna',      105),
  ('Ibirapitanga', 'Ilhéus',       125),
  ('Ibirapitanga', 'Valença',      110),
  ('Ibirapitanga', 'Salvador',     330),
  ('Ubaitaba',     'Gandu',         75),
  ('Ubaitaba',     'Itabuna',       80),
  ('Ubaitaba',     'Ilhéus',        95),
  ('Gandu',        'Itabuna',      150),
  ('Gandu',        'Ilhéus',       170),
  ('Gandu',        'Valença',       75),
  ('Gandu',        'Salvador',     290),
  ('Itabuna',      'Ilhéus',        32),
  ('Valença',      'Salvador',     270)
) as d(de, para, km)
join public.lugar a on a.nome = d.de
join public.lugar b on b.nome = d.para
on conflict (lugar_a, lugar_b) do update set distancia_km = excluded.distancia_km;

-- ---------------------------------------------------------------------
-- Você como moderador: depois de entrar no app com o Google pela
-- primeira vez (etapa 3), troque o e-mail abaixo pelo seu e rode só isto:
--
-- update public.perfil set eh_moderador = true
-- where id = (select id from auth.users where email = 'SEU-EMAIL@gmail.com');
-- ---------------------------------------------------------------------
