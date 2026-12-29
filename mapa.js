// Mapa que mexe no Início (arrastar e zoom com dois dedos).
// O Início abre com um desenho parado das estradas (OpenStreetMap), que não precisa de internet.
// O toque nele monta o mapa que mexe: Leaflet (grátis, em lib/leaflet) e o mapa escuro da Esri.

// Trecho Itamaraty - Ibirapitanga pela BR-101 (pontos tirados do OpenStreetMap), usado para enquadrar o mapa
const TRECHO_ITAMARATY_IBIRAPITANGA = [[-14.00337,-39.44761],[-14.0047,-39.44744],[-14.00603,-39.44658],[-14.00736,-39.44521],[-14.0087,-39.44487],[-14.01003,-39.44452],[-14.01136,-39.44152],[-14.01269,-39.44013],[-14.01403,-39.43943],[-14.01536,-39.43663],[-14.01669,-39.43457],[-14.02069,-39.42907],[-14.02202,-39.4265],[-14.02335,-39.4241],[-14.02469,-39.42358],[-14.02602,-39.42329],[-14.02735,-39.42307],[-14.02868,-39.42221],[-14.03001,-39.42169],[-14.03135,-39.42118],[-14.03268,-39.42032],[-14.03401,-39.42015],[-14.03534,-39.4198],[-14.03668,-39.41603],[-14.03801,-39.41225],[-14.03934,-39.40645],[-14.04067,-39.40023],[-14.04201,-39.39857],[-14.04334,-39.39497],[-14.04467,-39.39383],[-14.046,-39.38959],[-14.04733,-39.38828],[-14.04867,-39.38753],[-14.05,-39.38684],[-14.05133,-39.38616],[-14.05266,-39.38547],[-14.054,-39.38478],[-14.05533,-39.38461],[-14.05666,-39.38427],[-14.05799,-39.38393],[-14.05932,-39.38444],[-14.06066,-39.38461],[-14.06199,-39.38478],[-14.06332,-39.38478],[-14.06465,-39.38496],[-14.06598,-39.38513],[-14.06732,-39.38547],[-14.06865,-39.38581],[-14.06998,-39.38616],[-14.07131,-39.38667],[-14.07931,-39.38358],[-14.08064,-39.38238],[-14.08197,-39.38169],[-14.0833,-39.38101],[-14.08463,-39.38032],[-14.08597,-39.37981],[-14.0873,-39.37878],[-14.08863,-39.3786],[-14.08996,-39.37792],[-14.09129,-39.37695],[-14.09263,-39.37551],[-14.09396,-39.37449],[-14.09529,-39.37346],[-14.09662,-39.37311],[-14.09795,-39.37277],[-14.09928,-39.37243],[-14.10062,-39.37208],[-14.10195,-39.37111],[-14.10328,-39.36865],[-14.10461,-39.3663],[-14.10594,-39.36573],[-14.10728,-39.36539],[-14.10861,-39.36504],[-14.10994,-39.36487],[-14.11127,-39.36453],[-14.1126,-39.36436],[-14.11394,-39.36436],[-14.11527,-39.3647],[-14.1166,-39.3647],[-14.11793,-39.36419],[-14.11926,-39.36419],[-14.12059,-39.36419],[-14.12193,-39.36419],[-14.12326,-39.36419],[-14.12459,-39.36419],[-14.12592,-39.36419],[-14.12725,-39.36419],[-14.12859,-39.36419],[-14.12992,-39.36287],[-14.13125,-39.36172],[-14.13258,-39.35978],[-14.13391,-39.35783],[-14.13524,-39.35783],[-14.13658,-39.35783],[-14.13791,-39.35409],[-14.13924,-39.35148],[-14.14057,-39.35114],[-14.1419,-39.35131],[-14.14323,-39.3508],[-14.14457,-39.35097],[-14.1459,-39.35028],[-14.14723,-39.35011],[-14.14856,-39.34856],[-14.14989,-39.34685],[-14.15122,-39.34096]];

(function prepararMapa() {
  const caixa = document.querySelector('.mapa-regiao');
  if (!caixa || !window.L) return;
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'lc-abrir-mapa';
  botao.setAttribute('aria-label', 'Abrir o mapa que dá para mexer');
  botao.addEventListener('click', function () {
    if (!navigator.onLine) { avisoLocalizacao('O mapa que mexe precisa de internet.'); return; }
    botao.remove();
    montarMapaVivo(caixa);
  });
  caixa.appendChild(botao);
})();

function montarMapaVivo(caixa) {
  const div = document.createElement('div');
  div.id = 'mapa-vivo';
  div.className = 'mapa-vivo';
  caixa.appendChild(div);

  const mapa = L.map(div, {
    attributionControl: false,   // o crédito fica no canto, discreto (.mapa-creditos)
    zoomControl: false,
    minZoom: 2, maxZoom: 18,   // o mapa abre o mundo todo; começa na região
    worldCopyJump: true,
    scrollWheelZoom: false
  });
  // Mapa escuro da Esri (World Dark Gray, sem chave). O crédito é obrigatório.
  // O desenho parado só sai quando a primeira imagem chega: sem ela, a tela não fica vazia.
  const imagens = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 18, maxNativeZoom: 16
  });
  div.style.visibility = 'hidden';
  imagens.once('tileload', function () {
    div.style.visibility = '';
    caixa.classList.add('com-mapa-vivo');
    document.getElementById('credito-satelite').hidden = false;
  });
  let falhou = false;
  imagens.on('tileerror', function () {
    if (falhou || caixa.classList.contains('com-mapa-vivo')) return;
    falhou = true;
    avisoLocalizacao('Não consegui carregar o mapa agora.');
  });
  imagens.addTo(mapa);

  // Rota realista na BR-101 com efeito neon amarelo
  L.polyline(TRECHO_ITAMARATY_IBIRAPITANGA, {
    color: '#FFD23F',
    weight: 10,
    opacity: 0.25,
    lineCap: 'round',
    interactive: false
  }).addTo(mapa);

  L.polyline(TRECHO_ITAMARATY_IBIRAPITANGA, {
    color: '#FFD23F',
    weight: 3.5,
    opacity: 0.95,
    lineCap: 'round',
    interactive: false
  }).addTo(mapa);
  const trecho = L.latLngBounds(TRECHO_ITAMARATY_IBIRAPITANGA);
  // Mostra o trecho com folga em cima (o título fica por cima do mapa)
  mapa.fitBounds(trecho, { paddingTopLeft: [30, 90], paddingBottomRight: [30, 100] });

  // Pinos das duas cidades (nomes fixos, escritos aqui mesmo)
  function pino(lat, lon, nome) {
    L.marker([lat, lon], {
      interactive: false,
      icon: L.divIcon({ className: 'pino-mapa', html: '<i></i><span>' + nome + '</span>', iconSize: null })
    }).addTo(mapa);
  }
  pino(-14.0188, -39.4370, 'Itamaraty');
  pino(-14.1590, -39.3739, 'Ibirapitanga');
  mostrarOndeEstou(mapa);
}

// Ponto azul com a posição da pessoa. A posição não é enviada nem guardada, mas o mapa
// vai até ela e pede à Esri as imagens daquela região (está na privacidade.html).
// O app só pede a localização quando a pessoa abre o mapa que mexe, e não mais ao abrir o Início.
// O botão de mira no canto do mapa pede de novo e leva o mapa até a pessoa.
let marcaOndeEstou = null;

function desenharOndeEstou(mapa, pos, mover) {
  const aqui = [pos.coords.latitude, pos.coords.longitude];
  if (marcaOndeEstou) marcaOndeEstou.forEach(function (m) { mapa.removeLayer(m); });
  marcaOndeEstou = [
    L.circle(aqui, { radius: Math.min(pos.coords.accuracy, 500), color: '#4da3ff', weight: 1, fillColor: '#4da3ff', fillOpacity: .15, interactive: false }).addTo(mapa),
    L.circleMarker(aqui, { radius: 8, color: '#ffffff', weight: 3, fillColor: '#2f8cff', fillOpacity: 1, interactive: false }).addTo(mapa)
  ];
  if (mover) mapa.flyTo(aqui, 14, { duration: 1.2 });
}

function pedirOndeEstou(mapa, botao) {
  if (!navigator.geolocation) { avisoLocalizacao('Este aparelho não mostra a localização.'); return; }
  if (botao) botao.classList.add('procurando');
  navigator.geolocation.getCurrentPosition(function (pos) {
    if (botao) botao.classList.remove('procurando');
    desenharOndeEstou(mapa, pos, true);
    // Temperatura tirada do Início (pedido da pessoa, 19/12). Para voltar, descomente:
    // mostrarTempoAqui(pos.coords.latitude, pos.coords.longitude);
  }, function (erro) {
    if (botao) botao.classList.remove('procurando');
    if (!botao) return; // ao abrir, sem permissão: fica a região, sem incomodar
    if (erro.code === 1) {
      avisoLocalizacao('A localização está bloqueada. Toque no cadeado ao lado do endereço (ou em Configurações do app) > Permissões > Localização > Permitir.');
    } else {
      avisoLocalizacao('Não deu para achar sua localização agora. Veja se a localização do aparelho está ligada e tente de novo.');
    }
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}

function avisoLocalizacao(texto) {
  let aviso = document.getElementById('aviso-localizacao');
  if (!aviso) {
    aviso = document.createElement('p');
    aviso.id = 'aviso-localizacao';
    aviso.className = 'aviso-localizacao';
    aviso.setAttribute('role', 'status');
    document.querySelector('.lc-mapa-e-busca').after(aviso);
  }
  aviso.textContent = texto;
  clearTimeout(avisoLocalizacao.tempo);
  avisoLocalizacao.tempo = setTimeout(function () { aviso.remove(); }, 9000);
}

function mostrarOndeEstou(mapa) {
  // Botão de mira, no canto de baixo do mapa
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'botao-onde-estou';
  botao.setAttribute('aria-label', 'Mostrar onde estou no mapa');
  botao.innerHTML = '<svg class="icone" aria-hidden="true" focusable="false"><use href="icons/icones.svg#locate-fixed"></use></svg>';
  botao.addEventListener('click', function () { pedirOndeEstou(mapa, botao); });
  document.querySelector('.lc-mapa-e-busca').appendChild(botao);

  if (!navigator.geolocation) return;
  setTimeout(function () { pedirOndeEstou(mapa, null); }, 300);
}

// Pílula discreta no canto de cima do mapa: tempo agora onde a pessoa está
async function mostrarTempoAqui(lat, lon) {
  if (typeof tempoAgora !== 'function') return;
  // Nome do lugar onde a pessoa está (OpenStreetMap, guardado no aparelho)
  const [tempo, endereco] = await Promise.all([
    tempoAgora(lat, lon),
    typeof enderecoDoPonto === 'function' ? enderecoDoPonto(lat, lon) : null
  ]);
  if (!tempo) return;
  const cidade = endereco ? (endereco.city || endereco.town || endereco.village || endereco.municipality || '') : '';
  let pilula = document.getElementById('pilula-tempo');
  if (!pilula) {
    pilula = document.createElement('p');
    pilula.id = 'pilula-tempo';
    pilula.className = 'pilula-tempo';
    document.querySelector('.lc-mapa-e-busca').after(pilula);
  }
  pilula.innerHTML = '';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icone');
  svg.setAttribute('aria-hidden', 'true');
  const uso = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  uso.setAttribute('href', 'icons/icones.svg#' + tempo.icone);
  svg.appendChild(uso);
  const graus = document.createElement('b');
  graus.textContent = tempo.graus + '°';
  const texto = document.createElement('span');
  // Só a temperatura e a cidade (pedido da pessoa: sem "Sem chuva")
  texto.textContent = cidade;
  pilula.append(svg, graus);
  if (cidade) pilula.append(texto);
  // Aparece por uns 15 segundos e some devagar (pedido da pessoa)
  pilula.classList.remove('sumindo');
  pilula.hidden = false;
  clearTimeout(pilula._sumir);
  pilula._sumir = setTimeout(function () {
    pilula.classList.add('sumindo');
    setTimeout(function () { if (pilula.classList.contains('sumindo')) pilula.hidden = true; }, 800);
  }, 15000);
  pilula.setAttribute('aria-label', 'Tempo agora' + (cidade ? ' em ' + cidade : '') + ': ' + tempo.graus + ' graus, ' + tempo.texto.toLowerCase());
}
