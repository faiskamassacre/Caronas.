// Minhas viagens: tudo o que é meu, como motorista e como passageiro.
//   - reservas esperando minha resposta (aceitar, contraproposta, recusar)
//   - viagens que vou dirigir (compartilhar, cancelar viagem)
//   - reservas confirmadas (WhatsApp, compartilhar, cancelar)
//   - esperando a outra pessoa (desistir)
//   - meus pedidos no mural (cancelar pedido)
//   - avaliar (estrelas, de 24 horas até 8 dias depois da saída)
//   - passadas (não apareceu, até 24 horas depois)

const $ = function (id) { return document.getElementById(id); };
const NOMES_VEICULO = { carro: 'Carro', moto: 'Moto', caminhonete: 'Caminhonete' };
const GRUPOS = ['responder', 'avaliar', 'dirigir', 'levar', 'aceitas', 'esperando', 'pedidos', 'mandei', 'passadas'];

let eu = null;
let lugares = [];
let niveis = {};
let minhasNotas = {}; // { idDaReserva: estrelas que eu dei }

function nomeDoLugar(id) {
  const l = lugares.find(function (x) { return x.id === id; });
  return l ? l.nome : '?';
}
function primeiroNome(pessoa) { return pessoa && pessoa.nome ? pessoa.nome.split(' ')[0] : 'a outra pessoa'; }
function textoVeiculo(vei) {
  return vei ? [NOMES_VEICULO[vei.tipo], vei.modelo, vei.cor].filter(Boolean).join(' · ') : '';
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
  const agora = new Date();
  const ha30dias = new Date(agora.getTime() - 30 * 86400000);
  const [rr, rv, rp, ra] = await Promise.all([
    banco.from('reserva')
      .select('*, passageiro_perfil:perfil!reserva_passageiro_fkey(id, nome, foto), pedido:pedido_mural(origem, destino), ' +
              'viagem(id, motorista, origem, destino, data_hora, ponto_encontro, cancelada_em, perfil(id, nome, foto), veiculo(tipo, modelo, cor))')
      .order('criada_em', { ascending: false })
      .limit(150),
    banco.from('viagem')
      .select('id, origem, destino, paradas, data_hora, vagas_total, vagas_livres, preco_vaga, ponto_encontro, cancelada_em, veiculo(tipo, modelo, cor)')
      .eq('motorista', eu.usuario.id)
      .gte('data_hora', ha30dias.toISOString())
      .order('data_hora'),
    banco.from('pedido_mural')
      .select('*')
      .eq('passageiro', eu.usuario.id)
      .eq('situacao', 'aberto')
      .gte('data', dataLocal(agora))
      .order('data'),
    banco.from('avaliacao')
      .select('reserva, estrelas')
      .eq('quem_avaliou', eu.usuario.id)
  ]);
  if (rr.error) throw rr.error;
  if (rv.error) throw rv.error;
  if (rp.error) throw rp.error;
  if (ra.error) throw ra.error;
  minhasNotas = {};
  ra.data.forEach(function (a) { minhasNotas[a.reserva] = a.estrelas; });

  const reservas = rr.data.filter(function (r) { return r.viagem && new Date(r.viagem.data_hora) > ha30dias; });
  niveis = await carregarNiveis(reservas.map(function (r) {
    return r.viagem.motorista === eu.usuario.id ? r.passageiro : r.viagem.motorista;
  }));

  GRUPOS.forEach(function (k) { $('lista-' + k).innerHTML = ''; });

  // Reservas
  reservas.forEach(function (r) {
    const saida = new Date(r.viagem.data_hora);
    const souMotorista = r.viagem.motorista === eu.usuario.id;
    const meuLado = souMotorista ? 'motorista' : 'passageiro';
    const futura = saida > agora && !r.viagem.cancelada_em;
    const aberta = r.situacao === 'pendente' || r.situacao === 'contraproposta';

    let grupo;
    if (aberta && futura) grupo = r.proposto_por !== meuLado ? 'responder' : 'esperando';
    else if (r.situacao === 'aceita' && futura) grupo = 'aceitas';
    else if (podeAvaliar(r, agora) && !minhasNotas[r.id]) grupo = 'avaliar';
    else grupo = 'passadas';
    $('lista-' + grupo).appendChild(cartaoReserva(r, souMotorista, grupo));
  });

  // Viagens que vou dirigir
  rv.data.forEach(function (v) {
    if (v.cancelada_em || new Date(v.data_hora) < agora) return;
    const passageiros = reservas.filter(function (r) { return r.viagem.id === v.id && r.situacao === 'aceita'; });
    $('lista-dirigir').appendChild(cartaoMinhaViagem(v, passageiros));
  });

  // Meus pedidos abertos
  rp.data.forEach(function (p) { $('lista-pedidos').appendChild(cartaoPedido(p)); });

  // Coisas que vou levar e que mandei (minhas-coisas.js). Se falhar, o resto continua.
  try {
    await carregarCoisas(agora);
  } catch (erro) {
    console.log('coisas:', erro);
  }

  let total = 0;
  GRUPOS.forEach(function (k) {
    const n = $('lista-' + k).children.length;
    $('secao-' + k).hidden = !n;
    total += n;
  });
  $('vazio').hidden = total > 0;
  $('carregando').hidden = true;
}

// ---------- Partes comuns dos cartões ----------

function cartaoComPessoa(pessoa, legenda) {
  const li = document.createElement('li');
  li.className = 'cartao';
  if (!pessoa) return li;
  const a = document.createElement('a');
  a.className = 'cartao-pessoa';
  a.href = 'perfil.html?id=' + pessoa.id;
  const foto = document.createElement('img');
  foto.className = 'foto-pequena';
  foto.src = enderecoDaFoto(pessoa.foto);
  foto.alt = '';
  const nomes = document.createElement('span');
  const nome = document.createElement('strong');
  nome.textContent = pessoa.nome;
  const sub = document.createElement('small');
  sub.textContent = legenda;
  nomes.appendChild(nome);
  nomes.appendChild(sub);
  a.appendChild(foto);
  a.appendChild(nomes);
  li.appendChild(a);
  return li;
}

function texto(pai, classe, t) {
  const p = document.createElement('p');
  p.className = classe;
  p.textContent = t;
  pai.appendChild(p);
  return p;
}

function botao(rotulo, classe, acao, tipo) {
  const b = document.createElement('button');
  b.type = tipo || 'button';
  b.className = classe;
  // rotulo pode ser um texto ou [ícone, texto]
  if (Array.isArray(rotulo)) comIcone(b, rotulo[0], rotulo[1]); else b.textContent = rotulo;
  if (acao) b.addEventListener('click', acao);
  return b;
}

function caixaDeBotoes(pai) {
  const caixa = document.createElement('div');
  caixa.className = 'lista-botoes botoes-resposta';
  pai.appendChild(caixa);
  return caixa;
}

function quandoPorExtenso(dataHora) {
  const d = new Date(dataHora);
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'numeric' }) +
    ', às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

// O ponto de encontro da viagem é na saída: quem embarca no caminho combina outro
function textoDoEmbarque(v, trecho) {
  return trecho.embarcaNoCaminho
    ? 'Embarque em ' + nomeDoLugar(trecho.origem) + ': combine o ponto e a hora na conversa'
    : 'Ponto de encontro: ' + (v.ponto_encontro || 'a combinar');
}

// ---------- Cartão de reserva ----------

function cartaoReserva(r, souMotorista, grupo) {
  const v = r.viagem;
  const outra = souMotorista ? r.passageiro_perfil : v.perfil;
  const legenda = (souMotorista ? 'Passageiro na sua viagem' : 'Motorista') +
    (grupo === 'responder' || grupo === 'esperando' ? ' · ' + textoDaPessoa(niveis[outra && outra.id]) : '');
  const li = cartaoComPessoa(outra, legenda);

  texto(li, 'cartao-rota', nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino));
  // Quem não vai na viagem inteira: mostra onde embarca e onde desce
  const trecho = trechoDaReserva(r);
  if (trecho.parcial) {
    texto(li, 'cartao-parada destaque-parada', (souMotorista ? 'Trecho do passageiro: ' : 'Seu trecho: ') +
      nomeDoLugar(trecho.origem) + ' → ' + nomeDoLugar(trecho.destino));
  }
  texto(li, 'cartao-info', diaEHora(v.data_hora) + ' · ' + r.vagas + (r.vagas === 1 ? ' vaga' : ' vagas'));
  if (r.situacao === 'aceita') {
    texto(li, 'cartao-info', textoDoEmbarque(v, trecho));
    if (v.veiculo) texto(li, 'cartao-info', textoVeiculo(v.veiculo));
  }
  if (r.observacoes) texto(li, 'cartao-obs', '“' + r.observacoes + '”');

  const valor = r.valor_proposto != null ? dinheiro(r.valor_proposto) + ' por vaga' : 'Valor a combinar';
  const quemPropos = r.proposto_por === 'motorista' ? (souMotorista ? 'Você' : 'O motorista') : (souMotorista ? 'O passageiro' : 'Você');
  if (r.situacao === 'aceita' || r.situacao === 'nao_apareceu') texto(li, 'cartao-preco', 'Combinado: ' + valor);
  else if (r.situacao === 'contraproposta') texto(li, 'cartao-preco', 'Contraproposta: ' + valor + ' (' + quemPropos.toLowerCase() + ')');
  else texto(li, 'cartao-preco', quemPropos + (quemPropos === 'Você' ? ' propôs: ' : ' propõe: ') + valor);

  if (grupo === 'esperando') texto(li, 'cartao-situacao', 'Esperando ' + primeiroNome(outra) + ' responder.');
  if (grupo === 'passadas') texto(li, 'cartao-situacao', situacaoPassada(r));
  if (grupo === 'avaliar') texto(li, 'cartao-situacao', 'Viagem concluída ✅');

  // Botões
  if (grupo === 'responder') li.appendChild(botoesDeResposta(r));

  if (grupo === 'aceitas') {
    const caixa = caixaDeBotoes(li);
    caixa.appendChild(botao(['message-circle', 'Conversar no app'], 'botao-ok', function () { location.href = 'conversa.html?reserva=' + r.id; }));
    caixa.appendChild(botao(['phone', 'Conversar no WhatsApp'], 'botao-ok botao-whatsapp', function () { conversar(r, outra, souMotorista); }));
    // Onde o passageiro embarca
    const gps = botaoDoGps(trecho.origem, lugares, trecho.embarcaNoCaminho ? null : v.ponto_encontro, 'botao-secundario botao-gps');
    if (gps) caixa.appendChild(gps);
    caixa.appendChild(botao('Cancelar reserva', 'botao-perigo', function () { cancelarReserva(r, true); }));
    li.appendChild(caixaDeSeguranca(r, souMotorista, outra));
  }

  if (grupo === 'esperando') {
    caixaDeBotoes(li).appendChild(botao(souMotorista ? 'Retirar oferta' : 'Desistir do pedido', 'botao-perigo',
      function () { cancelarReserva(r, false); }));
  }

  if (grupo === 'avaliar') li.appendChild(formularioDeEstrelas(r, outra, souMotorista));

  // Conversa de viagens que já passaram: só para ler
  if ((grupo === 'passadas' || grupo === 'avaliar') && r.situacao === 'aceita') {
    const ver = document.createElement('a');
    ver.className = 'link-botao';
    ver.href = 'conversa.html?reserva=' + r.id;
    comIcone(ver, 'message-circle', 'Ver a conversa');
    li.appendChild(ver);
  }

  // Durante a viagem (até 24 horas depois da saída) a segurança continua à mão
  if (grupo === 'passadas' && r.situacao === 'aceita' && !v.cancelada_em &&
      new Date() <= new Date(new Date(v.data_hora).getTime() + 24 * 3600000)) {
    li.appendChild(caixaDeSeguranca(r, souMotorista, outra));
  }

  if ((grupo === 'passadas' || grupo === 'avaliar') && r.situacao === 'aceita') {
    const saida = new Date(v.data_hora);
    const limite = new Date(saida.getTime() + 24 * 3600000);
    if (new Date() >= saida && new Date() <= limite) {
      caixaDeBotoes(li).appendChild(botao(
        (souMotorista ? primeiroNome(outra) : 'O motorista') + ' não apareceu', 'botao-perigo',
        function () { naoApareceu(r, outra); }));
    }
  }
  return li;
}

// ---------- Segurança e confiança ----------
// Tudo sem custo: o WhatsApp abre com o texto pronto e a emergência usa a ligação do celular.

function textoParaFamilia(r, souMotorista, outra) {
  const v = r.viagem;
  const trecho = trechoDaReserva(r);
  if (souMotorista) {
    return 'Vou dar carona pelo Lite Caronas:\n' +
      nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino) + '\n' + quandoPorExtenso(v.data_hora) + '\n' +
      'Passageiro: ' + (outra ? outra.nome : '') + '\n' +
      (v.veiculo ? 'Meu veículo: ' + textoVeiculo(v.veiculo) + '\n' : '') +
      'Ponto de encontro: ' + (v.ponto_encontro || 'a combinar');
  }
  return 'Vou viajar de carona pelo Lite Caronas:\n' +
    nomeDoLugar(trecho.origem) + ' → ' + nomeDoLugar(trecho.destino) + '\n' + quandoPorExtenso(v.data_hora) + '\n' +
    'Motorista: ' + (outra ? outra.nome : '') + '\n' +
    (v.veiculo ? 'Veículo: ' + textoVeiculo(v.veiculo) + '\n' : '') +
    (trecho.embarcaNoCaminho ? 'O carro sai de ' + nomeDoLugar(v.origem) + ' nesse horário e me pega no caminho.'
      : 'Ponto de encontro: ' + (v.ponto_encontro || 'a combinar')) + '\n' +
    'Quando eu chegar, te aviso.';
}

async function emergencia() {
  const escolha = await mostrarAviso('Emergência',
    'A ligação é de graça, mesmo sem crédito.\nEscolha para quem ligar:',
    [{ texto: 'Ligar 190 (Polícia)', valor: '190', principal: true },
     { texto: 'Ligar 192 (SAMU)', valor: '192', principal: true },
     { texto: 'Voltar', valor: false }]);
  if (escolha) location.href = 'tel:' + escolha;
}

function caixaDeSeguranca(r, souMotorista, outra) {
  const v = r.viagem;
  const caixa = document.createElement('div');
  caixa.className = 'seguranca';
  const titulo = document.createElement('p');
  titulo.className = 'seguranca-titulo';
  comIcone(titulo, 'shield-check', 'Segurança');
  caixa.appendChild(titulo);

  const botoes = document.createElement('div');
  botoes.className = 'lista-botoes';
  botoes.appendChild(botao(['users', 'Enviar para minha família'], 'botao-secundario', function () {
    compartilharNoWhatsApp(textoParaFamilia(r, souMotorista, outra));
  }));
  botoes.appendChild(botao(['circle-check', 'Cheguei bem'], 'botao-secundario', function () {
    const chegada = souMotorista ? v.destino : trechoDaReserva(r).destino;
    compartilharNoWhatsApp('Cheguei bem em ' + nomeDoLugar(chegada) + '! ✅\n(Viagem pelo Lite Caronas)');
  }));
  botoes.appendChild(botao(['siren', 'Emergência: 190 ou 192'], 'botao-perigo botao-emergencia', emergencia));
  caixa.appendChild(botoes);
  return caixa;
}

function situacaoPassada(r) {
  if (r.situacao === 'nao_apareceu') return r.faltou === eu.usuario.id ? 'Marcaram que você não apareceu' : 'Não apareceu';
  if (r.situacao === 'cancelada') {
    if (r.viagem.cancelada_em) return 'Viagem cancelada pelo motorista';
    return r.cancelada_por === eu.usuario.id ? 'Você cancelou' : 'Cancelada pela outra pessoa';
  }
  if (r.situacao === 'recusada') return 'Recusada';
  if (r.situacao === 'aceita') {
    if (minhasNotas[r.id]) return 'Viagem feita ✅ · Você deu ' + '★'.repeat(minhasNotas[r.id]);
    return 'Viagem feita ✅';
  }
  if (r.viagem.cancelada_em) return 'Viagem cancelada pelo motorista';
  return 'Expirou sem resposta';
}

// ---------- Avaliação com estrelas ----------

const SIGNIFICADO_ESTRELAS = ['', 'Muito ruim', 'Ruim', 'Normal', 'Boa', 'Ótima'];

// enviarNota (opcional): função que grava a nota; sem ela, grava a nota da reserva r
function formularioDeEstrelas(r, outra, souMotorista, enviarNota) {
  const form = document.createElement('form');
  form.className = 'avaliar';
  const pergunta = document.createElement('p');
  pergunta.className = 'avaliar-pergunta';
  pergunta.textContent = 'Toque nas estrelas para avaliar ' + (souMotorista ? primeiroNome(outra) : 'o motorista') + ':';
  form.appendChild(pergunta);

  const grupo = document.createElement('div');
  grupo.className = 'estrelas';
  grupo.setAttribute('role', 'radiogroup');
  grupo.setAttribute('aria-label', 'Estrelas, de 1 a 5');
  const significado = document.createElement('p');
  significado.className = 'avaliar-significado';
  significado.setAttribute('aria-live', 'polite');
  const enviar = botao('Enviar avaliação', 'botao-ok', null, 'submit');
  enviar.disabled = true;
  let escolha = 0;

  const botoesEstrela = [];
  for (let n = 1; n <= 5; n++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'estrela';
    b.textContent = '★';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', 'false');
    b.setAttribute('aria-label', n + (n === 1 ? ' estrela' : ' estrelas') + ': ' + SIGNIFICADO_ESTRELAS[n]);
    b.addEventListener('click', function () {
      escolha = n;
      botoesEstrela.forEach(function (x, i) {
        x.classList.toggle('acesa', i < n);
        x.setAttribute('aria-checked', i === n - 1 ? 'true' : 'false');
      });
      significado.textContent = n + (n === 1 ? ' estrela' : ' estrelas') + ': ' + SIGNIFICADO_ESTRELAS[n];
      enviar.disabled = false;
    });
    botoesEstrela.push(b);
    grupo.appendChild(b);
  }
  form.appendChild(grupo);
  form.appendChild(significado);
  form.appendChild(enviar);

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!escolha) return;
    if (!navigator.onLine) { await mostrarAviso('Sem internet', 'Precisa de internet para fazer isso.'); return; }
    enviar.disabled = true;
    try {
      if (enviarNota) {
        await enviarNota(escolha);
        await mostrarAviso('Obrigado!', 'Sua avaliação ajuda a comunidade a confiar mais.');
        carregar();
        return;
      }
      const { error } = await banco.from('avaliacao').insert({
        reserva: r.id,
        quem_avaliou: eu.usuario.id,
        quem_foi_avaliado: outra.id,
        estrelas: escolha
      });
      if (error) {
        if (error.code === '23505') throw { code: 'P0001', message: 'Você já avaliou esta viagem.' };
        if (error.code === '42501') throw { code: 'P0001', message: 'Não dá para avaliar esta viagem agora. A avaliação abre 24 horas depois da saída e fica aberta por 7 dias.' };
        throw error;
      }
      await mostrarAviso('Obrigado!', 'Sua avaliação ajuda a comunidade a viajar com mais confiança.');
    } catch (erro) {
      await mostrarErro(erro);
    }
    carregar();
  });
  return form;
}

// ---------- Cartão de viagem que vou dirigir ----------

function cartaoMinhaViagem(v, passageiros) {
  const li = document.createElement('li');
  li.className = 'cartao';
  texto(li, 'cartao-rota', nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino));
  if (v.paradas && v.paradas.length) texto(li, 'cartao-parada', 'Passa por: ' + v.paradas.map(nomeDoLugar).join(', '));
  texto(li, 'cartao-info', diaEHora(v.data_hora));
  texto(li, 'cartao-info', (v.vagas_total - v.vagas_livres) + ' de ' + v.vagas_total + ' vagas ocupadas');
  texto(li, 'cartao-info', 'Passageiros: ' + (passageiros.length
    ? passageiros.map(function (r) { 
        const t = trechoDaReserva(r);
        return (r.passageiro_perfil ? r.passageiro_perfil.nome : '?') + ' (' + r.vagas + ')' +
          (t.parcial ? ' de ' + nomeDoLugar(t.origem) + ' até ' + nomeDoLugar(t.destino) : '');
      }).join(', ')
    : 'nenhum ainda'));

  const caixa = caixaDeBotoes(li);
  const ver = document.createElement('a');
  ver.className = 'botao-secundario botao-link';
  ver.href = 'mural.html?tipo=pedidos&origem=' + v.origem + '&destino=' + v.destino + '&data=' + dataLocal(new Date(v.data_hora));
  comIcone(ver, 'eye', 'Ver quem precisa de carona');
  caixa.appendChild(ver);
  const coisas = document.createElement('a');
  coisas.className = 'botao-secundario botao-link so-leva-pra-mim';
  coisas.href = 'mural.html?tipo=coisas&origem=' + v.origem + '&destino=' + v.destino + '&data=' + dataLocal(new Date(v.data_hora));
  comIcone(coisas, 'package', 'Ver coisas para levar');
  caixa.appendChild(coisas);
  caixa.appendChild(botao(['share-2', 'Compartilhar minha viagem'], 'botao-secundario', function () {
    compartilharNoWhatsApp('Vou viajar pelo Lite Caronas:\n' +
      nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino) + '\n' + quandoPorExtenso(v.data_hora) + '\n' +
      'Motorista: ' + eu.perfil.nome + '\n' +
      (v.veiculo ? 'Veículo: ' + textoVeiculo(v.veiculo) + '\n' : '') +
      (passageiros.length ? 'Passageiros: ' + passageiros.map(function (r) { return r.passageiro_perfil ? r.passageiro_perfil.nome : '?'; }).join(', ') : ''));
  }));
  caixa.appendChild(botao('Cancelar viagem', 'botao-perigo', function () { cancelarViagem(v, passageiros.length); }));
  return li;
}

// ---------- Cartão de pedido meu ----------

function cartaoPedido(p) {
  const li = document.createElement('li');
  li.className = 'cartao';
  texto(li, 'cartao-rota', nomeDoLugar(p.origem) + ' → ' + nomeDoLugar(p.destino));
  texto(li, 'cartao-info', new Date(p.data + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }) +
    ' · ' + p.vagas + (p.vagas === 1 ? ' vaga' : ' vagas'));
  texto(li, 'cartao-preco', p.valor_oferecido != null ? 'Ofereço ' + dinheiro(p.valor_oferecido) + ' por vaga' : 'Valor a combinar');
  texto(li, 'cartao-situacao', 'Esperando ofertas dos motoristas.');
  const caixa = caixaDeBotoes(li);
  const procurar = document.createElement('a');
  procurar.className = 'botao-secundario botao-link';
  procurar.href = 'mural.html?tipo=viagens&origem=' + p.origem + '&destino=' + p.destino + '&data=' + p.data;
  procurar.textContent = 'Procurar viagens';
  caixa.appendChild(procurar);
  caixa.appendChild(botao('Cancelar pedido', 'botao-perigo', function () { cancelarPedido(p); }));
  return li;
}

// ---------- Aceitar, recusar, contraproposta ----------

function botoesDeResposta(r) {
  const caixa = document.createElement('div');
  caixa.className = 'lista-botoes botoes-resposta';
  caixa.appendChild(botao('Aceitar', 'botao-ok', function () { responder(r, 'aceitar'); }));

  if (r.contrapropostas_feitas < 1) {
    const form = document.createElement('form');
    form.className = 'formulario';
    form.hidden = true;
    const rotulo = document.createElement('label');
    rotulo.className = 'campo';
    const span = document.createElement('span');
    span.textContent = 'Novo valor por vaga (R$)';
    const campo = document.createElement('input');
    campo.type = 'text';
    campo.inputMode = 'decimal';
    campo.min = '0';
    campo.step = '0.5';
    campo.value = valorNoCampo(r.valor_proposto);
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
    const contra = botao('Contraproposta', 'botao-secundario', function () {
      contra.hidden = true;
      form.hidden = false;
      campo.focus();
    });
    caixa.appendChild(contra);
    caixa.appendChild(form);
  }

  caixa.appendChild(botao('Recusar', 'botao-perigo', async function () {
    const certeza = await mostrarAviso('Recusar?', 'A outra pessoa vai ver que você recusou.',
      [{ texto: 'Sim, recusar', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
    if (certeza) responder(r, 'recusar');
  }));
  return caixa;
}

// ---------- Ações no banco ----------

async function chamar(funcao, parametros, mensagemPronto) {
  if (!navigator.onLine) { await mostrarAviso('Sem internet', 'Precisa de internet para fazer isso.'); return; }
  try {
    const { data, error } = await banco.rpc(funcao, parametros);
    if (error) throw error;
    await mostrarAviso('Pronto', typeof mensagemPronto === 'function' ? mensagemPronto(data) : mensagemPronto);
  } catch (erro) {
    await mostrarErro(erro);
  }
  await carregar();
}

function responder(r, acao, valor) {
  const textos = {
    aceita: 'Reserva confirmada! Agora vocês podem conversar pelo app ou pelo WhatsApp.',
    recusada: 'Você recusou.',
    contraproposta: 'Contraproposta enviada. Agora é a vez da outra pessoa.'
  };
  return chamar('responder_reserva', { p_reserva: r.id, p_acao: acao, p_valor: valor == null ? null : valor },
    function (d) { return textos[d] || 'Feito.'; });
}

async function cancelarReserva(r, confirmada) {
  const souMotorista = r.viagem.motorista === eu.usuario.id;
  const certeza = await mostrarAviso(confirmada ? 'Cancelar a reserva?' : (souMotorista ? 'Retirar a oferta?' : 'Desistir?'),
    confirmada
      ? 'A outra pessoa vai ver o cancelamento e a vaga volta para o mural.\nCancelar uma reserva confirmada fica registrado.'
      : 'Sua proposta será retirada. Isso não conta como cancelamento.',
    [{ texto: confirmada ? 'Sim, cancelar' : (souMotorista ? 'Sim, retirar' : 'Sim, desistir'), valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  chamar('cancelar_reserva', { p_reserva: r.id }, confirmada ? 'Reserva cancelada. Avise a outra pessoa pelo WhatsApp, se puder.' : (souMotorista ? 'Oferta retirada.' : 'Pronto, você desistiu.'));
}

async function cancelarViagem(v, comPassageiros) {
  const certeza = await mostrarAviso('Cancelar a viagem?',
    comPassageiros
      ? 'Todas as reservas desta viagem serão canceladas e os passageiros vão receber uma notificação.\nConta como um cancelamento no seu nível.'
      : 'A viagem sai do mural.',
    [{ texto: 'Sim, cancelar a viagem', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  chamar('cancelar_viagem', { p_viagem: v.id }, 'Viagem cancelada.');
}

async function naoApareceu(r, outra) {
  const certeza = await mostrarAviso('Não apareceu?',
    'Confirme só se ' + primeiroNome(outra) + ' realmente não apareceu.\nIsso conta como cancelamento para essa pessoa e esta reserva não terá avaliação.',
    [{ texto: 'Sim, não apareceu', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  chamar('marcar_nao_apareceu', { p_reserva: r.id }, 'Anotado.');
}

async function cancelarPedido(p) {
  const certeza = await mostrarAviso('Cancelar o pedido?', 'Ele sai do mural dos motoristas.',
    [{ texto: 'Sim, cancelar', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
  if (!certeza) return;
  try {
    const { error } = await banco.from('pedido_mural').update({ situacao: 'cancelado' }).eq('id', p.id);
    if (error) throw error;
    await mostrarAviso('Pronto', 'Pedido cancelado.');
  } catch (erro) {
    await mostrarErro(erro);
  }
  carregar();
}

// ---------- WhatsApp ----------

async function conversar(r, outra, souMotorista) {
  try {
    const { data, error } = await banco.rpc('telefone_de', { outra: outra.id });
    if (error) throw error;
    if (!data) { mostrarAviso('Sem telefone', 'Essa pessoa ainda não cadastrou o WhatsApp.'); return; }
    const v = r.viagem;
    const meuNome = eu.perfil.nome.split(' ')[0];
    const trecho = trechoDaReserva(r);
    const rota = nomeDoLugar(trecho.origem) + ' → ' + nomeDoLugar(trecho.destino);
    const mensagem = 'Oi, ' + primeiroNome(outra) + '! Aqui é ' + meuNome + ', do Lite Caronas. ' +
      (souMotorista ? 'Aceitei sua reserva: ' : 'Minha reserva está confirmada: ') + rota + ', ' + quandoPorExtenso(v.data_hora) +
      (trecho.embarcaNoCaminho
        ? ' (saída de ' + nomeDoLugar(v.origem) + '). Vamos combinar o ponto e a hora em ' + nomeDoLugar(trecho.origem) + '?'
        : '. Ponto de encontro: ' + (v.ponto_encontro || 'a combinar') + '.');
    abrirWhatsApp(data, mensagem);
  } catch (erro) {
    mostrarErro(erro);
  }
}
