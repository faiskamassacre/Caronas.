// Etapa 1: tela inicial.
// As outras telas ainda não existem, então os botões mostram um aviso "Em breve".

const aviso = document.getElementById('aviso');
const avisoTexto = document.getElementById('aviso-texto');
const avisoOk = document.getElementById('aviso-ok');
let botaoQueAbriu = null;

function mostrarAviso(nomeDaTela, botao) {
  botaoQueAbriu = botao;
  avisoTexto.textContent = 'A parte "' + nomeDaTela + '" ainda está sendo feita. Volte em breve!';
  aviso.hidden = false;
  avisoOk.focus();
}

function fecharAviso() {
  aviso.hidden = true;
  if (botaoQueAbriu) botaoQueAbriu.focus();
}

document.querySelectorAll('[data-destino]').forEach(function (botao) {
  botao.addEventListener('click', function () {
    mostrarAviso(botao.dataset.destino, botao);
  });
});

avisoOk.addEventListener('click', fecharAviso);
aviso.addEventListener('click', function (e) { if (e.target === aviso) fecharAviso(); });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !aviso.hidden) fecharAviso(); });

// Faixa "Sem internet"
const faixa = document.getElementById('faixa-sem-internet');
function atualizarFaixa() { faixa.hidden = navigator.onLine; }
window.addEventListener('online', atualizarFaixa);
window.addEventListener('offline', atualizarFaixa);
atualizarFaixa();

// Service worker: deixa o app instalável e abrir sem internet
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').catch(function (erro) {
      console.log('Service worker não registrado:', erro);
    });
  });
}
