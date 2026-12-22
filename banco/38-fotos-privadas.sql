-- =====================================================================
-- Lite Caronas: FOTOS SÓ COM LOGIN (LC-06) - PRECISA DE APROVAÇÃO
-- Do jeito que está, este arquivo NÃO muda nada: ele para e avisa.
-- Para valer, troque 'NAO' por 'SIM' na linha marcada abaixo.
--
-- Só depois do 36-preparar.sql E da versão v75 do app aberta nos aparelhos.
--
-- O que muda:
--   As pastas de fotos de perfil e de "Leva pra mim?" deixam de ser
--   públicas. O link direto antigo para de abrir, e o app mostra as fotos
--   usando o login. Nenhuma foto é apagada, movida ou renomeada.
--   Fotos que alguém já baixou ou copiou continuam com essa pessoa.
--
-- Não há arquivo de "voltar": abrir as pastas de novo é uma decisão, não
-- um conserto. Se alguma foto não aparecer, o app usa o desenho padrão.
-- Não rode mais os scripts 04 e 22: eles abririam as pastas de novo.
-- =====================================================================

do $$
declare
  confirmo text := 'NAO';   -- <<< troque NAO por SIM
begin
  if confirmo <> 'SIM' then
    raise exception 'NADA MUDOU: para fechar os links antigos, troque NAO por SIM no começo do arquivo.';
  end if;
  if not exists (select 1 from public.banco_versao where script = '36-preparar')
     or (select count(*) from pg_policies where schemaname = 'storage'
         and policyname in ('fotos: conta ativa vê a dos perfis', 'coisas: moderador vê')) <> 2 then
    raise exception 'PAROU SEM MUDAR NADA: rode antes o 36-preparar.sql.';
  end if;
  update storage.buckets set public = false where id in ('fotos', 'coisas');
  insert into public.banco_versao (script) values ('38-fotos-privadas') on conflict (script) do nothing;
end $$;

select case when not exists (select 1 from storage.buckets where id in ('fotos', 'coisas', 'conversas') and public)
  then 'tudo certo. Agora abra um link antigo de foto sem login: não pode aparecer a foto' else 'faltou algo' end as resultado;
