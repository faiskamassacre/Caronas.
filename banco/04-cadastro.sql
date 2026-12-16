-- =====================================================================
-- Caronas Itamaraty: cadastro e perfil (etapa 3)
-- Cole no SQL Editor do Supabase e toque em "Run".
-- =====================================================================

-- O perfil só pode ser criado com o aviso de 18 anos e os termos aceitos
drop policy if exists "perfil: cria o seu" on public.perfil;
create policy "perfil: cria o seu" on public.perfil for insert to authenticated
  with check (id = auth.uid() and confirmou_18_em is not null and aceitou_termos_em is not null);

-- Cada pessoa tem um veículo só (o do perfil)
alter table public.veiculo drop constraint if exists veiculo_um_por_dono;
alter table public.veiculo add constraint veiculo_um_por_dono unique (dono);

-- "Excluir minha conta": apaga o login e, junto, perfil, contato, veículo,
-- viagens e pedidos. Avaliações e denúncias feitas pela pessoa ficam sem o nome.
create or replace function public.excluir_minha_conta() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Precisa estar logado.';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke execute on function public.excluir_minha_conta() from public, anon;
grant execute on function public.excluir_minha_conta() to authenticated;

-- Fotos: pasta pública "fotos". Cada pessoa só mexe no próprio arquivo (<id>.jpg).
-- Limite de 300 KB por foto; o app já reduz para cerca de 100 KB antes de enviar.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 307200, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 307200, allowed_mime_types = array['image/jpeg'];

drop policy if exists "fotos: dono envia" on storage.objects;
drop policy if exists "fotos: dono troca" on storage.objects;
drop policy if exists "fotos: dono apaga" on storage.objects;
drop policy if exists "fotos: dono lê" on storage.objects;
create policy "fotos: dono envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and name = auth.uid()::text || '.jpg');
create policy "fotos: dono troca" on storage.objects for update to authenticated
  using (bucket_id = 'fotos' and name = auth.uid()::text || '.jpg')
  with check (bucket_id = 'fotos' and name = auth.uid()::text || '.jpg');
create policy "fotos: dono apaga" on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and name = auth.uid()::text || '.jpg');
create policy "fotos: dono lê" on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and name = auth.uid()::text || '.jpg');
