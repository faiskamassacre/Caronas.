// Notificações: os avisos novos, os alertas de viagem e os avisos já lidos.
// Tocar num aviso marca como lido e abre a tela certa. Avisos e alertas são blocos separados:
// a falha de um não apaga nem segura o outro. Mensagens não lidas são outra contagem (Mensagens).

const $ = function (id) { return document.getElementById(id); };
const ICONE_AVISO = {
  reserva_pedida: 'users', reserva_oferecida: 'car', reserva_aceita: 'circle-check', reserva_recusada: 'circle-x',
  reserva_contraproposta: 'coins', reserva_cancelada: 'triangle-alert', nao_apareceu: 'triangle-alert', destino_comum: 'map-pin', alerta_viagem: 'car', mensagem: 'message-circle', moderacao: 'shield', lembrete: 'alarm-clock',
  coisa: 'package', coisa_entregue: 'package-check', coisa_cancelada: 'triangle-alert'
};
const TITULO_AVISO = {
  reserva_pedida: 'Pedido de vaga', reserva_oferecida: 'Carona oferecida', reserva_aceita: 'Reserva confirmada', reserva_recusada: 'Reserva recusada',
  reserva_contraproposta: 'Nova contraproposta', reserva_cancelada: 'Reserva cancelada', nao_apareceu: 'Falta marcada', destino_comum: 'Carona na sua rota',
  alerta_viagem: 'Carona na sua rota', mensagem: 'Nova mensagem', moderacao: 'Aviso da moderação', lembrete: 'Lembrete de viagem', lugar_novo: 'Lugar novo',
  coisa: 'Leva pra mim?', coisa_entregue: 'Entrega feita', coisa_cancelada: 'Entrega cancelada'
};
const LIMITE = 60;

(async function comecar() {
  try {
    if (!await exigirCadastro()) return;
  } catch (erro) {
    recadoDeFalha('novas-recado', erro, 'as notificações', function () { location.reload(); });
    recadoDeFalha('alertas-recado', erro, 'os alertas', function () { location.reload(); });
    return;
  }
  await Promise.all([carregar(), carregarAlertas()]);
  if (location.hash === '#alertas') $('alertas').scrollIntoView();
  document.addEventListener('lite:aviso-novo', carregar);   // chegou um aviso com a tela aberta
  quandoVoltarInteira(function () { carregar(); carregarAlertas(); });
})();

// Falhou: o que já estava na tela continua, com o recado e o "Tentar de novo" só deste bloco
function recadoDeFalha(id, erro, oQue, tentar) {
  console.log(erro);
  const recado = $(id);
  recado.textContent = (navigator.onLine ? 'Não consegui carregar ' : 'Sem internet para carregar ') + oQue + '. ';
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'link-botao';
  botao.textContent = 'Tentar de novo';
  botao.addEventListener('click', function () { recado.textContent = 'Carregando...'; recado.tabIndex = -1; recado.focus({ preventScroll: true }); tentar(); });
  recado.appendChild(botao);
  recado.hidden = false;
}

// ---------- Avisos ----------

let vezDosAvisos = 0;
async function carregar() {
  const vez = ++vezDosAvisos;
  try {
    const { data, error } = await banco.from('aviso').select('id, tipo, texto, link, lido, criado_em')
      .order('criado_em', { ascending: false }).limit(LIMITE);
    if (error) throw error;
    const novos = data.filter(function (a) { return !a.lido; });
    // Com a lista cheia, pode haver mais não lidos do que os que vieram
    const total = data.length < LIMITE ? novos.length : await avisosNaoLidos();
    if (vez !== vezDosAvisos) return;
    mostrarAvisos('lista-novas', novos);
    mostrarAvisos('lista-anteriores', data.filter(function (a) { return a.lido; }));
    preencherBolinha('novas-numero', total, total === 1 ? ' notificação nova' : ' notificações novas');
    $('marcar-todos').hidden = !total;
    $('novas-recado').textContent = 'Nenhuma notificação nova.';
    $('novas-recado').hidden = novos.length > 0;
    $('anteriores').hidden = novos.length === data.length;
    porFotosDeQuemMandou(novos.concat(data)).catch(function (erro) { console.log(erro); });   // sem a foto, fica o ícone
  } catch (erro) {
    if (vez === vezDosAvisos) recadoDeFalha('novas-recado', erro, 'as notificações', carregar);
  }
}

function mostrarAvisos(id, avisos) { $(id).replaceChildren.apply($(id), avisos.map(cartaoAviso)); }

function quando(data) {
  const d = new Date(data);
  const minutos = Math.round((Date.now() - d.getTime()) / 60000);
  if (minutos < 1) return 'agora';
  if (minutos < 60) return minutos + ' min';
  if (minutos < 24 * 60) return Math.round(minutos / 60) + ' h';
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
}

// O banco manda uma frase só. As que o app conhece viram título e prévia; as outras aparecem inteiras.
function partesDoAviso(a) {
  const texto = (a.texto || '').replace(/\s*Toque para ver\.$/, '');
  if (a.tipo === 'mensagem') {
    const mensagem = /^(.+?) mandou mensagem: "([\s\S]*)"$/.exec(texto);
    if (mensagem) return { titulo: mensagem[1] + ' enviou mensagem', texto: mensagem[2] };
    const foto = /^(.+?) mandou uma foto/.exec(texto);
    if (foto) return { titulo: foto[1] + ' enviou uma foto', texto: 'Toque para ver na conversa.' };
  }
  if (a.tipo === 'alerta_viagem') {
    const viagem = /^Saiu uma viagem que você queria: (.+?) → (.+?), (\d\d\/\d\d às \d\d:\d\d)\.?$/.exec(texto);
    if (viagem) return { titulo: TITULO_AVISO.alerta_viagem, texto: viagem[1] + ' a ' + viagem[2] + ', ' + viagem[3] + '.' };
  }
  return { titulo: TITULO_AVISO[a.tipo] || 'Notificação', texto: texto };
}

function reservaDoAviso(a) {
  return a.tipo === 'mensagem' ? Number((/[?&]reserva=(\d+)/.exec(a.link || '') || [])[1]) || 0 : 0;
}

function cartaoAviso(a) {
  const li = document.createElement('li');
  const link = document.createElement('a');
  link.className = 'lc-cartao av-aviso' + (a.lido ? ' lido' : '');
  link.href = a.link || '#';
  link.innerHTML = '<span class="av-figura" aria-hidden="true">' + icone(ICONE_AVISO[a.tipo] || 'bell') + '</span>' +
    '<span class="av-corpo"><strong></strong><span></span></span><small></small>';
  if (reservaDoAviso(a)) link.querySelector('.av-figura').dataset.reserva = reservaDoAviso(a);
  const partes = partesDoAviso(a);
  link.querySelector('strong').textContent = partes.titulo;
  link.querySelector('.av-corpo > span').textContent = partes.texto;
  link.querySelector('small').textContent = quando(a.criado_em);
  link.addEventListener('click', async function (e) {
    e.preventDefault();
    if (!a.lido) {
      const { error } = await banco.from('aviso').update({ lido: true }).eq('id', a.id);
      if (error) console.log(error);   // continua como novo; abrir a tela é o mais importante
    }
    if (a.link) location.href = a.link;
    else { carregar(); atualizarBolinhas(); }
  });
  li.appendChild(link);
  return li;
}

// A foto entra só nos avisos de mensagem: a conversa diz de qual reserva é, e a reserva diz quem é a
// outra pessoa. O banco só entrega as reservas de que eu participo.
async function porFotosDeQuemMandou(avisos) {
  const ids = Array.from(new Set(avisos.map(reservaDoAviso).filter(Boolean)));
  if (!ids.length) return;
  const { data, error } = await banco.from('reserva')
    .select('id, passageiro, passageiro_perfil:perfil!reserva_passageiro_fkey(foto), viagem(perfil(foto))').in('id', ids);
  if (error) throw error;
  data.forEach(function (r) {
    const pessoa = r.passageiro === contaDaTela ? r.viagem && r.viagem.perfil : r.passageiro_perfil;
    if (!pessoa || !pessoa.foto) return;
    document.querySelectorAll('.av-figura[data-reserva="' + r.id + '"]').forEach(function (figura) {
      const foto = new Image();
      foto.alt = '';
      foto.onload = function () { figura.replaceChildren(foto); };
      porFoto(foto, pessoa.foto, function () {});
    });
  });
}

$('marcar-todos').addEventListener('click', async function () {
  if (!navigator.onLine) { await mostrarAviso('Sem internet', 'Precisa de internet para fazer isso.'); return; }
  const botao = $('marcar-todos');
  botao.disabled = true;
  const { error } = await banco.from('aviso').update({ lido: true }).eq('lido', false);
  botao.disabled = false;
  if (error) { mostrarErro(error); return; }
  await carregar();
  if (botao.hidden) $('novas-titulo').focus({ preventScroll: true });   // o botão saiu: o foco fica no bloco dele
  atualizarBolinhas();
});

// ---------- Alertas de viagem ----------

async function carregarAlertas() {
  try {
    const [lugares, alertas] = await Promise.all([carregarLugares(),
      banco.from('alerta_viagem').select('id, origem, destino, data').order('criado_em', { ascending: false })]);
    if (alertas.error) throw alertas.error;
    const nome = function (id) {
      const l = lugares.find(function (x) { return x.id === id; });
      return l ? nomeComCidade(l, lugares) : '?';
    };
    $('lista-alertas').replaceChildren.apply($('lista-alertas'), alertas.data.map(function (a) {
      return cartaoAlerta(a, a.origem ? nome(a.origem) : 'Qualquer lugar', nome(a.destino));
    }));
    $('alertas-recado').textContent = 'Você não tem alertas. Toque em "Criar alerta", escolha a rota e depois "Me avise".';
    $('alertas-recado').hidden = alertas.data.length > 0;
  } catch (erro) { recadoDeFalha('alertas-recado', erro, 'os alertas', carregarAlertas); }
}

function cartaoAlerta(a, origem, destino) {
  const li = document.createElement('li');
  const passou = a.data && a.data < dataLocal(new Date());
  const dia = a.data && new Date(a.data + 'T12:00');
  li.className = 'lc-cartao av-alerta' + (passou ? ' passou' : '');
  li.innerHTML = '<div class="lc-linha"><div class="lc-lado"><p class="av-dia"></p><p></p></div></div>' +
    '<button type="button" class="av-lixeira">' + icone('trash-2') + '</button>';
  li.querySelector('.lc-linha').prepend(blocoDaRota(origem, destino));
  li.querySelector('.av-dia').textContent = dia ? diaEMes(dia) : 'Qualquer dia';
  li.querySelector('.av-dia + p').textContent = passou ? 'Já passou' : dia ? maiuscula(dia.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '')) : '';
  const texto = origem + ' a ' + destino + ', ' + (dia ? diaEMes(dia) : 'qualquer dia');
  const botao = li.querySelector('button');
  botao.setAttribute('aria-label', 'Apagar alerta: ' + texto);
  botao.addEventListener('click', async function () {
    const certeza = await mostrarAviso('Apagar alerta?', texto + '\nVocê deixa de ser avisado sobre essa rota.',
      [{ texto: 'Apagar alerta', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
    if (!certeza) return;
    botao.disabled = true;
    const { error } = await banco.from('alerta_viagem').delete().eq('id', a.id);
    if (error) { botao.disabled = false; mostrarErro(error); return; }
    carregarAlertas();
  });
  return li;
}
