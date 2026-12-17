// Motorista oferece vaga num pedido do mural: oferecer.html?pedido=123

const $ = function (id) { return document.getElementById(id); };
let eu = null;
let pedido = null;
let lugares = [];
let tetos = {};   // teto de preço de cada viagem minha

function nomeDoLugar(id) {
  const l = lugares.find(function (x) { return x.id === id; });
  return l ? l.nome : '?';
}

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    const id = Number(new URLSearchParams(location.search).get('pedido'));
    const [rp, ls] = await Promise.all([
      banco.from('pedido_mural').select('*, perfil(id, nome, foto)').eq('id', id).maybeSingle(),
      carregarLugares()
    ]);
    if (rp.error) throw rp.error;
    lugares = ls;
    pedido = rp.data;
    if (!pedido || pedido.situacao !== 'aberto') { $('carregando').textContent = 'Esse pedido não está mais aberto.'; return; }

    mostrarPedido();

    // Minhas viagens no mesmo dia que pegam e deixam nos lugares do pedido
    const dia = new Date(pedido.data + 'T00:00');
    const fim = new Date(dia); fim.setDate(fim.getDate() + 1);
    const rv = await banco.from('viagem')
      .select('id, origem, destino, paradas, data_hora, vagas_livres, preco_vaga')
      .eq('motorista', eu.usuario.id)
      .is('cancelada_em', null)
      .gte('data_hora', (dia > new Date() ? dia : new Date()).toISOString())
      .lt('data_hora', fim.toISOString())
      .order('data_hora');
    if (rv.error) throw rv.error;
    const servem = rv.data.filter(function (v) {
      const pega = [v.origem].concat(v.paradas || []);
      const deixa = (v.paradas || []).concat([v.destino]);
      return pega.includes(pedido.origem) && deixa.includes(pedido.destino) && v.vagas_livres >= pedido.vagas;
    });

    $('carregando').hidden = true;
    $('conteudo').hidden = false;

    if (!servem.length) {
      $('formulario').hidden = true;
      $('sem-viagem').hidden = false;
      $('criar-viagem').href = 'viagem-nova.html?origem=' + pedido.origem + '&destino=' + pedido.destino +
        '&data=' + pedido.data + '&pedido=' + pedido.id;
      return;
    }

    // O máximo é o do trecho do passageiro (se a rota existir), senão o da viagem
    const precoDoTrecho = await buscarPreco(pedido.origem, pedido.destino).catch(function () { return null; });
    await Promise.all(servem.map(async function (v) {
      if (precoDoTrecho && precoDoTrecho.teto != null) { tetos[v.id] = precoDoTrecho.teto; return; }
      const r = await banco.rpc('teto_da_viagem', { p_viagem: v.id });
      tetos[v.id] = r.error ? null : r.data;
    }));

    servem.forEach(function (v, i) {
      const rotulo = document.createElement('label');
      rotulo.className = 'opcao';
      const marca = document.createElement('input');
      marca.type = 'radio';
      marca.name = 'viagem';
      marca.value = v.id;
      marca.checked = i === 0;
      marca.addEventListener('change', atualizarAjuda);
      rotulo.appendChild(marca);
      rotulo.appendChild(document.createTextNode(' ' + nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino) +
        ' · ' + diaEHora(v.data_hora) + ' · ' + v.vagas_livres + ' livre(s)'));
      $('viagens').appendChild(rotulo);
    });
    $('valor').value = valorNoCampo(pedido.valor_oferecido);
    atualizarAjuda();
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar.';
    mostrarErro(erro);
  }
})();

function viagemEscolhida() {
  const marcada = document.querySelector('input[name=viagem]:checked');
  return marcada ? Number(marcada.value) : null;
}

function atualizarAjuda() {
  const teto = tetos[viagemEscolhida()];
  $('valor-ajuda').textContent = 'O passageiro ofereceu ' +
    (pedido.valor_oferecido != null ? dinheiro(pedido.valor_oferecido) : 'um valor a combinar') + '.' +
    (teto != null ? ' Máximo para esse trecho: ' + dinheiro(teto) + '.' : '');
}

function mostrarPedido() {
  const li = document.createElement('li');
  li.className = 'cartao';
  const pessoa = document.createElement('a');
  pessoa.className = 'cartao-pessoa';
  pessoa.href = 'perfil.html?id=' + pedido.passageiro;
  const foto = document.createElement('img');
  foto.className = 'foto-pequena';
  foto.src = enderecoDaFoto(pedido.perfil && pedido.perfil.foto);
  foto.alt = '';
  const nome = document.createElement('strong');
  nome.textContent = pedido.perfil ? pedido.perfil.nome : 'Passageiro';
  pessoa.appendChild(foto);
  pessoa.appendChild(nome);
  li.appendChild(pessoa);
  const linhas = [
    nomeDoLugar(pedido.origem) + ' → ' + nomeDoLugar(pedido.destino),
    new Date(pedido.data + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) +
      ' · ' + pedido.vagas + (pedido.vagas === 1 ? ' vaga' : ' vagas') + (pedido.leva_carga ? ' · leva carga' : ''),
    pedido.observacoes ? '“' + pedido.observacoes + '”' : ''
  ];
  linhas.filter(Boolean).forEach(function (t, i) {
    const p = document.createElement('p');
    p.className = i === 0 ? 'cartao-rota' : 'cartao-info';
    p.textContent = t;
    li.appendChild(p);
  });
  $('pedido').appendChild(li);
}

$('formulario').addEventListener('submit', async function (e) {
  e.preventDefault();
  const erro = this.querySelector('.erro-texto');
  erro.textContent = '';
  const viagemId = viagemEscolhida();
  const valor = Number(String($('valor').value).replace(',', '.'));
  if (!viagemId) { erro.textContent = 'Escolha a viagem.'; return; }
  if ($('valor').value === '' || isNaN(valor) || valor < 0) { erro.textContent = 'Escreva o valor por vaga.'; return; }
  const teto = tetos[viagemId];
  if (teto != null && valor > Number(teto)) { erro.textContent = 'O máximo para esse trecho é ' + dinheiro(teto) + '.'; return; }
  if (!navigator.onLine) { erro.textContent = 'Precisa de internet para oferecer vaga.'; return; }

  const botao = this.querySelector('[type=submit]');
  botao.disabled = true;
  botao.textContent = 'Enviando...';
  try {
    const { error } = await banco.rpc('oferecer_vaga', { p_pedido: pedido.id, p_viagem: viagemId, p_valor: valor });
    if (error) throw error;
    $('conteudo').hidden = true;
    $('enviado').hidden = false;
  } catch (err) {
    botao.disabled = false;
    botao.textContent = 'Oferecer vaga';
    mostrarErro(err);
  }
});
