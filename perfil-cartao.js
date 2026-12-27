// O cartão do alto do Perfil, e o retrato dele guardado nesta aba.
// Carrega no meio de perfil.html, antes dos outros arquivos: quem volta ao Perfil vê a tela como
// deixou já no primeiro quadro, enquanto perfil.js confere tudo no banco.
//
// O retrato fica em sessionStorage: some com a aba, com a saída e com a troca de conta. Tem só o que
// qualquer pessoa do app vê no perfil. O telefone nunca entra.
const RETRATO_DO_PERFIL = 'lite_retrato_do_perfil';   // o mesmo nome está em comum.js
const VALIDADE_DO_RETRATO = 30 * 60 * 1000;
const TELEFONE_CONFERINDO = 'WhatsApp: conferindo…';

const cartao = {};   // o que está na tela agora
function noPerfil(id) { return document.getElementById(id); }
// Meu perfil e o de outra pessoa têm capas e partes diferentes (perfil.js confere pelo login)
function escolherVista(ehMeu) { document.body.classList.toggle('de-outra', !ehMeu); }
escolherVista(!new URLSearchParams(location.search).get('id'));

// Muda na tela só o que veio em "d" e está diferente
function pintarCartao(d) {
  function texto(id, valor) {
    const el = noPerfil(id);
    if (el.textContent !== valor) el.textContent = valor;
    el.hidden = !valor;
  }
  if (d.nome !== undefined) {
    texto('ver-nome', d.nome || '\u00a0');
    noPerfil('ver-inicial').dataset.letra = (d.nome || '?').trim().charAt(0).toUpperCase();
    if (cartao.fotinha === '') noPerfil('ver-inicial').textContent = noPerfil('ver-inicial').dataset.letra;
  }
  if (d.fotinha !== undefined) pintarFoto(d.fotinha);
  if (d.nota !== undefined) pintarNota(d.nota);
  if (d.cidade !== undefined) pintarCidade(d.cidade);
  if (d.bio !== undefined) texto('ver-bio', d.bio);
  if (d.veiculo !== undefined) texto('ver-veiculo', d.veiculo);
  if (d.telefone !== undefined) texto('ver-telefone', d.telefone);
  if (d.apoio !== undefined || d.som !== undefined) {
    const preferencias = (d.apoio || cartao.apoio || []).concat(d.som || cartao.som || []);
    const lista = noPerfil('ver-preferencias');
    lista.innerHTML = '';
    preferencias.forEach(function (p) {
      const li = document.createElement('li');
      li.textContent = p;
      lista.appendChild(li);
    });
    lista.hidden = !preferencias.length;
  }
  if (d.viagens !== undefined) {
    noPerfil('ver-viagens').textContent = d.viagens;
    noPerfil('ver-numeros').hidden = false;
  }
  if (d.push !== undefined) noPerfil('push-situacao').textContent = d.push;
  if (d.moderador !== undefined) noPerfil('item-moderador').hidden = !d.moderador;
  Object.assign(cartao, d);
  noPerfil('cartao').hidden = false;
}

// nota é o texto do app: "★ 4,9 (38 avaliações)", "Novo no app" (sem avaliação confirmada) ou um recado
function pintarNota(nota) {
  const partes = /^★ ([\d,]+) \((\d+)/.exec(nota);
  const nova = nota === 'Novo no app';
  noPerfil('ver-media').textContent = partes ? partes[1] : nova ? 'Novo' : '–';
  noPerfil('ver-avaliacoes').textContent = partes ? partes[2] : nova ? '0' : '–';
  noPerfil('ver-estrela').hidden = !partes;
  const recado = noPerfil('ver-nota');
  recado.textContent = partes || nova || nota === 'Carregando…' ? '' : nota;
  recado.hidden = !recado.textContent;
}
function pintarCidade(cidade) {
  const el = noPerfil('ver-cidade');
  el.innerHTML = '<svg class="icone" aria-hidden="true" focusable="false"><use href="icons/icones.svg#map-pin"></use></svg><span></span>';
  el.lastChild.textContent = cidade;
  el.hidden = !cidade;
}

// endereco vazio: a primeira letra do nome. Enquanto não se sabe, o círculo fica neutro.
function pintarFoto(endereco) {
  const foto = noPerfil('ver-foto');
  const inicial = noPerfil('ver-inicial');
  if (endereco) foto.src = endereco;
  foto.alt = endereco ? 'Foto de ' + noPerfil('ver-nome').textContent : '';
  foto.hidden = !endereco;
  inicial.textContent = endereco ? '' : inicial.dataset.letra || '';
  inicial.classList.remove('esperando');
  inicial.hidden = !!endereco;
}

// ---------- Voltar ao mesmo ponto ----------
// A opção usada e a altura dela na tela ficam na entrada do histórico
function opcaoDoPerfil(href) {
  return href && document.querySelector('.menu-perfil a[href="' + CSS.escape(href) + '"]');
}
function anotarLugarNoPerfil(link, peloTeclado) {
  history.replaceState(Object.assign({}, history.state, {
    opcao: { href: link.getAttribute('href'), topo: Math.round(link.getBoundingClientRect().top), peloTeclado: peloTeclado } }), '');
}
function voltarAoLugarNoPerfil() {
  const chegada = performance.getEntriesByType('navigation')[0];
  const antes = history.state && history.state.opcao;
  const link = chegada && chegada.type === 'back_forward' && antes && opcaoDoPerfil(antes.href);
  if (link && link.closest('details')) link.closest('details').open = true;   // a opção estava em "Mais opções"
  if (!link || !link.getClientRects().length) return;
  // A posição que o navegador guardou não serve se a letra ou o cartão mudou de tamanho
  history.scrollRestoration = 'manual';
  window.addEventListener('load', function () { setTimeout(function () { history.scrollRestoration = 'auto'; }); }, { once: true });
  window.scrollBy({ top: link.getBoundingClientRect().top - antes.topo, behavior: 'instant' });
  focarOpcaoUsada();
}
function focarOpcaoUsada() {
  const antes = history.state && history.state.opcao;
  const link = antes && opcaoDoPerfil(antes.href);
  if (!link || document.activeElement === link) return;
  link.focus({ preventScroll: true });
  if (antes.peloTeclado) return;
  // Saiu com um toque: o foco fica na opção, mas o contorno só aparece se a pessoa usar o teclado
  link.classList.add('voltou-do-toque');
  function mostrarContorno() { link.classList.remove('voltou-do-toque'); }
  link.addEventListener('blur', mostrarContorno, { once: true });
  document.addEventListener('keydown', mostrarContorno, { once: true });
}

// ---------- O retrato ----------
// Só vale para o mesmo login que o guardou, e com o login em dia: vencido, primeiro ele se confirma
const retrato = (function () {
  try {
    if (new URLSearchParams(location.search).get('id')) return null;
    const r = JSON.parse(sessionStorage.getItem(RETRATO_DO_PERFIL) || 'null');
    if (!r) return null;
    const login = JSON.parse(localStorage.getItem(r.ondeEstaOLogin) || 'null');
    const dados = login && JSON.parse(atob(login.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const mesmo = dados && login.user.id + ' ' + (dados.session_id || '') === r.entrada;
    if (mesmo && Date.now() - r.em < VALIDADE_DO_RETRATO && login.expires_at * 1000 - Date.now() > 90000) return r;
    if (!mesmo) sessionStorage.removeItem(RETRATO_DO_PERFIL);
  } catch (erro) { console.log(erro); }
  return null;
})();
if (retrato) {
  pintarCartao(Object.assign({ telefone: TELEFONE_CONFERINDO }, retrato.cartao));
  noPerfil('meus-botoes').hidden = false;
  voltarAoLugarNoPerfil();
} else noPerfil('carregando').hidden = false;
