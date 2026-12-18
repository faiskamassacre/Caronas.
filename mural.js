// Murais.
//   mural.html?tipo=viagens  -> para quem precisa de carona: viagens dos motoristas
//   mural.html?tipo=pedidos  -> para quem vai viajar: pedidos dos passageiros
// Filtros opcionais na URL: &origem=5&destino=4&data=2026-12-20

const $ = function (id) { return document.getElementById(id); };
const parametros = new URLSearchParams(location.search);
const TIPO = parametros.get('tipo') === 'pedidos' ? 'pedidos' : 'viagens';
const NOMES_VEICULO = { carro: 'Carro', moto: 'Moto', caminhonete: 'Caminhonete' };

let eu = null;
let lugares = [];
let niveis = {};

(async function comecar() {
  if (TIPO === 'viagens') {
    $('titulo').textContent = 'Preciso de carona';
    $('subtitulo').textContent = 'Viagens oferecidas pelos motoristas';
    document.title = 'Viagens · Lite Caronas';
  } else {
    $('titulo').textContent = 'Quem precisa de carona';
    $('subtitulo').textContent = 'Pedidos dos passageiros';
    document.title = 'Pedidos · Lite Caronas';
  }
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    lugares = await carregarLugares();
    preencherLugares($('origem'), lugares);
    preencherLugares($('destino'), lugares);
    $('origem').options[0].textContent = 'Qualquer lugar';
    $('destino').options[0].textContent = 'Qualquer lugar';
    $('origem').value = parametros.get('origem') || '';
    $('destino').value = parametros.get('destino') || '';
    $('data').min = dataLocal(new Date());
    $('data').value = parametros.get('data') || '';  // sem dia escolhido: mostra todos os próximos dias
    carregar();
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar.';
    mostrarErro(erro);
  }
})();

['origem', 'destino', 'data'].forEach(function (id) { $(id).addEventListener('change', carregar); });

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

let carregamento = 0;  // evita mostrar uma busca antiga por cima de uma nova
async function carregar() {
  const minha = ++carregamento;
  const filtro = { origem: Number($('origem').value) || null, destino: Number($('destino').value) || null, dia: $('data').value };

  // Guarda o filtro na URL (para o botão voltar e para compartilhar)
  const url = new URL(location.href);
  url.searchParams.set('tipo', TIPO);
  ['origem', 'destino'].forEach(function (k) { filtro[k] ? url.searchParams.set(k, filtro[k]) : url.searchParams.delete(k); });
  url.searchParams.set('data', filtro.dia);
  history.replaceState(null, '', url);

  $('todos-os-dias').hidden = !!filtro.dia;
  $('qualquer-dia').hidden = !filtro.dia;
  $('carregando').hidden = false;
  $('vazio').hidden = true;
  $('lista').innerHTML = '';
  try {
    const itens = TIPO === 'viagens' ? await buscarViagens(filtro) : await buscarPedidos(filtro);
    if (minha !== carregamento) return;
    niveis = await carregarNiveis(itens.map(function (i) { return i.perfil && i.perfil.id; }));
    if (minha !== carregamento) return;
    $('carregando').hidden = true;
    itens.forEach(function (item) {
      $('lista').appendChild(TIPO === 'viagens' ? cartaoViagem(item, filtro) : cartaoPedido(item));
    });
    if (!itens.length) {
      $('vazio').textContent = TIPO === 'viagens'
        ? 'Nenhuma viagem encontrada para essa busca.'
        : 'Nenhum pedido encontrado para essa busca.';
      $('vazio').hidden = false;
    }
    mostrarBotaoDoFim(filtro);
  } catch (erro) {
    if (minha !== carregamento) return;
    $('carregando').textContent = 'Não consegui carregar o mural.';
    mostrarErro(erro);
  }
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
  } else {
    $('publicar-viagem').href = 'viagem-nova.html?' + consulta;
    $('publicar-viagem').hidden = false;
  }
}

// ---------- Alerta de viagem ("Me avise quando tiver viagem") ----------

function textoDoAlerta(filtro) {
  const dia = filtro.dia
    ? 'no dia ' + new Date(filtro.dia + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
    : 'em qualquer dia';
  return (filtro.origem ? 'De ' + nomeDoLugar(filtro.origem) : 'De qualquer lugar') +
    ' para ' + nomeDoLugar(filtro.destino) + ', ' + dia;
}

function mostrarCaixaDeAlerta(filtro) {
  $('caixa-alerta').hidden = false;
  if (!filtro.destino) {
    $('alerta-texto').textContent = 'Escolha acima para onde você vai ("Indo para"). Quando um motorista publicar essa viagem, o app te avisa.';
  } else {
    $('alerta-texto').textContent = textoDoAlerta(filtro) + '. Quando um motorista publicar essa viagem, o app te avisa.';
  }
}

$('criar-alerta').addEventListener('click', async function () {
  const filtro = { origem: Number($('origem').value) || null, destino: Number($('destino').value) || null, dia: $('data').value };
  if (!filtro.destino) {
    await mostrarAviso('Para onde você vai?', 'Escolha o lugar em "Indo para" (no alto da tela) e toque de novo em "Me avise".');
    $('destino').focus();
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
  const texto = textoDoAlerta(filtro) + '.\nQuando sair uma viagem assim, aparece um aviso no 🔔 do app.';
  if (situacao === 'desligado') {
    const ligar = await mostrarAviso('Alerta criado', texto + '\nQuer receber o aviso também com o app fechado?', [
      { texto: 'Ligar avisos no celular', valor: true, principal: true },
      { texto: 'Agora não', valor: false }
    ]);
    if (ligar && await ligarAvisosNoCelular()) await mostrarAviso('Pronto', 'Os avisos no celular estão ligados.');
  } else {
    await mostrarAviso('Alerta criado', texto + (situacao === 'ligado' ? '\nO aviso chega também com o app fechado.' : ''));
  }
});

// ---------- Viagens (mural de motoristas) ----------

async function buscarViagens(filtro) {
  const agora = new Date();
  let consulta = banco.from('viagem')
    .select('id, motorista, origem, destino, paradas, data_hora, vagas_livres, preco_vaga, leva_carga, perfil(id, nome, foto), veiculo(tipo)')
    .is('cancelada_em', null)
    .gt('vagas_livres', 0)
    .gte('data_hora', agora.toISOString())
    .neq('motorista', eu.usuario.id)
    .order('data_hora')
    .limit(200);
  if (filtro.dia) {
    const dia = limitesDoDia(filtro.dia);
    consulta = consulta.gte('data_hora', (dia.inicio > agora ? dia.inicio : agora).toISOString()).lt('data_hora', dia.fim.toISOString());
  }
  const { data, error } = await consulta;
  if (error) throw error;
  // Rota: vale a saída/chegada da viagem ou uma parada no caminho
  // (sem internet, a lista guardada pode ter viagens que já saíram)
  return data.filter(function (v) {
    if (new Date(v.data_hora) < agora) return false;
    if (filtro.origem && filtro.destino && filtro.origem === filtro.destino) return false;
    return viagemServe(v, filtro.origem, filtro.destino);
  });
}

function cartaoViagem(v, filtro) {
  const quando = new Date(v.data_hora);
  const li = criarCartao(v.perfil);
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
    (v.veiculo ? NOMES_VEICULO[v.veiculo.tipo] + ' · ' : '') +
    v.vagas_livres + (v.vagas_livres === 1 ? ' vaga livre' : ' vagas livres') +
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
  botao.href = 'viagem.html?id=' + v.id;
  botao.textContent = 'Ver detalhes';
  li.appendChild(botao);
  return li;
}

// ---------- Pedidos (mural de passageiros) ----------

async function buscarPedidos(filtro) {
  let consulta = banco.from('pedido_mural')
    .select('id, passageiro, origem, destino, data, vagas, valor_oferecido, leva_carga, observacoes, perfil(id, nome, foto)')
    .eq('situacao', 'aberto')
    .gte('data', dataLocal(new Date()))
    .neq('passageiro', eu.usuario.id)
    .order('data')
    .order('criado_em')
    .limit(200);
  if (filtro.dia) consulta = consulta.eq('data', filtro.dia);
  if (filtro.origem) consulta = consulta.eq('origem', filtro.origem);
  if (filtro.destino) consulta = consulta.eq('destino', filtro.destino);
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}

function cartaoPedido(p) {
  const li = criarCartao(p.perfil);
  const corpo = li.querySelector('.cartao-corpo');
  linha(corpo, 'cartao-rota', nomeDoLugar(p.origem) + ' → ' + nomeDoLugar(p.destino));
  linha(corpo, 'cartao-info',
    new Date(p.data + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' +
    p.vagas + (p.vagas === 1 ? ' vaga' : ' vagas') + (p.leva_carga ? ' · leva carga' : ''));
  if (p.observacoes) linha(corpo, 'cartao-obs', '“' + p.observacoes + '”');
  linha(corpo, 'cartao-preco', p.valor_oferecido != null ? 'Oferece ' + dinheiro(p.valor_oferecido) + ' por vaga' : 'Valor a combinar');

  const botao = document.createElement('a');
  botao.className = 'botao-ok botao-link botao-cartao';
  botao.href = 'oferecer.html?pedido=' + p.id;
  botao.textContent = 'Oferecer vaga';
  li.appendChild(botao);
  return li;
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
  foto.src = enderecoDaFoto(perfil && perfil.foto);
  foto.alt = '';
  foto.width = 56; foto.height = 56;
  foto.loading = 'lazy';
  const nomes = document.createElement('span');
  const nome = document.createElement('strong');
  nome.textContent = perfil ? perfil.nome : 'Pessoa';
  const nota = document.createElement('small');
  nota.textContent = textoDaPessoa(perfil && niveis[perfil.id]);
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
