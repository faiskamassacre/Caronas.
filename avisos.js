// Avisos: lista dos avisos da pessoa (os mais novos primeiro).
// Tocar num aviso marca como lido e abre a tela certa.

const $ = function (id) { return document.getElementById(id); };
const ICONE_AVISO = {
  reserva_pedida: '🙋', reserva_oferecida: '🚗', reserva_aceita: '✅', reserva_recusada: '❌',
  reserva_contraproposta: '💬', reserva_cancelada: '⚠️', nao_apareceu: '⚠️', destino_comum: '📍', moderacao: '🛡️'
};

let eu = null;

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    await carregar();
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
  const icone = document.createElement('span');
  icone.className = 'aviso-icone';
  icone.setAttribute('aria-hidden', 'true');
  icone.textContent = ICONE_AVISO[a.tipo] || '🔔';
  const corpo = document.createElement('span');
  const texto = document.createElement('span');
  texto.className = 'aviso-texto';
  texto.textContent = (a.lido ? '' : 'Novo: ') + a.texto;
  const hora = document.createElement('small');
  hora.textContent = quando(a.criado_em);
  corpo.appendChild(texto);
  corpo.appendChild(hora);
  link.appendChild(icone);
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
