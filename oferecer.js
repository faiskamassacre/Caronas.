// Motorista oferece vaga num pedido do mural: oferecer.html?pedido=123

const $ = function (id) { return document.getElementById(id); };
let eu = null;
let pedido = null;
let lugares = [];
let rotasConhecidas = {};   // viagem minha -> true se o valor é obrigatório (rota da tabela)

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
      banco.from('pedido_mural').select('id, passageiro, origem, destino, data, vagas, valor_oferecido, leva_carga, observacoes, situacao, perfil(id, nome, foto)').eq('id', id).maybeSingle(),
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
      return viagemServe(v, pedido.origem, pedido.destino) && v.vagas_livres >= pedido.vagas;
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

    // Valor obrigatório se o trecho do passageiro ou a rota da viagem estão na tabela
    await Promise.all(servem.map(async function (v) {
      const r = await banco.rpc('rota_conhecida_do_trecho', { p_viagem: v.id, p_pedido: pedido.id });
      rotasConhecidas[v.id] = !r.error && r.data === true;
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
    mostrarErro(erro, { tentar: recarregarTela });
  }
})();

function viagemEscolhida() {
  const marcada = document.querySelector('input[name=viagem]:checked');
  return marcada ? Number(marcada.value) : null;
}

function atualizarAjuda() {
  const rotaConhecida = rotasConhecidas[viagemEscolhida()];
  $('valor-ajuda').textContent = 'O passageiro ofereceu ' +
    (pedido.valor_oferecido != null ? dinheiro(pedido.valor_oferecido) : 'um valor a combinar') + '.' +
    ' Você pode propor outro valor, maior ou menor.' + (rotaConhecida ? '' : ' ' + TEXTO_A_COMBINAR);
  atualizarTotal();
}
function atualizarTotal() { mostrarConta($('valor-total'), $('valor'), pedido.vagas); }
$('valor').addEventListener('input', atualizarTotal);

function mostrarPedido() {
  const li = document.createElement('li');
  li.className = 'cartao';
  const pessoa = document.createElement('a');
  pessoa.className = 'cartao-pessoa';
  pessoa.href = 'perfil.html?id=' + pedido.passageiro;
  const foto = document.createElement('img');
  foto.className = 'foto-pequena';
  porFoto(foto, pedido.perfil && pedido.perfil.foto);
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
  const valor = lerValor($('valor'));
  if (!viagemId) { erro.textContent = 'Escolha a viagem.'; return; }
  if (Number.isNaN(valor) || (valor === null && rotasConhecidas[viagemId])) { erro.textContent = 'Escreva o valor por vaga.'; return; }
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
    mostrarErro(err, { enviando: true });
  }
});
