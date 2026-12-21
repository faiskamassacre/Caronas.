-- =====================================================================
-- Lite Caronas: BLOQUEIO COM VIAGEM CONFIRMADA E TERMOS GUARDADOS
-- (Fase 0.5, pacote 4 — decisões D-14 e D-15 versão leve)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Pode rodar de novo sem problema. Nenhum dado é apagado.
--
-- O que muda:
--   1. Se alguém bloqueia a outra pessoa depois de uma reserva, a viagem
--      continua aparecendo em "Minhas viagens" e nas Conversas dos dois.
--      (Antes ela sumia para o passageiro, que perdia data e ponto de encontro.)
--   2. Com reserva aceita e bloqueio, a conversa fica aberta só até
--      12 horas depois do horário da viagem, para combinar embarque,
--      segurança ou cancelamento. A tela mostra um aviso de "modo restrito".
--      Depois disso a conversa fecha (fica só para ler).
--   3. Cada reserva guarda uma "foto" do que foi combinado: preço, data,
--      fuso, origem, destino, vagas e ponto de encontro. Uma quando o
--      pedido é feito e outra quando é aceito. Ninguém consegue mudar depois.
--      Reservas antigas ganham a foto com a marca "retroativo".
--
-- Para desfazer: veja o bloco "COMO VOLTAR ATRÁS" no fim do arquivo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Quem tem reserva numa viagem continua vendo essa viagem
-- ---------------------------------------------------------------------
create or replace function public.tenho_reserva_na_viagem(p_viagem bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from reserva where viagem = p_viagem and passageiro = auth.uid());
$$;
revoke execute on function public.tenho_reserva_na_viagem(bigint) from public, anon;
grant execute on function public.tenho_reserva_na_viagem(bigint) to authenticated;

drop policy if exists "viagem: logados leem" on public.viagem;
create policy "viagem: logados leem" on public.viagem for select to authenticated
  using (not public.escondido_para_mim(motorista) or public.tenho_reserva_na_viagem(id));

-- ---------------------------------------------------------------------
-- 2. Conversa com bloqueio: aberta só para o essencial, até 12h depois
-- ---------------------------------------------------------------------
create or replace function public.ha_bloqueio_entre(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from bloqueio
                 where (quem_bloqueou = a and quem_foi_bloqueado = b)
                    or (quem_bloqueou = b and quem_foi_bloqueado = a));
$$;
revoke execute on function public.ha_bloqueio_entre(uuid, uuid) from public, anon, authenticated;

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
  if public.ha_bloqueio_entre(auth.uid(), outra) and v.data_hora < now() - interval '12 hours' then
    return 'Vocês têm um bloqueio. A conversa fechou depois da viagem e ficou só para ler.';
  end if;
  if exists (select 1 from perfil where id = outra and suspenso) then
    return 'Essa pessoa está suspensa.';
  end if;
  return null;
end;
$$;

-- Aviso de "modo restrito" que a tela mostra (null = conversa normal)
create or replace function public.aviso_da_conversa(p_reserva bigint) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  r reserva;
  v viagem;
  outra uuid;
begin
  select * into r from reserva where id = p_reserva;
  if not found then return null; end if;
  select * into v from viagem where id = r.viagem;
  if auth.uid() is null or not (auth.uid() = r.passageiro or auth.uid() = v.motorista) then return null; end if;
  outra := case when auth.uid() = v.motorista then r.passageiro else v.motorista end;
  if not public.ha_bloqueio_entre(auth.uid(), outra) then return null; end if;
  if public.motivo_sem_conversa(p_reserva) is not null then return null; end if;
  return 'Modo restrito: vocês têm um bloqueio. Esta conversa fica aberta só para combinar '
      || 'embarque, segurança ou cancelamento, até 12 horas depois da viagem.';
end;
$$;
revoke execute on function public.aviso_da_conversa(bigint) from public, anon;
grant execute on function public.aviso_da_conversa(bigint) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Termos guardados em cada reserva
-- ---------------------------------------------------------------------
alter table public.reserva add column if not exists termos_pedidos jsonb;
alter table public.reserva add column if not exists termos_aceitos jsonb;

create or replace function public.termos_da_reserva(r public.reserva) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'versao', 1,
    'preco_por_vaga', r.valor_proposto,
    'a_combinar', r.valor_proposto is null,
    'moeda', 'BRL',
    'vagas', r.vagas,
    'data_hora', to_char(v.data_hora at time zone 'America/Bahia', 'YYYY-MM-DD"T"HH24:MI'),
    'fuso', 'America/Bahia',
    'origem', jsonb_build_object('id', coalesce(p.origem, v.origem), 'nome', lo.nome),
    'destino', jsonb_build_object('id', coalesce(p.destino, v.destino), 'nome', ld.nome),
    'viagem_origem', vo.nome,
    'viagem_destino', vd.nome,
    'ponto_encontro', v.ponto_encontro,
    'proposto_por', r.proposto_por,
    'guardado_em', now()
  )
  from viagem v
  left join pedido_mural p on p.id = r.pedido_mural
  left join lugar lo on lo.id = coalesce(p.origem, v.origem)
  left join lugar ld on ld.id = coalesce(p.destino, v.destino)
  left join lugar vo on vo.id = v.origem
  left join lugar vd on vd.id = v.destino
  where v.id = r.viagem;
$$;
revoke execute on function public.termos_da_reserva(public.reserva) from public, anon, authenticated;

-- Reservas que já existiam ganham a foto, marcada como retroativa
-- (antes de ligar a trava, que impediria esta atualização)
drop trigger if exists reserva_termos on public.reserva;
update public.reserva set termos_pedidos = public.termos_da_reserva(reserva) || '{"retroativo": true}'::jsonb
 where termos_pedidos is null;
update public.reserva set termos_aceitos = public.termos_da_reserva(reserva) || '{"retroativo": true}'::jsonb
 where termos_aceitos is null and situacao in ('aceita', 'nao_apareceu');

create or replace function public.guardar_termos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.termos_pedidos := public.termos_da_reserva(new);
    new.termos_aceitos := case when new.situacao = 'aceita' then new.termos_pedidos end;
    return new;
  end if;
  -- Depois de guardados, os termos não mudam
  if old.termos_pedidos is not null and new.termos_pedidos is distinct from old.termos_pedidos then
    raise exception 'Os termos combinados não podem ser mudados.';
  end if;
  if old.termos_aceitos is not null and new.termos_aceitos is distinct from old.termos_aceitos then
    raise exception 'Os termos combinados não podem ser mudados.';
  end if;
  if new.termos_pedidos is null then new.termos_pedidos := public.termos_da_reserva(new); end if;
  if new.situacao = 'aceita' and new.termos_aceitos is null then
    new.termos_aceitos := public.termos_da_reserva(new);
  end if;
  return new;
end;
$$;
create trigger reserva_termos before insert or update on public.reserva
  for each row execute function public.guardar_termos();

-- ---------------------------------------------------------------------
-- Grava no registro de scripts e confere. Deve mostrar "tudo certo".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('28-bloqueio-e-termos') on conflict (script) do nothing;

select case when
      exists (select 1 from pg_policies where tablename = 'viagem' and policyname = 'viagem: logados leem'
              and qual like '%tenho_reserva_na_viagem%')
  and exists (select 1 from pg_proc where proname = 'aviso_da_conversa')
  and exists (select 1 from pg_trigger where tgname = 'reserva_termos')
  and not exists (select 1 from public.reserva where termos_pedidos is null)
  and exists (select 1 from public.banco_versao where script = '28-bloqueio-e-termos')
  then 'tudo certo' else 'faltou algo' end as resultado;

-- =====================================================================
-- COMO VOLTAR ATRÁS (só se precisar; não rode junto com o resto)
-- =====================================================================
-- Viagem some de novo para quem foi bloqueado:
--   drop policy if exists "viagem: logados leem" on public.viagem;
--   create policy "viagem: logados leem" on public.viagem for select to authenticated
--     using (not public.escondido_para_mim(motorista));
-- Conversa fecha de vez com bloqueio: rode de novo a função motivo_sem_conversa
--   do arquivo 18-chat.sql.
-- Termos: drop trigger if exists reserva_termos on public.reserva;
--   (as colunas termos_pedidos e termos_aceitos podem ficar; não atrapalham)
