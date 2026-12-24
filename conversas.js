// Conversas (visual novo): lista + conversa na mesma tela.
// conversas.html            -> lista das conversas
// conversas.html?reserva=ID -> já abre a conversa daquela reserva
// Só o motorista e o passageiro de uma reserva aceita conversam.
// Mensagens novas chegam na hora (Supabase Realtime). A lista mostra a última mensagem e quantas
// a pessoa ainda não leu, contadas pelo banco (comum.js, "Mensagens não lidas"). Uma mensagem só
// conta como lida quando aparece na tela, com a conversa aberta e o app na frente.
// Dá para mandar texto, respostas rápidas, o ponto de encontro e foto.

const $ = function (id) { return document.getElementById(id); };

let eu = null;
let lugares = [];
let conversas = [];          // uma por reserva
let temMais = false;         // há conversas no banco que ainda não vieram
let aberta = null;           // conversa aberta agora
let naTela = [];             // números das mensagens na tela, em ordem
let buscadoAte = 0;          // até aqui o banco já respondeu, sem buraco no meio
let maisAntiga = 0;          // a mensagem mais antiga que veio
let temAnteriores = false;
let novasAbaixo = 0;         // chegaram enquanto a pessoa lia o histórico
let canal = null;
const enderecosDasFotos = {}; // caminho -> endereço assinado
const PAGINA_DE_CONVERSAS = 40;
const PAGINA_DE_MENSAGENS = 60;

(async function comecar() {
  naoLidas.tela = { mudou: conversaMudou, conferiu: totalConferido, aberta: function () { return aberta && aberta.reserva.id; } };
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    lugares = await carregarLugares();
    await carregarLista();
    const pedida = Number(new URLSearchParams(location.search).get('reserva'));
    if (pedida) await abrirConversa(pedida, true);
    setInterval(function () {
      // Banco sem o script 41: não há canal da lista, então confere tudo, como na v80
      if (document.hidden || !navigator.onLine || !naoLidas.semContagem) return;
      if (aberta) buscarMensagensNovas().catch(function (e) { console.log(e); });
      else carregarLista().catch(function (e) { console.log(e); });
    }, 20000);
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar as conversas.';
    mostrarErro(erro, { tentar: recarregarTela });
  }
})();

function nomeDoLugar(id) {
  const l = lugares.find(function (x) { return x.id === id; });
  return l ? l.nome : '?';
}

function iniciaisDe(nome) {
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

function avatarHTML(pessoa) {
  if (pessoa.foto) {
    return '<div class="avatar-circulo"><img data-foto="' + escapar(pessoa.foto) + '" data-iniciais="' + escapar(iniciaisDe(pessoa.nome)) + '" alt=""></div>';
  }
  return '<div class="avatar-circulo">' + escapar(iniciaisDe(pessoa.nome)) + '</div>';
}

function escapar(texto) {
  return String(texto == null ? '' : texto)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function horaCurta(data) {
  const d = new Date(data);
  const hoje = new Date();
  const ontem = new Date(Date.now() - 86400000);
  if (d.toDateString() === hoje.toDateString()) return horaDoApp(d);
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function nomeDoDia(data) {
  const d = new Date(data);
  if (d.toDateString() === new Date().toDateString()) return 'Hoje';
  if (d.toDateString() === new Date(Date.now() - 86400000).toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
}

const SEM_MENSAGENS = 'Vocês não trocaram mensagens nessa viagem.';
function previaDa(c) {
  const m = c.ultima;
  if (!m) return estaEncerrada(c) ? SEM_MENSAGENS : 'Toque para mandar a primeira mensagem';
  const quem = m.autor === eu.usuario.id ? 'Você: ' : '';
  if (m.foto && !m.texto) return quem + '📷 Foto';
  return quem + (m.foto ? '📷 ' : '') + m.texto;
}

const svgCarro = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l1.6-4.6A2 2 0 0 1 8.5 6h7a2 2 0 0 1 1.9 1.4L19 12"></path><rect x="3.5" y="12" width="17" height="5.5" rx="2"></rect></svg>';
const svgChecks = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="1.5 13 6 17.5 15.5 7.5"></polyline><polyline points="8.5 13 13 17.5 22.5 7.5"></polyline></svg>';

// ---------- Lista ----------

// As mesmas regras de motivo_sem_conversa, no banco. As que dependem de bloqueio só o banco sabe:
// quando a pessoa abre a conversa, a resposta dele fica anotada em fechadasPeloBanco.
const DOIS_DIAS = 2 * 86400000;
const fechadasPeloBanco = new Set();
function estaEncerrada(c) {
  return c.reserva.situacao !== 'aceita' || !!c.viagem.cancelada_em ||
    new Date(c.viagem.data_hora) < Date.now() - DOIS_DIAS || fechadasPeloBanco.has(c.reserva.id);
}
// 0: viagem confirmada que ainda vai sair; 1: já saiu, mas a conversa continua aberta; 2: encerrada
function grupoDa(c) {
  if (estaEncerrada(c)) return 2;
  return new Date(c.viagem.data_hora) > new Date() ? 0 : 1;
}
// As próximas viagens no alto, a que sai antes primeiro. Nos outros grupos, a mensagem mais recente.
// O número da reserva decide o empate completo, para a ordem nunca mudar sozinha.
function compararConversas(a, b) {
  const grupo = grupoDa(a);
  if (grupo !== grupoDa(b)) return grupo - grupoDa(b);
  const saida = new Date(a.viagem.data_hora) - new Date(b.viagem.data_hora);
  const mensagem = (b.ultima ? b.ultima.id : 0) - (a.ultima ? a.ultima.id : 0);
  return (grupo === 0 ? saida || mensagem : mensagem || -saida) || b.reserva.id - a.reserva.id;
}

// Uma conversa, como a tela usa. d: { reserva, viagem, outra, ultima, lida_ate, nao_lidas, conferencia }
function montarConversa(d) {
  const souMotorista = d.viagem.motorista === eu.usuario.id;
  const trecho = trechoDaReserva(Object.assign({ viagem: d.viagem }, d.reserva));
  return {
    reserva: d.reserva,
    trecho: trecho,
    viagem: d.viagem,
    outra: d.outra || { id: null, nome: 'Conta excluída', foto: null },
    souMotorista: souMotorista,
    papel: souMotorista ? 'Passageiro' : 'Motorista',
    rota: nomeDoLugar(trecho.origem) + ' → ' + nomeDoLugar(trecho.destino),
    ultima: d.ultima || null,
    lidaAte: d.lida_ate || 0,
    novas: d.nao_lidas || 0,      // quantas não lidas
    nova: !!d.nova,               // só no banco sem o script 41: há mensagem nova, sem saber quantas
    conferencia: d.conferencia || 0,
    dados: d
  };
}

let marcaDaLista = null;   // a marca do banco que corresponde ao que está na tela
let listaCerta = false;    // falso: veio do que este aparelho tinha guardado

function carregarLista() { return naFilaDeMensagens(buscarLista); }

// Só dentro da fila
async function buscarLista() {
  let data;
  try {
    data = await pedirMensagens('minhas_conversas', { p_limite: Math.max(PAGINA_DE_CONVERSAS, Math.min(conversas.length, 500)) });
  } catch (erro) {
    if (!conversas.length) {
      const guardada = await lerDaCaixa('lista-de-conversas');
      if (!guardada || !guardada.conversas.length) throw erro;
      conversas = guardada.conversas.map(montarConversa);
      conversas.sort(compararConversas);
    }
    listaCerta = false;
    $('carregando').hidden = true;
    mostrarLista();
    return;
  }
  if (!data) { await buscarListaSemContagem(); return; }
  // A conversa que já estava na lista continua no mesmo objeto (é o que "aberta" usa)
  const antes = new Map(conversas.map(function (c) { return [c.reserva.id, c]; }));
  conversas = data.conversas.map(function (d) {
    return Object.assign(antes.get(d.reserva.id) || {}, montarConversa(d));
  });
  marcaDaLista = data.marca;
  temMais = data.mais;
  listaPronta();
}

function listaPronta() {
  listaCerta = true;
  conversas.sort(compararConversas);
  $('carregando').hidden = true;
  mostrarLista();
  clearTimeout(esperaParaGuardar);
  esperaParaGuardar = setTimeout(guardarLista, 1500);
}
let esperaParaGuardar = 0;
function guardarLista() {
  if (!listaCerta || naoLidas.semContagem) return;
  guardarNaCaixa('lista-de-conversas', { conversas: conversas.slice(0, PAGINA_DE_CONVERSAS).map(function (c) { return c.dados; }) });
}
document.addEventListener('visibilitychange', function () {
  if (document.hidden && esperaParaGuardar) { clearTimeout(esperaParaGuardar); guardarLista(); }
});

// Troca só as conversas que vieram. A marca anda junto: se a do banco não bater na próxima
// conferência, alguma mudança se perdeu e a lista inteira é pedida de novo.
function juntarConversas(data) {
  data.conversas.map(montarConversa).forEach(function (c) {
    const i = conversas.findIndex(function (x) { return x.reserva.id === c.reserva.id; });
    if (i < 0) { conversas.push(c); marcaDaLista = null; return; }
    const antes = conversas[i];
    // Quem está com a conversa aberta continua com o mesmo objeto
    if (marcaDaLista !== null) marcaDaLista += c.conferencia - antes.conferencia;
    Object.assign(antes, c);
  });
  listaPronta();
}

// ---------- O que muda ao vivo ----------
const mudaram = new Map();   // conversas para perguntar ao banco -> linha que o canal mandou
let perguntaMarcada = null;
let ultimaPergunta = 0;

// Aviso repetido ou atrasado: a tela já está nesse ponto ou depois dele
function jaSabe(linha) {
  const c = conversas.find(function (x) { return x.reserva.id === linha.reserva; });
  return !!(c && c.ultima && c.ultima.id >= linha.ultima && c.lidaAte >= linha.lida_ate);
}
// O canal avisou que uma conversa mudou. linha: { reserva, ultima, lida_ate }
function conversaMudou(linha) {
  if (saindo || jaSabe(linha)) return;
  const c = conversas.find(function (x) { return x.reserva.id === linha.reserva; });
  if (aberta && aberta.reserva.id === linha.reserva && linha.ultima > buscadoAte && !naTela.includes(linha.ultima)) {
    buscarMensagensNovas().catch(function (e) { console.log(e); });
  }
  // Leu tudo em outro aparelho: o aviso dessa conversa também saiu do sino
  if (c && c.novas && linha.lida_ate >= linha.ultima) atualizarBolinhas();
  perguntarPor(linha.reserva, linha);
}

// Pergunta só pelas conversas que mudaram. Numa rajada, uma pergunta vale por várias mensagens.
function perguntarPor(reserva, linha) {
  mudaram.set(reserva, linha);
  if (!perguntaMarcada) {
    perguntaMarcada = naFilaDeMensagens(async function () {
      await new Promise(function (r) { setTimeout(r, Math.max(0, ultimaPergunta + 300 - Date.now())); });
      perguntaMarcada = null;
      ultimaPergunta = Date.now();
      // A resposta de outra pergunta pode já ter trazido esta mudança
      const so = Array.from(mudaram.keys()).filter(function (r) { return !mudaram.get(r) || !jaSabe(mudaram.get(r)); });
      mudaram.clear();
      if (saindo || !so.length) return;
      try {
        const data = await pedirMensagens('minhas_conversas', { p_limite: so.length, p_so: so });
        if (data) juntarConversas(data);
      } catch (erro) {
        marcaDaLista = null;   // na próxima conferência, pede tudo
        listaCerta = false;
        mostrarLista();
        throw erro;
      }
    });
    perguntaMarcada.catch(function (e) { console.log(e); });
  }
  return perguntaMarcada;
}

// Chegou o total e a marca (ao ligar o canal, voltar para a tela, ou de tempo em tempo)
function totalConferido(data) {
  if (!eu || $('carregando').hidden === false) return;   // a lista ainda está vindo
  if (data.marca !== marcaDaLista) {
    if (!mudaram.size) {
      naoLidas.aoVivo = false;   // mudou e o canal não disse: volta a conferir a cada 20 segundos
      carregarLista().catch(function (e) { console.log(e); });
    }
  } else if (!listaCerta) listaPronta();
  if (aberta) {
    buscarMensagensNovas().then(conferirLeitura).catch(function (e) { console.log(e); });
  }
}
window.addEventListener('offline', function () { listaCerta = false; if ($('carregando').hidden) mostrarLista(); });

async function carregarMaisConversas() {
  await naFilaDeMensagens(async function () {
    const data = await pedirMensagens('minhas_conversas', {
      p_limite: 100, p_fora: conversas.map(function (c) { return c.reserva.id; })
    });
    if (!data) return;
    const marca = marcaDaLista;   // vieram conversas antigas, não mudanças
    temMais = data.mais;
    juntarConversas(data);
    marcaDaLista = marca;
  });
}

// Banco sem o script 41: a lista da v80. Só dá para saber se há mensagem nova, não quantas.
async function buscarListaSemContagem() {
  const ha60dias = new Date(Date.now() - 60 * 86400000);
  const [rr, rm, ra] = await Promise.all([
    banco.from('reserva')
      .select('*, pedido:pedido_mural(origem, destino), passageiro_perfil:perfil!reserva_passageiro_fkey(id, nome, foto), ' +
              'viagem(id, motorista, origem, destino, data_hora, preco_vaga, ponto_encontro, cancelada_em, perfil(id, nome, foto))')
      .order('criada_em', { ascending: false })
      .limit(150),
    banco.from('mensagem').select('id, reserva, autor, texto, foto, criada_em')
      .order('id', { ascending: false }).limit(500),
    banco.from('aviso').select('link').eq('tipo', 'mensagem').eq('lido', false)
  ]);
  if (rr.error) throw rr.error;
  if (rm.error) throw rm.error;
  if (ra.error) throw ra.error;

  const ultima = {};
  rm.data.forEach(function (m) { if (!ultima[m.reserva]) ultima[m.reserva] = m; });
  const avisadas = new Set(ra.data.map(function (a) { return a.link; }));

  conversas = rr.data.filter(function (r) {
    if (!r.viagem) return false;
    if (ultima[r.id]) return true;
    return r.situacao === 'aceita' && new Date(r.viagem.data_hora) > ha60dias;
  }).map(function (r) {
    return montarConversa({
      reserva: r,
      viagem: r.viagem,
      outra: r.viagem.motorista === eu.usuario.id ? r.passageiro_perfil : r.viagem.perfil,
      ultima: ultima[r.id],
      nova: avisadas.has('conversa.html?reserva=' + r.id)
    });
  });
  temMais = false;
  listaPronta();
}

const cartoes = new Map();   // reserva -> cartão na tela

// O cartão continua o mesmo quando a conversa muda: o toque que já começou não se perde,
// a foto não pisca e a lista não sai do lugar
function cartaoDaConversa(c) {
  let cartao = cartoes.get(c.reserva.id);
  if (!cartao) {
    cartao = document.createElement('button');
    cartao.type = 'button';
    cartao.innerHTML =
      '<div class="avatar-wrap"></div>' +
      '<div class="conversa-centro">' +
        '<div class="conversa-linha-topo"><span class="conversa-nome"></span><span class="conversa-hora"></span></div>' +
        '<div class="conversa-rota-linha">' + svgCarro + '<span class="conversa-rota-texto"></span></div>' +
        '<div class="conversa-linha-base"><span class="conversa-previa"></span></div>' +
      '</div>';
    const reserva = c.reserva.id;
    cartao.addEventListener('click', function () { abrirConversa(reserva); });
    cartoes.set(reserva, cartao);
  }
  const por = function (onde, texto) {
    const e = cartao.querySelector(onde);
    if (e.textContent !== texto) e.textContent = texto;
  };
  cartao.className = 'card-conversa' + (c.novas || c.nova ? ' nao-lida' : '');
  por('.conversa-nome', c.outra.nome);
  por('.conversa-hora', horaCurta(c.ultima ? c.ultima.criada_em : c.viagem.data_hora));
  por('.conversa-rota-texto', c.papel + ' • ' + c.rota);
  por('.conversa-previa', previaDa(c));
  const avatar = avatarHTML(c.outra);
  if (cartao.dataset.avatar !== avatar) {
    cartao.dataset.avatar = avatar;
    cartao.querySelector('.avatar-wrap').innerHTML = avatar;
    porFotos(cartao);
  }
  let numero = cartao.querySelector('.badge-nao-lida');
  if (!c.novas && !c.nova) { if (numero) numero.remove(); return cartao; }
  if (!numero) {
    numero = document.createElement('span');
    numero.className = 'badge-nao-lida';
    cartao.querySelector('.conversa-linha-base').appendChild(numero);
  }
  numero.textContent = c.novas > 999 ? '999+' : c.novas || 'Nova';
  numero.setAttribute('aria-label', c.novas ? c.novas + rotuloDeNaoLidas(c.novas) : 'Mensagem nova');
  return cartao;
}

function mostrarLista() {
  const termo = semAcento(($('input-busca').value || '').trim().toLowerCase());
  $('btn-limpar-busca').classList.toggle('oculto', !termo);
  const filtradas = conversas.filter(function (c) {
    if (!termo) return true;
    return semAcento((c.outra.nome + ' ' + c.papel + ' ' + c.rota + ' ' + previaDa(c)).toLowerCase()).indexOf(termo) !== -1;
  });
  const lista = $('lista-conversas');
  const mostrar = filtradas.map(cartaoDaConversa);
  Array.from(lista.children).forEach(function (e) { if (!mostrar.includes(e)) e.remove(); });
  mostrar.forEach(function (cartao, i) { if (lista.children[i] !== cartao) lista.insertBefore(cartao, lista.children[i] || null); });
  $('mais-conversas').hidden = !temMais || !!termo;
  $('lista-parada').hidden = listaCerta || !navigator.onLine;   // sem internet, a faixa do alto já avisa
  const vazio = !filtradas.length && !(termo && temMais);
  $('estado-vazio').classList.toggle('oculto', !vazio);
  if (vazio) {
    $('estado-vazio').querySelector('h3').textContent = termo ? 'Nenhuma conversa encontrada' : 'Nenhuma conversa ainda';
    $('estado-vazio-texto').textContent = termo
      ? 'Tente buscar por outro nome, cidade ou trecho da viagem.'
      : 'A conversa abre quando uma reserva é aceita. Aí é só tocar nela aqui.';
  }
}

$('input-busca').addEventListener('input', function () { mostrarLista(); buscarEmTodas(); });
// A busca vale para todas as conversas: traz as que ainda não vieram
let buscandoEmTodas = false;
async function buscarEmTodas() {
  if (buscandoEmTodas) return;
  buscandoEmTodas = true;
  try { while (temMais && $('input-busca').value.trim()) await carregarMaisConversas(); }
  catch (erro) { console.log(erro); }
  buscandoEmTodas = false;
}
$('mais-conversas').addEventListener('click', async function () {
  this.disabled = true;
  try { await carregarMaisConversas(); } catch (erro) { mostrarErro(erro); }
  this.disabled = false;
});
$('tentar-lista').addEventListener('click', function () { carregarLista().catch(function (e) { console.log(e); }); });
$('btn-limpar-busca').addEventListener('click', function () {
  $('input-busca').value = '';
  mostrarLista();
  $('input-busca').focus();
});

// ---------- Conversa aberta ----------

function textoDaSituacao(c) {
  if (c.viagem.cancelada_em) return 'Cancelada';
  if (c.reserva.situacao !== 'aceita') return 'Encerrada';
  if (new Date(c.viagem.data_hora) < new Date()) return 'Concluída';
  return 'Confirmada';
}

async function abrirConversa(idDaReserva, semHistorico) {
  const achar = function () { return conversas.find(function (x) { return x.reserva.id === idDaReserva; }); };
  // Veio por um aviso e é antiga demais para a primeira página da lista
  if (!achar() && temMais) await perguntarPor(idDaReserva).catch(function (e) { console.log(e); });
  const c = achar();
  if (!c) {
    await mostrarAviso('Conversa não encontrada', 'Essa conversa não existe mais ou não é sua.');
    return;
  }
  aberta = c;
  naTela = [];
  buscadoAte = 0;
  maisAntiga = 0;
  temAnteriores = false;
  marcadaAte = 0;
  estavaNoFim = true;
  contarNovasAbaixo(0);
  $('chat-avatar-wrap').innerHTML = avatarHTML(c.outra);
  porFotos($('chat-avatar-wrap'));
  $('chat-nome').textContent = c.outra.nome;
  $('chat-subtitulo').innerHTML = svgCarro + '<span>' + escapar(c.papel + ' · ' + c.rota) + '</span>';
  const d = new Date(c.viagem.data_hora);
  $('banner-titulo').textContent = 'Carona ' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) +
    ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' · ' + c.rota;
  $('banner-status').textContent = textoDaSituacao(c);
  // O valor combinado na reserva, o mesmo de Minhas viagens
  $('banner-pagamento').textContent = textoDasVagas(c.reserva.vagas) + ' · ' + textoDoValor(c.reserva.valor_proposto, c.reserva.vagas) +
    ' · Pagamento direto entre motorista e passageiro';
  $('acao-ver-perfil').href = c.outra.id ? 'perfil.html?id=' + c.outra.id : '#';
  $('chat-mensagens-inner').innerHTML = '';

  $('tela-chat').classList.add('aberta');
  $('tela-chat').setAttribute('aria-hidden', 'false');
  document.body.classList.add('sem-rolagem');
  if (!semHistorico) entrarNoHistorico({ reserva: c.reserva.id }, 'conversas.html?reserva=' + c.reserva.id);
  else marcarEntrada({ reserva: c.reserva.id }, 'conversas.html?reserva=' + c.reserva.id);

  try {
    ouvirMensagens();   // antes de buscar: o que chegar no meio do caminho não se perde
    await buscarMensagensNovas();
    await conferirSePodeEnviar();
    if (aberta !== c) return;
    if (!naTela.length) {
      mostrarDica(estaEncerrada(c) ? SEM_MENSAGENS : 'Nenhuma mensagem ainda. Combine o ponto de encontro e o horário por aqui.');
    }
    conferirLeitura();
  } catch (erro) {
    if (aberta === c) mostrarErro(erro, { tentar: recarregarTela });
  }
}

function fecharConversa(semHistorico) {
  if (!aberta) return;
  if (canal) { try { banco.removeChannel(canal); } catch (e) { console.log(e); } canal = null; }
  aberta = null;
  contarNovasAbaixo(0);
  $('tela-chat').classList.remove('aberta');
  $('tela-chat').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('sem-rolagem');
  if (!semHistorico) marcarEntrada(null, 'conversas.html');
  if (naoLidas.semContagem) { carregarLista().catch(function (e) { console.log(e); }); return; }
  conversas.sort(compararConversas);   // o banco pode ter dito que ela já fechou
  mostrarLista();
  conferirMensagens();
}

// Botão "voltar" do celular fecha a conversa e volta para a lista
window.addEventListener('popstate', function (e) {
  const r = e.state && e.state.reserva;
  if (r && (!aberta || aberta.reserva.id !== r)) abrirConversa(r, true);
  else if (!r && aberta) fecharConversa(true);
});
$('btn-voltar-lista').addEventListener('click', function () {
  if (history.state && history.state.reserva && temParaOndeVoltar()) history.back();
  else fecharConversa();
});

// Busca o que falta: na primeira vez, as mais recentes; depois, o que veio desde a última busca.
// Vários avisos seguidos viram uma busca só, e uma última no fim.
let buscaAtual = null;
let buscarOutraVez = false;
function buscarMensagensNovas() {
  if (buscaAtual) { buscarOutraVez = true; return buscaAtual; }
  buscaAtual = (async function () {
    do { buscarOutraVez = false; await buscarNovasAgora(); } while (buscarOutraVez);
  })().finally(function () { buscaAtual = null; });
  return buscaAtual;
}

function lerMensagens(reserva) {
  return banco.from('mensagem').select('id, autor, texto, foto, criada_em').eq('reserva', reserva);
}

async function buscarNovasAgora() {
  const c = aberta;
  if (!c) return;
  if (!buscadoAte) {
    const { data, error } = await lerMensagens(c.reserva.id).order('id', { ascending: false }).limit(PAGINA_DE_MENSAGENS);
    if (error) throw error;
    if (aberta !== c) { buscarOutraVez = true; return; }
    if (!data.length) return;
    temAnteriores = data.length === PAGINA_DE_MENSAGENS;
    buscadoAte = data[0].id;
    maisAntiga = data[data.length - 1].id;
    mostrarMensagens(data.reverse());
    mostrarAnteriores();
    irParaOFim();
    return;
  }
  let data;
  do {
    const resposta = await lerMensagens(c.reserva.id).gt('id', buscadoAte).order('id').limit(500);
    if (resposta.error) throw resposta.error;
    if (aberta !== c) { buscarOutraVez = true; return; }
    data = resposta.data;
    if (data.length) buscadoAte = data[data.length - 1].id;
    chegaram(data);
  } while (data.length === 500);
}

// Mensagens que chegaram com a conversa aberta. Quem está no fim continua no fim; quem está
// lendo o histórico fica onde está, com um botão para descer.
function chegaram(mensagens) {
  const novas = mensagens.filter(function (m) { return !naTela.includes(m.id); });
  if (!novas.length) return;
  const noFim = estaPertoDoFim();
  mostrarMensagens(novas);
  const recebidas = novas.filter(function (m) { return m.autor !== eu.usuario.id; }).length;
  if (recebidas) tocarSom('chegou');
  if (noFim) rolarParaOFim();
  else contarNovasAbaixo(novasAbaixo + recebidas);
}

function contarNovasAbaixo(n) {
  novasAbaixo = n;
  $('novas-abaixo').hidden = !n;
  $('novas-abaixo').textContent = n === 1 ? '1 mensagem nova ↓' : n + ' mensagens novas ↓';
}
$('novas-abaixo').addEventListener('click', rolarParaOFim);

// ---------- Mensagens anteriores ----------
function mostrarAnteriores() { $('ver-anteriores').hidden = !temAnteriores; }

// Põe as mais antigas em cima sem tirar do lugar o que a pessoa está lendo
async function carregarAnteriores(quantas) {
  const c = aberta;
  const { data, error } = await lerMensagens(c.reserva.id).lt('id', maisAntiga).order('id', { ascending: false }).limit(quantas);
  if (error) throw error;
  if (aberta !== c) return;
  temAnteriores = data.length === quantas;
  if (data.length) {
    maisAntiga = data[data.length - 1].id;
    const caixa = $('chat-mensagens');
    const doFim = caixa.scrollHeight - caixa.scrollTop;
    mostrarMensagens(data.reverse());
    mostrarAnteriores();
    caixa.scrollTo({ top: caixa.scrollHeight - doFim, behavior: 'instant' });
  } else mostrarAnteriores();
}
$('ver-anteriores').addEventListener('click', async function () {
  if (!aberta) return;
  this.disabled = true;
  try { await carregarAnteriores(PAGINA_DE_MENSAGENS); marcadaAte = Math.min(marcadaAte, 1); conferirLeitura(); } catch (erro) { mostrarErro(erro); }
  this.disabled = false;
});

function mostrarDica(texto) {
  const dica = document.createElement('div');
  dica.className = 'divisor-dia dica-conversa';
  dica.style.textTransform = 'none';
  dica.style.letterSpacing = '0';
  dica.textContent = texto;
  $('chat-mensagens-inner').appendChild(dica);
}

// Cada mensagem entra no lugar do número dela, uma vez só, mesmo se chegar repetida ou fora de ordem
function mostrarMensagens(mensagens) {
  const caixa = $('chat-mensagens-inner');
  const dica = caixa.querySelector('.dica-conversa');
  if (dica && mensagens.length) dica.remove();
  mensagens.forEach(function (m) {
    let lugar = naTela.length;
    while (lugar && naTela[lugar - 1] > m.id) lugar--;
    if (naTela[lugar - 1] === m.id) return;
    const depois = lugar < naTela.length ? caixa.querySelector('.msg-bloco[data-id="' + naTela[lugar] + '"]') : null;
    naTela.splice(lugar, 0, m.id);
    caixa.insertBefore(blocoDaMensagem(m), depois);
  });
  // Um divisor antes da primeira mensagem de cada dia
  caixa.querySelectorAll('.divisor-dia:not(.dica-conversa)').forEach(function (d) { d.remove(); });
  let dia = '';
  caixa.querySelectorAll('.msg-bloco[data-id]').forEach(function (bloco) {
    if (bloco.dataset.dia === dia) return;
    dia = bloco.dataset.dia;
    const divisor = document.createElement('div');
    divisor.className = 'divisor-dia';
    divisor.textContent = nomeDoDia(dia);
    caixa.insertBefore(divisor, bloco);
  });
}

function blocoDaMensagem(m) {
  const minha = m.autor === eu.usuario.id;
  const bloco = document.createElement('div');
  bloco.className = 'msg-bloco ' + (minha ? 'enviada' : 'recebida');
  bloco.dataset.id = m.id;
  bloco.dataset.dia = new Date(m.criada_em).toDateString();
  const bolha = document.createElement('div');
  bolha.className = 'bolha';
  const leitor = document.createElement('span');
  leitor.className = 'so-leitor';
  leitor.textContent = (minha ? 'Você' : aberta.outra.nome.split(' ')[0]) + ' disse: ';
  bolha.appendChild(leitor);
  if (m.foto) {
    const img = document.createElement('img');
    img.className = 'bolha-foto';
    img.alt = '';
    img.setAttribute('aria-label', 'Foto enviada na conversa');
    img.addEventListener('click', function () { if (img.src) window.open(img.src, '_blank', 'noopener'); });
    bolha.appendChild(img);
    const carregarFoto = function () {
      enderecoDaFotoDaConversa(m.foto).then(function (url) {
        if (url) img.src = url; else img.alt = 'Foto indisponível';
      });
    };
    if (podeBaixarFotoAgora() || minha) {
      carregarFoto();
    } else {
      // "Baixar mídia no 4G" desligado: só baixa quando a pessoa pede
      const ver = document.createElement('button');
      ver.type = 'button';
      ver.className = 'chip-rapido';
      ver.textContent = '📷 Toque para ver a foto';
      ver.addEventListener('click', function () { ver.remove(); carregarFoto(); });
      bolha.insertBefore(ver, img);
    }
    // A foto empurra o que vem depois: quem estava no fim continua no fim
    img.addEventListener('load', function () { if (estavaNoFim) rolarParaOFim(); });
  }
  if (m.texto) {
    const texto = document.createElement('div');
    texto.textContent = m.texto;
    bolha.appendChild(texto);
  }
  const meta = document.createElement('div');
  meta.className = 'msg-meta';
  meta.innerHTML = '<span>' + escapar(horaDoApp(m.criada_em)) + '</span>' +
    (minha ? '<span class="msg-checks">' + svgChecks + '</span>' : '');
  bloco.appendChild(bolha);
  bloco.appendChild(meta);
  return bloco;
}

async function enderecoDaFotoDaConversa(caminho) {
  if (enderecosDasFotos[caminho]) return enderecosDasFotos[caminho];
  try {
    const { data, error } = await banco.storage.from('conversas').createSignedUrl(caminho, 3600);
    if (error) throw error;
    enderecosDasFotos[caminho] = data.signedUrl;
    return data.signedUrl;
  } catch (erro) {
    console.log(erro);
    return null;
  }
}

function estaPertoDoFim() {
  const caixa = $('chat-mensagens');
  return caixa.scrollHeight - caixa.scrollTop - caixa.clientHeight < 160;
}
function rolarParaOFim() {
  setTimeout(function () { $('chat-mensagens').scrollTop = $('chat-mensagens').scrollHeight; }, 30);
}
function irParaOFim() { $('chat-mensagens').scrollTo({ top: $('chat-mensagens').scrollHeight, behavior: 'instant' }); }

let estavaNoFim = true;
let rolagemMarcada = false;
$('chat-mensagens').addEventListener('scroll', function () {
  if (rolagemMarcada) return;
  rolagemMarcada = true;
  setTimeout(function () {
    rolagemMarcada = false;
    if (!aberta) return;
    estavaNoFim = estaPertoDoFim();
    if (novasAbaixo && ultimaNaVista() >= naTela[naTela.length - 1]) contarNovasAbaixo(0);
    conferirLeitura();
  }, 150);
}, { passive: true });
document.addEventListener('visibilitychange', conferirLeitura);
window.addEventListener('resize', function () { if (aberta && estavaNoFim) irParaOFim(); });

// ---------- Leitura ----------
// A mensagem mais recente que apareceu na tela. 0: nenhuma, porque o app está atrás de outro.
function ultimaNaVista() {
  if (!aberta || document.hidden) return 0;
  const fim = $('chat-mensagens').getBoundingClientRect().bottom;
  const blocos = $('chat-mensagens-inner').querySelectorAll('.msg-bloco[data-id]');
  for (let i = blocos.length - 1; i >= 0; i--) {
    const lugar = blocos[i].getBoundingClientRect();
    if (lugar.top + Math.min(lugar.height, 40) <= fim + 1) return Number(blocos[i].dataset.id);
  }
  return 0;
}

// Conta ao banco até onde a pessoa leu. Chegar mensagem, prévia ou notificação não passa por aqui.
let marcadaAte = 0;           // 0: ainda não falou com o banco. Na abertura, fala uma vez mesmo sem novas, para limpar o aviso do sino
let leituraMarcada = false;
function conferirLeitura() {
  if (!aberta || leituraMarcada || !naTela.length || !navigator.onLine) return;
  if (naoLidas.semContagem) { marcarAvisosComoLidos(); return; }
  const c = aberta;
  const ate = ultimaNaVista();
  if (!ate || (marcadaAte && ate <= Math.max(marcadaAte, c.lidaAte))) return;
  if (marcadaAte && !c.novas && c.ultima && c.ultima.id >= ate) return;   // só mensagens da própria pessoa
  leituraMarcada = true;
  naFilaDeMensagens(async function () {
    if (aberta !== c || saindo) return;
    const ate = ultimaNaVista();
    if (!ate) return;
    const primeira = !marcadaAte;
    const antes = c.lidaAte;
    const data = await pedirMensagens('marcar_conversa_lida', { p_reserva: c.reserva.id, p_ate: ate, p_desde: temAnteriores ? maisAntiga : 0 }, true);
    if (!data) return;
    juntarConversas(data);
    if (primeira || c.lidaAte > antes) atualizarBolinhas();
    if (aberta !== c) return;
    marcadaAte = ate;
    if (c.lidaAte >= ate) return;
    // Há não lidas mais antigas do que as que vieram: traz até elas, e só então marca
    while (aberta === c && temAnteriores && maisAntiga > c.lidaAte) await carregarAnteriores(500);
    marcadaAte = 1;
  }).then(function () { return true; }, function (erro) { console.log(erro); }).then(function (deuCerto) {
    leituraMarcada = false;
    if (deuCerto) conferirLeitura();   // outra pode ter aparecido enquanto o banco respondia
  });
}

async function conferirSePodeEnviar() {
  if (!aberta) return;
  const reserva = aberta.reserva.id;
  const { data, error } = await banco.rpc('motivo_sem_conversa', { p_reserva: reserva });
  if (error) { console.log(error); return; }
  const fechada = !!data;
  if (fechada) fechadasPeloBanco.add(reserva); else fechadasPeloBanco.delete(reserva);
  if (!aberta || aberta.reserva.id !== reserva) return;
  $('chat-fechada').textContent = data || '';
  $('chat-fechada').classList.toggle('oculto', !fechada);
  $('ver-viagem-fechada').classList.toggle('oculto', !fechada);
  $('form-enviar').classList.toggle('oculto', fechada);
  document.querySelector('.chips-rapidos').classList.toggle('oculto', fechada);
  // Bloqueio com viagem confirmada: conversa aberta só para o essencial
  const restrita = $('chat-restrita');
  restrita.textContent = '';
  restrita.classList.add('oculto');
  if (fechada) return;
  const aviso = await banco.rpc('aviso_da_conversa', { p_reserva: aberta.reserva.id });
  if (aviso.error) { console.log(aviso.error); return; }
  restrita.textContent = aviso.data || '';
  restrita.classList.toggle('oculto', !aviso.data);
}

// Só no banco sem o script 41: lá, "lida" é o aviso do sino
async function marcarAvisosComoLidos() {
  const ate = ultimaNaVista();
  if (!ate || ate !== naTela[naTela.length - 1] || marcadaAte === ate) return;
  const reserva = aberta.reserva.id;
  marcadaAte = ate;
  await banco.from('aviso').update({ lido: true }).eq('link', 'conversa.html?reserva=' + reserva).eq('lido', false);
  atualizarBolinhas();
}

// Com a conversa aberta, a mensagem inteira chega na hora por este canal. O da lista também avisa,
// e a busca completa o que faltar.
function ouvirMensagens() {
  if (canal) { try { banco.removeChannel(canal); } catch (e) { console.log(e); } }
  canal = null;
  try {
    if (banco.channel) {
      const reserva = aberta.reserva.id;
      canal = banco.channel('conversa-' + reserva)
        .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'mensagem', filter: 'reserva=eq.' + reserva },
          function (mudanca) {
            if (!aberta || aberta.reserva.id !== reserva || !mudanca.new || !conferirConta()) return;
            if (!buscadoAte) { buscarMensagensNovas().catch(function (e) { console.log(e); }); return; }  // o histórico ainda não veio
            chegaram([mudanca.new]);
            conferirLeitura();
          })
        .on('system', {}, function (recado) {
          if (recado.status === 'ok' && aberta && aberta.reserva.id === reserva) {
            buscarMensagensNovas().then(conferirLeitura).catch(function (e) { console.log(e); });
          }
        })
        .subscribe();
    }
  } catch (erro) { console.log(erro); }
}

// ---------- Enviar ----------

async function enviar(texto, foto) {
  if (!aberta) return false;
  if (!navigator.onLine) { await mostrarAviso('Sem internet', 'A mensagem não foi enviada. Tente de novo quando tiver sinal.'); return false; }
  const reserva = aberta.reserva.id;
  const { data, error } = await banco.rpc('enviar_mensagem', { p_reserva: reserva, p_texto: texto || '', p_foto: foto || null });
  if (error) {
    await mostrarAviso('Não foi enviada', error.code === 'P0001' ? error.message : 'Não deu certo. Tente de novo.');
    if (error.code === 'P0001') conferirSePodeEnviar();
    return false;
  }
  if (aberta && aberta.reserva.id === reserva) {
    mostrarMensagens([{ id: data, autor: eu.usuario.id, texto: texto || '', foto: foto || null, criada_em: new Date().toISOString() }]);
    if (!maisAntiga) maisAntiga = data;
    rolarParaOFim();
  }
  tocarSom('enviou');
  return true;
}

$('form-enviar').addEventListener('submit', async function (e) {
  e.preventDefault();
  const campo = $('input-mensagem');
  const texto = campo.value.trim();
  if (!texto) { campo.focus(); return; }
  const botao = this.querySelector('.btn-enviar');
  botao.disabled = true;
  campo.value = '';
  const foi = await enviar(texto);
  if (!foi) campo.value = texto;
  botao.disabled = false;
  campo.focus();
});

document.querySelectorAll('.chip-rapido[data-rapida]').forEach(function (botao) {
  botao.addEventListener('click', async function () {
    botao.disabled = true;
    await enviar(botao.dataset.rapida);
    botao.disabled = false;
  });
});

// ---------- Foto ----------

function escolherFoto(daCamera) {
  const campo = daCamera ? $('input-foto-camera') : $('input-foto-file');
  campo.value = '';
  campo.click();
}
$('btn-foto').addEventListener('click', function () { escolherFoto(false); });
$('acao-enviar-foto-menu').addEventListener('click', function () { fecharModal('modal-mais'); escolherFoto(false); });
$('acao-tirar-foto-menu').addEventListener('click', function () { fecharModal('modal-mais'); escolherFoto(true); });
$('input-foto-file').addEventListener('change', function () { mandarFoto(this.files && this.files[0]); });
$('input-foto-camera').addEventListener('change', function () { mandarFoto(this.files && this.files[0]); });

async function mandarFoto(arquivo) {
  if (!arquivo || !aberta) return;
  if (!navigator.onLine) { await mostrarAviso('Sem internet', 'A foto não foi enviada. Tente de novo quando tiver sinal.'); return; }
  const reserva = aberta.reserva.id;
  const aguarde = document.createElement('div');
  aguarde.className = 'msg-bloco enviada enviando';
  aguarde.innerHTML = '<div class="bolha">Enviando foto...</div>';
  $('chat-mensagens-inner').appendChild(aguarde);
  rolarParaOFim();
  try {
    const blob = await reduzirFoto(arquivo, ladoDaFoto());
    const caminho = reserva + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.jpg';
    const { error } = await banco.storage.from('conversas').upload(caminho, blob, { contentType: 'image/jpeg' });
    if (error) throw error;
    await enviar('', caminho);
  } catch (erro) {
    mostrarErro(erro);
  } finally {
    aguarde.remove();
  }
}

// Tamanho da foto conforme "Multimídia > Qualidade das fotos"
function ladoDaFoto() {
  const q = preferenciaDoApp('multimidia').qualidadeFotos;
  return q === 'alta' ? 1280 : q === 'padrao' ? 960 : 720;
}

// ---------- Mais opções ----------

$('btn-mais-opcoes').addEventListener('click', function () { abrirModal('modal-mais'); });
$('acao-ponto-encontro').addEventListener('click', async function () {
  fecharModal('modal-mais');
  if (!aberta) return;
  const noCaminho = aberta.trecho.embarcaNoCaminho;
  const ponto = noCaminho ? '' : (aberta.viagem.ponto_encontro || '').trim();
  if (!ponto) {
    await mostrarAviso('Sem ponto de encontro', noCaminho
      ? 'O embarque é em ' + nomeDoLugar(aberta.trecho.origem) + ', no meio do caminho. Escreva na conversa o lugar e a hora.'
      : 'Essa viagem não tem ponto de encontro marcado. Escreva na conversa onde vocês vão se encontrar.');
    $('input-mensagem').value = '📍 Ponto de encontro' + (noCaminho ? ' em ' + nomeDoLugar(aberta.trecho.origem) : '') + ': ';
    $('input-mensagem').focus();
    return;
  }
  enviar('📍 Ponto de encontro: ' + ponto + ' (' + nomeDoLugar(aberta.viagem.origem) + ')');
});

// Abre a viagem desta reserva, no trecho dela. Se a viagem sumiu, a conversa continua na tela.
async function verViagem() {
  fecharModal('modal-mais');
  if (!aberta) return;
  const c = aberta;
  const { data, error } = await lerDoBancoAgora(banco.from('viagem').select('id').eq('id', c.viagem.id).maybeSingle());
  if (aberta !== c) return;
  if (error) { mostrarErro(error, { tentar: verViagem }); return; }
  if (!data) {
    await mostrarAviso('Viagem indisponível', 'Essa viagem não está mais disponível para você. A conversa continua aqui.');
    return;
  }
  location.href = 'viagem.html?id=' + c.viagem.id + '&origem=' + c.trecho.origem + '&destino=' + c.trecho.destino +
    '&reserva=' + c.reserva.id;
}
$('acao-ver-viagem').addEventListener('click', verViagem);
$('ver-viagem-fechada').addEventListener('click', verViagem);
$('acao-ver-perfil').addEventListener('click', function () { fecharModal('modal-mais'); });

// Contato: ligar ou WhatsApp (o telefone só aparece com a reserva aceita)
$('btn-ligar-contato').addEventListener('click', async function () {
  if (!aberta || !aberta.outra.id) return;
  const { data, error } = await banco.rpc('telefone_de', { outra: aberta.outra.id });
  if (error) { mostrarErro(error); return; }
  if (!data) {
    await mostrarAviso('Telefone indisponível', 'O telefone só aparece quando a reserva está aceita e a pessoa cadastrou o WhatsApp.');
    return;
  }
  const numero = soNumeros(data);
  const comPais = numero.length <= 11 ? '55' + numero : numero;
  $('contato-resumo').textContent = 'Falar com ' + aberta.outra.nome + ' sobre a viagem ' + aberta.rota + '.';
  $('link-ligar-tel').href = 'tel:+' + comPais;
  $('link-whats-contato').href = 'https://wa.me/' + comPais + '?text=' +
    encodeURIComponent('Olá, ' + aberta.outra.nome.split(' ')[0] + '! Falo pelo Lite Caronas sobre a viagem ' + aberta.rota + '.');
  abrirModal('modal-contato');
});

const modaisAbertos = {};   // id -> função que avisa o histórico que a janela fechou
function abrirModal(id) {
  if (modaisAbertos[id]) return;
  const antes = document.activeElement;
  const fechou = abrirJanela(function () { fecharModal(id); });
  modaisAbertos[id] = function () { fechou(); if (antes && antes.focus) antes.focus(); };
  $(id).classList.add('aberto');
  $(id).setAttribute('aria-hidden', 'false');
}
function fecharModal(id) {
  if (!modaisAbertos[id]) return;
  const fechou = modaisAbertos[id];
  delete modaisAbertos[id];
  $(id).classList.remove('aberto');
  $(id).setAttribute('aria-hidden', 'true');
  fechou();
}
document.querySelectorAll('[data-fechar]').forEach(function (botao) {
  botao.addEventListener('click', function () { fecharModal(botao.dataset.fechar); });
});
document.querySelectorAll('.modal-overlay').forEach(function (fundo) {
  fundo.addEventListener('click', function (e) { if (e.target === fundo) fecharModal(fundo.id); });
});
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape') return;
  const abertos = document.querySelectorAll('.modal-overlay.aberto');
  if (abertos.length) abertos.forEach(function (m) { fecharModal(m.id); });
  else if (aberta) $('btn-voltar-lista').click();
});
