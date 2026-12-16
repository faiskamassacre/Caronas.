-- =====================================================================
-- Caronas Itamaraty: publicar pedido de carona (etapa 5)
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

-- Confere o pedido antes de gravar
create or replace function public.conferir_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- Dia de hoje ou depois (no horário da Bahia)
    if new.data < (now() at time zone 'America/Bahia')::date then
      raise exception 'Esse dia já passou.';
    end if;
    new.situacao := 'aberto';
    new.criado_em := now();
  end if;
  if new.vagas > 4 then
    raise exception 'Peça no máximo 4 vagas por pedido.';
  end if;
  return new;
end;
$$;

drop trigger if exists pedido_conferir on public.pedido_mural;
create trigger pedido_conferir
  before insert or update on public.pedido_mural
  for each row execute function public.conferir_pedido();
