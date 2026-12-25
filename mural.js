// Murais.
//   mural.html?tipo=viagens  -> para quem precisa de carona: viagens dos motoristas
//   mural.html?tipo=pedidos  -> para quem vai viajar: pedidos dos passageiros
//   mural.html?tipo=coisas   -> para quem vai viajar: coisas para levar ("Leva pra mim?")
// Filtros opcionais na URL: &origem=5&destino=4&data=2026-12-20

const $ = function (id) { return document.getElementById(id); };
const parametros = new URLSearchParams(location.search);
const TIPO = ['pedidos', 'coisas'].includes(parametros.get('tipo')) ? parametros.get('tipo') : 'viagens';
const NOMES_TAMANHO = { pequeno: 'Pequeno', medio: 'Médio', grande: 'Grande' };
const NOMES_VEICULO = { carro: 'Carro', moto: 'Moto', caminhonete: 'Caminhonete' };

let eu = null;
let meuId = null;
let lugares = [];
let niveis = {};

$('mb-publicar').addEventListener('click', () => $('mb-opcoes').showModal());
function alternarFiltros() {
  abrirPainel($('mb-painel').hidden);
  // Aberto ou fechado fica na entrada do histórico, como os filtros: quem volta acha como deixou
  marcarEntrada({ painel: !$('mb-painel').hidden });
  if (!$('caixa-alerta').hidden) mostrarCaixaDeAlerta(lerFiltro());
}
function abrirPainel(abrir) {
  $('mb-painel').hidden = !abrir;
  for (const id of ['mb-dia', 'mb-filtros']) $(id).setAttribute('aria-expanded', String(abrir));
}
$('mb-filtros').addEventListener('click', alternarFiltros);
$('mb-dia').addEventListener('click', alternarFiltros);
$('mb-limpar').addEventListener('click', limparFiltros);
// "Buscar destino", no Início, abre o mural já no campo de destino. Vale só nesta chegada: carregar()
// tira isto do endereço, e a aba Mural, o voltar e o recarregar não mexem no foco.
const QUER_DESTINO = TIPO === 'viagens' && parametros.get('foco') === 'destino';
const PAINEL_DE_ANTES = (history.state || {}).painel;   // undefined: a tela acabou de ser aberta
abrirPainel(PAINEL_DE_ANTES === undefined ? TIPO === 'coisas' || QUER_DESTINO : PAINEL_DE_ANTES);

(async function comecar() {
  if (TIPO === 'viagens') {
    $('titulo').textContent = 'Próximas viagens';
    $('subtitulo').textContent = 'Viagens oferecidas pelos motoristas';
    document.title = 'Viagens · Lite Caronas';
  } else if (TIPO === 'pedidos') {
    $('titulo').textContent = 'Pedidos de carona';
    $('subtitulo').textContent = 'Pedidos dos passageiros';
    document.title = 'Pedidos · Lite Caronas';
  } else {
    $('titulo').textContent = 'Coisas para levar';
    $('subtitulo').textContent = 'Quem quer mandar uma coisa';
    document.title = 'Coisas · Lite Caronas';
  }
  document.querySelectorAll('#abas a').forEach(function (a) {
    if (a.dataset.tipo === TIPO) a.setAttribute('aria-current', 'page');
  });
  // Busca e ordem valem para viagens e pedidos
  if (TIPO === 'coisas') document.querySelectorAll('.nao-coisas').forEach(function (el) { el.hidden = true; });
  try {
    // O perfil, os lugares e a primeira página não dependem um do outro: vêm ao mesmo tempo.
    // Nada aparece antes de o cadastro ser conferido.
    const usuario = await usuarioDaTela();
    if (!usuario) { irParaEntrar(); return; }
    const vindoLugares = carregarLugares();
    vindoLugares.catch(function () {});  // se falhar, o erro aparece no await abaixo
    meuId = usuario.id;
    adiantarPrimeiraPagina();
    eu = await exigirCadastro();
    if (!eu) return;
    lugares = await vindoLugares;
    preencherLugares($('origem'), lugares);
    preencherLugares($('destino'), lugares);
    $('origem').options[0].textContent = 'Qualquer lugar';
    $('destino').options[0].textContent = 'Qualquer lugar';
    $('origem').value = parametros.get('origem') || '';
    $('destino').value = parametros.get('destino') || '';
    $('data').min = dataLocal(new Date());
    $('data').value = parametros.get('data') || '';  // sem dia escolhido: mostra todos os próximos dias
    $('busca').value = $('busca').value || parametros.get('q') || '';  // quem já começou a digitar não perde o texto
    $('ordem').value = parametros.get('ordem') === 'recentes' ? 'recentes' : 'proximas';
    const voltando = lugarDeAntes();
    const carregou = carregar();
    // Quem já tocou em outro campo enquanto a tela abria continua nele
    if (QUER_DESTINO && document.activeElement === document.body) $('destino')._digitar.campo.focus();
    await carregou;
    if (voltando) await voltarAoLugar(voltando);
  } catch (erro) {
    console.log(erro);
    mostrarEstado('erro');
  }
})();

// ---------- Estados do mural: carregando, vazio, sem resultado, erro, sem internet ----------
function mostrarCarregando(sim) {
  $('esqueleto').hidden = !sim;
  $('carregando').textContent = sim ? 'Carregando...' : '';
}

function mostrarEstado(qual, filtro) {
  mostrarCarregando(false);
  const caixa = $('vazio');
  const botao = $('estado-botao');
  let texto = '';
  let acao = null;
  if (qual === 'sem-internet') {
    texto = 'Sem internet agora. Quando o sinal voltar, o mural carrega sozinho.';
    acao = ['Tentar de novo', tentarDeNovo];
  } else if (qual === 'erro') {
    texto = pagina && pagina.mostrados ? 'Não consegui carregar o resto agora.' : 'Não consegui carregar o mural agora.';
    acao = ['Tentar de novo', lugares.length ? tentarDeNovo : function () { location.reload(); }];
  } else if (qual === 'pausado') {
    texto = (TIPO === 'viagens' ? 'Ainda não achei viagem para essa busca, mas a busca não terminou.'
      : 'Ainda não achei nada para essa busca, mas a busca não terminou.') + ' Continue para olhar o resto.';
    acao = ['Continuar busca', continuarBusca];
  } else if (qual === 'sem-resultado') {
    texto = TIPO === 'viagens' ? 'Nenhuma viagem para essa busca.'
      : TIPO === 'pedidos' ? 'Nenhum pedido para essa busca.' : 'Nenhuma coisa para levar nessa busca.';
    acao = ['Limpar filtros', limparFiltros];
  } else {
    texto = TIPO === 'viagens' ? 'Ainda não tem viagem marcada nos próximos dias.'
      : TIPO === 'pedidos' ? 'Ninguém pediu carona nos próximos dias.' : 'Ninguém quer mandar coisa nos próximos dias.';
  }
  $('estado-texto').textContent = texto;
  botao.hidden = !acao;
  if (acao) { botao.textContent = acao[0]; botao.onclick = acao[1]; }
  caixa.dataset.estado = qual;
  caixa.hidden = false;
}

function temFiltro(filtro) { return !!(filtro.origem || filtro.destino || filtro.dia || filtro.texto); }

function limparFiltros() {
  $('origem').value = '';
  $('destino').value = '';
  $('data').value = '';
  $('busca').value = '';
  $('ordem').value = 'proximas';
  carregar();
}

// Sinal voltou: carrega de novo se o mural estava parado por falta de internet ou erro
window.addEventListener('online', function () {
  const estado = $('vazio').dataset.estado;
  if (!$('vazio').hidden && (estado === 'sem-internet' || estado === 'erro') && lugares.length) tentarDeNovo();
});

['origem', 'destino', 'data'].forEach(function (id) { $(id).addEventListener('change', carregar); });
$('ordem').addEventListener('change', carregar);
// Busca: espera a pessoa parar de digitar (350 ms) antes de procurar
let esperaBusca = null;
let ultimaBusca = '';
$('busca').addEventListener('input', function () {
  clearTimeout(esperaBusca);
  esperaBusca = setTimeout(function () {
    const texto = lerFiltro().texto;
    if (texto === ultimaBusca) return;
    carregar();
  }, 350);
});
$('filtro').addEventListener('submit', function (e) { e.preventDefault(); $('busca').blur(); });

// "Usar minha localização" em "Saindo de" (fica embaixo das duas caixas)
ligarMinhaLocalizacao($('origem'), function () { return lugares; }, true);
$('filtro').querySelector('.lado-a-lado').after($('origem').closest('.campo').nextElementSibling);
$('qualquer-dia').addEventListener('click', function () { $('data').value = ''; carregar(); });

function nomeDoLugar(id) {
  const l = lugares.find(function (x) { return x.id === Number(id); });
  return l ? l.nome : '?';
}

// Começo e fim do dia escolhido, no horário do aparelho
function limitesDoDia(dia) {
  const inicio = new Date(dia + 'T00:00');
  const fim = new Date(inicio);
  fim.setDate(fim.getDate() + 1);
  return { inicio: inicio, fim: fim };
}

// Cada busca tem a sua "página" (filtro, até onde leu, o que já mostrou). Só a última
// vale: a resposta de uma busca antiga que chega atrasada é jogada fora.
let carregamento = 0;
async function carregar() {
  if (!eu) return;  // ainda abrindo a tela: o começo chama de novo
  const minha = ++carregamento;
  // "Leva pra mim?" desligado pelo moderador: o mural de coisas vira o de viagens
  if (TIPO === 'coisas' && !(await levaPraMimLigado())) {
    const url = new URL(location.href);
    url.searchParams.set('tipo', 'viagens');
    location.replace(url);
    return;
  }
  if (minha !== carregamento) return;
  const filtro = lerFiltro();
  ultimaBusca = filtro.texto;

  $('mb-dia').textContent = (filtro.dia ? filtro.dia.split('-').reverse().join('/') : 'Todos os dias') + ' ⌄';
  $('mb-filtros').classList.toggle('com-filtro', !!(filtro.origem || filtro.destino || filtro.dia || filtro.ordem === 'recentes'));
  if (TIPO === 'viagens') $('titulo').textContent = filtro.dia ? 'Viagens' : 'Próximas viagens';
  // Guarda o filtro na URL (para o botão voltar e para compartilhar)
  const url = new URL(location.href);
  url.searchParams.set('tipo', TIPO);
  ['origem', 'destino'].forEach(function (k) { filtro[k] ? url.searchParams.set(k, filtro[k]) : url.searchParams.delete(k); });
  url.searchParams.set('data', filtro.dia);
  filtro.texto ? url.searchParams.set('q', filtro.texto) : url.searchParams.delete('q');
  filtro.ordem === 'recentes' ? url.searchParams.set('ordem', 'recentes') : url.searchParams.delete('ordem');
  url.searchParams.delete('foco');
  marcarEntrada({ painel: !$('mb-painel').hidden }, url);
  document.querySelectorAll('#abas a').forEach(function (a) {
    const destino = new URL(url);
    destino.searchParams.set('tipo', a.dataset.tipo);
    a.href = destino.pathname.split('/').pop() + destino.search;
  });

  $('todos-os-dias').hidden = !!filtro.dia;
  $('qualquer-dia').hidden = !filtro.dia;
  $('ordem-explica').textContent = filtro.ordem === 'recentes'
    ? 'Primeiro o que foi publicado por último.'
    : (TIPO === 'viagens' ? 'Primeiro as viagens que saem mais cedo.' : 'Primeiro os pedidos para os dias mais próximos.');
  mostrarCarregando(true);
  $('vazio').hidden = true;
  $('ver-mais').hidden = true;
  $('busca-incompleta').textContent = '';
  for (const id of ['caixa-alerta', 'publicar-pedido', 'publicar-coisa', 'publicar-viagem']) $(id).hidden = true;
  $('lista').innerHTML = '';
  pagina = { filtro: filtro, cursor: null, acabou: false, buscando: false, pausada: false, vistos: new Set(), mostrados: 0 };
  niveis = {};
  await buscarMais(pagina);
}

// Continua a busca "p" de onde ela parou. É o caminho do começo, do "Ver mais",
// da rolagem e do "Tentar de novo".
async function buscarMais(p) {
  if (!p || p !== pagina || p.buscando || p.acabou) return;
  if (!navigator.onLine) { $('ver-mais').hidden = true; mostrarEstado('sem-internet'); return; }
  p.buscando = true;
  p.pausada = false;
  $('vazio').hidden = true;
  $('busca-incompleta').textContent = '';
  mostrarProcurando(p);
  let falha = null;
  try {
    await carregarLote(p);
  } catch (erro) {
    falha = erro;
    console.log(erro);
  }
  p.buscando = false;
  if (p !== pagina) return;  // a pessoa já fez outra busca
  mostrarCarregando(false);
  $('ver-mais').disabled = false;
  $('ver-mais').textContent = p.pausada ? 'Continuar busca' : 'Ver mais';
  $('ver-mais').hidden = !!falha || p.acabou || (p.pausada && !p.mostrados);
  if (falha) { mostrarEstado(navigator.onLine ? 'erro' : 'sem-internet'); return; }
  if (!p.acabou) {
    // Ainda há o que olhar: nada aqui pode parecer o fim da busca
    if (p.pausada && !p.mostrados) mostrarEstado('pausado');
    else if (p.pausada) $('busca-incompleta').textContent = 'A busca não terminou: ainda há ' + (TIPO === 'viagens' ? 'viagens' : 'pedidos') + ' para olhar.';
    seguirSePerto();
    return;
  }
  if (!p.mostrados) mostrarEstado(temFiltro(p.filtro) ? 'sem-resultado' : 'vazio');
  mostrarBotaoDoFim(p.filtro);
}

// Sem nenhum cartão ainda: o esqueleto. Com cartões: o botão do fim diz que está procurando.
function mostrarProcurando(p) {
  mostrarCarregando(!p.mostrados);
  $('ver-mais').hidden = !p.mostrados;
  $('ver-mais').disabled = true;
  $('ver-mais').textContent = 'Procurando mais...';
}

// ---------- Voltar ao mesmo ponto da lista ----------
// Ao sair do mural fica guardado, só nesta aba, quantos cartões havia e a posição da tela. Vale para
// quem volta à mesma entrada do histórico, com a mesma busca.
window.addEventListener('pagehide', function () {
  if (!pagina) return;
  try {
    sessionStorage.setItem(LUGAR_NO_MURAL, JSON.stringify({
      conta: contaDaTela, pos: lugarNoHistorico.pos, busca: location.search, cartoes: pagina.mostrados, y: scrollY }));
  } catch (erro) { console.log(erro); }
});
function lugarDeAntes() {
  const chegada = performance.getEntriesByType('navigation')[0];
  if (!chegada || chegada.type !== 'back_forward') return null;
  try {
    const l = JSON.parse(sessionStorage.getItem(LUGAR_NO_MURAL) || 'null');
    return l && l.y > 0 && l.conta === contaDaTela && l.pos === lugarNoHistorico.pos && l.busca === location.search ? l : null;
  } catch (erro) { console.log(erro); return null; }
}
async function voltarAoLugar(l) {
  const p = pagina;
  let mexeu = false;
  const parar = function () { mexeu = true; };
  const gestos = ['pointerdown', 'wheel', 'keydown'];
  gestos.forEach(function (g) { window.addEventListener(g, parar, { passive: true }); });
  for (let vez = 0; vez < 5 && !mexeu && p === pagina && !p.acabou && p.mostrados < l.cartoes && $('vazio').hidden; vez++) await buscarMais(p);
  gestos.forEach(function (g) { window.removeEventListener(g, parar); });
  if (!mexeu && p === pagina) window.scrollTo({ top: l.y, behavior: 'instant' });
}

// Só o toque da pessoa continua uma busca pausada
function continuarBusca() {
  if (navigator.onLine && loginVencido()) { location.reload(); return; }
  return buscarMais(pagina);
}

// Depois de uma falha: continua do mesmo ponto, sem perder o que já apareceu
function tentarDeNovo() {
  if (navigator.onLine && loginVencido()) { location.reload(); return; }  // o filtro está no endereço
  return pagina ? buscarMais(pagina) : carregar();
}

function lerFiltro() {
  const texto = TIPO === 'coisas' ? '' : $('busca').value.trim();
  return {
    origem: Number($('origem').value) || null,
    destino: Number($('destino').value) || null,
    dia: $('data').value,
    texto: texto.length >= 2 ? texto : '',
    ordem: $('ordem').value === 'recentes' ? 'recentes' : 'proximas'
  };
}

// ---------- Mural aos poucos: 20 por vez ----------
const PAGINA = 20;
const PAGINAS_POR_VEZ = 5;
let pagina = null;

// Busca as próximas viagens ou pedidos e põe os cartões no fim da lista.
// Nas viagens, parte do que vem é descartada aqui no aparelho (paradas fora de ordem, horário
// que já passou). Se faltar cartão, busca a página seguinte, até 5 por vez. Depois disso a
// busca fica pausada: o cursor continua guardado e a pessoa decide se segue.
async function carregarLote(p) {
  let novos = 0;
  for (let volta = 0; !p.acabou && novos < PAGINA; volta++) {
    if (volta === PAGINAS_POR_VEZ) { p.pausada = true; return; }
    if (volta && !p.mostrados) $('carregando').textContent = 'Procurando em mais páginas...';
    const linhas = await buscarPagina(p.filtro, p.cursor);
    if (p !== pagina) return;
    const ultima = linhas[linhas.length - 1];
    if (p.cursor && ultima && ultima.id === p.cursor.id) throw new Error('A busca não saiu do lugar.');
    const itens = filtrarItens(linhas, p.filtro).filter(function (i) { return !p.vistos.has(i.id); });
    itens.forEach(function (item) {
      p.vistos.add(item.id);
      $('lista').appendChild(TIPO === 'viagens' ? cartaoViagem(item, p.filtro)
        : TIPO === 'pedidos' ? cartaoPedido(item) : cartaoCoisa(item));
    });
    novos += itens.length;
    p.mostrados += itens.length;
    if (ultima) p.cursor = ultima;
    if (linhas.length < PAGINA || TIPO === 'coisas') p.acabou = true;  // coisas: vem tudo de uma vez
    if (itens.length) { mostrarProcurando(p); mostrarNotas(p, itens); }
  }
}

// As estrelas chegam logo depois dos cartões, para a pessoa não esperar por elas
async function mostrarNotas(p, itens) {
  const notas = await carregarNiveis(itens.map(function (i) { return i.perfil && i.perfil.id; }));
  if (p !== pagina) return;
  Object.assign(niveis, notas);
  $('lista').querySelectorAll('small[data-nota]').forEach(function (nota) {
    if (!itens.some(function (i) { return i.perfil && i.perfil.id === nota.dataset.nota; })) return;
    nota.textContent = textoDaPessoa(niveis[nota.dataset.nota]);
    nota.removeAttribute('data-nota');
  });
}

quandoVoltarInteira(async function () {
  const notas = Array.from($('lista').querySelectorAll('small[data-pessoa]'));
  Object.assign(niveis, await carregarNiveis(notas.map(function (n) { return n.dataset.pessoa; }), true));
  notas.forEach(function (n) { if (!n.dataset.nota) n.textContent = textoDaPessoa(niveis[n.dataset.pessoa]); });
});

// A primeira página é pedida junto com o perfil e os lugares, com o filtro que está no endereço.
// Só é usada se o filtro da tela for o mesmo na hora de mostrar.
let adiantada = null;
function adiantarPrimeiraPagina() {
  if (TIPO === 'coisas' || !navigator.onLine) return;
  const texto = (parametros.get('q') || '').trim();
  const filtro = {
    origem: Number(parametros.get('origem')) || null,
    destino: Number(parametros.get('destino')) || null,
    dia: parametros.get('data') || '',
    texto: texto.length >= 2 ? texto : '',
    ordem: parametros.get('ordem') === 'recentes' ? 'recentes' : 'proximas'
  };
  adiantada = { filtro: JSON.stringify(filtro), linhas: buscarPagina(filtro, null) };
  adiantada.linhas.catch(function () {});  // se falhar, o erro aparece quando a página for usada
}

function buscarPagina(filtro, cursor) {
  const pronta = adiantada;
  adiantada = null;
  if (pronta && !cursor && pronta.filtro === JSON.stringify(filtro)) return pronta.linhas;
  return TIPO === 'viagens' ? buscarViagens(filtro, cursor)
    : TIPO === 'pedidos' ? buscarPedidos(filtro, cursor) : buscarCoisas(filtro);
}

function filtrarItens(linhas, filtro) {
  if (TIPO !== 'viagens') return linhas;
  const agora = new Date();
  return linhas.filter(function (v) {
    if (new Date(v.data_hora) < agora) return false;
    if (filtro.origem && filtro.destino && filtro.origem === filtro.destino) return false;
    return viagemServe(v, filtro.origem, filtro.destino);
  });
}

// Ordem e "continuar de onde parou" (cursor): nunca repete nem pula item
function ordenarEContinuar(consulta, filtro, cursor, campoData, campoCriado) {
  if (filtro.ordem === 'recentes') {
    consulta = consulta.order(campoCriado, { ascending: false }).order('id', { ascending: false });
    if (cursor) consulta = consulta.or(campoCriado + '.lt."' + cursor[campoCriado] + '",and(' +
      campoCriado + '.eq."' + cursor[campoCriado] + '",id.lt.' + cursor.id + ')');
  } else {
    consulta = consulta.order(campoData).order('id');
    if (cursor) consulta = consulta.or(campoData + '.gt."' + cursor[campoData] + '",and(' +
      campoData + '.eq."' + cursor[campoData] + '",id.gt.' + cursor.id + ')');
  }
  return consulta.limit(PAGINA);
}

$('ver-mais').addEventListener('click', continuarBusca);
// Se o "Ver mais" continua à vista depois de carregar, busca a próxima também
function seguirSePerto() {
  const p = pagina;
  // Olha a posição só depois: com a pessoa rolando rápido, o observador não vê o botão sair e voltar
  setTimeout(function () {
    if ($('ver-mais').getBoundingClientRect().top < innerHeight + 300) seguirSozinho(p);
  }, 100);
}
// Continua sem a pessoa tocar: nunca uma busca antiga nem uma que está pausada
function seguirSozinho(p) {
  if (p && p === pagina && !p.pausada && !$('ver-mais').hidden) buscarMais(p);
}
// Chegou perto do fim da lista: carrega mais sozinho
if ('IntersectionObserver' in window) {
  new IntersectionObserver(function (entradas) {
    if (entradas.some(function (e) { return e.isIntersecting; })) seguirSozinho(pagina);
  }, { rootMargin: '300px' }).observe($('ver-mais'));
}

function mostrarBotaoDoFim(filtro) {
  if (TIPO === 'viagens') mostrarCaixaDeAlerta(filtro);
  const consulta = new URLSearchParams();
  if (filtro.origem) consulta.set('origem', filtro.origem);
  if (filtro.destino) consulta.set('destino', filtro.destino);
  if (filtro.dia) consulta.set('data', filtro.dia);
  if (TIPO === 'viagens') {
    $('publicar-pedido').href = 'pedido-novo.html?' + consulta;
    $('publicar-pedido').hidden = false;
  } else if (TIPO === 'coisas') {
    $('publicar-coisa').href = 'coisa-nova.html?' + consulta;
    $('publicar-coisa').hidden = false;
  } else {
    $('publicar-viagem').href = 'viagem-nova.html?' + consulta;
    $('publicar-viagem').hidden = false;
  }
}

// ---------- Alerta de viagem ("Me avise quando tiver viagem") ----------

function textoDoAlerta(filtro) {
  const dia = filtro.dia
    ? new Date(filtro.dia + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
    : 'em qualquer dia';
  return (filtro.origem ? 'De ' + nomeDoLugar(filtro.origem) : 'De qualquer lugar') +
    ' para ' + nomeDoLugar(filtro.destino) + ', ' + dia;
}

function mostrarCaixaDeAlerta(filtro) {
  $('caixa-alerta').hidden = false;
  if (!filtro.destino) {
    $('alerta-texto').textContent = ($('mb-painel').hidden ? 'Abra os filtros e escolha o destino em "Indo para".'
      : 'Escolha acima para onde você vai ("Indo para").') + ' Quando um motorista publicar essa viagem, o app te avisa.';
  } else {
    $('alerta-texto').textContent = textoDoAlerta(filtro) + '. Quando um motorista publicar essa viagem, o app te avisa.';
  }
}

$('criar-alerta').addEventListener('click', async function () {
  const filtro = { origem: Number($('origem').value) || null, destino: Number($('destino').value) || null, dia: $('data').value };
  if (!filtro.destino) {
    await mostrarAviso('Para onde você vai?', 'Escolha o destino em "Indo para", nos filtros, e toque de novo em "Me avise".');
    if ($('mb-painel').hidden) alternarFiltros();
    $('destino')._digitar.campo.focus();
    return;
  }
  const botao = $('criar-alerta');
  botao.disabled = true;
  const { error } = await banco.from('alerta_viagem')
    .insert({ origem: filtro.origem, destino: filtro.destino, data: filtro.dia || null });
  botao.disabled = false;
  if (error) {
    if (error.code === 'P0001') await mostrarAviso('Não deu', error.message);
    else if (!navigator.onLine) await mostrarAviso('Sem internet', 'Precisa de internet para criar o alerta.');
    else mostrarErro(error);
    return;
  }
  const situacao = await situacaoDosAvisosNoCelular();
  const texto = textoDoAlerta(filtro) + '.\nQuando sair uma viagem assim, aparece uma notificação no 🔔 do app.';
  if (situacao === 'desligado') {
    const ligar = await mostrarAviso('Alerta criado', texto + '\nQuer receber a notificação também com o app fechado?', [
      { texto: 'Ligar notificações no celular', valor: true, principal: true },
      { texto: 'Agora não', valor: false }
    ]);
    if (ligar && await ligarAvisosNoCelular()) await mostrarAviso('Pronto', 'As notificações no celular estão ligadas.');
  } else {
    await mostrarAviso('Alerta criado', texto + (situacao === 'ligado' ? '\nA notificação chega também com o app fechado.' : ''));
  }
});

// ---------- Viagens (mural de motoristas) ----------

async function buscarViagens(filtro, cursor) {
  const agora = new Date();
  // Com busca, a lista vem da função buscar_viagens (arquivo 30). Toda coluna usada
  // nos filtros abaixo precisa estar no select (regra do Supabase para funções).
  let consulta = filtro.texto ? banco.rpc('buscar_viagens', { p_texto: filtro.texto }) : banco.from('viagem');
  consulta = consulta
    .select('id, motorista, origem, destino, paradas, data_hora, criada_em, cancelada_em, vagas_livres, preco_vaga, leva_carga, perfil(id, nome, foto), veiculo(tipo)')
    .is('cancelada_em', null)
    .gt('vagas_livres', 0)
    .gte('data_hora', agora.toISOString())
    .neq('motorista', meuId);
  if (filtro.dia) {
    const dia = limitesDoDia(filtro.dia);
    consulta = consulta.gte('data_hora', (dia.inicio > agora ? dia.inicio : agora).toISOString()).lt('data_hora', dia.fim.toISOString());
  }
  // O banco já manda só quem passa pelos lugares escolhidos (saída, parada ou chegada).
  // O sentido do caminho é conferido depois, em viagemServe.
  if (filtro.origem) consulta = consulta.or('origem.eq.' + filtro.origem + ',paradas.cs.{' + filtro.origem + '}');
  if (filtro.destino) consulta = consulta.or('destino.eq.' + filtro.destino + ',paradas.cs.{' + filtro.destino + '}');
  const { data, error } = await ordenarEContinuar(consulta, filtro, cursor, 'data_hora', 'criada_em');
  if (error) throw error;
  return data;
}

function cartaoViagem(v, filtro) {
  const quando = new Date(v.data_hora);
  const li = criarCartao(v.perfil);
  linha(li, 'mb-vagas', v.vagas_livres + (v.vagas_livres === 1 ? ' vaga' : ' vagas'));
  const corpo = li.querySelector('.cartao-corpo');

  linha(corpo, 'cartao-rota', nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino));
  const usaParada = (filtro.origem && filtro.origem !== v.origem) || (filtro.destino && filtro.destino !== v.destino);
  if (v.paradas && v.paradas.length) {
    linha(corpo, 'cartao-parada' + (usaParada ? ' destaque-parada' : ''), 'Passa por: ' + v.paradas.map(nomeDoLugar).join(', '));
  }
  linha(corpo, 'cartao-info',
    quando.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' +
    quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
  linha(corpo, 'cartao-info',
    (v.veiculo ? NOMES_VEICULO[v.veiculo.tipo] || 'Veículo' : 'Carona') +
    (v.leva_carga ? ' · leva carga' : ''));
  linha(corpo, 'cartao-preco', v.preco_vaga != null ? dinheiro(v.preco_vaga) + ' por vaga' : 'Preço a combinar');
  if (usaParada) {
    const trecho = [];
    if (filtro.origem && filtro.origem !== v.origem) trecho.push('pega você em ' + nomeDoLugar(filtro.origem));
    if (filtro.destino && filtro.destino !== v.destino) trecho.push('deixa você em ' + nomeDoLugar(filtro.destino));
    linha(corpo, 'cartao-parada destaque-parada', 'No caminho: ' + trecho.join(' e ') +
      (v.preco_vaga != null ? '. O preço é da viagem inteira: combine o valor do seu trecho.' : '.'));
  }

  const botao = document.createElement('a');
  botao.className = 'botao-ok botao-link botao-cartao';
  // Leva a busca junto, para a tela já abrir com o trecho da pessoa
  botao.href = 'viagem.html?id=' + v.id + (filtro.origem ? '&origem=' + filtro.origem : '') +
    (filtro.destino ? '&destino=' + filtro.destino : '');
  botao.textContent = 'Ver viagem →';
  const rodape = document.createElement('div');
  rodape.className = 'mb-rodape';
  rodape.append(corpo.querySelector('.cartao-preco'), botao);
  li.appendChild(rodape);
  return li;
}

// ---------- Pedidos (mural de passageiros) ----------

async function buscarPedidos(filtro, cursor) {
  let consulta = filtro.texto ? banco.rpc('buscar_pedidos', { p_texto: filtro.texto }) : banco.from('pedido_mural');
  consulta = consulta
    .select('id, passageiro, origem, destino, data, criado_em, situacao, vagas, valor_oferecido, leva_carga, observacoes, perfil(id, nome, foto)')
    .eq('situacao', 'aberto')
    .gte('data', dataLocal(new Date()))
    .neq('passageiro', meuId);
  if (filtro.dia) consulta = consulta.eq('data', filtro.dia);
  if (filtro.origem) consulta = consulta.eq('origem', filtro.origem);
  if (filtro.destino) consulta = consulta.eq('destino', filtro.destino);
  const { data, error } = await ordenarEContinuar(consulta, filtro, cursor, 'data', 'criado_em');
  if (error) throw error;
  return data;
}

function cartaoPedido(p) {
  const li = criarCartao(p.perfil);
  linha(li, 'mb-vagas', p.vagas + (p.vagas === 1 ? ' vaga' : ' vagas'));
  const corpo = li.querySelector('.cartao-corpo');
  linha(corpo, 'cartao-rota', nomeDoLugar(p.origem) + ' → ' + nomeDoLugar(p.destino));
  linha(corpo, 'cartao-info',
    new Date(p.data + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }) + (p.leva_carga ? ' · leva carga' : ''));
  if (p.observacoes) linha(corpo, 'cartao-obs', '“' + p.observacoes + '”');
  linha(corpo, 'cartao-preco', p.valor_oferecido != null ? 'Oferece ' + dinheiro(p.valor_oferecido) + ' por vaga' : 'Valor a combinar');

  const botao = document.createElement('a');
  botao.className = 'botao-ok botao-link botao-cartao';
  botao.href = 'oferecer.html?pedido=' + p.id;
  botao.textContent = 'Oferecer carona';
  const rodape = document.createElement('div');
  rodape.className = 'mb-rodape';
  rodape.append(corpo.querySelector('.cartao-preco'), botao);
  li.appendChild(rodape);
  return li;
}

// ---------- Coisas para levar ("Leva pra mim?") ----------

async function buscarCoisas(filtro) {
  let consulta = banco.from('encomenda')
    .select('id, remetente, origem, destino, data, descricao, tamanho, foto, quem_recebe, onde_entregar, valor, perfil:perfil!encomenda_remetente_fkey(id, nome, foto)')
    .eq('situacao', 'aberta')
    .gte('data', dataLocal(new Date()))
    .neq('remetente', meuId)
    .order('data')
    .order('criada_em')
    .limit(200);
  if (filtro.dia) consulta = consulta.gte('data', filtro.dia);
  if (filtro.origem) consulta = consulta.eq('origem', filtro.origem);
  if (filtro.destino) consulta = consulta.eq('destino', filtro.destino);
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}

function cartaoCoisa(c) {
  const li = criarCartao(c.perfil);
  const corpo = li.querySelector('.cartao-corpo');
  const linhaCoisa = document.createElement('div');
  linhaCoisa.className = 'coisa-linha';
  linhaCoisa.appendChild(miniaturaDaCoisa(c));
  const textos = document.createElement('div');
  linha(textos, 'cartao-rota', c.descricao);
  linha(textos, 'cartao-info', nomeDoLugar(c.origem) + ' → ' + nomeDoLugar(c.destino));
  linha(textos, 'cartao-info', NOMES_TAMANHO[c.tamanho] + ' · até ' +
    new Date(c.data + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }));
  linhaCoisa.appendChild(textos);
  corpo.appendChild(linhaCoisa);
  linha(corpo, 'cartao-info', 'Entregar para ' + c.quem_recebe + (c.onde_entregar ? ' · ' + c.onde_entregar : ''));
  linha(corpo, 'cartao-preco', c.valor != null ? 'Paga ' + dinheiro(c.valor) : 'Valor a combinar');

  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'botao-ok botao-cartao';
  botao.textContent = 'Eu levo';
  botao.addEventListener('click', function () { euLevo(c, botao); });
  li.appendChild(botao);
  return li;
}


async function euLevo(c, botao) {
  const certeza = await mostrarAviso('Você vai levar?',
    c.descricao + '\n' + nomeDoLugar(c.origem) + ' → ' + nomeDoLugar(c.destino) + '\n' +
    'Entregar para ' + c.quem_recebe + (c.onde_entregar ? ', ' + c.onde_entregar : '') + '\n' +
    (c.valor != null ? 'Você recebe ' + dinheiro(c.valor) + ', em mãos ou Pix.' : 'Valor a combinar.') + '\n\n' +
    'Depois combine com ' + (c.perfil ? c.perfil.nome.split(' ')[0] : 'a pessoa') + ' onde pegar.',
    [{ texto: 'Sim, eu levo', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  if (!navigator.onLine) { mostrarAviso('Sem internet', 'Precisa de internet para fazer isso.'); return; }
  botao.disabled = true;
  try {
    const { error } = await banco.rpc('levar_coisa', { p_encomenda: c.id });
    if (error) throw error;
    const ir = await mostrarAviso('Combinado!', 'O app avisou quem mandou. Em Minhas viagens você acha os telefones e o botão "Entreguei".',
      [{ texto: 'Ver em Minhas viagens', valor: true, principal: true }, { texto: 'Ficar aqui', valor: false }]);
    if (ir) { location.href = 'minhas-viagens.html'; return; }
  } catch (erro) {
    await mostrarErro(erro);
  }
  carregar();
}

// ---------- Partes do cartão ----------

function criarCartao(perfil) {
  const li = document.createElement('li');
  li.className = 'cartao';
  const topo = document.createElement('a');
  topo.className = 'cartao-pessoa';
  topo.href = 'perfil.html?id=' + (perfil ? perfil.id : '');
  const foto = document.createElement('img');
  foto.className = 'foto-pequena';
  foto.alt = '';
  foto.width = 56; foto.height = 56;
  foto.loading = 'lazy';
  porFoto(foto, perfil && perfil.foto);
  const nomes = document.createElement('span');
  const nome = document.createElement('strong');
  nome.textContent = perfil ? perfil.nome : 'Pessoa';
  const nota = document.createElement('small');
  if (perfil) nota.dataset.pessoa = perfil.id;
  if (perfil && !niveis[perfil.id]) {
    nota.dataset.nota = perfil.id;     // mostrarNotas preenche
    nota.textContent = '\u00a0';
  } else nota.textContent = textoDaPessoa(perfil && niveis[perfil.id]);
  nomes.appendChild(nome);
  nomes.appendChild(nota);
  topo.appendChild(foto);
  topo.appendChild(nomes);
  li.appendChild(topo);
  const corpo = document.createElement('div');
  corpo.className = 'cartao-corpo';
  li.appendChild(corpo);
  return li;
}

function linha(pai, classe, texto) {
  const p = document.createElement('p');
  p.className = classe;
  p.textContent = texto;
  pai.appendChild(p);
}
