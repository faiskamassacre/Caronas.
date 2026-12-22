// Service worker básico.
// Guarda os arquivos do app no aparelho para ele abrir mesmo sem internet.
// Sempre que mudar algum arquivo do app, aumente o número da versão abaixo.
const VERSAO = 'caronas-v77';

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

// Guarda a versão nova inteira ou nada. Se a internet cair no meio, a versão que já está no
// aparelho continua valendo e o download recomeça na próxima abertura ("no-cache": o que já
// tinha chegado só é conferido, sem baixar de novo).
self.addEventListener('install', function (evento) {
  evento.waitUntil(baixarVersao());
});

async function baixarVersao() {
  const respostas = await Promise.all(ARQUIVOS.concat('./sw.js').map(async function (a) {
    const resposta = await fetch(a, { cache: 'no-cache' });
    if (!resposta.ok) throw new Error(a + ': ' + resposta.status);
    // Lê o arquivo inteiro já: deixar para depois prende as conexões, e os outros não chegam
    return semMemoriaDoNavegador(resposta, await resposta.blob());
  }));
  // Logo depois de publicar, o GitHub pode entregar uns arquivos novos e outros ainda velhos.
  // Os da mesma publicação têm quase a mesma data: se não tiverem, tenta de novo depois.
  const datas = respostas.map(function (r) { return Date.parse(r.headers.get('last-modified')); })
    .filter(function (d) { return d; });
  if (datas.length && Math.max.apply(null, datas) - Math.min.apply(null, datas) > 60000) {
    throw new Error('A publicação ainda não terminou.');
  }
  const cache = await caches.open(VERSAO);
  await Promise.all(ARQUIVOS.map(function (a, i) { return cache.put(a, respostas[i]); }));
  // Até a v76 as telas não mandam o "pode-trocar" abaixo: nessa passagem, entra logo
  const velha = (await caches.keys()).some(function (n) { return Number((/^caronas-v(\d+)$/.exec(n) || [])[1]) <= 76; });
  if (velha) self.skipWaiting();
}

// O GitHub deixa o navegador reaproveitar cada arquivo por 10 minutos sem perguntar. Logo depois
// de uma atualização, isso juntava a página nova com código velho. Assim ele sempre pergunta
// aqui, que responde na hora com o arquivo da versão certa.
function semMemoriaDoNavegador(resposta, conteudo) {
  const cabecalhos = new Headers(resposta.headers);
  cabecalhos.set('cache-control', 'no-cache');
  return new Response(conteudo, { status: resposta.status, statusText: resposta.statusText, headers: cabecalhos });
}

// A versão nova espera a tela terminar de abrir (comum.js avisa) para não misturar
// arquivos de duas versões na mesma tela.
self.addEventListener('message', function (evento) {
  if (evento.data === 'pode-trocar') self.skipWaiting();
});

// Apaga as versões antigas guardadas
self.addEventListener('activate', function (evento) {
  evento.waitUntil(
    caches.keys().then(function (nomes) {
      return Promise.all(nomes.filter(function (n) { return n !== VERSAO && n !== DADOS && n !== AVISOS; })
        .map(function (n) { return caches.delete(n); }));
    })
  );
  self.clients.claim();
});

// Dados do banco já carregados (murais, viagens, perfis), para mostrar sem sinal.
// Ficam numa caixa separada, que o app apaga quando a pessoa sai da conta.
// Cada resposta guardada leva o número da conta que pediu: nunca serve para outra.
// Fotos não ficam guardadas aqui.
const DADOS = 'caronas-dados-2';
const MAXIMO_DE_DADOS = 200;

function ehDadoDoBanco(url) {
  return /\.supabase\.co$/.test(url.hostname) && url.pathname.indexOf('/rest/v1/') === 0;
}

// Número da conta que vai escrito no login do pedido ('' quando o pedido vai sem login)
function contaDoPedido(pedido) {
  try {
    const meio = (pedido.headers.get('authorization') || '').split('.')[1];
    return JSON.parse(atob(meio.replace(/-/g, '+').replace(/_/g, '/'))).sub || '';
  } catch (erro) { return ''; }
}

// As telas pedem "a partir de agora" (gte/gt + data e hora no endereço), que muda a cada vez.
// Para achar a resposta guardada, esse "a partir de" vira "X": vale a última resposta daquela tela.
// (Os outros filtros, como o dia escolhido no mural, continuam valendo.)
function chaveDoDado(url, conta) {
  const endereco = url.href.replace(/(=gte?\.)\d{4}-\d{2}-\d{2}[^&]*/g, '$1X');
  return new Request(endereco + (url.search ? '&' : '?') + 'conta-do-aparelho=' + conta);
}

// Resposta guardada para usar sem sinal. Se o login venceu, o pedido sai sem o número da
// conta: vale o recado que o app deixou na caixa (comum.js). Por último, o que é público.
async function dadoGuardado(url, conta) {
  const cache = await caches.open(DADOS);
  if (!conta) {
    const recado = await cache.match('conta-do-aparelho');
    if (recado) conta = await recado.text();
  }
  return (conta && await cache.match(chaveDoDado(url, conta), { ignoreVary: true })) ||
    cache.match(chaveDoDado(url, ''), { ignoreVary: true });
}

// Guarda no máximo 200 respostas (apaga as mais antigas)
function aparar(cache) {
  return cache.keys().then(function (chaves) {
    const sobra = chaves.length - MAXIMO_DE_DADOS;
    return Promise.all(chaves.slice(0, Math.max(0, sobra)).map(function (k) { return cache.delete(k); }));
  });
}

//   - arquivos do app: os guardados desta versão, sem esperar a internet. Quando sai uma
//     versão nova, o navegador percebe pelo sw.js, baixa tudo e ela vale na tela seguinte
//   - dados do banco: a internet primeiro; sem sinal, a última resposta que chegou
//   - o resto (login do Google, avisos ao vivo): passa direto
self.addEventListener('fetch', function (evento) {
  if (evento.request.method !== 'GET') return;
  const url = new URL(evento.request.url);
  if (evento.request.cache === 'no-store') return;  // a tela quer só a resposta de agora, não a guardada

  if (ehDadoDoBanco(url)) {
    const conta = contaDoPedido(evento.request);
    evento.respondWith(
      fetch(evento.request)
        .then(function (resposta) {
          if (resposta.ok) {
            const copia = resposta.clone();
            caches.open(DADOS).then(function (cache) {
              const chave = chaveDoDado(url, conta);
              return cache.delete(chave)
                .then(function () { return cache.put(chave, copia); })
                .then(function () { return aparar(cache); });
            });
          }
          return resposta;
        })
        .catch(function (erro) {
          return dadoGuardado(url, conta).then(function (guardado) { if (guardado) return guardado; throw erro; });
        })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  evento.respondWith(arquivoDoApp(evento.request));
});

async function arquivoDoApp(pedido) {
  const cache = await caches.open(VERSAO);
  const guardado = await cache.match(pedido, { ignoreSearch: true, ignoreVary: true });
  if (guardado) return guardado;
  try {
    return await fetch(pedido, { cache: 'no-cache' });
  } catch (erro) {
    const inicio = pedido.mode === 'navigate' && await cache.match('./index.html');
    if (inicio) return inicio;
    throw erro;
  }
}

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
  evento.waitUntil(avisoPodeAparecer().then(function (pode) {
    if (!pode) return;
    return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (janelas) {
      // Com o app aberto na frente, o aviso já aparece dentro dele
      const aberto = janelas.some(function (j) { return j.visibilityState === 'visible' && j.focused; });
      if (aberto) return;
      return self.registration.showNotification(titulo, opcoes);
    });
  }));
});

// Só mostra o aviso se as notificações foram ligadas pela conta que está no aparelho agora.
// Cobre o que chega atrasado depois de sair ou trocar de conta.
const AVISOS = 'caronas-avisos';
async function avisoPodeAparecer() {
  const dono = await caches.match('dono-dos-avisos', { cacheName: AVISOS });
  const agora = await caches.match('conta-do-aparelho', { cacheName: DADOS });
  if (!agora) return false;  // ninguém entrou
  if (!dono) return true;    // ligadas antes da v77; o app anota o dono na próxima abertura
  if (await dono.text() === await agora.text()) return true;
  // Sobraram de outra conta: desliga de vez
  const inscricao = await self.registration.pushManager.getSubscription();
  if (inscricao) await inscricao.unsubscribe();
  return false;
}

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
