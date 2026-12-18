-- =====================================================================
-- Lite Caronas: lembrete 1 hora antes da viagem
-- O próprio banco confere a cada 5 minutos (pg_cron, grátis no Supabase)
-- quais viagens saem daqui a mais ou menos 1 hora e manda um aviso para o
-- motorista e para cada passageiro com vaga aceita. O aviso aparece no app
-- e chega no celular como notificação (igual aos outros avisos).
-- Cada pessoa recebe o lembrete uma vez só por viagem.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

-- Relógio do banco (tarefas automáticas)
create extension if not exists pg_cron;

-- Marcas para não mandar o mesmo lembrete duas vezes
alter table public.viagem  add column if not exists lembrete_enviado boolean not null default false;
alter table public.reserva add column if not exists lembrete_enviado boolean not null default false;

create or replace function public.enviar_lembretes() returns void
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  r record;
  aviso_txt text;
begin
  for v in
    select * from viagem
    where cancelada_em is null
      and data_hora > now()
      and data_hora <= now() + interval '65 minutes'
      and exists (select 1 from reserva x where x.viagem = viagem.id and x.situacao = 'aceita')
  loop
    aviso_txt := 'Lembrete: sua viagem sai daqui a pouco. ' || texto_da_viagem(v) ||
      '. Ponto de encontro: ' || coalesce(nullif(v.ponto_encontro, ''), 'a combinar') || '.';

    -- Motorista
    if not v.lembrete_enviado then
      perform criar_aviso(v.motorista, 'lembrete', aviso_txt, 'minhas-viagens.html');
      update viagem set lembrete_enviado = true where id = v.id;
    end if;

    -- Passageiros com vaga aceita
    for r in
      select id, passageiro from reserva
      where viagem = v.id and situacao = 'aceita' and not lembrete_enviado
    loop
      perform criar_aviso(r.passageiro, 'lembrete', aviso_txt, 'minhas-viagens.html');
      update reserva set lembrete_enviado = true where id = r.id;
    end loop;
  end loop;
end;
$$;
revoke execute on function public.enviar_lembretes() from public, anon, authenticated;

-- Agenda: a cada 5 minutos (apaga a agenda antiga antes, para poder rodar de novo)
select cron.unschedule(jobid) from cron.job where jobname = 'lembrete-1h';
select cron.schedule('lembrete-1h', '*/5 * * * *', 'select public.enviar_lembretes()');

-- Conferência: deve mostrar "tudo certo"
select case when exists (select 1 from cron.job where jobname = 'lembrete-1h')
  then 'tudo certo' else 'faltou algo' end as resultado;
