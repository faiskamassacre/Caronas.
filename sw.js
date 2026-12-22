// Service worker básico.
// Guarda os arquivos do app no aparelho para ele abrir mesmo sem internet.
// Sempre que mudar algum arquivo do app, aumente o número da versão abaixo.
const VERSAO = 'caronas-v74';

const ARQUIVOS = [
  './',
  './index.html',
  './abertura.js',
  './imagens/logo-lite-caronas.svg',
  './imagens/logo-lite-linha.svg',
  './estilo.css',
  './config.js',
  './comum.js',
  './inicio.js',
  './mapa.js',
  './lib/leaflet/leaflet.js',
  './lib/leaflet/leaflet.css',
  './lib/supabase.js',
  './entrar.html',
  './cadastro.html',
  './cadastro.js',
  './perfil.html',
  './perfil.js',
  './viagem-nova.html',
  './viagem-nova.js',
  './pedido-novo.html',
  './pedido-novo.js',
  './coisa-nova.html',
  './coisa-nova.js',
  './mural.html',
  './mural.js',
  './mural-black.css',
  './viagem.html',
  './viagem.js',
  './oferecer.html',
  './oferecer.js',
  './minhas-viagens.html',
  './minhas-viagens.js',
  './minhas-coisas.js',
  './moderador.html',
  './moderador.js',
  './avisos.html',
  './avisos.js',
  './conversa.html',
  './conversas.html',
  './conversas.js',
  './termos.html',
  './privacidade.html',
  './estilo-avisos.css',
  './editar-perfil.html',
  './historico-viagens.html',
  './enderecos.html',
  './favoritos.html',
  './avisos-config.html',
  './acessibilidade.html',
  './multimidia.html',
  './idioma.html',
  './suporte.html',
  './documentos.html',
  './sobre.html',
  './icons/sem-foto.svg',
  './icons/icones.svg',
  './imagens/mapa-regiao.jpg',
  './imagens/carro-por-do-sol.jpg',
  './fontes/figtree-latin-400-normal.woff2',
  './fontes/figtree-latin-700-normal.woff2',
  './fontes/figtree-latin-800-normal.woff2',
  './icons/google.svg',
  './manifest.webmanifest',
  './icons/icone-192.png',
  './icons/icone-512.png',
  './icons/icone-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/aviso-badge.png'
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
      return Promise.all(nomes.filter(function (n) { return n !== VERSAO && n !== DADOS; })
        .map(function (n) { return caches.delete(n); }));
    })
  );
  self.clients.claim();
});

// Dados do banco já carregados (murais, viagens, perfis, fotos), para mostrar sem sinal.
// Ficam numa caixa separada, que o app apaga quando a pessoa sai da conta.
const DADOS = 'caronas-dados';
const MAXIMO_DE_DADOS = 200;

function ehDadoDoBanco(url) {
  return /\.supabase\.co$/.test(url.hostname) &&
    (url.pathname.indexOf('/rest/v1/') === 0 || url.pathname.indexOf('/storage/v1/object/public/') === 0);
}

// As telas pedem "a partir de agora" (gte/gt + data e hora no endereço), que muda a cada vez.
// Para achar a resposta guardada, esse "a partir de" vira "X": vale a última resposta daquela tela.
// (Os outros filtros, como o dia escolhido no mural, continuam valendo.)
function chaveDoDado(url) {
  return new Request(url.href.replace(/(=gte?\.)\d{4}-\d{2}-\d{2}[^&]*/g, '$1X'));
}

// Guarda no máximo 200 respostas (apaga as mais antigas)
function aparar(cache) {
  return cache.keys().then(function (chaves) {
    const sobra = chaves.length - MAXIMO_DE_DADOS;
    return Promise.all(chaves.slice(0, Math.max(0, sobra)).map(function (k) { return cache.delete(k); }));
  });
}

// Tenta a internet primeiro; se não tiver sinal, usa o que está guardado.
//   - arquivos do app: sempre pedindo a versão mais nova
//   - dados do banco: a última resposta que chegou
//   - o resto (login do Google, avisos ao vivo): passa direto
self.addEventListener('fetch', function (evento) {
  if (evento.request.method !== 'GET') return;
  const url = new URL(evento.request.url);
  if (evento.request.cache === 'no-store') return;  // a tela quer só a resposta de agora, não a guardada

  if (ehDadoDoBanco(url)) {
    evento.respondWith(
      fetch(evento.request)
        .then(function (resposta) {
          if (resposta.ok) {
            const copia = resposta.clone();
            caches.open(DADOS).then(function (cache) {
              return cache.delete(chaveDoDado(url))
                .then(function () { return cache.put(chaveDoDado(url), copia); })
                .then(function () { return aparar(cache); });
            });
          }
          return resposta;
        })
        .catch(function (erro) {
          return caches.open(DADOS)
            .then(function (cache) { return cache.match(chaveDoDado(url), { ignoreVary: true }); })
            .then(function (guardado) { if (guardado) return guardado; throw erro; });
        })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  evento.respondWith(
    fetch(evento.request, { cache: 'no-cache' })
      .then(function (resposta) {
        if (resposta.ok) {
          const copia = resposta.clone();
          caches.open(VERSAO).then(function (cache) { cache.put(evento.request, copia); });
        }
        return resposta;
      })
      .catch(function () {
        return caches.match(evento.request, { ignoreSearch: true }).then(function (guardado) {
          return guardado || caches.match('./index.html');
        });
      })
  );
});

// ---------- Avisos com o app fechado (notificação no celular) ----------
// A função enviar-push (Supabase) manda { titulo, texto, link }.
self.addEventListener('push', function (evento) {
  let dados = {};
  try { dados = evento.data ? evento.data.json() : {}; }
  catch (e) { dados = { texto: evento.data ? evento.data.text() : '' }; }
  const titulo = dados.titulo || 'Lite Caronas';
  const opcoes = {
    body: dados.texto || 'Você tem uma notificação nova.',
    icon: './icons/icone-192.png',
    badge: './icons/aviso-badge.png',
    lang: 'pt-BR',
    tag: 'aviso-' + (dados.id || Date.now()),
    data: { link: dados.link || 'avisos.html' }
  };
  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (janelas) {
      // Com o app aberto na frente, o aviso já aparece dentro dele
      const aberto = janelas.some(function (j) { return j.visibilityState === 'visible' && j.focused; });
      if (aberto) return;
      return self.registration.showNotification(titulo, opcoes);
    })
  );
});

// Tocar na notificação abre o app na tela certa
self.addEventListener('notificationclick', function (evento) {
  evento.notification.close();
  const destino = new URL(evento.notification.data && evento.notification.data.link || 'avisos.html', self.registration.scope).href;
  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (janelas) {
      for (const j of janelas) {
        if (j.url.indexOf(self.registration.scope) === 0 && 'navigate' in j) {
          return j.navigate(destino).then(function (k) { return (k || j).focus(); });
        }
      }
      return self.clients.openWindow(destino);
    })
  );
});
