-- =====================================================================
-- Lite Caronas: DESFAZER O SCRIPT 36 (só se algo der errado)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Devolve as regras antigas de lugares e avaliações. Nenhum dado é apagado.
-- ATENÇÃO: quem cadastrou cada lugar e quem deu cada nota voltam a poder
-- ser lidos pela consulta ao banco, como era antes.
--
-- As funções novas e as regras das fotos com login ficam: o app novo usa.
-- Se o 38 já foi ligado, as fotos continuam fechadas.
-- =====================================================================
grant select on public.lugar to anon, authenticated;

drop policy if exists "avaliacao: quem fez lê" on public.avaliacao;
drop policy if exists "avaliacao: logados leem" on public.avaliacao;
create policy "avaliacao: logados leem" on public.avaliacao for select to authenticated using (true);

notify pgrst, 'reload schema';
delete from public.banco_versao where script = '36-preparar';

select 'voltou: lugares e avaliações como antes do 36' as resultado;
