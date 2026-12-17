// Minhas viagens: reservas em que sou passageiro ou motorista,
// com aceitar, recusar, contraproposta e WhatsApp depois do aceite.

const $ = function (id) { return document.getElementById(id); };
const NOMES_VEICULO = { carro: '🚗 Carro', moto: '🏍️ Moto', caminhonete: '🛻 Caminhonete' };

let eu = null;
let lugares = [];

function nomeDoLugar(id) {
  const l = lugares.find(function (x) { return x.id === id; });
  return l ? l.nome : '?';
}

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    lugares = await carregarLugares();
    await carregar();
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar.';
    mostrarErro(erro);
  }
})();

async function carregar() {
  const { data, error } = await banco.from('reserva')
    .select('*, passageiro_perfil:perfil!reserva_passageiro_fkey(id, nome, foto), ' +
            'viagem(id, motorista, origem, destino, data_hora, ponto_encontro, cancelada_em, perfil(id, nome, foto), veiculo(tipo, modelo, cor))')
    .order('criada_em', { ascending: false })
    .limit(100);
  if (error) throw error;

  ['responder', 'aceitas', 'esperando', 'outras'].forEach(function (k) { $('lista-' + k).innerHTML = ''; });
  const agora = new Date();
  const umaSemanaAtras = new Date(agora.getTime() - 7 * 86400000);
  let total = 0;

  data.forEach(function (r) {
    if (!r.viagem) return;  // viagem escondida (bloqueio) ou apagada
    const saida = new Date(r.viagem.data_hora);
    const souMotorista = r.viagem.motorista === eu.usuario.id;
    const meuLado = souMotorista ? 'motorista' : 'passageiro';
    const aberta = (r.situacao === 'pendente' || r.situacao === 'contraproposta') && saida > agora && !r.viagem.cancelada_em;

    let grupo;
    if (aberta && r.proposto_por !== meuLado) grupo = 'responder';
    else if (aberta) grupo = 'esperando';
    else if (r.situacao === 'aceita' && saida > umaSemanaAtras) grupo = 'aceitas';
    else if (saida > umaSemanaAtras) grupo = 'outras';
    else return;  // antigas demais

    $('lista-' + grupo).appendChild(cartaoReserva(r, souMotorista, grupo));
    total++;
  });

  ['responder', 'aceitas', 'esperando', 'outras'].forEach(function (k) {
    $('secao-' + k).hidden = !$('lista-' + k).children.length;
  });
  $('vazio').hidden = total > 0;
  $('carregando').hidden = true;
}

function cartaoReserva(r, souMotorista, grupo) {
  const v = r.viagem;
  const outra = souMotorista ? r.passageiro_perfil : v.perfil;
  const li = document.createElement('li');
  li.className = 'cartao';

  // Pessoa
  const pessoa = document.createElement('a');
  pessoa.className = 'cartao-pessoa';
  pessoa.href = 'perfil.html?id=' + (outra ? outra.id : '');
  const foto = document.createElement('img');
  foto.className = 'foto-pequena';
  foto.src = enderecoDaFoto(outra && outra.foto);
  foto.alt = '';
  const nomes = document.createElement('span');
  const nome = document.createElement('strong');
  nome.textContent = outra ? outra.nome : 'Pessoa';
  const papel = document.createElement('small');
  papel.textContent = souMotorista ? 'Passageiro na sua viagem' : 'Motorista';
  nomes.appendChild(nome);
  nomes.appendChild(papel);
  pessoa.appendChild(foto);
  pessoa.appendChild(nomes);
  li.appendChild(pessoa);

  // Dados
  texto(li, 'cartao-rota', nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino));
  texto(li, 'cartao-info', diaEHora(v.data_hora) + ' · ' + r.vagas + (r.vagas === 1 ? ' vaga' : ' vagas'));
  if (r.situacao === 'aceita') {
    texto(li, 'cartao-info', 'Ponto de encontro: ' + (v.ponto_encontro || 'a combinar'));
    if (v.veiculo) texto(li, 'cartao-info', [NOMES_VEICULO[v.veiculo.tipo], v.veiculo.modelo, v.veiculo.cor].filter(Boolean).join(' · '));
  }
  if (r.observacoes) texto(li, 'cartao-obs', '“' + r.observacoes + '”');

  const valor = r.valor_proposto != null ? dinheiro(r.valor_proposto) + ' por vaga' : 'Valor a combinar';
  const quemPropos = r.proposto_por === 'motorista' ? (souMotorista ? 'Você' : 'O motorista') : (souMotorista ? 'O passageiro' : 'Você');
  if (r.situacao === 'aceita') texto(li, 'cartao-preco', 'Combinado: ' + valor);
  else if (r.situacao === 'contraproposta') texto(li, 'cartao-preco', 'Contraproposta: ' + valor + ' (' + quemPropos.toLowerCase() + ')');
  else texto(li, 'cartao-preco', quemPropos + (quemPropos === 'Você' ? ' propôs: ' : ' propõe: ') + valor);

  // Situação
  const situacoes = {
    recusada: 'Recusada', cancelada: 'Cancelada', nao_apareceu: 'Não apareceu', aceita: 'Confirmada ✅'
  };
  if (grupo === 'esperando') texto(li, 'cartao-situacao', 'Esperando ' + (outra ? outra.nome.split(' ')[0] : 'a outra pessoa') + ' responder.');
  else if (grupo === 'outras') texto(li, 'cartao-situacao', situacoes[r.situacao] || (v.cancelada_em ? 'Viagem cancelada' : 'Expirou'));

  // Ações
  if (grupo === 'responder') li.appendChild(botoesDeResposta(r));
  if (r.situacao === 'aceita' && grupo === 'aceitas') {
    const zap = document.createElement('button');
    zap.className = 'botao-ok botao-cartao botao-whatsapp';
    zap.textContent = '💬 Conversar no WhatsApp';
    zap.addEventListener('click', function () { conversar(r, outra, souMotorista); });
    li.appendChild(zap);
  }
  return li;
}

function texto(pai, classe, t) {
  const p = document.createElement('p');
  p.className = classe;
  p.textContent = t;
  pai.appendChild(p);
}

// ---------- Aceitar, recusar, contraproposta ----------

function botoesDeResposta(r) {
  const caixa = document.createElement('div');
  caixa.className = 'lista-botoes botoes-resposta';

  const aceitar = botao('Aceitar', 'botao-ok', function () { responder(r, 'aceitar'); });
  caixa.appendChild(aceitar);

  if (r.contrapropostas_feitas < 1) {
    const contra = botao('Contraproposta', 'botao-secundario', function () {
      contra.hidden = true;
      form.hidden = false;
      campo.focus();
    });
    caixa.appendChild(contra);

    const form = document.createElement('form');
    form.className = 'formulario';
    form.hidden = true;
    const rotulo = document.createElement('label');
    rotulo.className = 'campo';
    const span = document.createElement('span');
    span.textContent = 'Novo valor por vaga (R$)';
    const campo = document.createElement('input');
    campo.type = 'number';
    campo.inputMode = 'decimal';
    campo.min = '0';
    campo.step = '0.5';
    campo.value = r.valor_proposto != null ? Number(r.valor_proposto) : '';
    const dica = document.createElement('small');
    dica.textContent = 'Só dá para fazer uma contraproposta. Depois a outra pessoa aceita ou recusa.';
    rotulo.appendChild(span);
    rotulo.appendChild(campo);
    rotulo.appendChild(dica);
    form.appendChild(rotulo);
    form.appendChild(botao('Enviar contraproposta', 'botao-ok', null, 'submit'));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      const valor = Number(String(campo.value).replace(',', '.'));
      if (campo.value === '' || isNaN(valor) || valor < 0) { mostrarAviso('Falta o valor', 'Escreva o novo valor por vaga.'); return; }
      responder(r, 'contraproposta', valor);
    });
    caixa.appendChild(form);
  }

  caixa.appendChild(botao('Recusar', 'botao-perigo', async function () {
    const certeza = await mostrarAviso('Recusar?', 'A outra pessoa vai ver que você recusou.',
      [{ texto: 'Sim, recusar', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
    if (certeza) responder(r, 'recusar');
  }));
  return caixa;
}

function botao(rotulo, classe, acao, tipo) {
  const b = document.createElement('button');
  b.type = tipo || 'button';
  b.className = classe;
  b.textContent = rotulo;
  if (acao) b.addEventListener('click', acao);
  return b;
}

async function responder(r, acao, valor) {
  if (!navigator.onLine) { mostrarAviso('Sem internet', 'Precisa de internet para responder.'); return; }
  try {
    const { data, error } = await banco.rpc('responder_reserva', { p_reserva: r.id, p_acao: acao, p_valor: valor == null ? null : valor });
    if (error) throw error;
    const textos = {
      aceita: 'Reserva confirmada! Agora vocês podem conversar pelo WhatsApp.',
      recusada: 'Você recusou.',
      contraproposta: 'Contraproposta enviada. Agora é a vez da outra pessoa.'
    };
    await mostrarAviso('Pronto', textos[data] || 'Feito.');
    await carregar();
  } catch (erro) {
    await mostrarErro(erro);
    carregar();
  }
}

// ---------- WhatsApp ----------

async function conversar(r, outra, souMotorista) {
  try {
    const { data, error } = await banco.rpc('telefone_de', { outra: outra.id });
    if (error) throw error;
    if (!data) { mostrarAviso('Sem telefone', 'Essa pessoa ainda não cadastrou o WhatsApp.'); return; }
    const v = r.viagem;
    const meuNome = eu.perfil.nome.split(' ')[0];
    const quando = new Date(v.data_hora).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'numeric' }) +
      ', às ' + new Date(v.data_hora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const rota = nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino);
    const mensagem = souMotorista
      ? 'Oi, ' + outra.nome.split(' ')[0] + '! Aqui é ' + meuNome + ', do Caronas Itamaraty. Aceitei sua reserva: ' + rota + ', ' + quando +
        '. Ponto de encontro: ' + (v.ponto_encontro || 'a combinar') + '.'
      : 'Oi, ' + outra.nome.split(' ')[0] + '! Aqui é ' + meuNome + ', do Caronas Itamaraty. Minha reserva está confirmada: ' + rota + ', ' + quando +
        '. Ponto de encontro: ' + (v.ponto_encontro || 'a combinar') + '.';
    abrirWhatsApp(data, mensagem);
  } catch (erro) {
    mostrarErro(erro);
  }
}
