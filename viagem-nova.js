// Publicar viagem em 3 passos: rota, detalhes e resumo.

const NOMES_VEICULO = { carro: 'Carro', moto: 'Moto', caminhonete: 'Caminhonete' };
const MAX_VAGAS = { carro: 4, moto: 1, caminhonete: 4 };

const $ = function (id) { return document.getElementById(id); };

let eu = null;
let veiculo = null;
let lugares = [];          // [{ id, nome, tipo }]
let distancias = {};       // 'a-b' -> km entre duas cidades (tabela rota)
let preco = null;          // { distancia_km, sugerido, rota_conhecida } ou null
const viagem = { paradas: [], vagas: 1 };

// ---------- Começo ----------
(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;

    const [rv, rl, rr] = await Promise.all([
      banco.from('veiculo').select('*').eq('dono', eu.usuario.id).maybeSingle(),
      carregarLugares(),
      banco.from('rota').select('lugar_a, lugar_b, distancia_km')
    ]);
    if (rv.error) throw rv.error;
    $('carregando').hidden = true;

    veiculo = rv.data;   // o último veículo usado (ou null): o motorista escolhe no passo 2
    if (!rr.error) (rr.data || []).forEach(function (r) {
      distancias[r.lugar_a + '-' + r.lugar_b] = distancias[r.lugar_b + '-' + r.lugar_a] = Number(r.distancia_km);
    });

    lugares = rl;
    montarListas();
    const hoje = dataLocal(new Date());
    $('data').min = hoje;
    $('data').value = hoje;
    // Veio do mural de pedidos? Já preenche a rota
    const q = new URLSearchParams(location.search);
    if (q.get('origem')) $('origem').value = q.get('origem');
    if (q.get('destino')) $('destino').value = q.get('destino');
    if (q.get('data') && q.get('data') >= hoje) $('data').value = q.get('data');
    montarParadas();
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
  montarListas();
}
ligarMinhaLocalizacao($('origem'), function () { return lugares; });
ligarOutroLugar($('origem'), function () { return lugares; }, recarregarLugares);
ligarOutroLugar($('destino'), function () { return lugares; }, recarregarLugares);
ligarOutroLugar($('parada-nova'), function () { return lugares; }, recarregarLugares);

// ---------- Passos ----------
// Cada passo é uma entrada do histórico (ligarPassos, em comum.js): a seta, o gesto do Android e
// o voltar do navegador fazem o mesmo caminho. Avançar pelo navegador só vale se nada mudou.
const conferido = {};   // o que estava escrito quando cada passo foi aceito
function escritoNo(passo) {
  const campos = Array.from($('passo-' + passo).elements).filter(function (c) { return c.id || c.name; })
    .map(function (c) { return c.type === 'checkbox' || c.type === 'radio' ? c.checked : c.value; });
  return JSON.stringify([campos, passo === 1 ? viagem.paradas : viagem.vagas]);
}
function mostrarPasso(passo) {
  for (let p = 1; p < passo; p++) if (conferido[p] !== escritoNo(p)) return false;
  ['passo-1', 'passo-2', 'passo-3'].forEach(function (id, i) { $(id).hidden = (i + 1 !== passo); });
  $('passo-texto').textContent = 'Passo ' + passo + ' de 3';
  window.scrollTo(0, 0);
}

// ---------- Passo 1: rota ----------
function montarListas() {
  preencherLugares($('origem'), lugares, true);
  preencherLugares($('destino'), lugares, true);
  preencherLugares($('parada-nova'), lugares, true);
  $('parada-nova').options[0].textContent = 'Escolha um lugar...';
  montarParadas();
}

// ---------- Lugares no caminho (paradas) ----------
// A cidade de um lugar (o próprio lugar, se for cidade)
function cidadeDe(id) {
  const l = lugares.find(function (x) { return x.id === Number(id); });
  if (!l) return null;
  return l.tipo === 'cidade' || !l.cidade_de_referencia ? l.id : l.cidade_de_referencia;
}
function km(a, b) {
  const ca = cidadeDe(a), cb = cidadeDe(b);
  if (!ca || !cb) return null;
  if (ca === cb) return 0;
  const d = distancias[ca + '-' + cb];
  return d == null ? null : d;
}
// Cidades que ficam no caminho: ir por elas quase não aumenta a distância
function cidadesNoCaminho(origem, destino) {
  const total = km(origem, destino);
  if (!total) return [];
  return lugares.filter(function (l) {
    if (l.tipo !== 'cidade' || l.id === cidadeDe(origem) || l.id === cidadeDe(destino)) return false;
    const ida = km(origem, l.id), volta = km(l.id, destino);
    return ida != null && volta != null && ida + volta <= total * 1.15 + 2;
  }).sort(function (a, b) { return km(origem, a.id) - km(origem, b.id); });
}
// Põe as paradas na ordem do caminho (pela distância desde a saída)
function ordenarParadas(origem) {
  viagem.paradas.sort(function (a, b) {
    const da = km(origem, a), db = km(origem, b);
    if (da == null || db == null) return 0;
    return da - db;
  });
}

// A rota mudou: a cidade que estava no caminho antigo e não está no novo sai da lista.
// A que a pessoa escolheu fora do caminho sugerido fica: só ela sabe se ainda passa lá.
let rotaDasParadas = null;
function tirarParadasDaRotaAntiga(origem, destino) {
  const antes = rotaDasParadas;
  rotaDasParadas = { origem: origem, destino: destino };
  if (!antes || (antes.origem === origem && antes.destino === destino)) return;
  const ids = function (rota) { return cidadesNoCaminho(rota.origem, rota.destino).map(function (l) { return l.id; }); };
  const eram = ids(antes), sao = ids(rotaDasParadas);
  viagem.paradas = viagem.paradas.filter(function (p) { return !eram.includes(p) || sao.includes(p); });
}

function montarParadas() {
  const origem = Number($('origem').value), destino = Number($('destino').value);
  const caixa = $('caixa-paradas');
  // Sem os dois lugares (a pessoa está trocando um deles): esconde, mas não perde as paradas
  if (!origem || !destino) { caixa.hidden = true; return; }
  if (origem === destino) { caixa.hidden = true; viagem.paradas = []; return; }
  caixa.hidden = false;
  viagem.paradas = viagem.paradas.filter(function (p) { return p !== origem && p !== destino; });
  tirarParadasDaRotaAntiga(origem, destino);
  ordenarParadas(origem);

  // Sugestões: cidades no caminho, para marcar com um toque
  const sugestoes = $('sugestoes-paradas');
  sugestoes.innerHTML = '';
  const noCaminho = cidadesNoCaminho(origem, destino);
  noCaminho.forEach(function (l) {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'chip chip-parada';
    const marcada = viagem.paradas.includes(l.id);
    botao.setAttribute('aria-pressed', marcada ? 'true' : 'false');
    botao.textContent = (marcada ? '✓ ' : '+ ') + l.nome;
    botao.addEventListener('click', function () {
      if (viagem.paradas.includes(l.id)) viagem.paradas = viagem.paradas.filter(function (p) { return p !== l.id; });
      else viagem.paradas.push(l.id);
      montarParadas();
    });
    sugestoes.appendChild(botao);
  });
  sugestoes.hidden = !noCaminho.length;

  // Lista das paradas escolhidas, na ordem do caminho
  const lista = $('paradas-escolhidas');
  lista.innerHTML = '';
  viagem.paradas.forEach(function (id) {
    const li = document.createElement('li');
    const nome = document.createElement('span');
    nome.textContent = nomeDoLugar(id);
    const tirar = document.createElement('button');
    tirar.type = 'button';
    tirar.className = 'tirar-parada';
    tirar.setAttribute('aria-label', 'Tirar ' + nomeDoLugar(id));
    tirar.textContent = '✕';
    tirar.addEventListener('click', function () {
      viagem.paradas = viagem.paradas.filter(function (p) { return p !== id; });
      montarParadas();
    });
    li.appendChild(nome);
    li.appendChild(tirar);
    lista.appendChild(li);
  });
}

$('parada-nova').addEventListener('change', function () {
  const id = Number(this.value);
  this.value = '';
  if (!id) return;
  const origem = Number($('origem').value), destino = Number($('destino').value);
  if (id === origem || id === destino) { mostrarAviso('Esse lugar já está', 'Esse lugar já é a saída ou o destino da viagem.'); return; }
  if (!viagem.paradas.includes(id)) viagem.paradas.push(id);
  montarParadas();
});

$('origem').addEventListener('change', montarParadas);
$('destino').addEventListener('change', montarParadas);

$('passo-1').addEventListener('submit', async function (e) {
  e.preventDefault();
  const erro = this.querySelector('.erro-texto');
  erro.textContent = '';

  const origem = Number($('origem').value);
  const destino = Number($('destino').value);
  if (!origem || !destino) { erro.textContent = erroDaRota($('origem'), $('destino')); return; }
  if (origem === destino) { erro.textContent = 'A saída e o destino precisam ser diferentes.'; return; }
  if (!$('data').value || !$('hora').value) { erro.textContent = 'Escolha o dia e a hora.'; return; }

  const dataHora = new Date($('data').value + 'T' + $('hora').value);
  if (dataHora < new Date()) { erro.textContent = 'Esse horário já passou.'; return; }

  // O ponto de encontro escrito para a outra saída não serve mais
  if (viagem.origem && viagem.origem !== origem && $('ponto').value.trim()) {
    $('ponto').value = '';
    $('ponto-ajuda').hidden = false;
  }
  viagem.origem = origem;
  viagem.destino = destino;
  viagem.paradas = viagem.paradas.filter(function (p) { return p !== origem && p !== destino; });
  ordenarParadas(origem);
  viagem.dataHora = dataHora;

  // Busca o preço sugerido dessa rota
  try {
    preco = await buscarPreco(origem, destino);
  } catch (err) {
    mostrarErro(err);
    return;
  }
  prepararPasso2();
  conferido[1] = escritoNo(1);
  avancarPasso(2);
});

// ---------- Passo 2: detalhes ----------
function tipoEscolhido() {
  const marcado = document.querySelector('input[name=tipo]:checked');
  return marcado ? marcado.value : '';
}

// O valor sugerido acompanha a rota até a pessoa escrever outro; o que ela escreveu fica
let precoMexido = false;
$('preco').addEventListener('input', function () { precoMexido = this.value.trim() !== ''; });

$('ponto').addEventListener('input', function () { $('ponto-ajuda').hidden = true; });

function prepararPasso2() {
  // Já deixa marcado o último veículo usado
  if (veiculo && !tipoEscolhido()) {
    const opcao = document.querySelector('input[name=tipo][value="' + veiculo.tipo + '"]');
    if (opcao) opcao.checked = true;
    if (!$('modelo').value) $('modelo').value = veiculo.modelo || '';
    if (!$('cor').value) $('cor').value = veiculo.cor || '';
  }
  atualizarVagas();

  if (preco && preco.rota_conhecida) {
    if (!precoMexido) $('preco').value = valorNoCampo(preco.sugerido);
    $('preco-ajuda').textContent = 'Sugerido: ' + dinheiro(preco.sugerido) +
      ' (' + Number(preco.distancia_km) + ' km). É só uma referência: vocês podem combinar outro valor.';
  } else if (preco) {
    // Zona rural / lugar escrito: só uma sugestão pela cidade de perto
    if (!precoMexido) $('preco').value = valorNoCampo(preco.sugerido);
    $('preco-ajuda').textContent = 'Sugestão pela cidade mais perto: ' + dinheiro(preco.sugerido) +
      ' (' + Number(preco.distancia_km) + ' km). Combine o valor com o passageiro. ' + TEXTO_A_COMBINAR;
  } else {
    if (!precoMexido) $('preco').value = '';
    $('preco-ajuda').textContent = 'Essa rota não tem preço sugerido (por exemplo, dentro da mesma cidade). ' +
      'Cobre só o suficiente para dividir os gastos. ' + TEXTO_A_COMBINAR;
  }
}

function atualizarVagas() {
  const maximo = MAX_VAGAS[tipoEscolhido()] || 4;
  viagem.vagas = Math.min(viagem.vagas, maximo);
  $('vagas').textContent = viagem.vagas;
  $('vagas-menos').disabled = viagem.vagas <= 1;
  $('vagas-mais').disabled = viagem.vagas >= maximo;
}
$('opcoes-veiculo').addEventListener('change', atualizarVagas);
$('vagas-menos').addEventListener('click', function () { viagem.vagas--; atualizarVagas(); });
$('vagas-mais').addEventListener('click', function () { viagem.vagas++; atualizarVagas(); });

$('passo-2').addEventListener('submit', function (e) {
  e.preventDefault();
  const erro = this.querySelector('.erro-texto');
  erro.textContent = '';

  if (!tipoEscolhido()) { erro.textContent = 'Escolha o veículo da viagem.'; return; }
  const valor = lerValor($('preco'));
  const valorObrigatorio = preco && preco.rota_conhecida;
  if (Number.isNaN(valor) || (valor === null && valorObrigatorio)) { erro.textContent = 'Escreva o preço por vaga.'; return; }

  viagem.veiculo = { tipo: tipoEscolhido(), modelo: $('modelo').value.trim() || null, cor: $('cor').value.trim() || null };
  viagem.preco = valor;
  viagem.ponto = $('ponto').value.trim();
  viagem.carga = $('carga').checked;
  viagem.obs = $('obs').value.trim();
  mostrarResumo();
  conferido[2] = escritoNo(2);
  avancarPasso(3);
});

// ---------- Passo 3: resumo ----------
function mostrarResumo() {
  const quando = viagem.dataHora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) +
    ', às ' + viagem.dataHora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const partes = [NOMES_VEICULO[viagem.veiculo.tipo], viagem.veiculo.modelo, viagem.veiculo.cor].filter(Boolean);
  const linhas = [
    ['Rota', nomeDoLugar(viagem.origem) + ' → ' + nomeDoLugar(viagem.destino)],
    ['Passa por', viagem.paradas.length ? viagem.paradas.map(nomeDoLugar).join(', ') : 'Vai direto'],
    ['Quando', quando],
    ['Vagas', viagem.vagas + (viagem.vagas === 1 ? ' vaga' : ' vagas')],
    ['Veículo', partes.join(' · ')],
    ['Ponto de encontro', viagem.ponto || 'A combinar'],
    ['Preço por vaga', dinheiro(viagem.preco)],
    ['Leva carga', viagem.carga ? 'Sim' : 'Não'],
    ['Observações', viagem.obs || 'Nenhuma']
  ];
  preencherResumo($('resumo'), linhas);
}

// Cada publicação tem um número, guardado neste aparelho até o banco confirmar. Se a resposta
// se perder, o envio seguinte leva o mesmo número, e o banco devolve a mesma viagem.
const UM_DIA = 86400000;
function lugarDoEnvio() { return 'lite_envio_viagem_' + eu.usuario.id; }
function envioPendente() {
  try {
    const guardado = JSON.parse(localStorage.getItem(lugarDoEnvio()));
    if (guardado && Date.now() - guardado.em < UM_DIA) return guardado;
  } catch (erro) { console.log(erro); }
  return null;
}
// { chave, em, semResposta }. semResposta: rota e hora de cada envio que ficou sem resposta
let envioDaTela = null;   // vale mesmo se o aparelho não deixar guardar
function guardarEnvio(mudanca) {
  envioDaTela = Object.assign(envioDaTela || envioPendente() || { chave: numeroDoEnvio() }, { em: Date.now() }, mudanca);
  try { localStorage.setItem(lugarDoEnvio(), JSON.stringify(envioDaTela)); } catch (erro) { console.log(erro); }
  return envioDaTela;
}
function anotarSemResposta() {
  const este = { origem: viagem.origem, destino: viagem.destino, quando: viagem.dataHora.getTime() };
  guardarEnvio({ semResposta: (guardarEnvio().semResposta || []).concat(este) });
}
function encerrarEnvio() {
  envioDaTela = null;
  try { localStorage.removeItem(lugarDoEnvio()); } catch (erro) { console.log(erro); }
}

// Devolve { id, repetida, igual, cancelada }, ou { parecida: true } se não gravou por já haver uma igual
async function gravarViagem() {
  const { data, error } = await banco.rpc('publicar_viagem', {
    p_envio: guardarEnvio().chave,
    p_veiculo_tipo: viagem.veiculo.tipo,
    p_veiculo_modelo: viagem.veiculo.modelo,
    p_veiculo_cor: viagem.veiculo.cor,
    p_origem: viagem.origem,
    p_destino: viagem.destino,
    p_paradas: viagem.paradas,
    p_data_hora: viagem.dataHora.toISOString(),
    p_vagas: viagem.vagas,
    p_ponto_encontro: viagem.ponto || null,
    p_preco: viagem.preco,
    p_leva_carga: viagem.carga,
    p_observacoes: viagem.obs || null
  });
  if (!error) return data;
  if (error.code !== 'PGRST202') throw error;
  return gravarSemNumero();   // o banco ainda não tem o 39-publicar-e-aceitar.sql
}

// Sem o número no banco, a garantia é menor: depois de um envio sem resposta, confere antes de
// gravar se a viagem daquele envio já está publicada, e quem decide é a pessoa.
async function gravarSemNumero() {
  const anteriores = envioDaTela.semResposta || [];
  if (anteriores.length) {
    const { data, error } = await lerDoBancoAgora(banco.from('viagem').select('origem, destino, data_hora')
      .eq('motorista', eu.usuario.id).is('cancelada_em', null)
      .in('data_hora', anteriores.map(function (a) { return new Date(a.quando).toISOString(); })));
    if (error) throw error;
    const achou = data.some(function (v) {
      return anteriores.some(function (a) {
        return a.origem === v.origem && a.destino === v.destino && a.quando === new Date(v.data_hora).getTime();
      });
    });
    if (achou) return { parecida: true };
  }
  // Guarda o veículo escolhido (cada pessoa tem um; ele é atualizado)
  const rv = await banco.from('veiculo').upsert(
    { dono: eu.usuario.id, tipo: viagem.veiculo.tipo, modelo: viagem.veiculo.modelo, cor: viagem.veiculo.cor },
    { onConflict: 'dono' }).select('id').single();
  if (rv.error) throw rv.error;
  const { error } = await banco.from('viagem').insert({
    motorista: eu.usuario.id,
    veiculo: rv.data.id,
    origem: viagem.origem,
    destino: viagem.destino,
    paradas: viagem.paradas,
    data_hora: viagem.dataHora.toISOString(),
    vagas_total: viagem.vagas,
    vagas_livres: viagem.vagas,
    ponto_encontro: viagem.ponto || null,
    preco_vaga: viagem.preco,
    leva_carga: viagem.carga,
    observacoes: viagem.obs || null
  });
  if (error) throw error;
  return { repetida: false, igual: true, cancelada: false };
}

$('publicar').addEventListener('click', async function () {
  if (!navigator.onLine) { mostrarAviso('Sem internet', 'Precisa de internet para publicar.'); return; }
  const botao = this;
  botao.disabled = true;
  botao.textContent = 'Publicando...';
  try {
    let gravada = await gravarViagem();
    // O envio anterior tinha sido gravado, mas com outros dados, ou já foi cancelado, ou só dá para ver que é parecido
    if (gravada.parecida || (gravada.repetida && (!gravada.igual || gravada.cancelada))) {
      const outra = await mostrarAviso('Você já publicou uma viagem',
        gravada.parecida ? 'O envio anterior parece ter dado certo: a viagem já está em Minhas viagens. Quer publicar esta também, como outra viagem?'
          : gravada.igual ? 'Essa viagem já tinha sido publicada e depois cancelada. Quer publicar de novo?'
          : 'O envio anterior deu certo, com os dados de antes da mudança. Quer publicar esta também, como outra viagem?',
        [{ texto: 'Ver em Minhas viagens', valor: 'ver', principal: true }, { texto: 'Publicar esta também', valor: 'publicar' }]);
      if (!outra) {   // voltou sem escolher: nada é publicado, e a pergunta aparece de novo no próximo toque
        botao.disabled = false;
        botao.textContent = 'Publicar viagem';
        return;
      }
      encerrarEnvio();
      if (outra === 'ver') { location.href = 'minhas-viagens.html'; return; }
      gravada = await gravarViagem();
    }
    encerrarEnvio();
    mostrarPublicada();
  } catch (erro) {
    botao.disabled = false;
    botao.textContent = 'Publicar viagem';
    if (!semRespostaDoBanco(erro)) { mostrarErro(erro); return; }
    console.error(erro);
    anotarSemResposta();
    const denovo = await mostrarAviso('Envio sem confirmação',
      'A conexão caiu. Confira em Minhas viagens se o envio foi concluído.\nSe tentar de novo, o app confere antes se ela já foi publicada.',
      [{ texto: 'Ver em Minhas viagens', valor: 'ver', principal: true }, { texto: 'Tentar de novo', valor: 'tentar' }, { texto: 'Voltar', valor: false }]);
    if (denovo === 'ver') location.href = 'minhas-viagens.html';
    if (denovo === 'tentar') botao.click();
  }
});

function mostrarPublicada() {
  const publicada = { origem: viagem.origem, destino: viagem.destino, data: dataLocal(viagem.dataHora) };
  terminarPassos(publicada);
  mostrarPronto(publicada);
}
function mostrarPronto(publicada) {
  ['passo-1', 'passo-2', 'passo-3'].forEach(function (id) { $(id).hidden = true; });
  $('passo-texto').textContent = 'Pronto';
  const busca = '&origem=' + publicada.origem + '&destino=' + publicada.destino + '&data=' + publicada.data;
  $('ver-pedidos').href = 'mural.html?tipo=pedidos' + busca;
  $('ver-coisas').href = 'mural.html?tipo=coisas' + busca;
  // Veio de "Oferecer vaga" num pedido? Volta para terminar a oferta
  const pedidoId = new URLSearchParams(location.search).get('pedido');
  if (pedidoId) {
    $('ver-pedidos').href = 'oferecer.html?pedido=' + encodeURIComponent(pedidoId);
    $('ver-pedidos').textContent = 'Continuar: oferecer a vaga';
  }
  $('pronto').hidden = false;
  window.scrollTo(0, 0);
}

// Endereços salvos (Perfil > Endereços salvos) como atalho no ponto de encontro
atalhosDeEnderecos(document.getElementById('ponto'));
