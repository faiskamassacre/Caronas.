// Minhas viagens: tudo o que é meu, como motorista e como passageiro.
//   - reservas esperando minha resposta (aceitar, contraproposta, recusar)
//   - viagens que vou dirigir (compartilhar, cancelar viagem)
//   - reservas confirmadas (WhatsApp, compartilhar, cancelar)
//   - esperando a outra pessoa (desistir)
//   - meus pedidos no mural (cancelar pedido)
//   - avaliar (estrelas, de 24 horas até 8 dias depois da saída)
//   - passadas (não apareceu, até 24 horas depois)

const $ = function (id) { return document.getElementById(id); };
const NOMES_VEICULO = { carro: 'Carro', moto: 'Moto', caminhonete: 'Caminhonete' };
const GRUPOS = ['responder', 'avaliar', 'dirigir', 'levar', 'aceitas', 'esperando', 'pedidos', 'mandei', 'passadas'];

let eu = null;
let lugares = [];
let niveis = {};
let minhasNotas = {}; // { idDaReserva: estrelas que eu dei }

function nomeDoLugar(id) {
  const l = lugares.find(function (x) { return x.id === id; });
  return l ? l.nome : '?';
}
function primeiroNome(pessoa) { return pessoa && pessoa.nome ? pessoa.nome.split(' ')[0] : 'a outra pessoa'; }
function textoVeiculo(vei) {
  return vei ? [NOMES_VEICULO[vei.tipo], vei.modelo, vei.cor].filter(Boolean).join(' · ') : '';
}

async function comecar() {
  mostrarSituacaoDaLista('Carregando...');
  try {
    if (!eu) eu = await exigirCadastro();
    if (!eu) return;
    porFoto($('minha-foto'), eu.perfil.foto);
    if (!lugares.length) lugares = await carregarLugares();
    await lerTudo();
    irParaOCartaoPedido();
  } catch (erro) {
    console.error(erro);
    mostrarSituacaoDaLista(navigator.onLine ? 'Não consegui carregar suas viagens agora.'
      : 'Sem internet agora. Quando o sinal voltar, suas viagens carregam sozinhas.', true);
  }
}
$('tentar').addEventListener('click', comecar);
window.addEventListener('online', function () { if (!$('tentar').hidden) comecar(); });
comecar();

$('nova').addEventListener('click', async function () {
  const ir = await mostrarAviso('O que você quer fazer?', '', [
    { texto: 'Oferecer carona', valor: 'viagem-nova.html', principal: true, icone: 'car' },
    { texto: 'Publicar pedido', valor: 'pedido-novo.html', icone: 'clipboard-list' },
    { texto: 'Procurar carona', valor: 'mural.html?tipo=viagens', icone: 'search' },
    { texto: 'Voltar', valor: false }
  ]);
  if (ir) location.href = ir;
});

// minhas-viagens.html?pedido=ID ou ?recusada=ID (reserva): leva até aquele cartão, uma vez
let cartaoJaMostrado = false;
function irParaOCartaoPedido() {
  const q = new URLSearchParams(location.search);
  const qual = ['pedido', 'recusada'].find(function (k) { return /^\d+$/.test(q.get(k) || ''); });
  if (!qual || cartaoJaMostrado) return;
  cartaoJaMostrado = true;
  const cartao = document.getElementById((qual === 'pedido' ? 'pedido-' : 'reserva-') + q.get(qual));
  if (!cartao) {
    if (qual === 'pedido') mostrarAviso('Pedido encerrado', 'Esse pedido não está mais aberto. Veja abaixo as suas viagens e reservas.');
    return;
  }
  cartao.classList.add('cartao-apontado');
  cartao.tabIndex = -1;
  cartao.focus({ preventScroll: true });
  cartao.scrollIntoView({ block: 'center' });
}

function mostrarSituacaoDaLista(frase, falhou) {
  $('carregando').textContent = frase;
  $('situacao-da-lista').hidden = !frase;
  $('tentar').hidden = !falhou;
}

// Atualiza a lista depois de uma ação. Se a leitura falhar, a lista de antes continua na tela, com
// "Tentar de novo". Devolve true se leu. doBanco: não aceita a resposta guardada no aparelho.
async function carregar(doBanco) {
  try {
    await lerTudo(doBanco === true);
    return true;
  } catch (erro) {
    console.error(erro);
    mostrarSituacaoDaLista('Não consegui atualizar a lista. Ela pode estar desatualizada.', true);
    return false;
  }
}

async function lerTudo(doBanco) {
  const ler = doBanco ? lerDoBancoAgora : function (consulta) { return consulta; };
  const agora = new Date();
  const ha30dias = new Date(agora.getTime() - 30 * 86400000);
  const [rr, rv, rp, ra] = await Promise.all([
    ler(banco.from('reserva')
      .select('*, passageiro_perfil:perfil!reserva_passageiro_fkey(id, nome, foto), pedido:pedido_mural(origem, destino), ' +
              'viagem(id, motorista, origem, destino, data_hora, ponto_encontro, cancelada_em, perfil(id, nome, foto), veiculo(tipo, modelo, cor))')
      .order('criada_em', { ascending: false })
      .limit(150)),
    ler(banco.from('viagem')
      .select('id, origem, destino, paradas, data_hora, vagas_total, vagas_livres, preco_vaga, ponto_encontro, cancelada_em, veiculo(tipo, modelo, cor)')
      .eq('motorista', eu.usuario.id)
      .gte('data_hora', ha30dias.toISOString())
      .order('data_hora')),
    ler(banco.from('pedido_mural')
      .select('*')
      .eq('passageiro', eu.usuario.id)
      .eq('situacao', 'aberto')
      .gte('data', dataLocal(agora))
      .order('data')),
    ler(banco.from('avaliacao')
      .select('reserva, estrelas')
      .eq('quem_avaliou', eu.usuario.id))
  ]);
  if (rr.error) throw rr.error;
  if (rv.error) throw rv.error;
  if (rp.error) throw rp.error;
  if (ra.error) throw ra.error;
  minhasNotas = {};
  ra.data.forEach(function (a) { minhasNotas[a.reserva] = a.estrelas; });

  const reservas = rr.data.filter(function (r) { return r.viagem && new Date(r.viagem.data_hora) > ha30dias; });
  niveis = await carregarNiveis(reservas.map(function (r) {
    return r.viagem.motorista === eu.usuario.id ? r.passageiro : r.viagem.motorista;
  }));

  GRUPOS.forEach(function (k) { $('lista-' + k).innerHTML = ''; });

  // Reservas
  reservas.forEach(function (r) {
    const grupo = grupoDaReserva(r, agora);
    $('lista-' + grupo).appendChild(cartaoReserva(r, r.viagem.motorista === eu.usuario.id, grupo));
  });
  reservasNaTela = reservas;
  marcarProximoPrazo();

  // Viagens que vou dirigir
  rv.data.forEach(function (v) {
    if (v.cancelada_em || new Date(v.data_hora) < agora) return;
    const passageiros = reservas.filter(function (r) { return r.viagem.id === v.id && r.situacao === 'aceita'; });
    $('lista-dirigir').appendChild(cartaoMinhaViagem(v, passageiros));
  });

  // Meus pedidos abertos
  rp.data.forEach(function (p) { $('lista-pedidos').appendChild(cartaoPedido(p)); });

  // Coisas que vou levar e que mandei (minhas-coisas.js). Se falhar, o resto continua.
  try {
    await carregarCoisas(agora);
  } catch (erro) {
    console.log('coisas:', erro);
  }

  $('apresentacao').hidden = mostrarSecoes() > 0;
  $('para-avaliar').hidden = false;   // o Histórico fica sempre à mão
  mostrarSituacaoDaLista('');
}

function grupoDaReserva(r, agora) {
  const souMotorista = r.viagem.motorista === eu.usuario.id;
  const futura = new Date(r.viagem.data_hora) > agora && !r.viagem.cancelada_em;
  if (futura && (r.situacao === 'pendente' || r.situacao === 'contraproposta')) {
    return r.proposto_por !== (souMotorista ? 'motorista' : 'passageiro') ? 'responder' : 'esperando';
  }
  if (futura && r.situacao === 'aceita') return 'aceitas';
  return podeAvaliar(r, agora) && !minhasNotas[r.id] ? 'avaliar' : 'passadas';
}

// Mostra só as seções com cartão. Devolve quantos cartões há ao todo.
function mostrarSecoes() {
  let total = 0;
  GRUPOS.forEach(function (k) {
    const n = $('lista-' + k).children.length;
    $('secao-' + k).hidden = !n;
    total += n;
  });
  return total;
}

// A avaliação pode abrir ou fechar com a tela aberta. Só o cartão daquela viagem muda: o que a pessoa
// estiver escrevendo nos outros continua lá.
let reservasNaTela = [];
let relogioDoPrazo = null;
function marcarProximoPrazo() {
  clearTimeout(relogioDoPrazo);
  const agora = Date.now();
  const limites = [];
  reservasNaTela.forEach(function (r) {
    const prazo = !minhasNotas[r.id] && prazoDaAvaliacao(r);
    if (prazo) limites.push(prazo.abre, prazo.fecha + 1);   // no próprio fim ainda pode
  });
  const falta = Math.min.apply(null, limites.filter(function (t) { return t > agora; })) - agora;
  if (falta < 86400000) relogioDoPrazo = setTimeout(conferirPrazos, falta);
}
function conferirPrazos() {
  const agora = new Date();
  reservasNaTela.forEach(function (r) {
    if (!prazoDaAvaliacao(r)) return;
    const cartao = $('reserva-' + r.id);
    const grupo = grupoDaReserva(r, agora);
    if (!cartao || (grupo !== 'avaliar' && grupo !== 'passadas') || cartao.parentElement === $('lista-' + grupo)) return;
    cartao.remove();
    $('lista-' + grupo).prepend(cartaoReserva(r, r.viagem.motorista === eu.usuario.id, grupo));
  });
  mostrarSecoes();
  marcarProximoPrazo();
}
document.addEventListener('visibilitychange', function () { if (!document.hidden) conferirPrazos(); });
quandoVoltarInteira(function () { conferirPrazos(); conferirNotas(); });

// A nota pode ter sido dada no Histórico, e a média das pessoas pode ter mudado. Como em
// conferirPrazos, só muda o que é preciso.
async function conferirNotas() {
  if (!eu || !reservasNaTela.length) return;
  try {
    const { data, error } = await lerDoBancoAgora(banco.from('avaliacao').select('reserva, estrelas').eq('quem_avaliou', eu.usuario.id));
    if (error) throw error;
    data.forEach(function (a) { minhasNotas[a.reserva] = a.estrelas; });
    conferirPrazos();
    Object.assign(niveis, await carregarNiveis(reservasNaTela.map(function (r) {
      return r.viagem.motorista === eu.usuario.id ? r.passageiro : r.viagem.motorista;
    }), true));
    reservasNaTela.forEach(function (r) {
      const legenda = document.querySelector('#reserva-' + r.id + ' .lc-pessoa small');
      if (legenda) porLegenda(legenda, r, r.viagem.motorista === eu.usuario.id);
    });
  } catch (erro) { console.log(erro); }   // a lista de antes continua, e o banco recusa nota repetida
}

// ---------- Partes comuns dos cartões ----------

function cartaoComPessoa(pessoa, legenda) {
  const li = document.createElement('li');
  li.className = 'cartao';
  if (!pessoa) return li;
  const a = document.createElement('a');
  a.className = 'cartao-pessoa';
  a.href = 'perfil.html?id=' + pessoa.id;
  const foto = document.createElement('img');
  foto.className = 'foto-pequena';
  porFoto(foto, pessoa.foto);
  foto.alt = '';
  const nomes = document.createElement('span');
  const nome = document.createElement('strong');
  nome.textContent = pessoa.nome;
  const sub = document.createElement('small');
  sub.textContent = legenda;
  nomes.appendChild(nome);
  nomes.appendChild(sub);
  a.appendChild(foto);
  a.appendChild(nomes);
  li.appendChild(a);
  return li;
}

function texto(pai, classe, t) {
  const p = document.createElement('p');
  p.className = classe;
  p.textContent = t;
  pai.appendChild(p);
  return p;
}

function botao(rotulo, classe, acao, tipo) {
  const b = document.createElement('button');
  b.type = tipo || 'button';
  b.className = classe;
  // rotulo pode ser um texto ou [ícone, texto]
  if (Array.isArray(rotulo)) comIcone(b, rotulo[0], rotulo[1]); else b.textContent = rotulo;
  if (acao) b.addEventListener('click', acao);
  return b;
}

function caixaDeBotoes(pai) {
  const caixa = document.createElement('div');
  caixa.className = 'lista-botoes botoes-resposta';
  pai.appendChild(caixa);
  return caixa;
}

// O ponto de encontro da viagem é na saída: quem embarca no caminho combina outro
function textoDoEmbarque(v, trecho) {
  return trecho.embarcaNoCaminho
    ? 'Embarque em ' + nomeDoLugar(trecho.origem) + ': combine o ponto e a hora na conversa'
    : 'Ponto de encontro: ' + (v.ponto_encontro || 'a combinar');
}

// ---------- Cartão de reserva ----------

function porLegenda(onde, r, souMotorista) {
  const outra = souMotorista ? r.passageiro_perfil : r.viagem.perfil;
  porNota(onde, niveis[outra && outra.id], true);
  if (souMotorista) onde.append(' · Passageiro');
}

// Rota à esquerda; hora e dia à direita. Vale para reservas, viagens e pedidos.
function rotaEQuando(rota, hora, dia) {
  const linha = document.createElement('div');
  linha.className = 'lc-linha';
  const lado = document.createElement('div');
  lado.className = 'lc-lado';
  texto(lado, 'lc-hora', hora);
  texto(lado, '', dia);
  linha.append(blocoDaRota(nomeDoLugar(rota.origem), nomeDoLugar(rota.destino)), lado);
  return linha;
}
function divisa() {
  const hr = document.createElement('hr');
  hr.className = 'lc-divisa';
  return hr;
}
// "2 vagas × R$ 12" e "Total de R$ 24". Zero combinado é "Sem rateio"; sem valor, "A combinar"
function contaDaReserva(r) {
  const linha = document.createElement('p');
  linha.className = 'vt-conta';
  const conta = document.createElement('span');
  const total = document.createElement('strong');
  const temValor = Number(r.valor_proposto) > 0;
  conta.textContent = textoDasVagas(r.vagas) + (temValor ? ' × ' + rateioCurto(r.valor_proposto) : '');
  total.textContent = temValor ? 'Total de ' + rateioCurto(totalDoRateio(r.valor_proposto, r.vagas)) : rateioCurto(r.valor_proposto);
  linha.append(conta, total);
  return linha;
}
function doisBotoes(pai) {
  const caixa = document.createElement('div');
  caixa.className = 'vt-dois';
  pai.appendChild(caixa);
  return caixa;
}
// O que fica embaixo do cartão, separado das ações principais
function embaixo(li) {
  const caixa = document.createElement('div');
  caixa.className = 'vt-embaixo';
  li.appendChild(caixa);
  return caixa;
}

function cartaoReserva(r, souMotorista, grupo) {
  const v = r.viagem;
  const outra = souMotorista ? r.passageiro_perfil : v.perfil;
  if (grupo === 'avaliar') return linhaParaAvaliar(r, outra);
  const li = document.createElement('li');
  li.id = 'reserva-' + r.id;
  const cartao = document.createElement('div');
  cartao.className = 'lc-cartao';
  li.appendChild(cartao);

  cartao.appendChild(rotaEQuando(v, new Date(v.data_hora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), diaDaSemanaCurto(v.data_hora)));
  // Quem não vai na viagem inteira: mostra onde embarca e onde desce
  const trecho = trechoDaReserva(r);
  if (trecho.parcial) {
    texto(cartao, 'vt-nota vt-destaque', (souMotorista ? 'Trecho do passageiro: ' : 'Seu trecho: ') +
      nomeDoLugar(trecho.origem) + ' → ' + nomeDoLugar(trecho.destino));
  }
  if (r.situacao === 'aceita' && trecho.embarcaNoCaminho) texto(cartao, 'vt-nota', textoDoEmbarque(v, trecho));

  if (outra) {
    cartao.appendChild(divisa());
    const pessoa = document.createElement('a');
    pessoa.className = 'lc-pessoa';
    pessoa.href = 'perfil.html?id=' + outra.id;
    pessoa.innerHTML = '<img alt="" width="50" height="50"><span><strong></strong><small></small></span>';
    porFoto(pessoa.querySelector('img'), outra.foto);
    pessoa.querySelector('strong').textContent = outra.nome;
    porLegenda(pessoa.querySelector('small'), r, souMotorista);
    cartao.appendChild(pessoa);
  }
  cartao.appendChild(divisa());
  cartao.appendChild(contaDaReserva(r));
  if (r.observacoes) texto(cartao, 'vt-nota', '“' + r.observacoes + '”');
  if (r.situacao === 'contraproposta') {
    texto(cartao, 'vt-nota', (grupo === 'responder' ? primeiroNome(outra) + ' fez' : 'Você fez') + ' uma contraproposta.');
  }

  if (grupo === 'esperando') texto(cartao, 'vt-nota', 'Esperando ' + primeiroNome(outra) + ' responder.');
  if (grupo === 'passadas') {
    texto(cartao, 'vt-nota vt-destaque', situacaoPassada(r));
    const recado = !minhasNotas[r.id] && textoDoPrazo(r);
    if (recado) texto(cartao, 'vt-nota prazo-da-avaliacao', recado);
  }

  if (grupo === 'responder') botoesDeResposta(r, li, cartao);

  if (grupo === 'aceitas') {
    const dois = doisBotoes(cartao);
    dois.appendChild(botao(['shield', 'Segurança'], 'lc-botao lc-contornado', function () { abrirSeguranca(r, souMotorista, outra); }));
    dois.appendChild(botao(['message-circle', 'Conversar'], 'lc-botao lc-amarelo', function () { location.href = 'conversas.html?reserva=' + r.id; }));
    embaixo(li).appendChild(botao(['circle-x', 'Cancelar reserva'], 'lc-texto', function () { cancelarReserva(r, true); }));
  }

  if (grupo === 'esperando') {
    embaixo(li).appendChild(botao(['circle-x', souMotorista ? 'Retirar oferta' : 'Desistir do pedido'], 'lc-texto',
      function () { cancelarReserva(r, false); }));
  }

  // O motorista não aceitou o meu pedido: o próximo passo é procurar outra, no mesmo trecho e dia
  if (r.situacao === 'recusada' && !souMotorista && r.proposto_por === 'passageiro' && new Date(v.data_hora) > new Date()) {
    const outraCarona = document.createElement('a');
    outraCarona.className = 'botao-secundario botao-link';
    outraCarona.href = 'mural.html?tipo=viagens&origem=' + trecho.origem + '&destino=' + trecho.destino +
      '&data=' + dataLocal(new Date(v.data_hora));
    comIcone(outraCarona, 'search', 'Procurar outra carona');
    caixaDeBotoes(cartao).appendChild(outraCarona);
  }

  if (grupo === 'passadas' && r.situacao === 'aceita') {
    const saida = new Date(v.data_hora);
    // Durante a viagem (até 24 horas depois da saída) a segurança continua à mão
    const recente = new Date() <= new Date(saida.getTime() + 24 * 3600000);
    const caixa = recente && !v.cancelada_em ? doisBotoes(cartao) : null;
    if (caixa) caixa.appendChild(botao(['shield', 'Segurança'], 'lc-botao lc-contornado', function () { abrirSeguranca(r, souMotorista, outra); }));
    // Conversa de viagens que já passaram: só para ler
    const ver = document.createElement('a');
    ver.className = caixa ? 'lc-botao lc-contornado' : 'lc-texto';
    ver.href = 'conversas.html?reserva=' + r.id;
    comIcone(ver, 'message-circle', caixa ? 'Conversa' : 'Ver a conversa');
    (caixa || cartao).appendChild(ver);
    if (recente && new Date() >= saida) {
      embaixo(li).appendChild(botao(['user-x', (souMotorista ? primeiroNome(outra) : 'O motorista') + ' não apareceu'], 'lc-texto',
        function () { naoApareceu(r, outra); }));
    }
  }
  return li;
}

// "Para avaliar": a linha abre o Histórico com o painel da nota daquela reserva
function linhaParaAvaliar(r, outra) {
  const li = document.createElement('li');
  li.id = 'reserva-' + r.id;
  const trecho = trechoDaReserva(r);
  const a = document.createElement('a');
  a.className = 'vt-atalho';
  a.href = 'historico-viagens.html?avaliar=' + r.id;
  a.innerHTML = '<span class="vt-bola vt-estrela">' + icone('estrela-cheia') + '</span><span><strong></strong><small></small></span>' + icone('chevron-right');
  a.querySelector('strong').textContent = nomeDoLugar(trecho.origem) + ' a ' + nomeDoLugar(trecho.destino);
  a.querySelector('small').textContent = diaEMes(r.viagem.data_hora) + ' · Avaliar ' + primeiroNome(outra);
  li.appendChild(a);
  return li;
}

// ---------- Segurança e confiança ----------
// Tudo sem custo: o WhatsApp abre com o texto pronto e a emergência usa a ligação do celular.

function textoParaFamilia(r, souMotorista, outra) {
  const v = r.viagem;
  const trecho = trechoDaReserva(r);
  if (souMotorista) {
    return 'Vou dar carona pelo Lite Caronas:\n' +
      nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino) + '\n' + quandoPorExtenso(v.data_hora) + '\n' +
      'Passageiro: ' + (outra ? outra.nome : '') + '\n' +
      (v.veiculo ? 'Meu veículo: ' + textoVeiculo(v.veiculo) + '\n' : '') +
      'Ponto de encontro: ' + (v.ponto_encontro || 'a combinar');
  }
  return 'Vou viajar de carona pelo Lite Caronas:\n' +
    nomeDoLugar(trecho.origem) + ' → ' + nomeDoLugar(trecho.destino) + '\n' + quandoPorExtenso(v.data_hora) + '\n' +
    'Motorista: ' + (outra ? outra.nome : '') + '\n' +
    (v.veiculo ? 'Veículo: ' + textoVeiculo(v.veiculo) + '\n' : '') +
    (trecho.embarcaNoCaminho ? 'O carro sai de ' + nomeDoLugar(v.origem) + ' nesse horário e me pega no caminho.'
      : 'Ponto de encontro: ' + (v.ponto_encontro || 'a combinar')) + '\n' +
    'Quando eu chegar, te aviso.';
}

async function emergencia() {
  const escolha = await mostrarAviso('Emergência',
    'A ligação é de graça, mesmo sem crédito.\nEscolha para quem ligar:',
    [{ texto: 'Ligar 190 (Polícia)', valor: '190', principal: true },
     { texto: 'Ligar 192 (SAMU)', valor: '192', principal: true },
     { texto: 'Voltar', valor: false }]);
  if (escolha) location.href = 'tel:' + escolha;
}

// Segurança da viagem: ponto e veículo, família, chegada, GPS e emergência
async function abrirSeguranca(r, souMotorista, outra) {
  const v = r.viagem;
  const trecho = trechoDaReserva(r);
  // Onde o passageiro embarca
  const gps = botaoDoGps(trecho.origem, lugares, trecho.embarcaNoCaminho ? null : v.ponto_encontro);
  const escolha = await mostrarAviso('Segurança', [
    textoDoEmbarque(v, trecho) + '.',
    v.veiculo ? 'Veículo: ' + nomeDoVeiculo(v.veiculo) + '.' : null
  ].filter(Boolean).map(function (t) { return t.replace('..', '.'); }), [
    { texto: 'Enviar para minha família', valor: 'familia', principal: true, icone: 'users' },
    { texto: 'Cheguei bem', valor: 'cheguei', icone: 'circle-check' },
    gps && { texto: 'Abrir no GPS', valor: 'gps', icone: 'navigation' },
    { texto: 'Emergência: 190 ou 192', valor: 'emergencia', icone: 'siren', perigo: true },
    { texto: 'Voltar', valor: false }
  ].filter(Boolean));
  if (escolha === 'familia') compartilharNoWhatsApp(textoParaFamilia(r, souMotorista, outra));
  if (escolha === 'cheguei') {
    compartilharNoWhatsApp('Cheguei bem em ' + nomeDoLugar(souMotorista ? v.destino : trecho.destino) + '! ✅\n(Viagem pelo Lite Caronas)');
  }
  if (escolha === 'gps') window.open(gps.href, '_blank', 'noopener');
  if (escolha === 'emergencia') emergencia();
}

function situacaoPassada(r) {
  if (r.situacao === 'nao_apareceu') return r.faltou === eu.usuario.id ? 'Marcaram que você não apareceu' : 'Não apareceu';
  if (r.situacao === 'cancelada') {
    if (r.viagem.cancelada_em) return 'Viagem cancelada pelo motorista';
    return r.cancelada_por === eu.usuario.id ? 'Você cancelou' : 'Cancelada pela outra pessoa';
  }
  if (r.situacao === 'recusada') return 'Recusada';
  if (r.situacao === 'aceita') {
    if (minhasNotas[r.id]) return 'Viagem feita ✅ · Você deu ' + '★'.repeat(minhasNotas[r.id]);
    return 'Viagem feita ✅';
  }
  if (r.viagem.cancelada_em) return 'Viagem cancelada pelo motorista';
  return 'Expirou sem resposta';
}

// ---------- Avaliação com estrelas ----------

// enviarNota (opcional): função que grava a nota; sem ela, grava a nota da reserva r
function formularioDeEstrelas(r, outra, souMotorista, enviarNota) {
  const form = document.createElement('form');
  form.className = 'avaliar';
  const pergunta = document.createElement('p');
  pergunta.className = 'avaliar-pergunta';
  pergunta.textContent = 'Toque nas estrelas para avaliar ' + (souMotorista ? primeiroNome(outra) : 'o motorista') + ':';
  form.appendChild(pergunta);

  const grupo = document.createElement('div');
  grupo.className = 'estrelas';
  grupo.setAttribute('role', 'radiogroup');
  grupo.setAttribute('aria-label', 'Estrelas, de 1 a 5');
  const significado = document.createElement('p');
  significado.className = 'avaliar-significado';
  significado.setAttribute('aria-live', 'polite');
  const enviar = botao('Enviar avaliação', 'botao-ok', null, 'submit');
  enviar.disabled = true;
  let escolha = 0;

  const botoesEstrela = [];
  for (let n = 1; n <= 5; n++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'estrela';
    b.textContent = '★';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', 'false');
    b.setAttribute('aria-label', textoDasEstrelas(n) + ': ' + SIGNIFICADO_ESTRELAS[n]);
    b.addEventListener('click', function () {
      escolha = n;
      botoesEstrela.forEach(function (x, i) {
        x.classList.toggle('acesa', i < n);
        x.setAttribute('aria-checked', i === n - 1 ? 'true' : 'false');
      });
      significado.textContent = textoDasEstrelas(n) + ': ' + SIGNIFICADO_ESTRELAS[n];
      enviar.disabled = false;
    });
    botoesEstrela.push(b);
    grupo.appendChild(b);
  }
  form.appendChild(grupo);
  form.appendChild(significado);
  form.appendChild(enviar);

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!escolha) return;
    if (!navigator.onLine) { await mostrarAviso('Sem internet', 'Precisa de internet para fazer isso.'); return; }
    enviar.disabled = true;
    try {
      if (enviarNota) {
        await enviarNota(escolha);
        await mostrarAviso('Obrigado!', 'Sua avaliação ajuda a comunidade a confiar mais.');
        carregar();
        return;
      }
      const nota = await gravarAvaliacao(r.id, eu.usuario.id, outra.id, escolha);
      if (nota.jaExistia) await mostrarAviso('Nota já enviada', 'Você já avaliou esta viagem: ' + textoDasEstrelas(nota.estrelas) + '.');
      else await mostrarAviso('Obrigado!', 'Sua avaliação ajuda a comunidade a viajar com mais confiança.');
    } catch (erro) {
      if (semRespostaDoBanco(erro)) { await mostrarEnvioIncerto(erro); return; }
      await mostrarErro(erro);
    }
    carregar();
  });
  return form;
}

// ---------- Cartão de viagem que vou dirigir ----------

function cartaoMinhaViagem(v, passageiros) {
  const li = document.createElement('li');
  const cartao = document.createElement('div');
  cartao.className = 'lc-cartao';
  li.appendChild(cartao);
  cartao.appendChild(rotaEQuando(v, new Date(v.data_hora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), diaDaSemanaCurto(v.data_hora)));
  if (v.paradas && v.paradas.length) texto(cartao, 'vt-nota', 'Passa por: ' + v.paradas.map(nomeDoLugar).join(', '));
  cartao.appendChild(divisa());
  texto(cartao, 'vt-nota', (v.vagas_total - v.vagas_livres) + ' de ' + v.vagas_total + ' vagas ocupadas · ' + rateioPorVaga(v.preco_vaga));
  texto(cartao, 'vt-nota', 'Passageiros: ' + (passageiros.length
    ? passageiros.map(function (r) {
        const t = trechoDaReserva(r);
        return (r.passageiro_perfil ? r.passageiro_perfil.nome : '?') + ' (' + r.vagas + ')' +
          (t.parcial ? ' de ' + nomeDoLugar(t.origem) + ' até ' + nomeDoLugar(t.destino) : '');
      }).join(', ')
    : 'nenhum ainda'));

  const caixa = caixaDeBotoes(cartao);
  const ver = document.createElement('a');
  ver.className = 'botao-secundario botao-link';
  ver.href = 'mural.html?tipo=pedidos&origem=' + v.origem + '&destino=' + v.destino + '&data=' + dataLocal(new Date(v.data_hora));
  comIcone(ver, 'eye', 'Ver quem precisa de carona');
  caixa.appendChild(ver);
  const coisas = document.createElement('a');
  coisas.className = 'botao-secundario botao-link so-leva-pra-mim';
  coisas.href = 'mural.html?tipo=coisas&origem=' + v.origem + '&destino=' + v.destino + '&data=' + dataLocal(new Date(v.data_hora));
  comIcone(coisas, 'package', 'Ver coisas para levar');
  caixa.appendChild(coisas);
  caixa.appendChild(botao(['share-2', 'Compartilhar minha viagem'], 'botao-secundario', function () {
    compartilharViagem(v.id, nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino), v.data_hora);
  }));
  embaixo(li).appendChild(botao(['circle-x', 'Cancelar viagem'], 'lc-texto', function () { cancelarViagem(v, passageiros.length); }));
  return li;
}

// ---------- Cartão de pedido meu ----------

function cartaoPedido(p) {
  const li = document.createElement('li');
  li.id = 'pedido-' + p.id;
  const cartao = document.createElement('div');
  cartao.className = 'lc-cartao';
  li.appendChild(cartao);
  cartao.appendChild(rotaEQuando(p, diaEMes(p.data + 'T12:00'), maiuscula(new Date(p.data + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long' }))));
  cartao.appendChild(divisa());
  cartao.appendChild(contaDaReserva({ vagas: p.vagas, valor_proposto: p.valor_oferecido }));
  texto(cartao, 'vt-nota', 'Esperando ofertas dos motoristas.');
  const caixa = caixaDeBotoes(cartao);
  const procurar = document.createElement('a');
  procurar.className = 'botao-secundario botao-link';
  procurar.href = 'mural.html?tipo=viagens&origem=' + p.origem + '&destino=' + p.destino + '&data=' + p.data;
  comIcone(procurar, 'search', 'Procurar viagens');
  caixa.appendChild(procurar);
  embaixo(li).appendChild(botao(['circle-x', 'Cancelar pedido'], 'lc-texto', function () { cancelarPedido(p); }));
  return li;
}

// ---------- Aceitar, recusar, contraproposta ----------

// Recusar e Aceitar lado a lado no cartão; "Propor outro valor" embaixo dele
function botoesDeResposta(r, li, cartao) {
  const dois = doisBotoes(cartao);
  const recusar = botao('Recusar', 'lc-botao lc-contornado', async function () {
    const certeza = await mostrarAviso('Recusar?', 'A outra pessoa vai ver que você recusou.',
      [{ texto: 'Sim, recusar', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
    if (certeza) responder(r, 'recusar');
  });
  dois.append(recusar, botao('Aceitar', 'lc-botao lc-amarelo', function () { confirmarAceite(r); }));

  if (r.contrapropostas_feitas < 1) {
    const form = document.createElement('form');
    form.className = 'formulario vt-proposta';
    form.hidden = true;
    const rotulo = document.createElement('label');
    rotulo.className = 'campo';
    const span = document.createElement('span');
    span.textContent = 'Novo valor por vaga (R$)';
    const campo = document.createElement('input');
    campo.type = 'text';
    campo.inputMode = 'decimal';
    campo.min = '0';
    campo.step = '0.5';
    campo.value = valorNoCampo(r.valor_proposto);
    const total = document.createElement('strong');
    total.className = 'conta-do-rateio';
    total.setAttribute('aria-live', 'polite');
    const mostrarTotal = function () { mostrarConta(total, campo, r.vagas); };
    campo.addEventListener('input', mostrarTotal);
    const dica = document.createElement('small');
    dica.textContent = 'Só dá para fazer uma contraproposta. Depois a outra pessoa aceita ou recusa.';
    rotulo.appendChild(span);
    rotulo.appendChild(campo);
    rotulo.appendChild(total);
    rotulo.appendChild(dica);
    form.appendChild(rotulo);
    form.appendChild(botao('Enviar contraproposta', 'botao-ok', null, 'submit'));
    form.appendChild(botao('Voltar', 'botao-secundario', function () { editar(false); contra.focus(); }));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      const valor = lerValor(campo);
      if (valor === null || Number.isNaN(valor)) { mostrarAviso('Falta o valor', 'Escreva o novo valor por vaga.'); return; }
      responder(r, 'contraproposta', valor);
    });
    const contra = botao(['coins', 'Propor outro valor'], 'lc-texto', function () { editar(true); campo.focus(); });
    const caixa = embaixo(li);
    // Enquanto escreve outro valor, some o "Aceitar", que vale para o valor antigo, e o "Recusar"
    const editar = function (sim) {
      form.hidden = !sim;
      dois.hidden = caixa.hidden = sim;
      campo.value = valorNoCampo(r.valor_proposto);
      mostrarTotal();
    };
    caixa.appendChild(contra);
    cartao.appendChild(form);
  }
}

// Aceitar um valor sempre passa por aqui: trecho, vagas, valor por vaga e total
async function confirmarAceite(r) {
  const trecho = trechoDaReserva(r);
  const semValor = r.valor_proposto == null;
  const certeza = await mostrarAviso('Confirmar carona?', [
    nomeDoLugar(trecho.origem) + ' → ' + nomeDoLugar(trecho.destino),
    textoDasVagas(r.vagas) + (semValor ? '' : ' × ' + dinheiro(r.valor_proposto) + ' por vaga'),
    { forte: semValor ? 'Valor a combinar entre vocês' : 'Total do rateio de ' + dinheiro(totalDoRateio(r.valor_proposto, r.vagas)) }
  ], [{ texto: 'Voltar', valor: false }, { texto: 'Confirmar carona', valor: true, principal: true }]);
  if (certeza) await chamar(function () { return aceitarNoBanco(r, trecho); }, null, 'Reserva confirmada! Agora vocês podem conversar pelo app.');
}

// O banco só aceita se a proposta ainda for a que estava na tela
async function aceitarNoBanco(r, trecho) {
  const resposta = await banco.rpc('aceitar_reserva', {
    p_reserva: r.id, p_valor: r.valor_proposto, p_vagas: r.vagas, p_origem: trecho.origem, p_destino: trecho.destino });
  if (!resposta.error || resposta.error.code !== 'PGRST202') return resposta;
  // O banco ainda não tem o 39-publicar-e-aceitar.sql: a tela confere antes de aceitar
  const agora = await lerDoBancoAgora(banco.from('reserva').select('situacao, valor_proposto, vagas, proposto_por').eq('id', r.id).maybeSingle());
  if (agora.error) return agora;
  if (!agora.data || !['pendente', 'contraproposta'].includes(agora.data.situacao)) {
    return { error: { code: 'P0001', message: 'Essa proposta não está mais aberta. Veja a situação em Minhas viagens.' } };
  }
  const igual = ['situacao', 'valor_proposto', 'vagas', 'proposto_por'].every(function (k) { return agora.data[k] === r[k]; });
  if (!igual) return { error: { code: 'P0001', message: 'A proposta mudou. Confira o valor e o trecho antes de confirmar.' } };
  return banco.rpc('responder_reserva', { p_reserva: r.id, p_acao: 'aceitar', p_valor: null });
}

// ---------- Ações no banco ----------

// funcao: o nome da função do banco, ou uma função que faz o pedido e devolve { data, error }
async function chamar(funcao, parametros, mensagemPronto) {
  if (!navigator.onLine) { await mostrarAviso('Sem internet', 'Precisa de internet para fazer isso.'); return; }
  try {
    const { data, error } = await (typeof funcao === 'function' ? funcao() : banco.rpc(funcao, parametros));
    if (error) throw error;
    await mostrarAviso('Pronto', typeof mensagemPronto === 'function' ? mensagemPronto(data) : mensagemPronto);
  } catch (erro) {
    if (semRespostaDoBanco(erro)) { await mostrarEnvioIncerto(erro); return; }
    await mostrarErro(erro);
  }
  await carregar();
}

// O envio pode ter valido sem a resposta chegar: mostra a situação que está no banco agora
async function mostrarEnvioIncerto(erro) {
  console.error(erro);
  const leu = await carregar(true);
  await mostrarAviso('Envio sem confirmação', leu
    ? 'A conexão caiu durante o envio. A lista já mostra a situação de agora: confira antes de tentar de novo.'
    : 'A conexão caiu. Confira em Minhas viagens se o envio foi concluído.');
}

function responder(r, acao, valor) {
  const textos = {
    recusada: 'Você recusou.',
    contraproposta: 'Contraproposta enviada. Agora é a vez da outra pessoa.'
  };
  return chamar('responder_reserva', { p_reserva: r.id, p_acao: acao, p_valor: valor == null ? null : valor },
    function (d) { return textos[d] || 'Feito.'; });
}

async function cancelarReserva(r, confirmada) {
  const souMotorista = r.viagem.motorista === eu.usuario.id;
  const certeza = await mostrarAviso(confirmada ? 'Cancelar a reserva?' : (souMotorista ? 'Retirar a oferta?' : 'Desistir?'),
    confirmada
      ? 'A outra pessoa vai ver o cancelamento e a vaga volta para o mural.\nCancelar uma reserva confirmada fica registrado.'
      : 'Sua proposta será retirada. Isso não conta como cancelamento.',
    [{ texto: confirmada ? 'Sim, cancelar' : (souMotorista ? 'Sim, retirar' : 'Sim, desistir'), valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  chamar('cancelar_reserva', { p_reserva: r.id }, confirmada ? 'Reserva cancelada. Avise a outra pessoa pelo WhatsApp, se puder.' : (souMotorista ? 'Oferta retirada.' : 'Pronto, você desistiu.'));
}

async function cancelarViagem(v, comPassageiros) {
  const certeza = await mostrarAviso('Cancelar a viagem?',
    comPassageiros
      ? 'Todas as reservas desta viagem serão canceladas e os passageiros vão receber uma notificação.\nConta como um cancelamento no seu nível.'
      : 'A viagem sai do mural.',
    [{ texto: 'Sim, cancelar a viagem', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  chamar('cancelar_viagem', { p_viagem: v.id }, 'Viagem cancelada.');
}

async function naoApareceu(r, outra) {
  const certeza = await mostrarAviso('Não apareceu?',
    'Confirme só se ' + primeiroNome(outra) + ' realmente não apareceu.\nIsso conta como cancelamento para essa pessoa e esta reserva não terá avaliação.',
    [{ texto: 'Sim, não apareceu', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  chamar('marcar_nao_apareceu', { p_reserva: r.id }, 'Anotado.');
}

async function cancelarPedido(p) {
  const certeza = await mostrarAviso('Cancelar o pedido?', 'Ele sai do mural dos motoristas.',
    [{ texto: 'Sim, cancelar', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  try {
    const { error } = await banco.from('pedido_mural').update({ situacao: 'cancelado' }).eq('id', p.id);
    if (error) throw error;
    await mostrarAviso('Pronto', 'Pedido cancelado.');
  } catch (erro) {
    if (semRespostaDoBanco(erro)) { await mostrarEnvioIncerto(erro); return; }
    await mostrarErro(erro);
  }
  carregar();
}
