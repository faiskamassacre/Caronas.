-- =====================================================================
-- Lite Caronas: DADOS QUE CADA PESSOA VÊ, PARTE 1 (LC-06)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Pode rodar de novo sem problema. Nenhum dado é apagado nem mudado.
-- Funciona com a versão antiga e com a nova do app, em qualquer ordem.
--
-- O que muda:
--   1. Lugares: a lista pública mostra só o que a busca usa. Quem cadastrou
--      um "outro lugar" continua guardado no banco, mas não sai na consulta.
--   2. Avaliações: cada pessoa lê só as que ela fez. A nota média continua
--      aparecendo para todos que entraram no app, igual a hoje.
--   3. Duas funções novas: "meu_perfil" (a pessoa lê o próprio perfil
--      inteiro) e "contas_suspensas" (só o moderador).
--   4. Fotos: quem tem conta ativa pode baixar a foto de um perfil com o
--      login. O moderador pode baixar as de "Leva pra mim?".
--      Este script NÃO fecha os links antigos: isso é o 38-fotos-privadas.
--
-- Para desfazer: 36-voltar.sql.
-- Não rode mais os scripts 03, 09 e 22: eles abririam de novo o que este fecha.
-- =====================================================================

do $$
begin
  if to_regclass('public.banco_versao') is null
     or not exists (select 1 from public.banco_versao where script = '34-limpeza-de-fotos') then
    raise exception 'PAROU SEM MUDAR NADA: falta o script 34-limpeza-de-fotos. Mande um print desta mensagem no chat.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Lugares: colunas da busca. O moderador continua criando e mudando.
-- ---------------------------------------------------------------------
revoke select on public.lugar from public, anon, authenticated;
grant select (id, nome, tipo, cidade_de_referencia, latitude, longitude) on public.lugar to anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Avaliações: só as que a própria pessoa fez
--    (a média vem de nota_perfil, que soma todas sem dizer de quem são)
-- ---------------------------------------------------------------------
drop policy if exists "avaliacao: logados leem" on public.avaliacao;
drop policy if exists "avaliacao: quem fez lê" on public.avaliacao;
create policy "avaliacao: quem fez lê" on public.avaliacao for select to authenticated
  using (quem_avaliou = auth.uid());

-- ---------------------------------------------------------------------
-- 3. Perfil inteiro só para a própria pessoa; suspensões só para o moderador
-- ---------------------------------------------------------------------
create or replace function public.meu_perfil() returns setof public.perfil
language sql stable security definer set search_path = public as $$
  select * from perfil where id = auth.uid();
$$;
revoke execute on function public.meu_perfil() from public, anon;
grant execute on function public.meu_perfil() to authenticated;

create or replace function public.contas_suspensas() returns table (id uuid, nome text, foto text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.foto from perfil p where p.suspenso and public.eh_moderador();
$$;
revoke execute on function public.contas_suspensas() from public, anon;
grant execute on function public.contas_suspensas() to authenticated;

-- ---------------------------------------------------------------------
-- 4. Fotos baixadas com login. O dono já podia; as regras dele não mudam.
--    Foto sem perfil (conta excluída ou arquivo sem dono) não abre.
-- ---------------------------------------------------------------------
drop policy if exists "fotos: conta ativa vê a dos perfis" on storage.objects;
create policy "fotos: conta ativa vê a dos perfis" on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and public.conta_ativa()
         and exists (select 1 from public.perfil p where p.id::text || '.jpg' = name));

drop policy if exists "coisas: moderador vê" on storage.objects;
create policy "coisas: moderador vê" on storage.objects for select to authenticated
  using (bucket_id = 'coisas' and public.eh_moderador() and public.conta_ativa());

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- Grava no registro de scripts e confere. Deve mostrar "tudo certo".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('36-preparar') on conflict (script) do nothing;

select case when
      not has_column_privilege('anon', 'public.lugar', 'criado_por', 'SELECT')
  and not has_column_privilege('authenticated', 'public.lugar', 'criado_por', 'SELECT')
  and has_column_privilege('anon', 'public.lugar', 'nome', 'SELECT')
  and (select count(*) = 1 from pg_policies where schemaname = 'public' and tablename = 'avaliacao' and cmd in ('SELECT', 'ALL'))
  and has_table_privilege('authenticated', 'public.nota_perfil', 'SELECT')
  and has_function_privilege('authenticated', 'public.meu_perfil()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.meu_perfil()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.contas_suspensas()', 'EXECUTE')
  and (select count(*) = 2 from pg_policies where schemaname = 'storage'
       and policyname in ('fotos: conta ativa vê a dos perfis', 'coisas: moderador vê'))
  then 'tudo certo' else 'faltou algo' end as resultado;
