// Avisos: lista dos avisos da pessoa (os mais novos primeiro).
// Tocar num aviso marca como lido e abre a tela certa.

const $ = function (id) { return document.getElementById(id); };
const ICONE_AVISO = {
  reserva_pedida: 'users', reserva_oferecida: 'car', reserva_aceita: 'circle-check', reserva_recusada: 'circle-x',
  reserva_contraproposta: 'coins', reserva_cancelada: 'triangle-alert', nao_apareceu: 'triangle-alert', destino_comum: 'map-pin', alerta_viagem: 'bell-ring', mensagem: 'message-circle', moderacao: 'shield', lembrete: 'alarm-clock',
  coisa: 'package', coisa_entregue: 'package-check', coisa_cancelada: 'triangle-alert'
};

let eu = null;

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    await carregar();
    await carregarAlertas();
    if (location.hash === '#alertas') $('alertas').scrollIntoView();
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar.';
    mostrarErro(erro);
  }
})();

async function carregar() {
  const { data, error } = await banco.from('aviso').select('id, tipo, texto, link, lido, criado_em')
    .order('criado_em', { ascending: false }).limit(60);
  if (error) throw error;
  const lista = $('lista-avisos');
  lista.innerHTML = '';
  data.forEach(function (a) { lista.appendChild(cartaoAviso(a)); });
  $('vazio').hidden = data.length > 0;
  $('marcar-todos').hidden = !data.some(function (a) { return !a.lido; });
  $('carregando').hidden = true;
}

function quando(data) {
  const d = new Date(data);
  const minutos = Math.round((Date.now() - d.getTime()) / 60000);
  if (minutos < 1) return 'agora';
  if (minutos < 60) return 'há ' + minutos + ' min';
  if (minutos < 24 * 60) return 'há ' + Math.round(minutos / 60) + ' h';
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
}

function cartaoAviso(a) {
  const li = document.createElement('li');
  const link = document.createElement('a');
  link.className = 'cartao cartao-aviso' + (a.lido ? '' : ' nao-lido');
  link.href = a.link || '#';
  const bolinha = document.createElement('span');
  bolinha.className = 'aviso-icone';
  bolinha.setAttribute('aria-hidden', 'true');
  bolinha.innerHTML = icone(ICONE_AVISO[a.tipo] || 'bell');
  const corpo = document.createElement('span');
  const texto = document.createElement('span');
  texto.className = 'aviso-texto';
  texto.textContent = (a.lido ? '' : 'Novo: ') + a.texto;
  const hora = document.createElement('small');
  hora.textContent = quando(a.criado_em);
  corpo.appendChild(texto);
  corpo.appendChild(hora);
  link.appendChild(bolinha);
  link.appendChild(corpo);
  link.addEventListener('click', async function (e) {
    e.preventDefault();
    if (!a.lido) await banco.from('aviso').update({ lido: true }).eq('id', a.id);
    if (a.link) location.href = a.link;
    else carregar();
  });
  li.appendChild(link);
  return li;
}

$('marcar-todos').addEventListener('click', async function () {
  const { error } = await banco.from('aviso').update({ lido: true }).eq('lido', false);
  if (error) { mostrarErro(error); return; }
  carregar();
});

// ---------- Alertas de viagem ----------

async function carregarAlertas() {
  const lugares = await carregarLugares();
  const nome = function (id) {
    const l = lugares.find(function (x) { return x.id === id; });
    return l ? nomeComCidade(l, lugares) : '?';
  };
  const { data, error } = await banco.from('alerta_viagem').select('id, origem, destino, data')
    .order('criado_em', { ascending: false });
  if (error) throw error;
  const hoje = dataLocal(new Date());
  const lista = $('lista-alertas');
  lista.innerHTML = '';
  data.forEach(function (a) {
    const li = document.createElement('li');
    li.className = 'linha-alerta';
    const texto = document.createElement('span');
    const passou = a.data && a.data < hoje;
    texto.textContent = (a.origem ? nome(a.origem) : 'Qualquer lugar') + ' → ' + nome(a.destino) + ' · ' +
      (a.data ? new Date(a.data + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }) : 'qualquer dia') +
      (passou ? ' (já passou)' : '');
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'link-botao texto-perigo';
    botao.textContent = 'Apagar';
    botao.setAttribute('aria-label', 'Apagar alerta ' + texto.textContent);
    botao.addEventListener('click', async function () {
      botao.disabled = true;
      const { error } = await banco.from('alerta_viagem').delete().eq('id', a.id);
      if (error) { botao.disabled = false; mostrarErro(error); return; }
      carregarAlertas();
    });
    li.appendChild(texto);
    li.appendChild(botao);
    lista.appendChild(li);
  });
  $('alertas-vazio').hidden = data.length > 0;
}
