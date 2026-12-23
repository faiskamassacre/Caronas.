// Publicar pedido de carona: o pedido e depois o resumo.

const $ = function (id) { return document.getElementById(id); };
const MAX_VAGAS = 4;

let eu = null;
let lugares = [];
let preco = null;   // { distancia_km, sugerido, rota_conhecida } ou null
let valorMexido = false;   // a pessoa já mudou o valor? então não troca sozinho
const pedido = { vagas: 1 };

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    lugares = await carregarLugares();
    preencherLugares($('origem'), lugares, true);
    preencherLugares($('destino'), lugares, true);
    const hoje = dataLocal(new Date());
    $('data').min = hoje;
    $('data').value = hoje;
    // Veio do mural? Já preenche a busca que a pessoa fez
    const q = new URLSearchParams(location.search);
    if (q.get('origem')) $('origem').value = q.get('origem');
    if (q.get('destino')) $('destino').value = q.get('destino');
    if (q.get('data') && q.get('data') >= hoje) $('data').value = q.get('data');
    atualizarPreco();
    atualizarVagas();
    $('carregando').hidden = true;
    const pronto = history.state && history.state.pronto;
    ligarPassos(mostrarPasso);
    // Tela recarregada depois de publicar: mostra o "Pronto", e não o formulário vazio
    if (pronto) { terminarPassos(pronto); mostrarPronto(pronto); }
    else mostrarPasso(1);
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar.';
    mostrarErro(erro, { tentar: recarregarTela });
  }
})();

function nomeDoLugar(id) {
  return nomeComCidade(lugares.find(function (x) { return x.id === Number(id); }), lugares);
}

// "Outro lugar": a pessoa escreve um lugar que não está na lista
async function recarregarLugares() {
  lugares = await carregarLugares();
  preencherLugares($('origem'), lugares, true);
  preencherLugares($('destino'), lugares, true);
}
ligarMinhaLocalizacao($('origem'), function () { return lugares; });
ligarOutroLugar($('origem'), function () { return lugares; }, recarregarLugares);
ligarOutroLugar($('destino'), function () { return lugares; }, recarregarLugares);

// Os passos ficam no histórico (ligarPassos, em comum.js). Avançar pelo navegador só vale se nada mudou.
let conferido = null;   // o que estava escrito quando o passo 1 foi aceito
function escrito() {
  return JSON.stringify([['origem', 'destino', 'data', 'valor', 'obs'].map(function (id) { return $(id).value; }),
    $('carga').checked, pedido.vagas]);
}
function mostrarPasso(passo) {
  if (passo === 2 && conferido !== escrito()) return false;
  $('passo-1').hidden = passo !== 1;
  $('passo-2').hidden = passo !== 2;
  $('passo-texto').textContent = 'Passo ' + passo + ' de 2';
  window.scrollTo(0, 0);
}

// ---------- Vagas ----------
function atualizarVagas() {
  $('vagas').textContent = pedido.vagas;
  $('vagas-menos').disabled = pedido.vagas <= 1;
  $('vagas-mais').disabled = pedido.vagas >= MAX_VAGAS;
  atualizarTotal();
}
function atualizarTotal() { mostrarConta($('valor-total'), $('valor'), pedido.vagas); }
$('vagas-menos').addEventListener('click', function () { pedido.vagas--; atualizarVagas(); });
$('vagas-mais').addEventListener('click', function () { pedido.vagas++; atualizarVagas(); });

// ---------- Preço sugerido: aparece quando a rota é escolhida ----------
async function atualizarPreco() {
  const origem = Number($('origem').value);
  const destino = Number($('destino').value);
  preco = null;
  if (!origem || !destino || origem === destino) {
    $('valor-ajuda').textContent = 'Escolha a rota para ver o preço sugerido.';
    return;
  }
  try {
    preco = await buscarPreco(origem, destino);
  } catch (erro) {
    console.log(erro);
  }
  if (preco && preco.rota_conhecida) {
    if (!valorMexido) $('valor').value = valorNoCampo(preco.sugerido);
    $('valor-ajuda').textContent = 'Preço sugerido para essa rota: ' + dinheiro(preco.sugerido) +
      ' (' + Number(preco.distancia_km) + ' km). É só uma referência: vocês podem combinar outro valor.';
  } else if (preco) {
    if (!valorMexido) $('valor').value = valorNoCampo(preco.sugerido);
    $('valor-ajuda').textContent = 'Sugestão pela cidade mais perto: ' + dinheiro(preco.sugerido) +
      ' (' + Number(preco.distancia_km) + ' km). Combine o valor com o motorista. ' + TEXTO_A_COMBINAR;
  } else {
    if (!valorMexido) $('valor').value = '';
    $('valor-ajuda').textContent = 'Essa rota não tem preço sugerido (por exemplo, dentro da mesma cidade). ' +
      'Ofereça um valor justo. ' + TEXTO_A_COMBINAR;
  }
  atualizarTotal();
}
$('origem').addEventListener('change', atualizarPreco);
$('destino').addEventListener('change', atualizarPreco);
$('valor').addEventListener('input', function () { valorMexido = true; atualizarTotal(); });

// ---------- Continuar ----------
$('passo-1').addEventListener('submit', function (e) {
  e.preventDefault();
  const erro = this.querySelector('.erro-texto');
  erro.textContent = '';

  const origem = Number($('origem').value);
  const destino = Number($('destino').value);
  if (!origem || !destino) { erro.textContent = erroDaRota($('origem'), $('destino')); return; }
  if (origem === destino) { erro.textContent = 'A saída e o destino precisam ser diferentes.'; return; }
  if (!$('data').value) { erro.textContent = 'Escolha o dia.'; return; }
  if ($('data').value < dataLocal(new Date())) { erro.textContent = 'Esse dia já passou.'; return; }

  const valor = lerValor($('valor'));
  if (Number.isNaN(valor) || (valor === null && preco && preco.rota_conhecida)) {
    erro.textContent = 'Escreva quanto quer pagar por vaga.'; return;
  }

  pedido.origem = origem;
  pedido.destino = destino;
  pedido.data = $('data').value;
  pedido.valor = valor;
  pedido.carga = $('carga').checked;
  pedido.obs = $('obs').value.trim();

  const dia = new Date(pedido.data + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  preencherResumo($('resumo'), [
    ['Rota', nomeDoLugar(origem) + ' → ' + nomeDoLugar(destino)],
    ['Dia', dia],
    ['Vagas', pedido.vagas + (pedido.vagas === 1 ? ' vaga' : ' vagas')],
    ['Quero pagar', textoDoValor(valor, pedido.vagas)],
    ['Levo carga', pedido.carga ? 'Sim' : 'Não'],
    ['Observações', pedido.obs || 'Nenhuma']
  ]);
  conferido = escrito();
  avancarPasso(2);
});

// ---------- Publicar ----------
// Depois de um envio sem resposta: o número do pedido aberto igual a este, se o banco gravou
let semConfirmacao = false;
async function pedidoGravado() {
  let consulta = banco.from('pedido_mural').select('id').eq('passageiro', eu.usuario.id).eq('situacao', 'aberto')
    .eq('origem', pedido.origem).eq('destino', pedido.destino).eq('data', pedido.data).eq('vagas', pedido.vagas)
    .eq('leva_carga', pedido.carga).order('id', { ascending: false }).limit(1);
  consulta = pedido.valor == null ? consulta.is('valor_oferecido', null) : consulta.eq('valor_oferecido', pedido.valor);
  consulta = pedido.obs ? consulta.eq('observacoes', pedido.obs) : consulta.is('observacoes', null);
  const { data, error } = await lerDoBancoAgora(consulta);
  if (error) throw error;
  return data.length ? data[0].id : null;
}

$('publicar').addEventListener('click', async function () {
  if (!navigator.onLine) { mostrarAviso('Sem internet', 'Precisa de internet para publicar.'); return; }
  const botao = this;
  botao.disabled = true;
  botao.textContent = 'Publicando...';
  try {
    let id = semConfirmacao ? await pedidoGravado() : null;
    const { data, error } = id ? {} : await banco.from('pedido_mural').insert({
      passageiro: eu.usuario.id,
      origem: pedido.origem,
      destino: pedido.destino,
      data: pedido.data,
      vagas: pedido.vagas,
      valor_oferecido: pedido.valor,
      leva_carga: pedido.carga,
      observacoes: pedido.obs || null
    }).select('id').single();
    if (error) throw error;
    if (!id) id = data.id;
    terminarPassos(id);
    mostrarPronto(id);
  } catch (erro) {
    botao.disabled = false;
    botao.textContent = 'Publicar pedido';
    semConfirmacao = semConfirmacao || semRespostaDoBanco(erro);
    mostrarErro(erro, { enviando: true });
  }
});

function mostrarPronto(id) {
  $('passo-1').hidden = $('passo-2').hidden = true;
  $('passo-texto').textContent = 'Pronto';
  $('ver-pedido').href = 'minhas-viagens.html?pedido=' + id;
  $('pronto').hidden = false;
  window.scrollTo(0, 0);
}
