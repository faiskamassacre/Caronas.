# Pesquisa de projetos, ideias e recursos para o app Caronas Itamaraty

Pesquisa feita em 18/12/2026, das 03h às 04h (horário de Brasília), no GitHub e na web.

**Critério usado:** só entra o que é **grátis de verdade** (custo zero), que funciona num app feito em
HTML/CSS/JS puro + Supabase, que combina com o visual atual (fundo escuro #0f0f0f, cartões #1c1c1c,
amarelo #ffd23f, fonte Figtree, ícones Lucide, mapa Leaflet + OpenStreetMap) e que ajuda quem usa o app
pelo celular no interior da Bahia.

**Sobre licenças (resumo simples):**
- **MIT, ISC, BSD, Apache, CC0, OFL:** pode usar no app à vontade. Em geral só precisa manter o aviso de licença junto do arquivo.
- **LGPL / GPL / AGPL / MPL:** dá para estudar e tirar ideias. Copiar o código para dentro do app traz obrigações (abrir o código do app com a mesma licença). Melhor usar só como inspiração.
- **"sem licença":** o código é do autor. Serve **só para ideias**, não para copiar.

Mostruário visual com emojis, ícones, fontes e cores desta pesquisa, já no fundo escuro do app:
[docs/pesquisa/mostruario.png](pesquisa/mostruario.png)

---

## ⭐ Os 10 achados mais úteis

| # | Achado | Licença | Por que vale |
|---|--------|---------|--------------|
| 1 | [Fluent Emoji 3D (Microsoft)](https://github.com/microsoft/fluentui-emoji) | MIT | Mais de 1.500 emojis 3D grátis (carro, moto, alfinete de mapa, aperto de mão, sino, festa, estrada). Resolvem as telas vazias, "Viagem publicada!", abertura e avisos com um visual bonito e nada infantil, que fica ótimo no fundo escuro. Tem versão animada: [fluentui-emoji-animated](https://github.com/microsoft/fluentui-emoji-animated) (MIT). |
| 2 | [Ride and Rail](https://github.com/jpweng/ride-sharing) (Suíça) | sem licença (só ideias) | O melhor "manual" de carona encontrado. Ideias prontas: (a) pedido de carona **avisa os motoristas que já fizeram essa rota**; (b) **preço por pessoa cai quando entra mais gente** (o custo do carro é dividido por todos), o que ajuda a manter a carona como rateio e não como venda de assento; (c) mostrar viagens "quase no horário" logo abaixo das que batem certinho. |
| 3 | [Supabase Cron (pg_cron)](https://supabase.com/docs/guides/cron) | grátis no Supabase | Tarefas automáticas no banco, sem servidor: **lembrete 1h antes da viagem** (usando o push que já existe), pedir "Como foi a viagem?" no dia seguinte, encerrar viagens antigas e apagar alertas vencidos. |
| 4 | [Preferências da viagem estilo BlaBlaCar](https://blog.blablacar.com/blog/blablalife/travel-tips/chatty) + ícones [Lucide](https://github.com/lucide-icons/lucide) | ideia + ISC | Na viagem e no perfil: conversa (pouco / normal / muito), música, animais, fumar, bagagem, "só mulheres". O Lucide (que o app já usa) tem todos os ícones: `armchair`, `luggage`, `dog`, `cigarette-off`, `music`, `venus`, `steering-wheel`. Aparece também em [RotaJunta](https://github.com/BarujaFe1/rotajunta-app) e [CampusShare](https://github.com/gustavotrespach/campusShare). |
| 5 | Segurança sem custo: **compartilhar viagem, código de embarque e botão de emergência** | ideia (Uber/Lyft) | (a) "Enviar para minha família": manda pelo WhatsApp quem é o motorista, o carro e o horário. (b) Código de 4 números que o passageiro fala ao entrar no carro, como o [PIN da Uber](https://www.uber.com/blog/pin-verification-drivers/). (c) Botão que liga direto para 190/192. (d) "Cheguei bem" no fim. Tudo com links `wa.me` e `tel:`, sem serviço pago. |
| 6 | [Respostas rápidas no chat](https://github.com/BarujaFe1/rotajunta-app) | sem licença (só ideias) | Botões prontos: "Estou chegando", "Já estou no ponto", "Atrasei 10 min", "Obrigado!". Ajuda muito quem tem dificuldade para digitar. |
| 7 | Cartão-imagem da viagem para o WhatsApp: [snapDOM](https://github.com/zumerlab/snapdom) | MIT | Gera uma imagem bonita da viagem ("Sexta 7h, Itamaraty → Ibirapitanga, 3 vagas") para postar no status e nos grupos de WhatsApp, onde o povo já combina carona. É o jeito mais barato de divulgar o app. Usa o compartilhamento do próprio celular. |
| 8 | [API de nomes geográficos do IBGE (BNGB)](https://servicodados.ibge.gov.br/api/docs/bngb?versao=1) | dado público | Lista nomes de **localidades** (povoados, vilas) por município ou por área do mapa. Pode resolver a falta de povoados, que ficou parada porque faltava a informação. |
| 9 | [Open-Meteo](https://open-meteo.com/) | grátis, sem chave (uso não comercial, citar CC BY 4.0) | Mostrar "☔ chuva prevista" no cartão da viagem. Em estrada de terra isso muda tudo. Até 10 mil consultas por dia, sem cadastro. |
| 10 | Cores de aviso para as telas escuras: [Radix Colors](https://github.com/radix-ui/colors) | MIT | Medi o contraste: o verde, o vermelho e o laranja de hoje foram feitos para fundo branco e ficam fracos no escuro (3,4 / 3,0 / 2,3; o mínimo bom é 4,5). As versões escuras do Radix passam com folga: verde #71d083 (9,0), vermelho #ff9592 (8,1), âmbar #ffc53d (10,8). Importante antes de deixar as outras telas escuras. |

---

## 1. Apps parecidos (para tirar ideias)

| Nome | Link | Licença | O que dá para aproveitar |
|------|------|---------|--------------------------|
| Carpoolear (Argentina) | [frontend](https://github.com/STS-Rosario/carpoolear) · [backend](https://github.com/STS-Rosario/carpoolear_backend) | LGPL-3.0 / GPL-3.0 | O parente mais próximo: carona comunitária latino-americana, sem fins lucrativos, ativo até hoje. Ideias: **campanha de doação** dentro do app para pagar custos, preço estimado pelo preço do combustível, poder **responder a uma avaliação**, tela de boas-vindas para quem é novo. |
| Mobicoop (França) | [GitHub](https://github.com/Covivo/mobicoop) | AGPL-3.0 | Cooperativa, sem comissão. Tem **transporte solidário**: voluntários levam quem não tem carro (idosos, consultas médicas) quando não há ônibus. Muito parecido com a realidade de povoados. |
| Ride and Rail (Suíça) | [GitHub](https://github.com/jpweng/ride-sharing) | sem licença | Ver o Top 10, item 2. Também compara a carona com o ônibus e busca "carona que passa perto do meu caminho". |
| RotaJunta (Brasil) | [GitHub](https://github.com/BarujaFe1/rotajunta-app) | sem licença | Caronas entre cidades no Brasil, com Supabase. Respostas rápidas em português, preferências de convivência, opção só para mulheres, selo "Motorista bem avaliado", preço com limite máximo. |
| CampusShare (Brasil) | [GitHub](https://github.com/gustavotrespach/campusShare) | sem licença | Supabase + pg_cron + rateio + Pix. Filtro "somente mulheres", avaliação dos dois lados, aviso de cancelamento. |
| VaiJunto (UFLA, Brasil) | [GitHub](https://github.com/vitormoreiradesenvolvedor/VaiJunto-Prod) | sem licença | **Rotas fixas que se repetem** (toda segunda e quarta) e pontos para quem dá carona. |
| CaronaPUC (Brasil) | [GitHub](https://github.com/luizfneves404/CaronaPUC) | sem licença | Combina pessoas pelo **horário da semana**. Útil para quem vai todo dia para o mesmo lugar (escola, trabalho). |
| Caroster (Suíça) | [GitHub](https://github.com/octree-gva/caroster) | AGPL-3.0 | Carona para **eventos** (festa, jogo, missa). Lição: o serviço fechou em 30/11/2026 por falta de dinheiro, o que reforça a regra de custo zero do nosso app. |
| Caronaê (UFRJ) | [GitHub](https://github.com/caronae/caronae-android) | GPL-3.0 | App brasileiro de caronas da UFRJ, usado por muitos estudantes; projeto encerrado. Bom para ver telas e o que não deu certo. |
| CaronaBoard | [GitHub](https://github.com/CaronaBoard/caronaboard) | sem licença | Quadro de caronas simples, bom exemplo de mural. |
| icare | [GitHub](https://github.com/diowa/icare) | BSD-2-Clause | Plataforma de carona antiga (Rails). Pouco a aproveitar além da organização das telas. |
| covoiturage.beta.gouv (França) | [GitHub](https://github.com/covoiturage-gouv-fr/mono) | Apache-2.0 | Registro oficial que **comprova que a carona aconteceu** para a prefeitura dar incentivo. Ideia para o futuro: parceria com a prefeitura. |
| Rota da Democracia | [GitHub](https://github.com/breakzplatform/rota-da-democracia) | GPL-3.0 | Carona solidária no dia da eleição. Ideia de **campanhas em datas especiais** (eleição, festa da cidade, Enem). |
| Boleia (Angola) | [web](https://github.com/wiopriph/boleia) · [banco](https://github.com/wiopriph/boleia-db) | sem licença | Carona entre cidades em país de língua portuguesa, com **Supabase** (RLS, cron, Edge Functions e testes do banco). A arquitetura mais parecida com a nossa; bom para ver como organizam regras no banco. |
| Base nacional de pontos de carona (França) | [GitHub](https://github.com/etalab/transport-base-nationale-covoiturage) | sem licença | Lista oficial de **pontos de encontro** (praça, posto, rodoviária). Ideia: cada cidade/povoado ter 2 ou 3 pontos fixos conhecidos de todos. |
| MOTIS Ridesharing | [GitHub](https://github.com/motis-project/ridesharing-flutter) | MIT | App de carona ligado a horários de transporte público. |
| BlaBlaCar UI library | [GitHub](https://github.com/blablacar/ui-library) | MIT | Componentes do BlaBlaCar (em React). Dá para olhar como eles desenham cartão de viagem, linha do trajeto e estrelas. |
| Poparide / Karos | [Poparide](https://apps.apple.com/us/app/poparide/id1045332129) · [Karos](https://apps.apple.com/app/id953041045) | fechados | Poparide mostra **amigos em comum**; Karos tem **convite de vizinho** direto do app. Ideia local: "Indicado por fulano" no perfil. |
| Bibi Mob (Araraquara) | [matéria](https://www.cartacapital.com.br/sociedade/araraquara-lanca-aplicativo-municipal-de-caronas-e-cadastra-sete-mil-clientes/) | fechado | App da cidade com apoio da prefeitura e **descontos em borracharia, lava-jato** para motoristas. Ideia de parceria com o comércio local. |

**Atenção legal (achado importante):** em junho de 2026 o DETRO-RJ chamou o BlaBlaCar de transporte ilegal
por "vender assentos" com rotas e horários fixos ([matéria](https://www.tribunadosertao.com.br/rj-em-foco/2026/06/10/918173-alta-dos-combustiveis-e-das-passagens-impulsiona-plataforma-de-caronas-no-rio-detro-ve-ilegalidade)).
A Justiça tem aceitado a carona como **rateio de despesas, sem lucro**. O limite de preço que o app já tem ajuda; o
"preço que cai quando entra mais gente" (Top 10, item 2) deixa isso ainda mais claro.

---

## 2. Ícones

| Nome | Link | Licença | O que dá para aproveitar |
|------|------|---------|--------------------------|
| Lucide (já usado) | [GitHub](https://github.com/lucide-icons/lucide) | ISC | 2.527 ícones. Já tem tudo para telas novas: `steering-wheel`, `armchair`, `luggage`, `dog`, `cigarette-off`, `music`, `siren`, `venus`, `heart-handshake`, `share-2`, `repeat`, `qr-code`, `cloud-rain`, `mic`, `volume-2`, `shield-check`, `map-pin-check`, `phone-call`. |
| Tabler Icons | [GitHub](https://github.com/tabler/tabler-icons) | MIT | 5.900+ ícones no mesmo estilo de traço. Tem o que falta no Lucide: `brand-whatsapp`, `gas-station`, `car-suv`, `users-group`, `shield-heart`. |
| Phosphor Icons | [GitHub](https://github.com/phosphor-icons/homepage) | MIT | Cada ícone em 6 pesos, inclusive **preenchido** e **duotone**: bom para mostrar o ícone ativo da barra de baixo cheio e os outros vazios. Tem `seat`. |
| Simple Icons | [GitHub](https://github.com/simple-icons/simple-icons) | CC0 | Logos de marcas (WhatsApp, Google) em SVG, para os botões "Falar no WhatsApp" e "Entrar com Google". |
| Iconoir | [GitHub](https://github.com/iconoir-icons/iconoir) | MIT | Alternativa ao Lucide, traço parecido. |
| Material Design Icons | [GitHub](https://github.com/google/material-design-icons) | Apache-2.0 | Ícones do Android; útil se quiser um ícone com cara de "sistema". |
| lucide-animated | [GitHub](https://github.com/pqoqubbw/icons) | MIT, com regra extra | Ícones Lucide animados (feitos para React). Só para inspiração: a regra do autor não deixa redistribuir. Dá para recriar o efeito em CSS. |

## 3. Emojis e ilustrações

| Nome | Link | Licença | O que dá para aproveitar |
|------|------|---------|--------------------------|
| Fluent Emoji 3D | [GitHub](https://github.com/microsoft/fluentui-emoji) | MIT | Ver Top 10, item 1, e o [mostruário](pesquisa/mostruario.png). |
| Fluent Emoji animados | [GitHub](https://github.com/microsoft/fluentui-emoji-animated) | MIT | Mesmos emojis, com movimento. Para "Viagem publicada!" e "Reserva aceita!". |
| Noto Emoji animado (Google) | [site](https://googlefonts.github.io/noto-emoji-files/) · [GitHub](https://github.com/googlefonts/noto-emoji) | OFL (fonte); conferir a licença das animações no site | Emojis animados do Android, em Lottie/WebP. |
| OpenMoji | [GitHub](https://github.com/hfg-gmuend/openmoji) | CC BY-SA 4.0 | Emojis em traço simples. Exige citar o autor e compartilhar igual, por isso fica atrás do Fluent. |
| unDraw | [licença](https://undraw.co/license) | grátis, sem citar | Ilustrações em que **você escolhe a cor** (dá para usar o amarelo #ffd23f). Não pode redistribuir em pacote. |
| Open Peeps / Humaaans / Open Doodles | [Open Peeps](https://openpeeps.com) · [lista CC0](https://allsvgicons.com/blog/free-cc0-illustrations-commercial-use/) | CC0 | Pessoas desenhadas, livres de verdade. Boas para a tela de boas-vindas. |
| Illlustrations | [GitHub](https://github.com/realvjy/illlustrations) | MIT (pacotes antigos) | Ilustrações coloridas em SVG. |
| Unsplash | [unsplash.com](https://unsplash.com) | Licença Unsplash (grátis) | Já usado na foto de "Minhas viagens". Sem marca d'água. |
| Fotos pagas (iStock, Freepik Premium) | — | pagas | **Não usar.** |

## 4. Fontes (todas grátis, Google Fonts, licença OFL)

| Nome | Link | Para quê |
|------|------|----------|
| Figtree (atual) | [GitHub](https://github.com/google/fonts/tree/main/ofl/figtree) | Continua ótima para o app. |
| Lexend | [GitHub](https://github.com/googlefonts/lexend) | Criada para **facilitar a leitura** (letras mais abertas). Boa opção de "letra mais fácil" nas configurações. |
| Atkinson Hyperlegible Next | [GitHub](https://github.com/googlefonts/atkinson-hyperlegible-next) | Feita pelo Instituto Braille para **baixa visão**: não confunde I, l e 1 nem 0 e O. |
| Bricolage Grotesque | [GitHub](https://github.com/google/fonts/tree/main/ofl/bricolagegrotesque) | Para o **logo**: moderna, com personalidade. |
| Unbounded | [GitHub](https://github.com/google/fonts/tree/main/ofl/unbounded) | Para o **logo**: larga e forte, chama atenção no ícone. |
| Righteous | [GitHub](https://github.com/google/fonts/tree/main/ofl/righteous) | Para o **logo**: arredondada, lembra placa de estrada. |
| Baloo 2 | [GitHub](https://github.com/google/fonts/tree/main/ofl/baloo2) | Para o **logo**: simpática e popular. |
| Plus Jakarta Sans | [GitHub](https://github.com/google/fonts/tree/main/ofl/plusjakartasans) | Alternativa à Figtree, um pouco mais "premium". |
| Inter / Open Runde | [Inter](https://github.com/rsms/inter) · [Open Runde](https://github.com/lauridskern/open-runde) | Open Runde é a Inter com cantos redondos, bem no estilo Lyft/Apple. |

## 5. Cores

| Nome | Link | Licença | O que dá para aproveitar |
|------|------|---------|--------------------------|
| Radix Colors | [GitHub](https://github.com/radix-ui/colors) | MIT | Escalas prontas para tema escuro (amarelo, âmbar, verde, vermelho, cinza), já testadas para contraste. Ver Top 10, item 10. |
| Reasonable Colors | [GitHub](https://github.com/matthewhowell/reasonable-colors) | MIT | Paleta em que o número da cor já diz se o contraste passa. |
| Open Props | [GitHub](https://github.com/argyleink/open-props) | MIT | Variáveis CSS prontas (cores, sombras, curvas de animação), no mesmo estilo de variáveis que o `estilo.css` já usa. |

## 6. Animações

| Nome | Link | Licença | O que dá para aproveitar |
|------|------|---------|--------------------------|
| AutoAnimate | [GitHub](https://github.com/formkit/auto-animate) | MIT | Uma linha de código e as listas (mural, minhas viagens) **animam sozinhas** quando um cartão entra ou sai. |
| canvas-confetti | [GitHub](https://github.com/catdad/canvas-confetti) | ISC | Chuva de confete em "Viagem publicada!" e "Reserva aceita!". Pequena. |
| NumberFlow | [GitHub](https://github.com/barvian/number-flow) | MIT | Números que rolam (preço, vagas, contador de viagens no perfil). |
| SVG Spinners | [GitHub](https://github.com/n3r4zzurr0/svg-spinners) | MIT | "Carregando..." bonitos em SVG puro, fáceis de pintar de amarelo. |
| ldrs | [GitHub](https://github.com/GriffinJohnston/ldrs) | MIT | Mais carregadores modernos. |
| CSS Loaders | [GitHub](https://github.com/lukehaas/css-loaders) | MIT | Carregadores só com CSS. |
| dotLottie web | [GitHub](https://github.com/LottieFiles/dotlottie-web) | MIT | Toca animações Lottie. As animações grátis do LottieFiles podem ser usadas até em uso comercial ([regra](https://help.lottiefiles.com/hc/en-us/articles/900002438343-Can-I-use-a-free-animation-on-Lottiefiles-for-commercial-business-use)). Ex.: carrinho andando na abertura. |
| Anime.js | [GitHub](https://github.com/juliangarnier/anime) | MIT | Motor de animação completo, se um dia precisar de algo mais elaborado. |
| GSAP | [GitHub](https://github.com/greensock/GSAP) | grátis desde 2025 (licença própria, não é "código aberto") | Muito poderoso, mas pesado para o nosso caso. |
| Animate.css | [GitHub](https://github.com/animate-css/animate.css) | Hippocratic 2.1 | Animações prontas por classe CSS. Licença com regras éticas; preferir as acima. |
| Leaflet Ant Path / MovingMarker | [Ant Path](https://github.com/rubenspgcavalcante/leaflet-ant-path) · [MovingMarker](https://github.com/ewoken/Leaflet.MovingMarker) | MIT | Rota com "formiguinhas" andando e um carrinho se mexendo no mapa. Como a linha amarela da rota foi retirada a pedido, só vale se quiser mostrar movimento sem linha fixa. |

## 7. Mapas

| Nome | Link | Licença | O que dá para aproveitar |
|------|------|---------|--------------------------|
| OpenFreeMap (estilo "dark") | [site](https://openfreemap.org) · [estilos](https://github.com/hyperknot/openfreemap-styles) | MIT + dados OSM | Mapa escuro **de verdade** (não filtro), grátis, **sem chave e sem marca d'água**, endereço `https://tiles.openfreemap.org/styles/dark`. Precisa do MapLibre + [maplibre-gl-leaflet](https://github.com/maplibre/maplibre-gl-leaflet) (ISC), que deixa o app mais pesado. Alternativa ao filtro CSS atual. |
| CARTO Dark Matter | [termos](https://www.carto.com/legal/basemap-terms/) | grátis com chave | Desde 2026 exige chave e põe marca d'água sem ela. **Não vale para nós.** |
| Leaflet LocateControl | [GitHub](https://github.com/domoritz/leaflet-locatecontrol) | MIT | Botão "onde estou" no mapa, com o ponto azul seguindo a pessoa. |
| Leaflet.markercluster | [GitHub](https://github.com/Leaflet/Leaflet.markercluster) | MIT | Junta vários alfinetes num círculo com número quando o mapa fica cheio. |
| Leaflet GeoSearch | [GitHub](https://github.com/smeijer/leaflet-geosearch) | MIT | Caixa de busca de endereço no mapa. |
| Photon (komoot) | [GitHub](https://github.com/komoot/photon) | Apache-2.0 | Busca de lugares do OpenStreetMap com "completar enquanto digita". |
| OSRM | [GitHub](https://github.com/Project-OSRM/osrm-backend) | BSD-2-Clause | Distância e tempo reais pela estrada. |
| Awesome OpenStreetMap | [GitHub](https://github.com/osmlab/awesome-openstreetmap) | CC0 | Lista enorme de ferramentas do OpenStreetMap. |

## 8. Dados e serviços grátis do Brasil

| Nome | Link | Licença | O que dá para aproveitar |
|------|------|---------|--------------------------|
| IBGE BNGB (nomes geográficos) | [documentação](https://servicodados.ibge.gov.br/api/docs/bngb?versao=1) | dado público | Ver Top 10, item 8. Ex.: `/api/v1/bngb/municipio/{código}/nomesgeograficos`. |
| IBGE Localidades | [documentação](https://servicodados.ibge.gov.br/api/docs/localidades) | dado público | Distritos oficiais de cada município. |
| BrasilAPI | [GitHub](https://github.com/BrasilAPI/BrasilAPI) | MIT | **Feriados** ("Feriado na segunda: ofereça vagas!"), CEP, DDD. Grátis; pedem para não abusar. |
| pix-utils | [GitHub](https://github.com/thalesog/pix-utils) | MIT | Gera o **Pix copia e cola e o QR Code** do motorista, sem banco e sem taxa, para o passageiro pagar a parte dele. Só montar o código; o app não toca no dinheiro. |
| VLibras | [GitHub](https://github.com/spbgovbr-vlibras/vlibras-web-browsers) | LGPL-3.0 (serviço do governo) | Botão com o bonequinho que **traduz o texto para Libras**. Grátis, usado em sites do governo. |

## 9. Recursos do próprio celular (grátis, sem biblioteca)

| Recurso | Link | O que dá para fazer |
|---------|------|---------------------|
| Receber compartilhamento (Web Share Target) | [documentação](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target) | O app aparece na lista "Compartilhar" do Android. A pessoa compartilha uma mensagem do WhatsApp ("vou pra Itabuna amanhã 7h") e o app abre "Vou viajar" já preenchido. Funciona com o app instalado, no Chrome do Android. |
| Ditado por voz (Web Speech) | [exemplo](https://github.com/baiIey/web-speech-api) | Botão de microfone para falar o destino em vez de digitar. |
| Ler em voz alta (speechSynthesis) | — | Botão 🔊 que lê os detalhes da viagem. Ajuda quem tem dificuldade de leitura. |
| Selo no ícone do app | [documentação](https://developer.chrome.com/docs/capabilities/web-apis/badging-api) | No Android o selo já aparece sozinho quando há notificação não lida; a API extra só funciona no computador. |

## 10. Ferramentas para criar o logo e as imagens (grátis)

| Nome | Link | Licença | Para quê |
|------|------|---------|----------|
| Penpot | [GitHub](https://github.com/penpot/penpot) | MPL-2.0 | "Figma de código aberto", grátis e sem limite. Alternativa se o Figma grátis apertar. |
| Excalidraw | [GitHub](https://github.com/excalidraw/excalidraw) | MIT | Rascunhar telas e o fluxo do app à mão livre. |
| SVGOMG | [GitHub](https://github.com/jakearchibald/svgomg) | MIT | Deixar o SVG do logo leve antes de pôr no app. |
| Squoosh | [GitHub](https://github.com/GoogleChromeLabs/squoosh) | Apache-2.0 | Diminuir fotos sem perder qualidade. |
| PWA Asset Generator | [GitHub](https://github.com/elegantapp/pwa-asset-generator) | MIT | Gera todos os ícones e telas de abertura do app a partir do logo. |
| pwa-install | [GitHub](https://github.com/khmyznikov/pwa-install) | MIT | Janela bonita "Instalar o app", com fotos das telas, inclusive para iPhone (que não tem botão próprio). |
| qrcode-generator | [GitHub](https://github.com/kazuhikoarase/qrcode-generator) | MIT | QR Code para **convidar** ("aponte a câmera e instale"), para cartaz na praça, igreja, escola. |
| Remove BG | [GitHub](https://github.com/ducan-ne/remove-bg) | MIT | Tirar fundo de foto no próprio navegador. |

**Ideias de logo** (para quando for escolher): juntar o alfinete de mapa com o banco do carro; um "C" que vira
estrada; duas pessoas num carro visto de frente. Usar uma das fontes da seção 4 e um ícone do Lucide (ISC
permite) como ponto de partida, sempre em amarelo #ffd23f sobre preto. O [mostruário](pesquisa/mostruario.png)
mostra o nome "Caronas Itamaraty" em 6 fontes.

---

## 11. Telas novas e inovações sugeridas

Em ordem de quanto ajudam pelo esforço. Nenhuma tem custo.

1. **Boas-vindas em 3 telas** (só na primeira vez): "Ofereça vagas", "Peça carona", "Combine e divida a gasolina". Com emojis 3D. Ideia do Carpoolear.
2. **Preferências da viagem** (Top 10, item 4).
3. **Segurança** (Top 10, item 5): enviar para a família, código de embarque, botão 190/192, "Cheguei bem".
4. **Respostas rápidas no chat** (Top 10, item 6).
5. **Lembretes automáticos** com Supabase Cron (Top 10, item 3).
6. **Viagens que se repetem**: "toda segunda e sexta, 6h30". Para quem vai trabalhar ou estudar fora. Ideia do VaiJunto e do Caroster (ida e volta).
7. **Pedido avisa quem já fez a rota** (Ride and Rail).
8. **Preço que cai quando entra mais gente** (Ride and Rail) + aviso legal de rateio.
9. **Cartão da viagem para o WhatsApp** (Top 10, item 7) e **convite por QR Code**.
10. **Previsão de chuva** no cartão da viagem (Open-Meteo).
11. **Aviso de feriado** (BrasilAPI): incentiva motoristas a oferecer vagas.
12. **Carona para consulta médica**: marcar "vou para consulta" e motoristas voluntários veem primeiro. Falta de transporte faz paciente perder consulta no SUS ([matéria, 2026](https://www.portaldotransito.com.br/noticias/mobilidade-e-tecnologia/mobilidade-urbana/falta-de-transporte-ainda-faz-pacientes-perderem-consultas-no-sus/)). Ideia do transporte solidário do Mobicoop.
13. **Seu impacto** no perfil: "Você já dividiu 12 viagens e economizou R$ 240". Com NumberFlow animando o número.
14. **"Indicado por"** no perfil: quem já usa pode dizer "eu conheço essa pessoa". Confiança de cidade pequena (Poparide).
15. **Pix do motorista** (pix-utils): QR e copia-e-cola para pagar a parte, sem taxa.
16. **Acessibilidade**: letra fácil (Lexend/Atkinson), botão 🔊 ler em voz alta, microfone para falar, VLibras.
17. **Receber do WhatsApp** (Web Share Target).
18. **Povoados** via IBGE BNGB.
19. **Comparar com o ônibus**, quando houver horários cadastrados (Ride and Rail).
20. **Pontos de encontro fixos** por cidade e povoado (posto, praça, igreja), escolhidos num toque (base francesa de pontos de carona).
21. **Campanhas**: festa da cidade, eleição, Enem (Rota da Democracia); parceria com comércio local (Bibi Mob).

---

## 12. Para o teste com a comunidade (etapa 13): medir e ouvir

| Nome | Link | Licença | O que dá para aproveitar |
|------|------|---------|--------------------------|
| GoatCounter | [GitHub](https://github.com/arp242/goatcounter) · [site](https://www.goatcounter.com) | EUPL-1.2 (serviço hospedado grátis) | Conta quantas pessoas abrem cada tela, **sem cookies e sem dados pessoais** (combina com a LGPD). Mostra se o povo chega até "Pedir vaga" ou desiste no meio. |
| Umami | [GitHub](https://github.com/umami-software/umami) | MIT | Mesma ideia, mais completo, mas precisa de servidor próprio. Fica para depois. |
| Botão "Dar uma ideia" | — | feito no próprio app | Uma tabelinha `sugestoes` no Supabase e um botão no Perfil. Grátis e já dentro do app que todos usam no teste. |
| Accessibility testing tools | [GitHub](https://github.com/akikoo/accessibility-testing-tools) | MIT | Lista de ferramentas grátis para checar acessibilidade no navegador. |
| ANDI | [GitHub](https://github.com/SSAgov/ANDI) | grátis (ferramenta do governo dos EUA) | Favorito do navegador que aponta problemas de leitura de tela e contraste. |
| Pa11y | [GitHub](https://github.com/pa11y/pa11y) | LGPL-3.0 | Teste automático de acessibilidade das páginas (uso como ferramenta, sem entrar no app). |
| Pipsy | [GitHub](https://github.com/Nour-yahyaoui/pipsy) | Apache-2.0 | Ilustrações coloridas em SVG para **telas vazias** ("Nenhuma viagem hoje"). |

---

## O que foi visto e descartado

- **Kits de telas de carona no Figma** (Creative Market, Gumroad, TemplateMonster): quase todos **pagos**.
- **Fotos e vetores iStock/Freepik Premium:** pagos e com marca d'água.
- **Mapa CARTO:** agora exige chave e põe marca d'água.
- **Login por SMS:** pago.
- **Waze Carpool:** encerrado.
- **Apps de carona em Flutter/React Native** (muitos no GitHub): tecnologia diferente da nossa e quase todos sem licença.

---

## Como foi feita

- Busca no GitHub por: carpool, carpooling, ride sharing, carona, carona solidária, aplicativo de carona,
  carpool supabase, ícones, animações, ilustrações, emojis, Leaflet, PWA, Pix, IBGE, VLibras e outros.
- Leitura dos READMEs e conferência da licença de cada repositório.
- Busca na web por termos de uso (Open-Meteo, CARTO, unDraw, LottieFiles, Supabase Cron, OpenFreeMap),
  recursos do celular (documentação do Chrome) e notícias sobre carona no Brasil.
- Conferência no pacote do Lucide de quais ícones existem; medição de contraste das cores do app no fundo escuro.
