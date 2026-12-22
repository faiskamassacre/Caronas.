-- =====================================================================
-- Lite Caronas: DADOS QUE CADA PESSOA VÊ, PARTE 2 (LC-06)
-- Só depois do 36-preparar.sql E da versão v75 do app aberta nos aparelhos.
-- Com a v74 ainda aberta, o app mostra "Algo deu errado" até ser recarregado.
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Pode rodar de novo sem problema. Nenhum dado é apagado nem mudado.
--
-- O que muda:
--   Quem entrou no app lê, no perfil de outra pessoa, só o que a tela
--   mostra: nome, foto, descrição, apoio na viagem e som no carro.
--   Os campos internos ficam para a própria pessoa e para o moderador.
--
-- Para desfazer: 37-voltar.sql.
-- =====================================================================

do $$
begin
  if not exists (select 1 from public.banco_versao where script = '36-preparar') then
    raise exception 'PAROU SEM MUDAR NADA: rode antes o 36-preparar.sql.';
  end if;
end $$;

revoke select on public.perfil from public, anon, authenticated;
grant select (id, nome, foto, bio, apoio, som_no_carro) on public.perfil to authenticated;

notify pgrst, 'reload schema';

insert into public.banco_versao (script) values ('37-campos-do-perfil') on conflict (script) do nothing;

select case when
      (select string_agg(attname, ',' order by attname) from pg_attribute
       where attrelid = 'public.perfil'::regclass and attnum > 0 and not attisdropped
         and has_column_privilege('authenticated', attrelid, attnum, 'SELECT')) = 'apoio,bio,foto,id,nome,som_no_carro'
  and not has_any_column_privilege('anon', 'public.perfil', 'SELECT')
  then 'tudo certo' else 'faltou algo' end as resultado;
