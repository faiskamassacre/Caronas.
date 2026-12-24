-- =====================================================================
-- Lite Caronas: PRÉVIA DO SCRIPT 41 (só leitura, não muda nada)
-- Cole no SQL Editor do Supabase e toque em "Run".
-- Mostra como as conversas que já existem vão começar quando o 41 entrar.
-- Não mostra nome, texto nem telefone de ninguém.
--
-- O banco nunca guardou quem leu qual mensagem. Só sabe se há um aviso de
-- mensagem pendente e de quando ele é. Por isso o número abaixo é uma
-- estimativa: conta as mensagens recebidas desde o aviso pendente. Pode ficar
-- maior, se a pessoa leu e o app não conseguiu avisar o banco, ou menor, se ela
-- tocou em "Marcar todos como lidos" sem abrir a conversa.
-- =====================================================================
with lados as (
  select r.id as reserva, p.pessoa,
         (select min(a.criado_em) from public.aviso a
          where a.para_quem = p.pessoa and a.tipo = 'mensagem' and not a.lido
            and a.link in ('conversa.html?reserva=' || r.id, 'conversas.html?reserva=' || r.id)) as pendente
  from public.reserva r
  join public.viagem v on v.id = r.viagem
  cross join lateral (values (r.passageiro), (v.motorista)) p(pessoa)
  where exists (select 1 from public.mensagem m where m.reserva = r.id)
),
contas as (
  select l.*, (select count(*) from public.mensagem m
               where m.reserva = l.reserva and m.autor <> l.pessoa and m.criada_em >= l.pendente) as novas
  from lados l
)
select count(distinct reserva)                              as conversas_com_mensagem,
       (select count(*) from public.mensagem)               as mensagens_guardadas,
       count(*) filter (where pendente is null)             as comecam_como_lidas,
       count(*) filter (where novas > 0)                    as comecam_com_nao_lidas,
       coalesce(sum(novas), 0)                              as total_de_nao_lidas,
       coalesce(max(novas), 0)                              as maior_numero_numa_conversa
from contas;
