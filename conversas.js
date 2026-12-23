// Conversas (visual novo): lista + conversa na mesma tela.
// conversas.html            -> lista das conversas
// conversas.html?reserva=ID -> já abre a conversa daquela reserva
// Só o motorista e o passageiro de uma reserva aceita conversam.
// Mensagens novas chegam na hora (Supabase Realtime) e, por garantia,
// a tela também confere de 20 em 20 segundos.
// Dá para mandar texto, respostas rápidas, o ponto de encontro e foto.

const $ = function (id) { return document.getElementById(id); };

let eu = null;
let lugares = [];
let conversas = [];          // uma por reserva
let aberta = null;           // conversa aberta agora
let mostradas = new Set();   // ids das mensagens já na tela
let ultimoId = 0;
let canal = null;
let ultimoDia = '';
const enderecosDasFotos = {}; // caminho -> endereço assinado

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    lugares = await carregarLugares();
    await carregarLista();
    const pedida = Number(new URLSearchParams(location.search).get('reserva'));
    if (pedida) await abrirConversa(pedida, true);
    setInterval(function () {
      if (document.hidden || !navigator.onLine) return;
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

async function carregarLista() {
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
  const naoLidas = new Set(ra.data.map(function (a) { return a.link; }));

  conversas = rr.data.filter(function (r) {
    if (!r.viagem) return false;
    if (ultima[r.id]) return true;
    return r.situacao === 'aceita' && new Date(r.viagem.data_hora) > ha60dias;
  }).map(function (r) {
    const souMotorista = r.viagem.motorista === eu.usuario.id;
    const outra = (souMotorista ? r.passageiro_perfil : r.viagem.perfil) || { id: null, nome: 'Conta excluída', foto: null };
    const trecho = trechoDaReserva(r);
    return {
      reserva: r,
      trecho: trecho,
      viagem: r.viagem,
      outra: outra,
      souMotorista: souMotorista,
      papel: souMotorista ? 'Passageiro' : 'Motorista',
      rota: nomeDoLugar(trecho.origem) + ' → ' + nomeDoLugar(trecho.destino),
      ultima: ultima[r.id] || null,
      nova: naoLidas.has('conversa.html?reserva=' + r.id)
    };
  });
  conversas.sort(compararConversas);
  $('carregando').hidden = true;
  mostrarLista();
}

function mostrarLista() {
  const termo = semAcento(($('input-busca').value || '').trim().toLowerCase());
  $('btn-limpar-busca').classList.toggle('oculto', !termo);
  const filtradas = conversas.filter(function (c) {
    if (!termo) return true;
    return semAcento((c.outra.nome + ' ' + c.papel + ' ' + c.rota + ' ' + previaDa(c)).toLowerCase()).indexOf(termo) !== -1;
  });
  const lista = $('lista-conversas');
  lista.innerHTML = '';
  filtradas.forEach(function (c) {
    const cartao = document.createElement('button');
    cartao.type = 'button';
    cartao.className = 'card-conversa' + (c.nova ? ' nao-lida' : '');
    cartao.innerHTML =
      '<div class="avatar-wrap">' + avatarHTML(c.outra) + '</div>' +
      '<div class="conversa-centro">' +
        '<div class="conversa-linha-topo">' +
          '<span class="conversa-nome">' + escapar(c.outra.nome) + '</span>' +
          '<span class="conversa-hora">' + escapar(c.ultima ? horaCurta(c.ultima.criada_em) : horaCurta(c.viagem.data_hora)) + '</span>' +
        '</div>' +
        '<div class="conversa-rota-linha">' + svgCarro +
          '<span class="conversa-rota-texto">' + escapar(c.papel + ' • ' + c.rota) + '</span></div>' +
        '<div class="conversa-linha-base">' +
          '<span class="conversa-previa">' + escapar(previaDa(c)) + '</span>' +
          (c.nova ? '<span class="badge-nao-lida" aria-label="Mensagem nova">1</span>' : '') +
        '</div>' +
      '</div>';
    cartao.addEventListener('click', function () { abrirConversa(c.reserva.id); });
    lista.appendChild(cartao);
  });
  porFotos(lista);
  const vazio = !filtradas.length;
  $('estado-vazio').classList.toggle('oculto', !vazio);
  if (vazio) {
    $('estado-vazio').querySelector('h3').textContent = termo ? 'Nenhuma conversa encontrada' : 'Nenhuma conversa ainda';
    $('estado-vazio-texto').textContent = termo
      ? 'Tente buscar por outro nome, cidade ou trecho da viagem.'
      : 'A conversa abre quando uma reserva é aceita. Aí é só tocar nela aqui.';
  }
}

$('input-busca').addEventListener('input', mostrarLista);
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
  let c = conversas.find(function (x) { return x.reserva.id === idDaReserva; });
  if (!c) {
    await mostrarAviso('Conversa não encontrada', 'Essa conversa não existe mais ou não é sua.');
    return;
  }
  aberta = c;
  mostradas = new Set();
  ultimoId = 0;
  ultimoDia = '';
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
    await buscarMensagensNovas();
    await conferirSePodeEnviar();
    if (aberta === c && !mostradas.size) {
      mostrarDica(estaEncerrada(c) ? SEM_MENSAGENS : 'Nenhuma mensagem ainda. Combine o ponto de encontro e o horário por aqui.');
    }
    rolarParaOFim();
    ouvirMensagens();
    marcarAvisosComoLidos();
  } catch (erro) {
    mostrarErro(erro, { tentar: recarregarTela });
  }
}

function fecharConversa(semHistorico) {
  if (!aberta) return;
  if (canal) { try { banco.removeChannel(canal); } catch (e) { console.log(e); } canal = null; }
  aberta = null;
  $('tela-chat').classList.remove('aberta');
  $('tela-chat').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('sem-rolagem');
  if (!semHistorico) marcarEntrada(null, 'conversas.html');
  carregarLista().catch(function (e) { console.log(e); });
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

async function buscarMensagensNovas() {
  if (!aberta) return;
  const reserva = aberta.reserva.id;
  let consulta = banco.from('mensagem').select('id, autor, texto, foto, criada_em')
    .eq('reserva', reserva).order('id').limit(500);
  if (ultimoId) consulta = consulta.gt('id', ultimoId);
  const { data, error } = await consulta;
  if (error) throw error;
  if (!aberta || aberta.reserva.id !== reserva) return;
  const antes = mostradas.size;
  data.forEach(mostrarMensagem);
  if (mostradas.size > antes && antes > 0) {
    rolarParaOFim();
    marcarAvisosComoLidos();
  }
}

function mostrarDica(texto) {
  const dica = document.createElement('div');
  dica.className = 'divisor-dia dica-conversa';
  dica.style.textTransform = 'none';
  dica.style.letterSpacing = '0';
  dica.textContent = texto;
  $('chat-mensagens-inner').appendChild(dica);
}

function mostrarMensagem(m) {
  if (mostradas.has(m.id)) return;
  mostradas.add(m.id);
  if (m.id > ultimoId) ultimoId = m.id;
  const dica = $('chat-mensagens-inner').querySelector('.dica-conversa');
  if (dica) dica.remove();
  const dia = new Date(m.criada_em).toDateString();
  if (dia !== ultimoDia) {
    ultimoDia = dia;
    const divisor = document.createElement('div');
    divisor.className = 'divisor-dia';
    divisor.textContent = nomeDoDia(m.criada_em);
    $('chat-mensagens-inner').appendChild(divisor);
  }
  const minha = m.autor === eu.usuario.id;
  const bloco = document.createElement('div');
  bloco.className = 'msg-bloco ' + (minha ? 'enviada' : 'recebida');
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
    img.addEventListener('load', function () { if (estaPertoDoFim()) rolarParaOFim(); });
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
  $('chat-mensagens-inner').appendChild(bloco);
  if (!minha && mostradas.size > 1) tocarSom('chegou');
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

async function marcarAvisosComoLidos() {
  if (!aberta) return;
  await banco.from('aviso').update({ lido: true })
    .eq('link', 'conversa.html?reserva=' + aberta.reserva.id).eq('lido', false);
  atualizarBolinhas();
}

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
            if (!aberta || aberta.reserva.id !== reserva || !mudanca.new) return;
            mostrarMensagem(mudanca.new);
            rolarParaOFim();
            if (mudanca.new.autor !== eu.usuario.id) marcarAvisosComoLidos();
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
    mostrarMensagem({ id: data, autor: eu.usuario.id, texto: texto || '', foto: foto || null, criada_em: new Date().toISOString() });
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
