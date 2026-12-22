-- =====================================================================
-- Lite Caronas: DESFAZER O SCRIPT 33 (só se algo der errado)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- As regras de conta voltam a ser as de antes do 33. Nenhum dado é apagado.
-- Contas já excluídas não voltam. Para religar, rode o 33 de novo.
--
-- Os códigos guardados e a limpeza diária continuam, para o prazo de
-- 12 meses ser cumprido mesmo assim.
-- =====================================================================

-- Apagar a função leva junto o gatilho dela
drop function if exists public.guardar_suspensao() cascade;
drop function if exists public.devolver_suspensao() cascade;
drop function if exists public.conferir_exclusao_do_perfil() cascade;

grant delete on public.perfil to authenticated;
drop policy if exists "perfil: apaga o seu" on public.perfil;
create policy "perfil: apaga o seu" on public.perfil for delete to authenticated using (id = auth.uid());

-- Texto igual ao do 25-travas.sql
create or replace function public.excluir_minha_conta() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Precisa estar logado.';
  end if;
  if exists (
    select 1 from reserva r join viagem v on v.id = r.viagem
    where r.situacao = 'aceita'
      and v.cancelada_em is null
      and v.data_hora > now() - interval '12 hours'
      and (r.passageiro = auth.uid() or v.motorista = auth.uid())
  ) then
    raise exception 'Você tem viagem confirmada marcada. Cancele em Minhas viagens antes de excluir a conta.';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke execute on function public.excluir_minha_conta() from public, anon;
grant execute on function public.excluir_minha_conta() to authenticated;
drop function if exists public.tem_viagem_confirmada(uuid);

delete from public.banco_versao where script = '33-protecao-de-contas';

select case when
      exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'perfil' and policyname = 'perfil: apaga o seu')
  and not exists (select 1 from pg_trigger where tgname in ('conta_guardar_suspensao', 'perfil_devolver_suspensao', 'perfil_conferir_exclusao'))
  and not exists (select 1 from public.banco_versao where script = '33-protecao-de-contas')
  then 'voltou ao que era antes do 33' else 'faltou algo' end as resultado;
