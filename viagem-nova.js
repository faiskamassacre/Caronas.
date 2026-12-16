// Publicar viagem em 3 passos: rota, detalhes e resumo.

const NOMES_VEICULO = { carro: '🚗 Carro', moto: '🏍️ Moto', caminhonete: '🛻 Caminhonete' };
const MAX_VAGAS = { carro: 4, moto: 1, caminhonete: 4 };

const $ = function (id) { return document.getElementById(id); };

let eu = null;
let veiculo = null;
let lugares = [];          // [{ id, nome, tipo }]
let preco = null;          // { distancia_km, sugerido, teto } ou null
let passoAtual = 1;
const viagem = { paradas: [], vagas: 1 };

// ---------- Começo ----------
(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;

    const [rv, rl] = await Promise.all([
      banco.from('veiculo').select('*').eq('dono', eu.usuario.id).maybeSingle(),
      banco.from('lugar').select('id, nome, tipo').order('nome')
    ]);
    if (rv.error) throw rv.error;
    if (rl.error) throw rl.error;
    $('carregando').hidden = true;

    veiculo = rv.data;
    if (!veiculo) { $('sem-veiculo').hidden = false; $('passo-texto').hidden = true; return; }

    lugares = rl.data;
    montarListas();
    const hoje = dataLocal(new Date());
    $('data').min = hoje;
    $('data').value = hoje;
    irPara(1);
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar.';
    mostrarErro(erro);
  }
})();

function dataLocal(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function nomeDoLugar(id) {
  const l = lugares.find(function (x) { return x.id === Number(id); });
  return l ? l.nome : '';
}

function dinheiro(valor) {
  return 'R$ ' + Number(valor).toFixed(2).replace('.', ',');
}

// ---------- Passos ----------
function irPara(passo) {
  passoAtual = passo;
  ['passo-1', 'passo-2', 'passo-3'].forEach(function (id, i) { $(id).hidden = (i + 1 !== passo); });
  $('passo-texto').textContent = 'Passo ' + passo + ' de 3';
  window.scrollTo(0, 0);
}

// O botão de voltar do topo volta um passo
$('voltar').addEventListener('click', function (e) {
  if (passoAtual > 1 && $('pronto').hidden && veiculo) { e.preventDefault(); irPara(passoAtual - 1); }
});

// ---------- Passo 1: rota ----------
function montarListas() {
  [$('origem'), $('destino')].forEach(function (select) {
    select.innerHTML = '<option value="">Escolha...</option>';
    lugares.forEach(function (l) {
      const op = document.createElement('option');
      op.value = l.id;
      op.textContent = l.nome;
      select.appendChild(op);
    });
  });
  montarParadas();
}

function montarParadas() {
  const caixa = $('paradas');
  caixa.innerHTML = '';
  lugares.forEach(function (l) {
    if (String(l.id) === $('origem').value || String(l.id) === $('destino').value) return;
    const rotulo = document.createElement('label');
    rotulo.className = 'chip';
    const marca = document.createElement('input');
    marca.type = 'checkbox';
    marca.value = l.id;
    marca.checked = viagem.paradas.includes(l.id);
    marca.addEventListener('change', function () {
      viagem.paradas = Array.from(caixa.querySelectorAll('input:checked')).map(function (c) { return Number(c.value); });
    });
    rotulo.appendChild(marca);
    rotulo.appendChild(document.createTextNode(' ' + l.nome));
    caixa.appendChild(rotulo);
  });
}

$('origem').addEventListener('change', montarParadas);
$('destino').addEventListener('change', montarParadas);

$('passo-1').addEventListener('submit', async function (e) {
  e.preventDefault();
  const erro = this.querySelector('.erro-texto');
  erro.textContent = '';

  const origem = Number($('origem').value);
  const destino = Number($('destino').value);
  if (!origem || !destino) { erro.textContent = 'Escolha de onde sai e para onde vai.'; return; }
  if (origem === destino) { erro.textContent = 'A saída e o destino precisam ser diferentes.'; return; }
  if (!$('data').value || !$('hora').value) { erro.textContent = 'Escolha o dia e a hora.'; return; }

  const dataHora = new Date($('data').value + 'T' + $('hora').value);
  if (dataHora < new Date()) { erro.textContent = 'Esse horário já passou.'; return; }

  viagem.origem = origem;
  viagem.destino = destino;
  viagem.paradas = viagem.paradas.filter(function (p) { return p !== origem && p !== destino; });
  viagem.dataHora = dataHora;

  // Busca o preço sugerido dessa rota
  try {
    const { data, error } = await banco.rpc('preco_sugerido', { p_origem: origem, p_destino: destino });
    if (error) throw error;
    preco = data && data.length ? data[0] : null;
  } catch (err) {
    mostrarErro(err);
    return;
  }
  prepararPasso2();
  irPara(2);
});

// ---------- Passo 2: detalhes ----------
function prepararPasso2() {
  const partes = [NOMES_VEICULO[veiculo.tipo], veiculo.modelo, veiculo.cor].filter(Boolean);
  $('veiculo-texto').textContent = 'Veículo: ' + partes.join(' · ');

  viagem.vagas = Math.min(viagem.vagas, MAX_VAGAS[veiculo.tipo]);
  atualizarVagas();

  if (preco) {
    if (!$('preco').value) $('preco').value = Number(preco.sugerido);
    $('preco').max = preco.teto;
    $('preco-ajuda').textContent = 'Sugerido: ' + dinheiro(preco.sugerido) +
      ' (' + Number(preco.distancia_km) + ' km). Máximo: ' + dinheiro(preco.teto) + '.';
  } else {
    $('preco').removeAttribute('max');
    $('preco-ajuda').textContent = 'Ainda não temos preço sugerido para essa rota. Cobre só o suficiente para dividir os gastos.';
  }
}

function atualizarVagas() {
  $('vagas').textContent = viagem.vagas;
  $('vagas-menos').disabled = viagem.vagas <= 1;
  $('vagas-mais').disabled = viagem.vagas >= MAX_VAGAS[veiculo.tipo];
}
$('vagas-menos').addEventListener('click', function () { viagem.vagas--; atualizarVagas(); });
$('vagas-mais').addEventListener('click', function () { viagem.vagas++; atualizarVagas(); });

$('passo-2').addEventListener('submit', function (e) {
  e.preventDefault();
  const erro = this.querySelector('.erro-texto');
  erro.textContent = '';

  const valor = Number(String($('preco').value).replace(',', '.'));
  if ($('preco').value === '' || isNaN(valor) || valor < 0) { erro.textContent = 'Escreva o preço por vaga.'; return; }
  if (preco && valor > Number(preco.teto)) {
    erro.textContent = 'O preço máximo para essa rota é ' + dinheiro(preco.teto) + '.';
    return;
  }

  viagem.preco = valor;
  viagem.ponto = $('ponto').value.trim();
  viagem.carga = $('carga').checked;
  viagem.obs = $('obs').value.trim();
  mostrarResumo();
  irPara(3);
});

// ---------- Passo 3: resumo ----------
function mostrarResumo() {
  const quando = viagem.dataHora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) +
    ', às ' + viagem.dataHora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const partes = [NOMES_VEICULO[veiculo.tipo], veiculo.modelo, veiculo.cor].filter(Boolean);
  const linhas = [
    ['Rota', nomeDoLugar(viagem.origem) + ' → ' + nomeDoLugar(viagem.destino)],
    ['Paradas', viagem.paradas.length ? viagem.paradas.map(nomeDoLugar).join(', ') : 'Nenhuma'],
    ['Quando', quando],
    ['Vagas', viagem.vagas + (viagem.vagas === 1 ? ' vaga' : ' vagas')],
    ['Veículo', partes.join(' · ')],
    ['Ponto de encontro', viagem.ponto || 'A combinar'],
    ['Preço por vaga', dinheiro(viagem.preco)],
    ['Leva carga', viagem.carga ? 'Sim' : 'Não'],
    ['Observações', viagem.obs || 'Nenhuma']
  ];
  const lista = $('resumo');
  lista.innerHTML = '';
  linhas.forEach(function (l) {
    const dt = document.createElement('dt'); dt.textContent = l[0];
    const dd = document.createElement('dd'); dd.textContent = l[1];
    lista.appendChild(dt); lista.appendChild(dd);
  });
}

$('publicar').addEventListener('click', async function () {
  if (!navigator.onLine) { mostrarAviso('Sem internet', 'Precisa de internet para publicar.'); return; }
  const botao = this;
  botao.disabled = true;
  botao.textContent = 'Publicando...';
  try {
    const { error } = await banco.from('viagem').insert({
      motorista: eu.usuario.id,
      veiculo: veiculo.id,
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
    $('passo-3').hidden = true;
    $('passo-texto').textContent = 'Pronto';
    $('pronto').hidden = false;
  } catch (erro) {
    botao.disabled = false;
    botao.textContent = 'Publicar viagem';
    mostrarErro(erro);
  }
});
