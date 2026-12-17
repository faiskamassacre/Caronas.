// Conversas: lista das conversas da pessoa (como no WhatsApp).
// Mostra cada reserva aceita (e as que já têm mensagens), com a última
// mensagem e a marca "Nova" quando há mensagem sem ler.

const $ = function (id) { return document.getElementById(id); };
let eu = null;
let lugares = [];

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    lugares = await carregarLugares();
    await carregar();
    // Confere de 20 em 20 segundos com a tela aberta
    setInterval(function () {
      if (!document.hidden && navigator.onLine) carregar().catch(function (e) { console.log(e); });
    }, 20000);
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar.';
    mostrarErro(erro);
  }
})();

function nomeDoLugar(id) {
  const l = lugares.find(function (x) { return x.id === id; });
  return l ? l.nome : '?';
}

async function carregar() {
  const ha60dias = new Date(Date.now() - 60 * 86400000);
  const [rr, rm, ra] = await Promise.all([
    banco.from('reserva')
      .select('id, situacao, passageiro, passageiro_perfil:perfil!reserva_passageiro_fkey(id, nome, foto), ' +
              'viagem(id, motorista, origem, destino, data_hora, perfil(id, nome, foto))')
      .order('criada_em', { ascending: false })
      .limit(150),
    banco.from('mensagem').select('id, reserva, autor, texto, criada_em')
      .order('id', { ascending: false }).limit(500),
    banco.from('aviso').select('link').eq('tipo', 'mensagem').eq('lido', false)
  ]);
  if (rr.error) throw rr.error;
  if (rm.error) throw rm.error;
  if (ra.error) throw ra.error;

  const ultima = {};
  rm.data.forEach(function (m) { if (!ultima[m.reserva]) ultima[m.reserva] = m; });
  const naoLidas = new Set(ra.data.map(function (a) { return a.link; }));

  const conversas = rr.data.filter(function (r) {
    if (!r.viagem) return false;
    if (ultima[r.id]) return true;
    return r.situacao === 'aceita' && new Date(r.viagem.data_hora) > ha60dias;
  });
  // Primeiro as que têm mensagem (a mais recente no alto); depois as outras, pela data da viagem
  conversas.sort(function (a, b) {
    const ma = ultima[a.id], mb = ultima[b.id];
    if (ma && mb) return mb.id - ma.id;
    if (ma || mb) return ma ? -1 : 1;
    return new Date(a.viagem.data_hora) - new Date(b.viagem.data_hora);
  });

  const lista = $('lista-conversas');
  lista.innerHTML = '';
  conversas.forEach(function (r) {
    lista.appendChild(cartaoConversa(r, ultima[r.id], naoLidas.has('conversa.html?reserva=' + r.id)));
  });
  $('vazio').hidden = conversas.length > 0;
  $('carregando').hidden = true;
}

function cartaoConversa(r, m, nova) {
  const souMotorista = r.viagem.motorista === eu.usuario.id;
  const outra = (souMotorista ? r.passageiro_perfil : r.viagem.perfil) || { nome: 'Conta excluída', foto: null };
  const li = document.createElement('li');
  const a = document.createElement('a');
  a.className = 'cartao cartao-conversa' + (nova ? ' nao-lido' : '');
  a.href = 'conversa.html?reserva=' + r.id;
  const foto = document.createElement('img');
  foto.className = 'foto-pequena';
  foto.src = enderecoDaFoto(outra.foto);
  foto.alt = '';
  const corpo = document.createElement('span');
  corpo.className = 'conversa-corpo';
  const nome = document.createElement('strong');
  nome.className = 'conversa-nome';
  nome.textContent = outra.nome;
  if (nova) {
    const marca = document.createElement('span');
    marca.className = 'conversa-nova';
    marca.textContent = 'Nova';
    nome.appendChild(marca);
  }
  const rota = document.createElement('small');
  rota.textContent = (souMotorista ? 'Passageiro · ' : 'Motorista · ') + nomeDoLugar(r.viagem.origem) + ' → ' + nomeDoLugar(r.viagem.destino) + ' · ' + diaEHora(r.viagem.data_hora);
  const previa = document.createElement('span');
  previa.className = 'conversa-previa';
  previa.textContent = m ? (m.autor === eu.usuario.id ? 'Você: ' : '') + m.texto : 'Toque para mandar a primeira mensagem';
  corpo.appendChild(nome);
  corpo.appendChild(rota);
  corpo.appendChild(previa);
  a.appendChild(foto);
  a.appendChild(corpo);
  li.appendChild(a);
  return li;
}
