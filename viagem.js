// Detalhes de uma viagem: viagem.html?id=123

const $ = function (id) { return document.getElementById(id); };
const NOMES_VEICULO = { carro: 'Carro', moto: 'Moto', caminhonete: 'Caminhonete' };

let eu = null;
let viagem = null;
let teto = null;
let vagas = 1;

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    const id = new URLSearchParams(location.search).get('id');
    const [rv, lugares] = await Promise.all([
      banco.from('viagem')
        .select('*, perfil(id, nome, foto), veiculo(tipo, modelo, cor)')
        .eq('id', id)
        .maybeSingle(),
      carregarLugares()
    ]);
    if (rv.error) throw rv.error;
    const v = rv.data;
    viagem = v;
    if (!v) { $('carregando').textContent = 'Essa viagem não existe mais.'; return; }

    const nomeDoLugar = function (lid) {
      const l = lugares.find(function (x) { return x.id === lid; });
      return l ? l.nome : '?';
    };
    const quando = new Date(v.data_hora);

    $('foto').src = enderecoDaFoto(v.perfil && v.perfil.foto);
    $('foto').alt = 'Foto de ' + (v.perfil ? v.perfil.nome : 'motorista');
    $('nome').textContent = v.perfil ? v.perfil.nome : 'Motorista';
    $('pessoa').href = 'perfil.html?id=' + v.motorista;
    const niveis = await carregarNiveis([v.motorista]);
    $('nota').textContent = textoDaPessoa(niveis[v.motorista]);

    const veiculo = v.veiculo ? [NOMES_VEICULO[v.veiculo.tipo], v.veiculo.modelo, v.veiculo.cor].filter(Boolean).join(' · ') : 'Não informado';
    preencherResumo($('detalhes'), [
      ['Rota', nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino)],
      ['Passa por', v.paradas && v.paradas.length ? v.paradas.map(nomeDoLugar).join(', ') : 'Vai direto'],
      ['Quando', quando.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) +
                 ', às ' + quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })],
      ['Vagas livres', String(v.vagas_livres)],
      ['Veículo', veiculo],
      ['Ponto de encontro', v.ponto_encontro || 'A combinar'],
      ['Preço por vaga', v.preco_vaga != null ? dinheiro(v.preco_vaga) : 'A combinar'],
      ['Aceita carga', v.leva_carga ? 'Sim' : 'Não'],
      ['Observações', v.observacoes || 'Nenhuma']
    ]);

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
    if (minha) {
      $('pedir-vaga').hidden = true;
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
      const rp = await banco.rpc('teto_da_viagem', { p_viagem: v.id });
      teto = rp.error ? null : rp.data;
    }

    $('carregando').hidden = true;
    $('conteudo').hidden = false;
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar a viagem.';
    mostrarErro(erro);
  }
})();

// ---------- Pedir vaga ----------

function maxVagas() { return Math.min(4, viagem.vagas_livres); }
function atualizarVagas() {
  $('vagas').textContent = vagas;
  $('vagas-menos').disabled = vagas <= 1;
  $('vagas-mais').disabled = vagas >= maxVagas();
}
$('vagas-menos').addEventListener('click', function () { vagas--; atualizarVagas(); });
$('vagas-mais').addEventListener('click', function () { vagas++; atualizarVagas(); });

$('pedir-vaga').addEventListener('click', function () {
  if (this.dataset.ir) { location.href = this.dataset.ir; return; }
  vagas = 1;
  atualizarVagas();
  $('valor').value = valorNoCampo(viagem.preco_vaga);
  $('valor-ajuda').textContent = 'Preço do motorista: ' + (viagem.preco_vaga != null ? dinheiro(viagem.preco_vaga) : 'a combinar') +
    '. Você pode oferecer outro valor' + (teto != null ? ' (máximo ' + dinheiro(teto) + ').' : '. ' + TEXTO_A_COMBINAR);
  $('conteudo').hidden = true;
  $('formulario').hidden = false;
  window.scrollTo(0, 0);
});

$('cancelar').addEventListener('click', function () {
  $('formulario').hidden = true;
  $('conteudo').hidden = false;
});

$('formulario').addEventListener('submit', async function (e) {
  e.preventDefault();
  const erro = this.querySelector('.erro-texto');
  erro.textContent = '';
  const valor = lerValor($('valor'));
  if (Number.isNaN(valor) || (valor === null && teto != null)) { erro.textContent = 'Escreva o valor por vaga.'; return; }
  if (teto != null && valor > Number(teto)) { erro.textContent = 'O máximo para essa viagem é ' + dinheiro(teto) + '.'; return; }
  if (!navigator.onLine) { erro.textContent = 'Precisa de internet para pedir vaga.'; return; }

  const botao = this.querySelector('[type=submit]');
  botao.disabled = true;
  botao.textContent = 'Enviando...';
  try {
    const { error } = await banco.rpc('pedir_vaga', {
      p_viagem: viagem.id, p_vagas: vagas, p_valor: valor, p_observacoes: $('obs').value.trim() || null
    });
    if (error) throw error;
    $('formulario').hidden = true;
    $('enviado').hidden = false;
  } catch (err) {
    botao.disabled = false;
    botao.textContent = 'Enviar pedido de vaga';
    mostrarErro(err);
  }
});
