// Lite Teste: a primeira coisa que cada tela carrega.
// 1. Fecha todas as saídas para a internet, antes de o app existir na página. Se o simulador
//    falhar, o app para aqui: não há caminho até o banco de verdade.
// 2. Põe o login fictício e o relógio do teste.
// 3. Mostra a faixa "Lite Teste".
// Este arquivo só existe no pacote de teste. Nenhuma tela do app o conhece.
(function () {
  'use strict';
  var guardar = function (k, v) { try { localStorage.setItem(k, v); } catch (e) { console.log(e); } };
  var ler = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };

  // ---------- 1. Nada sai daqui ----------
  var bloqueados = [];
  function anotar(como, para) {
    bloqueados.push({ como: como, para: String(para).slice(0, 200) });
    console.info('[Lite Teste] bloqueado:', como, String(para).slice(0, 120));
  }
  function deFora(endereco) {
    try {
      var u = new URL(endereco, location.href);
      return u.protocol !== 'data:' && u.protocol !== 'blob:' && u.origin !== location.origin;
    } catch (e) { return true; }
  }
  var fetchDaqui = window.fetch.bind(window);
  window.fetch = function (pedido, opcoes) {
    var endereco = pedido && pedido.url ? pedido.url : pedido;
    if (deFora(endereco)) { anotar('fetch', endereco); return Promise.reject(new TypeError('Failed to fetch (Lite Teste)')); }
    return fetchDaqui(pedido, opcoes);
  };
  var abrirXHR = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (metodo, endereco) {
    if (deFora(endereco)) { anotar('XMLHttpRequest', endereco); throw new Error('Bloqueado no Lite Teste'); }
    return abrirXHR.apply(this, arguments);
  };
  ['WebSocket', 'EventSource', 'RTCPeerConnection'].forEach(function (nome) {
    if (!(nome in window)) return;
    // Onde a prévia fica, o próprio endereço já pode ter trancado alguma delas: aí não dá para trocar, nem precisa
    try { window[nome] = function (endereco) { anotar(nome, endereco || ''); throw new Error('Bloqueado no Lite Teste'); }; }
    catch (e) { console.info('[Lite Teste] já trancado:', nome); }
  });
  if (navigator.sendBeacon) navigator.sendBeacon = function (endereco) { anotar('sendBeacon', endereco); return false; };

  // Telefone, WhatsApp, mapas e outros sites: em vez de abrir, um recado diz o que abriria
  var NOMES = [[/^tel:/, 'a ligação'], [/wa\.me|whatsapp/, 'o WhatsApp'], [/^mailto:/, 'o e-mail'], [/^geo:|maps|openstreetmap/, 'o mapa']];
  function externo(endereco) {
    anotar('abrir', endereco);
    var achou = NOMES.find(function (n) { return n[0].test(endereco); });
    recado('No teste, ' + (achou ? achou[1] : 'esse endereço') + ' não abre. Nada foi enviado.');
    return null;
  }
  window.open = function (endereco) { return externo(String(endereco || '')); };
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || /^(javascript|blob|data):/.test(a.href) || !deFora(a.href)) return;
    e.preventDefault();
    externo(a.href);
  }, true);
  function definir(objeto, nome, valor) {
    try { Object.defineProperty(objeto, nome, { configurable: true, get: function () { return valor; } }); } catch (e) { console.log(e); }
  }
  // Sem notificação do celular, sem compartilhar com outros apps, sem posição real
  try { delete window.PushManager; } catch (e) { window.PushManager = undefined; }
  definir(navigator, 'share', undefined);
  definir(navigator, 'geolocation', { getCurrentPosition: function (deu) {
    setTimeout(function () { deu({ coords: { latitude: -13.7515, longitude: -39.4887, accuracy: 50 } }); }, 400);   // centro de Gandu
  } });
  // O sw.js do app não é registrado neste endereço (e nem vem no pacote)
  if (navigator.serviceWorker) definir(navigator, 'serviceWorker', {
    register: function () { return Promise.reject(new Error('sem service worker no Lite Teste')); },
    getRegistration: function () { return Promise.resolve(undefined); },
    addEventListener: function () {}, ready: new Promise(function () {})
  });

  // ---------- 2. Relógio e login do teste ----------
  // O teste começa sempre no sábado, 26/12/2026, às 06:42, como no PDF. Depois de 40 minutos usando,
  // o relógio volta às 06:42, para a viagem das 07:30 não sair enquanto alguém ainda está testando.
  var DataReal = Date;
  var COMECO = new DataReal(2026, 11, 26, 6, 42, 0).getTime();
  var LIMITE = 40 * 60000;
  var RELOGIO = 'lite_teste_relogio';
  var inicioReal = Number(ler(RELOGIO)) || 0;
  var voltou = false;
  if (!inicioReal || DataReal.now() - inicioReal > LIMITE || DataReal.now() < inicioReal) {
    voltou = !!inicioReal;
    inicioReal = DataReal.now();
    guardar(RELOGIO, String(inicioReal));
  }
  function agora() { return COMECO + (DataReal.now() - inicioReal); }
  function DataDoTeste() {
    if (!new.target) return new DataReal(agora()).toString();
    var a = arguments;
    return a.length ? Reflect.construct(DataReal, a, new.target) : Reflect.construct(DataReal, [agora()], new.target);
  }
  DataDoTeste.prototype = DataReal.prototype;
  Object.setPrototypeOf(DataDoTeste, DataReal);
  DataDoTeste.now = agora;
  DataDoTeste.UTC = DataReal.UTC;
  DataDoTeste.parse = DataReal.parse;
  DataReal.prototype.constructor = DataDoTeste;
  window.Date = DataDoTeste;

  var EU = '00000000-0000-4000-8000-000000000001';
  var LOGIN = 'sb-simulador-auth-token';
  function base64(o) { return btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'); }
  function entrar() {
    var fim = Math.floor(COMECO / 1000) + 10 * 365 * 86400;
    guardar(LOGIN, JSON.stringify({
      access_token: base64({ alg: 'none' }) + '.' + base64({ sub: EU, session_id: 'teste-' + Math.random().toString(36).slice(2), exp: fim }) + '.teste',
      refresh_token: 'teste', token_type: 'bearer', expires_in: fim, expires_at: fim,
      user: { id: EU, email: 'mateus@teste.invalid', user_metadata: { full_name: 'Mateus Oliveira' } } }));
    guardar('lite_teste_sem_login', '');
  }
  function sairDoTeste() { localStorage.removeItem(LOGIN); guardar('lite_teste_sem_login', '1'); }
  if (!ler(LOGIN) && ler('lite_teste_sem_login') !== '1') entrar();

  // "Sem internet" do painel do teste
  var ligadoDeVerdade = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: function () {
    return ler('lite_teste_sem_sinal') !== '1' && (!ligadoDeVerdade || ligadoDeVerdade.get.call(navigator));
  } });

  // ---------- 3. Faixa e recados ----------
  function recado(texto) {
    var r = document.getElementById('lite-teste-recado') || document.createElement('div');
    r.id = 'lite-teste-recado';
    r.setAttribute('role', 'status');
    r.textContent = texto;
    document.body.appendChild(r);
    clearTimeout(recado.fim);
    recado.fim = setTimeout(function () { r.remove(); }, 4000);
  }
  document.addEventListener('DOMContentLoaded', function () {
    document.title = 'Lite Teste · ' + document.title.replace(/( · )?Lite Caronas$/, '').replace(/^$/, 'Início');
    if (document.documentElement.dataset.painel) return;
    var faixa = document.createElement('div');
    faixa.id = 'lite-teste-faixa';
    faixa.innerHTML = '<span>Lite Teste · dados fictícios</span><a href="teste.html">Opções do teste</a>';
    document.body.prepend(faixa);
    if (typeof supabase === 'undefined') recado('O simulador não abriu. O app parou aqui e nada foi enviado.');
  });

  window.LiteTeste = { eu: EU, comeco: COMECO, relogioVoltou: voltou, agora: agora, bloqueados: bloqueados, externo: externo,
    recado: recado, entrar: entrar, sair: sairDoTeste, reiniciarRelogio: function () { localStorage.removeItem(RELOGIO); } };
})();
