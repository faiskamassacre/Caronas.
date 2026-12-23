-- =====================================================================
-- Lite Caronas: QUEM RECUSOU (LC-08.2, UX-11)
-- Cole tudo no SQL Editor do Supabase e toque em "Run". Pode rodar de novo.
-- Antes: faça e confira uma cópia do banco. Precisa do 39 já instalado.
--
-- Muda só o texto e o endereço do aviso de uma recusa feita por uma pessoa:
--   antes:  A reserva foi recusada: Ibirapitanga → Itabuna, 24/12 às 08:00.
--   depois: Caio não aceitou seu pedido de Ubaitaba para Itabuna. Viagem de 24/12 às 08:00.
-- Diz se era pedido, oferta ou contraproposta. Se não der para saber com certeza quem
-- recusou, o texto continua o de antes.
-- Não mudam: os avisos de viagem lotada, pedido atendido, pedido cancelado, aceite,
-- contraproposta e cancelamento, quem recebe cada aviso, e os avisos já escritos.
-- Funciona com o app v78 e com o v79. Para desfazer: 40-voltar.sql
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from pg_proc where proname = 'avisar_reserva' and prosrc like '%valor_txt%') then
    raise exception 'PAROU SEM MUDAR NADA: rode antes o 39-publicar-e-aceitar.sql.';
  end if;
  if (select pg_get_userbyid(proowner) from pg_proc where oid = 'public.avisar_reserva()'::regprocedure) <> current_user then
    raise exception 'PAROU SEM MUDAR NADA: rode este arquivo no SQL Editor do Supabase, com o usuário postgres.';
  end if;
end $$;

create or replace function public.avisar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v viagem;
  viagem_txt text;
  vagas_txt text;
  trecho_txt text := '';
  valor_txt text := ' Valor: ' || texto_do_valor(new.valor_proposto, new.vagas) || '.';
  link text := 'minhas-viagens.html';
  quem text;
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
        primeiro_nome(new.passageiro) || ' pediu ' || vagas_txt || ' na sua viagem ' || viagem_txt || '.' || trecho_txt || valor_txt, link);
    else
      perform criar_aviso(new.passageiro, 'reserva_oferecida',
        primeiro_nome(v.motorista) || ' ofereceu ' || vagas_txt || ' para você: ' || viagem_txt || '.' || trecho_txt || valor_txt, link);
    end if;
    return new;
  end if;

  if new.situacao is not distinct from old.situacao
     and new.contrapropostas_feitas is not distinct from old.contrapropostas_feitas then
    return new;
  end if;

  if new.situacao = 'aceita' then
    perform criar_aviso(v.motorista, 'reserva_aceita',
      primeiro_nome(new.passageiro) || ' aceitou. Reserva confirmada: ' || viagem_txt || '.' || trecho_txt || valor_txt || ' Combine pelo WhatsApp.', link);
    perform criar_aviso(new.passageiro, 'reserva_aceita',
      primeiro_nome(v.motorista) || ' aceitou. Sua vaga está confirmada: ' || viagem_txt || '.' || trecho_txt || valor_txt || ' Combine pelo WhatsApp.', link);

  elsif new.situacao = 'contraproposta' then
    perform criar_aviso(case when new.proposto_por = 'motorista' then new.passageiro else v.motorista end,
      'reserva_contraproposta',
      'Você recebeu uma contraproposta: ' || viagem_txt || '.' || trecho_txt || ' ' ||
      vagas_txt || '.' || valor_txt, link);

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
    -- Só fala em recusa de alguém quando foi mesmo a outra pessoa que tocou em Recusar:
    -- quem está fazendo agora é o lado que devia responder, e nenhum motivo automático foi dado.
    if coalesce(current_setting('caronas.motivo', true), '') = ''
       and auth.uid() = (case when new.proposto_por = 'passageiro' then v.motorista else new.passageiro end) then
      quem := nullif(split_part(trim((select nome from perfil where id = auth.uid())), ' ', 1), '');
    end if;
    if quem is null then
      perform criar_aviso(v.motorista, 'reserva_recusada', 'A reserva foi recusada: ' || viagem_txt || '.', link);
      perform criar_aviso(new.passageiro, 'reserva_recusada', 'A reserva foi recusada: ' || viagem_txt || '.', link);
    else
      perform criar_aviso(
        case when new.proposto_por = 'passageiro' then new.passageiro else v.motorista end,
        'reserva_recusada',
        quem || ' não aceitou ' ||
          case when new.contrapropostas_feitas > 0 then 'sua contraproposta'
               when new.proposto_por = 'passageiro' then 'seu pedido' else 'sua oferta' end ||
          ' de ' || (select nome from lugar where id = coalesce(new.origem, v.origem)) ||
          ' para ' || (select nome from lugar where id = coalesce(new.destino, v.destino)) || '. Viagem de ' ||
          to_char(v.data_hora at time zone 'America/Bahia', 'DD/MM "às" HH24:MI') || '.',
        -- O passageiro cai no cartão da reserva, que tem o botão "Procurar outra carona"
        link || case when new.proposto_por = 'passageiro' then '?recusada=' || new.id else '' end);
    end if;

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

insert into public.banco_versao (script) values ('40-aviso-de-recusa') on conflict (script) do nothing;

commit;

select case when
      exists (select 1 from pg_proc where proname = 'avisar_reserva' and prosrc like '%valor_txt%' and prosrc like '%não aceitou%')
  and exists (select 1 from pg_trigger where tgname = 'reserva_avisar' and tgenabled = 'O')
  and exists (select 1 from public.banco_versao where script = '40-aviso-de-recusa')
  then 'tudo certo' else 'faltou algo' end as resultado;
