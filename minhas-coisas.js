// Minhas viagens, parte das coisas ("Leva pra mim?").
//   - Coisas que vou levar: telefones, "Entreguei", desistir
//   - Coisas que mandei: esperando alguém / quem vai levar, cancelar
//   - Avaliar depois da entrega (até 8 dias)
//   - Passadas: entregues e canceladas dos últimos 30 dias
// Usa as ajudas de minhas-viagens.js (texto, botao, caixaDeBotoes, cartaoComPessoa...).

const TAMANHO_DA_COISA = { pequeno: 'Pequeno', medio: 'Médio', grande: 'Grande' };

async function carregarCoisas(agora) {
  const ha30dias = new Date(agora.getTime() - 30 * 86400000);
  const meuId = eu.usuario.id;
  const [rc, ra] = await Promise.all([
    banco.from('encomenda')
      .select('*, quem_manda:perfil!encomenda_remetente_fkey(id, nome, foto), quem_leva:perfil!encomenda_motorista_fkey(id, nome, foto)')
      .or('remetente.eq.' + meuId + ',motorista.eq.' + meuId)
      .gte('criada_em', new Date(agora.getTime() - 60 * 86400000).toISOString())
      .order('data')
      .limit(150),
    banco.from('avaliacao')
      .select('encomenda, estrelas')
      .eq('quem_avaliou', meuId)
      .not('encomenda', 'is', null)
  ]);
  if (rc.error) throw rc.error;
  if (ra.error) throw ra.error;
  const notas = {};
  ra.data.forEach(function (a) { notas[a.encomenda] = a.estrelas; });
  const hoje = dataLocal(agora);

  rc.data.forEach(function (c) {
    const souQuemLeva = c.motorista === meuId;
    const venceu = c.data < hoje;
    let grupo = null;
    if (c.situacao === 'aceita' && souQuemLeva) grupo = 'levar';
    else if (c.situacao === 'aceita' || (c.situacao === 'aberta' && !venceu)) grupo = c.remetente === meuId ? 'mandei' : null;
    else if (c.situacao === 'entregue' && !notas[c.id] &&
             agora <= new Date(new Date(c.entregue_em).getTime() + 8 * 86400000)) grupo = 'avaliar';
    else if (new Date(c.entregue_em || c.criada_em) > ha30dias) grupo = 'passadas';
    if (grupo) $('lista-' + grupo).appendChild(cartaoCoisa(c, grupo, souQuemLeva, notas[c.id]));
  });
}

function cartaoCoisa(c, grupo, souQuemLeva, minhaNota) {
  const outra = souQuemLeva ? c.quem_manda : c.quem_leva;
  const li = outra
    ? cartaoComPessoa(outra, souQuemLeva ? 'Quem mandou' : 'Vai levar')
    : cartaoComPessoa(null);

  const linhaCoisa = document.createElement('div');
  linhaCoisa.className = 'coisa-linha';
  linhaCoisa.appendChild(miniaturaDaCoisa(c));
  const textos = document.createElement('div');
  texto(textos, 'cartao-rota', c.descricao);
  texto(textos, 'cartao-info', nomeDoLugar(c.origem) + ' → ' + nomeDoLugar(c.destino));
  texto(textos, 'cartao-info', TAMANHO_DA_COISA[c.tamanho] + ' · até ' +
    new Date(c.data + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }));
  linhaCoisa.appendChild(textos);
  li.appendChild(linhaCoisa);
  texto(li, 'cartao-info', 'Entregar para ' + c.quem_recebe + (c.onde_entregar ? ' · ' + c.onde_entregar : ''));
  texto(li, 'cartao-preco', c.valor != null ? dinheiro(c.valor) + ', em mãos ou Pix' : 'Valor a combinar');

  if (grupo === 'levar') {
    const caixa = caixaDeBotoes(li);
    caixa.appendChild(botao(['circle-check', 'Entreguei'], 'botao-ok', function () { entreguei(c); }));
    caixa.appendChild(botao(['phone', 'WhatsApp de quem mandou'], 'botao-ok botao-whatsapp', function () { chamarNoWhatsApp(c, 'remetente'); }));
    caixa.appendChild(botao(['phone', 'WhatsApp de quem recebe'], 'botao-secundario', function () { chamarNoWhatsApp(c, 'quem_recebe'); }));
    const gps = botaoDoGps(c.destino, lugares, c.onde_entregar, 'botao-secundario botao-gps');
    if (gps) caixa.appendChild(gps);
    caixa.appendChild(botao('Não vou mais levar', 'botao-perigo', function () { cancelarCoisa(c, true); }));
  }

  if (grupo === 'mandei') {
    if (c.situacao === 'aberta') {
      texto(li, 'cartao-situacao', 'Esperando alguém tocar em "Eu levo".');
    } else {
      texto(li, 'cartao-situacao', (outra ? outra.nome.split(' ')[0] : 'Alguém') + ' vai levar. Combine onde entregar a coisa.');
    }
    const caixa = caixaDeBotoes(li);
    if (c.situacao === 'aceita') {
      caixa.appendChild(botao(['phone', 'WhatsApp de quem vai levar'], 'botao-ok botao-whatsapp', function () { chamarNoWhatsApp(c, 'motorista'); }));
    }
    caixa.appendChild(botao('Cancelar pedido', 'botao-perigo', function () { cancelarCoisa(c, false); }));
  }

  if (grupo === 'avaliar') {
    texto(li, 'cartao-situacao', 'Entregue ✅');
    if (outra) {
      li.appendChild(formularioDeEstrelas(null, outra, true, async function (estrelas) {
        const { error } = await banco.rpc('avaliar_coisa', { p_encomenda: c.id, p_estrelas: estrelas });
        if (error) throw error;
      }));
    }
  }

  if (grupo === 'passadas') {
    let situacao;
    if (c.situacao === 'entregue') situacao = 'Entregue ✅' + (minhaNota ? ' · Você deu ' + '★'.repeat(minhaNota) : '');
    else if (c.situacao === 'cancelada') situacao = 'Cancelado';
    else situacao = 'Ninguém levou até o dia escolhido';
    texto(li, 'cartao-situacao', situacao);
  }
  return li;
}

async function chamarNoWhatsApp(c, quem) {
  try {
    const { data, error } = await banco.rpc('contatos_da_coisa', { p_encomenda: c.id });
    if (error) throw error;
    const contatos = data && data[0];
    const telefone = contatos && contatos[quem];
    if (!telefone) { mostrarAviso('Sem telefone', 'Não achei o telefone dessa pessoa.'); return; }
    const meuNome = eu.perfil.nome.split(' ')[0];
    const coisa = '"' + c.descricao + '" (' + nomeDoLugar(c.origem) + ' → ' + nomeDoLugar(c.destino) + ')';
    let mensagem;
    if (quem === 'quem_recebe') {
      mensagem = 'Oi, ' + c.quem_recebe.split(' ')[0] + '! Aqui é ' + meuNome + ', do Lite Caronas. Estou levando ' + coisa +
        ' para você' + (c.quem_manda ? ', mandado por ' + c.quem_manda.nome.split(' ')[0] : '') + '. Onde posso entregar?';
    } else if (quem === 'remetente') {
      mensagem = 'Oi! Aqui é ' + meuNome + ', do Lite Caronas. Vou levar ' + coisa + '. Onde e que horas pego com você?';
    } else {
      mensagem = 'Oi! Aqui é ' + meuNome + ', do Lite Caronas. Obrigado por levar ' + coisa + '. Onde e que horas te entrego?';
    }
    abrirWhatsApp(telefone, mensagem);
  } catch (erro) {
    mostrarErro(erro);
  }
}

async function entreguei(c) {
  const certeza = await mostrarAviso('Entregou?', 'Confirme só depois de entregar "' + c.descricao + '" para ' + c.quem_recebe + '.\nQuem mandou vai receber uma notificação.',
    [{ texto: 'Sim, entreguei', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  chamar('entreguei_coisa', { p_encomenda: c.id }, 'Obrigado! Quem mandou já foi avisado. Agora vocês podem se avaliar.');
}

async function cancelarCoisa(c, souQuemLeva) {
  const certeza = await mostrarAviso(souQuemLeva ? 'Não vai mais levar?' : 'Cancelar o pedido?',
    souQuemLeva ? 'Quem mandou vai ser avisado e o pedido volta para o mural.'
                : 'O pedido sai do mural' + (c.situacao === 'aceita' ? ' e quem ia levar vai ser avisado.' : '.'),
    [{ texto: souQuemLeva ? 'Sim, não vou levar' : 'Sim, cancelar', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  chamar('cancelar_coisa', { p_encomenda: c.id }, souQuemLeva ? 'Pronto. O pedido voltou para o mural.' : 'Pedido cancelado.');
}
