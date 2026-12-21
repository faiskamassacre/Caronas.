-- =====================================================================
-- Lite Caronas: SENHA ENTRE O BANCO E A FUNÇÃO enviar-push
-- (Fase 0.5, pacote 5 — R7)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Pode rodar de novo sem problema. Nenhum dado é apagado.
--
-- O que muda:
--   Hoje qualquer pessoa na internet pode chamar a função enviar-push.
--   Ela já não deixa inventar notificação, mas podia apressar um aviso.
--   Agora o banco cria uma senha longa e guarda numa tabela que só ele e
--   a função conseguem ler. Toda vez que o banco pede um envio, manda a
--   senha junto. A função nova só envia quando a senha confere.
--   Você não precisa copiar nem colar senha nenhuma.
--
-- ORDEM: rode ESTE arquivo primeiro; depois troque o código da função
-- enviar-push no Supabase (passo a passo na conversa).
-- Para desfazer: veja o bloco "COMO VOLTAR ATRÁS" no fim do arquivo.
-- =====================================================================

alter table public.push_chave add column if not exists segredo_banco text;

-- A linha das chaves existe desde que os avisos no celular foram ligados
update public.push_chave
   set segredo_banco = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
 where id = 1 and segredo_banco is null;

create or replace function public.chamar_envio_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  senha text;
begin
  -- Só chama se a pessoa tem algum aparelho ligado e quer esse tipo de aviso agora
  if exists (select 1 from push_inscricao where pessoa = new.para_quem)
     and public.aviso_toca_no_celular(new.para_quem, new.tipo) then
    select segredo_banco into senha from push_chave where id = 1;
    perform net.http_post(
      url := 'https://eqdmpjuhtmdozqjwnbpq.supabase.co/functions/v1/enviar-push',
      body := jsonb_build_object('aviso', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-lite-segredo', coalesce(senha, ''))
    );
  end if;
  return new;
exception when others then
  raise warning 'push não enviado: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.chamar_envio_push() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Grava no registro de scripts e confere. Deve mostrar "tudo certo".
-- ---------------------------------------------------------------------
insert into public.banco_versao (script) values ('29-segredo-push') on conflict (script) do nothing;

select case when
      not exists (select 1 from public.push_chave where id = 1 and coalesce(char_length(segredo_banco), 0) <> 64)
  and not has_table_privilege('authenticated', 'public.push_chave', 'SELECT')
  and not has_table_privilege('anon', 'public.push_chave', 'SELECT')
  and exists (select 1 from pg_proc where proname = 'chamar_envio_push' and prosrc like '%x-lite-segredo%')
  and exists (select 1 from public.banco_versao where script = '29-segredo-push')
  then 'tudo certo' else 'faltou algo' end as resultado;

-- =====================================================================
-- COMO VOLTAR ATRÁS (só se precisar; não rode junto com o resto)
-- =====================================================================
-- Volte o código antigo da função enviar-push no Supabase.
-- A senha pode ficar: a função antiga simplesmente não olha para ela.
-- Trocar a senha (se um dia vazar):
--   update public.push_chave set segredo_banco = replace(gen_random_uuid()::text, '-', '')
--     || replace(gen_random_uuid()::text, '-', '') where id = 1;
