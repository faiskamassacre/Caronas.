// Detalhes de uma viagem: viagem.html?id=123

const $ = function (id) { return document.getElementById(id); };

let eu = null;
let viagem = null;
let rotaConhecida = false;   // rota da tabela: o valor é obrigatório
let vagas = 1;
let lugares = [];
let caminho = [];            // saída, paradas e destino, na ordem
let valorMexido = false;     // a pessoa já escreveu o valor? então não troca sozinho

async function mostrarNota(doBanco) {
  const niveis = await carregarNiveis([viagem.motorista], doBanco);
  porNota($('nota'), niveis[viagem.motorista], true);
}
quandoVoltarInteira(function () { if (viagem) mostrarNota(true); });

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    const id = new URLSearchParams(location.search).get('id');
    if (!NUMERO.test(id)) { mostrarIndisponivel(); return; }   // link incompleto ou cortado
    const [rv, ls] = await Promise.all([
      banco.from('viagem')
        .select('id, motorista, origem, destino, paradas, data_hora, vagas_livres, ponto_encontro, preco_vaga, leva_carga, observacoes, cancelada_em, ' +
                'perfil(id, nome, foto), veiculo(tipo, modelo, cor)')
        .eq('id', id)
        .maybeSingle(),
      carregarLugares()
    ]);
    if (rv.error) throw rv.error;
    const v = rv.data;
    viagem = v;
    lugares = ls;
    if (!v) { mostrarIndisponivel(); return; }

    const nomeDoLugar = function (lid) {
      const l = lugares.find(function (x) { return x.id === lid; });
      return l ? l.nome : '?';
    };
    const quando = new Date(v.data_hora);
    caminho = [v.origem].concat(v.paradas || [], [v.destino]);
    montarTrecho();

    porFoto($('foto'), v.perfil && v.perfil.foto);
    $('nome').textContent = v.perfil ? v.perfil.nome : 'Motorista';
    $('pessoa').href = 'perfil.html?id=' + v.motorista;
    await mostrarNota();

    $('rota').replaceWith(blocoDaRota(nomeDoLugar(v.origem), nomeDoLugar(v.destino)));
    $('hora').textContent = quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    $('dia').textContent = diaProximo(quando);
    $('vagas-livres').textContent = textoDasVagas(v.vagas_livres);
    $('rateio').textContent = rateioCurto(v.preco_vaga);
    $('veiculo').textContent = nomeDoVeiculo(v.veiculo) || 'Não informado';
    // "Praça central, em frente ao coreto." vira título e complemento; as palavras são as do motorista
    const ponto = (v.ponto_encontro || '').trim();
    const virgula = ponto.indexOf(', ');
    $('ponto').textContent = virgula > 0 ? ponto.slice(0, virgula) : ponto || 'A combinar';
    $('ponto-resto').textContent = virgula > 0 ? maiuscula(ponto.slice(virgula + 2)) : '';

    preencherResumo($('detalhes'), [
      ['Passa por', v.paradas && v.paradas.length ? v.paradas.map(nomeDoLugar).join(', ') : 'Vai direto'],
      ['Aceita carga', v.leva_carga ? 'Sim' : 'Não'],
      ['Observações', v.observacoes || 'Nenhuma']
    ]);
    $('mais').open = !!((v.paradas && v.paradas.length) || v.observacoes);

    // Abrir o ponto de saída no aplicativo de GPS da pessoa
    const gps = botaoDoGps(v.origem, lugares, v.ponto_encontro, 'botao-secundario botao-gps');
    if (gps) $('detalhes').insertAdjacentElement('afterend', gps);

    // Previsão de chuva no dia, na cidade de saída (não trava a tela)
    const posSaida = posicaoDoLugar(lugares.find(function (x) { return x.id === v.origem; }), lugares);
    if (posSaida && !v.cancelada_em) {
      previsaoDoDia(posSaida.lat, posSaida.lon, v.data_hora).then(function (texto) {
        if (!texto) return;
        const dt = document.createElement('dt'); dt.textContent = 'Tempo no dia';
        const dd = document.createElement('dd'); dd.textContent = texto;
        $('detalhes').appendChild(dt); $('detalhes').appendChild(dd);
      });
    }

    await mostrarTrechoDaReserva(v, nomeDoLugar);

    const minha = v.motorista === eu.usuario.id;
    const acabou = v.cancelada_em || v.vagas_livres < 1 || quando < new Date();
    if (!minha) {
      $('denunciar').hidden = false;
      $('denunciar').onclick = function () { denunciarPessoa({ id: v.motorista, nome: v.perfil ? v.perfil.nome : 'o motorista' }, v.id); };
    }
    // Já pedi vaga aqui? Mostra a situação (mesmo se a viagem já lotou ou saiu)
    let minhaReserva = null;
    if (!minha) {
      const rr = await banco.from('reserva').select('situacao').eq('viagem', v.id).eq('passageiro', eu.usuario.id)
        .in('situacao', ['pendente', 'contraproposta', 'aceita']).limit(1);
      if (rr.error) throw rr.error;
      minhaReserva = rr.data[0] || null;
    }
    if (!acabou) {
      $('compartilhar').hidden = false;
      $('compartilhar').onclick = function () {
        compartilharViagem(v.id, nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino), v.data_hora);
      };
    }
    if (minha) {
      $('pedir-vaga').hidden = true;
      $('depende').textContent = 'Esta viagem é sua.';
    } else if (minhaReserva) {
      const textos = { pendente: 'Você já pediu vaga nessa viagem. Esperando o motorista.',
                       contraproposta: 'Há uma contraproposta nessa viagem. Veja em Minhas viagens.',
                       aceita: 'Sua vaga nessa viagem está confirmada! ✅' };
      $('minha-reserva').textContent = textos[minhaReserva.situacao];
      $('minha-reserva').hidden = false;
      $('pedir-vaga').textContent = 'Ver em Minhas viagens';
      $('pedir-vaga').dataset.ir = 'minhas-viagens.html';
    } else if (acabou) {
      $('pedir-vaga').disabled = true;
      $('pedir-vaga').textContent = v.cancelada_em ? 'Viagem cancelada' : (v.vagas_livres < 1 ? 'Sem vagas' : 'Essa viagem já saiu');
    } else {
      const rp = await banco.rpc('rota_conhecida_da_viagem', { p_viagem: v.id });
      rotaConhecida = !rp.error && rp.data === true;
      $('depende').textContent = 'O pedido depende da confirmação de ' + (v.perfil ? v.perfil.nome.split(' ')[0] : 'quem dirige') + '.';
    }
    ligarPassos(mostrarPasso);

    $('carregando').hidden = true;
    $('conteudo').hidden = false;
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar a viagem.';
    mostrarErro(erro, { tentar: recarregarTela });
  }
})();

// O link pode ser antigo: a viagem foi apagada, ou o app não a mostra para esta pessoa
function mostrarIndisponivel() {
  $('carregando').textContent = 'Essa viagem não está mais disponível.';
  $('procurar-outra').hidden = false;
}

// Veio de uma conversa: mostra o trecho daquela reserva, que pode ser menor que a viagem
async function mostrarTrechoDaReserva(v, nomeDoLugar) {
  const id = Number(new URLSearchParams(location.search).get('reserva'));
  if (!id) return;
  const { data, error } = await banco.from('reserva').select('origem, destino, pedido:pedido_mural(origem, destino)')
    .eq('id', id).eq('viagem', v.id).maybeSingle();
  if (error || !data) { console.log(error); return; }
  const t = trechoDaReserva(Object.assign({ viagem: v }, data));
  if (!t.parcial) return;
  const dt = document.createElement('dt'); dt.textContent = 'Trecho da reserva';
  const dd = document.createElement('dd'); dd.textContent = nomeDoLugar(t.origem) + ' → ' + nomeDoLugar(t.destino);
  $('detalhes').prepend(dt, dd);
  $('mais').open = true;
}

// ---------- Pedir vaga ----------

function maxVagas() { return Math.min(4, viagem.vagas_livres); }
function atualizarVagas() {
  $('vagas').textContent = vagas;
  $('vagas-menos').disabled = vagas <= 1;
  $('vagas-mais').disabled = vagas >= maxVagas();
  atualizarTotal();
}
function atualizarTotal() { mostrarConta($('valor-total'), $('valor'), vagas); }
$('vagas-menos').addEventListener('click', function () { vagas--; atualizarVagas(); });
$('vagas-mais').addEventListener('click', function () { vagas++; atualizarVagas(); });

// Trecho: onde embarca e onde desce (só se a viagem passa por outros lugares)
function opcoesDeLugar(select, ids, escolhido) {
  select.innerHTML = '';
  ids.forEach(function (id) {
    const l = lugares.find(function (x) { return x.id === id; });
    const o = document.createElement('option');
    o.value = id;
    o.textContent = l ? nomeComCidade(l, lugares) : '?';
    select.appendChild(o);
  });
  select.value = ids.includes(escolhido) ? escolhido : ids[0];
}
function montarTrecho() {
  if (caminho.length < 3) return;
  $('caixa-trecho').hidden = false;
  const q = new URLSearchParams(location.search);
  opcoesDeLugar($('embarque'), caminho.slice(0, -1), Number(q.get('origem')));
  montarDescida(Number(q.get('destino')));
}
// Só dá para descer depois de onde embarca
function montarDescida(escolhido) {
  const depois = caminho.slice(caminho.indexOf(Number($('embarque').value)) + 1);
  opcoesDeLugar($('descida'), depois, depois.includes(escolhido) ? escolhido : viagem.destino);
}
function trechoEscolhido() {
  if (caminho.length < 3) return { origem: viagem.origem, destino: viagem.destino, parcial: false };
  const t = { origem: Number($('embarque').value), destino: Number($('descida').value) };
  t.parcial = t.origem !== viagem.origem || t.destino !== viagem.destino;
  return t;
}
$('embarque').addEventListener('change', function () { montarDescida(Number($('descida').value)); atualizarValor(); });
$('descida').addEventListener('change', atualizarValor);
$('valor').addEventListener('input', function () { valorMexido = true; atualizarTotal(); });

// Valor sugerido: o preço do motorista ou, num trecho menor, a sugestão pela distância
let contaDoValor = 0;   // evita mostrar a resposta de um trecho que já mudou
async function atualizarValor() {
  const minha = ++contaDoValor;
  const t = trechoEscolhido();
  const doMotorista = 'Preço do motorista' + (t.parcial ? ' pela viagem inteira' : '') + ': ' +
    (viagem.preco_vaga != null ? dinheiro(viagem.preco_vaga) : 'a combinar') + '. ';
  const fim = 'Você pode oferecer outro valor, maior ou menor.' + (rotaConhecida ? '' : ' ' + TEXTO_A_COMBINAR);
  $('trecho-ajuda').textContent = t.origem !== viagem.origem
    ? 'O horário da viagem é o da saída. Combine o ponto e a hora do seu embarque com o motorista.' : '';
  if (!valorMexido) $('valor').value = valorNoCampo(viagem.preco_vaga);
  $('valor-ajuda').textContent = doMotorista + fim;
  atualizarTotal();
  if (!t.parcial) return;
  let sugerido = null;
  try {
    const p = await buscarPreco(t.origem, t.destino);
    if (p) sugerido = Number(p.sugerido);
  } catch (erro) { console.log(erro); }   // sem sugestão, fica o preço do motorista
  if (minha !== contaDoValor || sugerido == null) return;
  if (viagem.preco_vaga != null) sugerido = Math.min(sugerido, Number(viagem.preco_vaga));
  if (!valorMexido) $('valor').value = valorNoCampo(sugerido);
  atualizarTotal();
  $('valor-ajuda').textContent = doMotorista + 'Sugerido para o seu trecho: ' + dinheiro(sugerido) + '. ' + fim;
}

// O formulário é o passo 2 desta tela (ligarPassos, em comum.js): voltar fecha o formulário e
// só depois sai da viagem. O que a pessoa escreveu continua lá se ela abrir de novo.
let formularioPronto = false;
function mostrarPasso(passo) {
  if (passo === 2) {
    if ($('pedir-vaga').disabled || $('pedir-vaga').dataset.ir) return false;
    if (!formularioPronto) {
      formularioPronto = true;
      atualizarValor();
    }
    vagas = Math.min(vagas, maxVagas());
    atualizarVagas();
  }
  $('conteudo').hidden = passo === 2;
  $('compartilhar').classList.toggle('vg-fora', passo === 2);
  $('formulario').hidden = passo !== 2;
  window.scrollTo(0, 0);
}

$('pedir-vaga').addEventListener('click', function () {
  if (this.dataset.ir) { location.href = this.dataset.ir; return; }
  avancarPasso(2);
});
$('cancelar').addEventListener('click', function () { history.back(); });
// Enviou: o formulário não abre mais nesta tela
function mostrarEnvio(qual) {
  $('conteudo').hidden = $('formulario').hidden = true;
  $('compartilhar').classList.add('vg-fora');
  $(qual).hidden = false;
  terminarPassos();
  window.scrollTo(0, 0);
}

$('formulario').addEventListener('submit', async function (e) {
  e.preventDefault();
  const erro = this.querySelector('.erro-texto');
  erro.textContent = '';
  const valor = lerValor($('valor'));
  if (Number.isNaN(valor) || (valor === null && rotaConhecida)) { erro.textContent = 'Escreva o valor por vaga.'; return; }
  if (!navigator.onLine) { erro.textContent = 'Precisa de internet para pedir vaga.'; return; }

  const botao = this.querySelector('[type=submit]');
  botao.disabled = true;
  botao.textContent = 'Enviando...';
  try {
    const pedido = { p_viagem: viagem.id, p_vagas: vagas, p_valor: valor, p_observacoes: $('obs').value.trim() || null };
    const t = trechoEscolhido();
    if (t.parcial) { pedido.p_origem = t.origem; pedido.p_destino = t.destino; }
    const { error } = await banco.rpc('pedir_vaga', pedido);
    if (error) throw error;
    mostrarEnvio('enviado');
  } catch (err) {
    // Sem resposta, ou "você já tem uma reserva": pergunta ao banco o que ficou gravado
    if (semRespostaDoBanco(err) || err.code === 'P0001' || err.code === '23505') {
      if (await mostrarPedidoGravado(err)) return;
    } else mostrarErro(err);
    botao.disabled = false;
    botao.textContent = 'Enviar pedido de vaga';
  }
});

// Procura o meu pedido nesta viagem. Achou: mostra e devolve true. Não achou: explica o erro.
async function mostrarPedidoGravado(erroDoEnvio) {
  const { data, error } = await lerDoBancoAgora(banco.from('reserva').select('vagas, valor_proposto')
    .eq('viagem', viagem.id).eq('passageiro', eu.usuario.id)
    .in('situacao', ['pendente', 'contraproposta', 'aceita']).limit(1));
  if (!error && data.length) {
    $('ja-enviado-texto').textContent = 'Está no app: ' + textoDasVagas(data[0].vagas) + ' · ' +
      textoDoValor(data[0].valor_proposto, data[0].vagas) + '.';
    mostrarEnvio('ja-enviado');
    return true;
  }
  if (error || !semRespostaDoBanco(erroDoEnvio)) await mostrarErro(erroDoEnvio, { enviando: true });
  else await mostrarAviso('Seu pedido não chegou', 'A conexão caiu antes. O que você escreveu continua aqui: toque de novo em "Enviar pedido de vaga".');
  return false;
}

// O rodapé do "Pedir vaga" fica preso embaixo, menos quando a letra está tão grande que ele taparia a viagem
(function () {
  const pe = document.querySelector('.vg-pe');
  const conferir = function () { pe.classList.toggle('vg-solto', pe.offsetHeight > innerHeight * .34); };
  if ('ResizeObserver' in window) new ResizeObserver(conferir).observe(pe);
  window.addEventListener('resize', conferir);
})();
