// Service worker básico.
// Guarda os arquivos do app no aparelho para ele abrir mesmo sem internet.
// Sempre que mudar algum arquivo do app, aumente o número da versão abaixo.
const VERSAO = 'caronas-v4';

const ARQUIVOS = [
  './',
  './index.html',
  './estilo.css',
  './app.js',
  './config.js',
  './manifest.webmanifest',
  './icons/icone-192.png',
  './icons/icone-512.png',
  './icons/icone-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (evento) {
  evento.waitUntil(
    caches.open(VERSAO).then(function (cache) { return cache.addAll(ARQUIVOS.map(function (a) { return new Request(a, { cache: 'reload' }); })); })
  );
  self.skipWaiting();
});

// Apaga as versões antigas guardadas
self.addEventListener('activate', function (evento) {
  evento.waitUntil(
    caches.keys().then(function (nomes) {
      return Promise.all(nomes.filter(function (n) { return n !== VERSAO; })
        .map(function (n) { return caches.delete(n); }));
    })
  );
  self.clients.claim();
});

// Tenta a internet primeiro, sempre pedindo a versão mais nova dos arquivos do app;
// se não tiver sinal, usa o que está guardado
self.addEventListener('fetch', function (evento) {
  if (evento.request.method !== 'GET') return;
  const doProprioApp = new URL(evento.request.url).origin === self.location.origin;
  evento.respondWith(
    fetch(evento.request, doProprioApp ? { cache: 'no-cache' } : undefined)
      .then(function (resposta) {
        if (resposta.ok && new URL(evento.request.url).origin === self.location.origin) {
          const copia = resposta.clone();
          caches.open(VERSAO).then(function (cache) { cache.put(evento.request, copia); });
        }
        return resposta;
      })
      .catch(function () {
        return caches.match(evento.request).then(function (guardado) {
          return guardado || caches.match('./index.html');
        });
      })
  );
});
