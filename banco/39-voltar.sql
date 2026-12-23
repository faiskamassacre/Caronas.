-- =====================================================================
-- Lite Caronas: DESFAZER O SCRIPT 39 (só se algo der errado)
-- Cole tudo no SQL Editor do Supabase e toque em "Run".
-- Nenhuma viagem, reserva ou aviso é apagado. Avisos já escritos ficam.
--
-- Os números de envio (tabela envio_viagem) FICAM guardados de propósito:
-- se o 39 for rodado de novo, um envio antigo continua reconhecido.
-- Não apague essa tabela. Sem ela, repetir um envio antigo cria outra viagem.
--
-- A v78 do app continua funcionando sem o 39, mas sem as duas proteções
-- do banco: publicar de novo pode repetir a viagem, e o aceite volta a ser
-- conferido só pelo app. Se for voltar também o app, a ordem não importa.
-- =====================================================================
begin;

do $$
begin
  if to_regclass('public.envio_viagem') is null then
    raise exception 'PAROU SEM MUDAR NADA: o 39 não foi instalado, ou a tabela envio_viagem sumiu. Antes de continuar, recupere essa tabela da cópia do banco.';
  end if;
end $$;

drop function if exists public.publicar_viagem(uuid, text, text, text, bigint, bigint, bigint[], timestamptz, int, text, numeric, boolean, text);
drop function if exists public.aceitar_reserva(bigint, numeric, int, bigint, bigint);

-- Os avisos como estavam no 32
create or replace function public.avisar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  viagem_txt text;
  vagas_txt text;
  trecho_txt text := '';
  link text := 'minhas-viagens.html';
begin
  select * into v from viagem where id = new.viagem;
  viagem_txt := texto_da_viagem(v);
  vagas_txt := new.vagas || case when new.vagas = 1 then ' vaga' else ' vagas' end;
  -- Só fala do trecho quando a pessoa não vai na viagem inteira
  if coalesce(new.origem, v.origem) <> v.origem or coalesce(new.destino, v.destino) <> v.destino then
    trecho_txt := ' Trecho: ' || (select nome from lugar where id = coalesce(new.origem, v.origem)) || ' → ' ||
                  (select nome from lugar where id = coalesce(new.destino, v.destino)) || '.';
  end if;

  if tg_op = 'INSERT' then
    if new.proposto_por = 'passageiro' then
      perform criar_aviso(v.motorista, 'reserva_pedida',
        primeiro_nome(new.passageiro) || ' pediu ' || vagas_txt || ' na sua viagem ' || viagem_txt || '.' || trecho_txt, link);
    else
      perform criar_aviso(new.passageiro, 'reserva_oferecida',
        primeiro_nome(v.motorista) || ' ofereceu ' || vagas_txt || ' para você: ' || viagem_txt || '.' || trecho_txt, link);
    end if;
    return new;
  end if;

  if new.situacao is not distinct from old.situacao
     and new.contrapropostas_feitas is not distinct from old.contrapropostas_feitas then
    return new;
  end if;

  if new.situacao = 'aceita' then
    perform criar_aviso(v.motorista, 'reserva_aceita',
      primeiro_nome(new.passageiro) || ' aceitou. Reserva confirmada: ' || viagem_txt || '. Combine pelo WhatsApp.', link);
    perform criar_aviso(new.passageiro, 'reserva_aceita',
      primeiro_nome(v.motorista) || ' aceitou. Sua vaga está confirmada: ' || viagem_txt || '. Combine pelo WhatsApp.', link);

  elsif new.situacao = 'contraproposta' then
    perform criar_aviso(case when new.proposto_por = 'motorista' then new.passageiro else v.motorista end,
      'reserva_contraproposta',
      'Você recebeu uma contraproposta de ' ||
      coalesce('R$ ' || replace(to_char(new.valor_proposto, 'FM999990.00'), '.', ','), 'valor a combinar') ||
      ' por vaga: ' || viagem_txt || '.', link);

  elsif new.situacao = 'recusada' and current_setting('caronas.motivo', true) = 'lotou' then
    perform criar_aviso(new.passageiro, 'reserva_recusada',
      'A viagem lotou antes da sua reserva ser aceita: ' || viagem_txt || '. Procure outra carona no mural.', 'mural.html?tipo=viagens');

  elsif new.situacao = 'recusada' and current_setting('caronas.motivo', true) = 'pedido_atendido' then
    perform criar_aviso(v.motorista, 'reserva_recusada',
      primeiro_nome(new.passageiro) || ' já conseguiu carona com outra pessoa. Sua oferta foi encerrada: ' || viagem_txt || '.', link);

  elsif new.situacao = 'recusada' and current_setting('caronas.motivo', true) = 'pedido_cancelado' then
    perform criar_aviso(v.motorista, 'reserva_recusada',
      primeiro_nome(new.passageiro) || ' cancelou o pedido de carona. Sua oferta foi encerrada: ' || viagem_txt || '.', link);

  elsif new.situacao = 'recusada' then
    perform criar_aviso(v.motorista, 'reserva_recusada', 'A reserva foi recusada: ' || viagem_txt || '.', link);
    perform criar_aviso(new.passageiro, 'reserva_recusada', 'A reserva foi recusada: ' || viagem_txt || '.', link);

  elsif new.situacao = 'cancelada' then
    -- Avisa quem NÃO cancelou (também quando o moderador suspende uma conta)
    if new.cancelada_por = v.motorista then
      perform criar_aviso(new.passageiro, 'reserva_cancelada',
        primeiro_nome(v.motorista) || ' cancelou: ' || viagem_txt || '. Procure outra carona no mural.', 'mural.html?tipo=viagens');
    else
      perform criar_aviso(v.motorista, 'reserva_cancelada',
        primeiro_nome(new.passageiro) || ' cancelou a reserva: ' || viagem_txt || '. A vaga voltou para o mural.', link);
    end if;

  elsif new.situacao = 'nao_apareceu' then
    perform criar_aviso(new.faltou, 'nao_apareceu',
      'Marcaram que você não apareceu: ' || viagem_txt || '. Isso conta no seu nível de cancelamento.', link);
  end if;
  return new;
end;
$$;
revoke execute on function public.avisar_reserva() from public, anon, authenticated;

drop function if exists public.texto_do_valor(numeric, int);
delete from public.banco_versao where script = '39-publicar-e-aceitar';

commit;

notify pgrst, 'reload schema';

select case when not exists (select 1 from pg_proc where proname in ('publicar_viagem', 'aceitar_reserva', 'texto_do_valor') and pronamespace = 'public'::regnamespace)
  and exists (select 1 from pg_proc where proname = 'avisar_reserva' and prosrc not like '%valor_txt%')
  then 'voltou. Números de envio guardados: ' || (select count(*) from public.envio_viagem) else 'faltou algo' end as resultado;
