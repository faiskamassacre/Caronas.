// Conversa dentro do app: conversa.html?reserva=ID
// Só o motorista e o passageiro daquela reserva aceita conversam.
// As mensagens novas chegam na hora (Supabase Realtime) e, por garantia,
// a tela também confere de 20 em 20 segundos.

const $ = function (id) { return document.getElementById(id); };
const RESERVA = Number(new URLSearchParams(location.search).get('reserva'));

let eu = null;
let outra = null;
let lugares = [];
const mostradas = new Set();
let ultimoId = 0;

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    if (!RESERVA) { $('carregando').textContent = 'Conversa não encontrada.'; return; }
    lugares = await carregarLugares();
    const { data: r, error } = await banco.from('reserva')
      .select('id, passageiro, situacao, viagem(id, motorista, origem, destino, data_hora)')
      .eq('id', RESERVA).maybeSingle();
    if (error) throw error;
    if (!r || !r.viagem) { $('carregando').textContent = 'Conversa não encontrada.'; return; }
    const idDaOutra = r.passageiro === eu.usuario.id ? r.viagem.motorista : r.passageiro;
    const { data: p } = await banco.from('perfil').select('id, nome, foto').eq('id', idDaOutra).maybeSingle();
    outra = p || { id: idDaOutra, nome: 'Conta excluída', foto: null };

    $('titulo').textContent = 'Conversa com ' + outra.nome.split(' ')[0];
    $('subtitulo').textContent = nomeDoLugar(r.viagem.origem) + ' → ' + nomeDoLugar(r.viagem.destino) + ' · ' + diaEHora(r.viagem.data_hora);
    $('nome').textContent = outra.nome;
    $('foto').src = enderecoDaFoto(outra.foto);
    $('pessoa').href = 'perfil.html?id=' + outra.id;

    await carregarMensagens();
    await conferirSePodeEnviar();
    $('carregando').hidden = true;
    $('conteudo').hidden = false;
    rolarParaOFim();
    ouvirMensagens();
    marcarAvisosComoLidos();
  } catch (erro) {
    $('carregando').textContent = 'Não consegui abrir a conversa.';
    mostrarErro(erro);
  }
})();

function nomeDoLugar(id) {
  const l = lugares.find(function (x) { return x.id === id; });
  return l ? l.nome : '?';
}

async function carregarMensagens() {
  let consulta = banco.from('mensagem').select('id, autor, texto, criada_em')
    .eq('reserva', RESERVA).order('id').limit(500);
  if (ultimoId) consulta = consulta.gt('id', ultimoId);
  const { data, error } = await consulta;
  if (error) throw error;
  data.forEach(mostrarMensagem);
  $('sem-mensagens').hidden = mostradas.size > 0;
}

async function conferirSePodeEnviar() {
  const { data, error } = await banco.rpc('motivo_sem_conversa', { p_reserva: RESERVA });
  if (error) { console.log(error); return; }
  $('formulario').hidden = !!data;
  $('fechada').hidden = !data;
  $('fechada').textContent = data || '';
}

function horaDaMensagem(data) {
  const d = new Date(data);
  const hoje = new Date();
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === hoje.toDateString()) return hora;
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }) + ', ' + hora;
}

function mostrarMensagem(m) {
  if (mostradas.has(m.id)) return;
  mostradas.add(m.id);
  if (m.id > ultimoId) ultimoId = m.id;
  const minha = m.autor === eu.usuario.id;
  const li = document.createElement('li');
  li.className = 'mensagem ' + (minha ? 'mensagem-minha' : 'mensagem-outra');
  const quem = document.createElement('span');
  quem.className = 'so-leitor';
  quem.textContent = (minha ? 'Você' : outra.nome.split(' ')[0]) + ' disse: ';
  const texto = document.createElement('p');
  texto.className = 'mensagem-texto';
  texto.textContent = m.texto;
  const rodape = document.createElement('small');
  rodape.className = 'mensagem-hora';
  rodape.textContent = horaDaMensagem(m.criada_em);
  li.appendChild(quem);
  li.appendChild(texto);
  li.appendChild(rodape);
  if (!minha) {
    const denunciar = document.createElement('button');
    denunciar.type = 'button';
    denunciar.className = 'link-botao mensagem-denunciar';
    denunciar.textContent = 'Denunciar';
    denunciar.setAttribute('aria-label', 'Denunciar a mensagem "' + m.texto.slice(0, 40) + '"');
    denunciar.addEventListener('click', function () { denunciarMensagem(m); });
    rodape.appendChild(document.createTextNode(' · '));
    rodape.appendChild(denunciar);
  }
  $('mensagens').appendChild(li);
  $('sem-mensagens').hidden = true;
}

function rolarParaOFim() {
  window.scrollTo(0, document.documentElement.scrollHeight);
}

async function marcarAvisosComoLidos() {
  await banco.from('aviso').update({ lido: true })
    .eq('link', 'conversa.html?reserva=' + RESERVA).eq('lido', false);
}

function ouvirMensagens() {
  try {
    if (banco.channel) {
      banco.channel('conversa-' + RESERVA)
        .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'mensagem', filter: 'reserva=eq.' + RESERVA },
          function (mudanca) { chegou(mudanca.new); })
        .subscribe();
    }
  } catch (erro) { console.log(erro); }
  // Garantia: confere de 20 em 20 segundos com a tela aberta
  setInterval(async function () {
    if (document.hidden || !navigator.onLine) return;
    const antes = mostradas.size;
    try { await carregarMensagens(); } catch (erro) { console.log(erro); }
    if (mostradas.size > antes) { rolarParaOFim(); marcarAvisosComoLidos(); }
  }, 20000);
}

function chegou(m) {
  if (!m || !m.id || mostradas.has(m.id)) return;
  mostrarMensagem(m);
  rolarParaOFim();
  if (m.autor !== eu.usuario.id) marcarAvisosComoLidos();
}

$('formulario').addEventListener('submit', async function (e) {
  e.preventDefault();
  const erro = $('formulario').querySelector('.erro-texto');
  erro.textContent = '';
  const texto = $('texto').value.trim();
  if (!texto) { erro.textContent = 'Escreva a mensagem.'; $('texto').focus(); return; }
  if (!navigator.onLine) { erro.textContent = 'Sem internet. A mensagem não foi enviada.'; return; }
  $('enviar').disabled = true;
  const { data, error } = await banco.rpc('enviar_mensagem', { p_reserva: RESERVA, p_texto: texto });
  $('enviar').disabled = false;
  if (error) {
    erro.textContent = error.code === 'P0001' ? error.message : 'Não deu certo. Tente de novo.';
    if (error.code === 'P0001') conferirSePodeEnviar();
    return;
  }
  $('texto').value = '';
  chegou({ id: data, autor: eu.usuario.id, texto: texto, criada_em: new Date().toISOString() });
  $('texto').focus();
});

$('texto').addEventListener('input', function () { $('formulario').querySelector('.erro-texto').textContent = ''; });

// Enter envia; Shift+Enter pula linha
$('texto').addEventListener('keydown', function (e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('formulario').requestSubmit(); }
});

async function denunciarMensagem(m) {
  const motivo = await mostrarAviso('Denunciar esta mensagem?',
    '“' + m.texto.slice(0, 120) + '”\nSó o moderador vê a denúncia, e a pessoa não fica sabendo quem denunciou.',
    [
      { texto: 'Comportamento ruim', valor: 'comportamento', principal: true },
      { texto: 'Golpe ou cobrança errada', valor: 'golpe', principal: true },
      { texto: 'Outro motivo', valor: 'outro', principal: true },
      { texto: 'Voltar', valor: null }
    ]);
  if (!motivo) return;
  if (!navigator.onLine) { await mostrarAviso('Sem internet', 'Precisa de internet para fazer isso.'); return; }
  const { error } = await banco.rpc('denunciar_mensagem', { p_mensagem: m.id, p_motivo: motivo });
  if (error) { mostrarErro(error); return; }
  await mostrarAviso('Denúncia enviada', 'Obrigado. O moderador vai analisar.\nSe quiser parar de falar com essa pessoa, toque em "Bloquear" no perfil dela.');
}
