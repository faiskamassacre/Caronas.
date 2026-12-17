-- =====================================================================
-- Caronas Itamaraty: cancelamento, "não apareceu" e níveis (etapa 8)
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

-- Marca os cancelamentos que contam no nível (só de reserva já aceita)
alter table public.reserva add column if not exists cancelamento_conta boolean not null default false;

-- ---------------------------------------------------------------------
-- Cancelar uma reserva (passageiro ou motorista), antes da saída.
-- Reserva aceita: a vaga volta para a viagem e o pedido volta ao mural.
-- Reserva ainda não aceita: é só desistir, não conta como cancelamento.
-- ---------------------------------------------------------------------
create or replace function public.cancelar_reserva(p_reserva bigint) returns text
language plpgsql security definer set search_path = public as $$
declare
  r reserva;
  v viagem;
begin
  select * into r from reserva where id = p_reserva for update;
  if r.id is null then raise exception 'Essa reserva não existe.'; end if;
  select * into v from viagem where id = r.viagem for update;
  if auth.uid() is null or (auth.uid() <> r.passageiro and auth.uid() <> v.motorista) then
    raise exception 'Essa reserva não é sua.';
  end if;
  if r.situacao not in ('pendente', 'contraproposta', 'aceita') then raise exception 'Essa reserva já foi encerrada.'; end if;
  if v.data_hora < now() then raise exception 'A viagem já saiu. Se a outra pessoa não apareceu, use "Não apareceu".'; end if;

  update reserva set situacao = 'cancelada', cancelada_por = auth.uid(), cancelada_em = now(),
                     cancelamento_conta = (r.situacao = 'aceita')
  where id = r.id;

  if r.situacao = 'aceita' then
    update viagem set vagas_livres = least(vagas_total, vagas_livres + r.vagas) where id = v.id;
    if r.pedido_mural is not null then
      update pedido_mural set situacao = 'aberto' where id = r.pedido_mural and situacao = 'atendido';
    end if;
  end if;
  return 'cancelada';
end;
$$;

-- ---------------------------------------------------------------------
-- Motorista cancela a viagem inteira. Todas as reservas são canceladas,
-- mas no nível conta como UM cancelamento só (é contado por viagem).
-- ---------------------------------------------------------------------
create or replace function public.cancelar_viagem(p_viagem bigint) returns text
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
begin
  select * into v from viagem where id = p_viagem for update;
  if v.id is null or v.motorista <> auth.uid() then raise exception 'Essa viagem não é sua.'; end if;
  if v.cancelada_em is not null then raise exception 'Essa viagem já foi cancelada.'; end if;
  if v.data_hora < now() then raise exception 'Essa viagem já saiu.'; end if;

  -- Pedidos do mural ligados a reservas aceitas voltam a ficar abertos
  update pedido_mural set situacao = 'aberto'
  where situacao = 'atendido'
    and id in (select pedido_mural from reserva where viagem = v.id and situacao = 'aceita' and pedido_mural is not null);

  update reserva set situacao = 'cancelada', cancelada_por = auth.uid(), cancelada_em = now(),
                     cancelamento_conta = (situacao = 'aceita')
  where viagem = v.id and situacao in ('pendente', 'contraproposta', 'aceita');

  update viagem set cancelada_em = now() where id = v.id;
  return 'cancelada';
end;
$$;

-- ---------------------------------------------------------------------
-- "Não apareceu": até 24 horas depois do horário de saída.
-- Conta como cancelamento de quem faltou, e a reserva não abre avaliação.
-- ---------------------------------------------------------------------
create or replace function public.marcar_nao_apareceu(p_reserva bigint) returns text
language plpgsql security definer set search_path = public as $$
declare
  r reserva;
  v viagem;
begin
  select * into r from reserva where id = p_reserva for update;
  if r.id is null then raise exception 'Essa reserva não existe.'; end if;
  select * into v from viagem where id = r.viagem;
  if auth.uid() is null or (auth.uid() <> r.passageiro and auth.uid() <> v.motorista) then
    raise exception 'Essa reserva não é sua.';
  end if;
  if r.situacao <> 'aceita' then raise exception 'Só dá para marcar isso numa reserva confirmada.'; end if;
  if now() < v.data_hora then raise exception 'Só dá para marcar depois do horário da viagem.'; end if;
  if now() > v.data_hora + interval '24 hours' then raise exception 'Já passaram 24 horas do horário da viagem.'; end if;

  update reserva set situacao = 'nao_apareceu',
                     faltou = case when auth.uid() = v.motorista then r.passageiro else v.motorista end
  where id = r.id;
  return 'nao_apareceu';
end;
$$;

revoke execute on function public.cancelar_reserva(bigint), public.cancelar_viagem(bigint),
  public.marcar_nao_apareceu(bigint) from public, anon;
grant execute on function public.cancelar_reserva(bigint), public.cancelar_viagem(bigint),
  public.marcar_nao_apareceu(bigint) to authenticated;

-- ---------------------------------------------------------------------
-- Nível de cancelamento (últimos 12 meses). Calculado, não guardado.
-- Cada "compromisso" é uma reserva confirmada (passageiro) ou uma viagem
-- com pelo menos uma reserva confirmada (motorista).
-- ---------------------------------------------------------------------
create or replace view public.nivel_cancelamento as
with compromissos as (
  -- Como passageiro: cada reserva que chegou a ser aceita
  select r.passageiro as pessoa, 'r' || r.id as compromisso,
         (r.cancelamento_conta and r.cancelada_por = r.passageiro) or r.faltou = r.passageiro as cancelou
  from reserva r join viagem v on v.id = r.viagem
  where v.data_hora > now() - interval '12 months'
    and (r.situacao in ('aceita', 'nao_apareceu') or r.cancelamento_conta)
  union all
  -- Como motorista: cada viagem com reserva aceita (cancelar a viagem inteira conta uma vez)
  select v.motorista, 'v' || v.id,
         bool_or((r.cancelamento_conta and r.cancelada_por = v.motorista) or r.faltou = v.motorista)
  from reserva r join viagem v on v.id = r.viagem
  where v.data_hora > now() - interval '12 months'
    and (r.situacao in ('aceita', 'nao_apareceu') or r.cancelamento_conta)
  group by v.motorista, v.id
)
select pessoa as perfil,
       count(*)::int as compromissos,
       count(*) filter (where cancelou)::int as cancelamentos,
       case
         when count(*) < 3 then 'novo'
         when count(*) filter (where cancelou) = 0 then 'nunca'
         when count(*) filter (where cancelou)::numeric / count(*) <= 0.10 then 'raramente'
         when count(*) filter (where cancelou)::numeric / count(*) <= 0.25 then 'as_vezes'
         else 'frequentemente'
       end as nivel
from compromissos
group by pessoa;

revoke all on public.nivel_cancelamento from public, anon;
grant select on public.nivel_cancelamento to authenticated;
