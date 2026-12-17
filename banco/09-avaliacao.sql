-- =====================================================================
-- Caronas Itamaraty: conclusão da viagem e avaliação (etapa 9)
-- A viagem conta como concluída 24 horas depois da saída (sem cancelamento).
-- Motorista e passageiro se avaliam com 1 a 5 estrelas, uma vez por reserva,
-- em até 7 dias depois da conclusão. As regras já estão na tabela "avaliacao"
-- (etapa 2); aqui entra a nota média, calculada e não guardada.
-- Cole no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- =====================================================================

create or replace view public.nota_perfil as
select quem_foi_avaliado as perfil,
       round(avg(estrelas), 1) as media,
       count(*)::int as quantidade
from public.avaliacao
where quem_foi_avaliado is not null
group by quem_foi_avaliado;

revoke all on public.nota_perfil from public, anon;
grant select on public.nota_perfil to authenticated;

-- Avaliações não mudam nem são apagadas depois de enviadas
revoke update, delete on public.avaliacao from authenticated;
