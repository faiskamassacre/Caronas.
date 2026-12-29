// Lite Teste: os dados fictícios. Nenhuma pessoa, telefone ou viagem daqui existe.
// Nomes, rotas e valores são os do PDF "Lite Caronas · 13 telas".
(function () {
  'use strict';
  const EU = LiteTeste.eu;
  const ANA = '00000000-0000-4000-8000-000000000002';
  const LUCAS = '00000000-0000-4000-8000-000000000003';
  const MARIANA = '00000000-0000-4000-8000-000000000004';
  const ZERO = new Date(LiteTeste.comeco);
  // dia: quantos dias a partir de 26/12/2026
  function em(dia, hora) {
    const h = hora.split(':').map(Number);
    return new Date(ZERO.getFullYear(), ZERO.getMonth(), ZERO.getDate() + dia, h[0], h[1], 0).toISOString();
  }
  function dataDe(dia) { return em(dia, '12:00').slice(0, 10); }

  const CIDADES = [
    ['Itamaraty', -14.0188, -39.4370], ['Ibirapitanga', -14.1590, -39.3739], ['Ubaitaba', -14.3041, -39.3313],
    ['Gandu', -13.7515, -39.4887], ['Itabuna', -14.7876, -39.2781], ['Ilhéus', -14.7936, -39.0464],
    ['Valença', -13.3703, -39.0731], ['Salvador', -12.9714, -38.5014], ['Teolândia', -13.6089, -39.4928],
    ['Wenceslau Guimarães', -13.6944, -39.4805], ['Piraí do Norte', -13.7654, -39.3821], ['Itamari', -13.7849, -39.6773],
    ['Jequié', -13.8632, -40.0602], ['Ipiaú', -14.1329, -39.7347], ['Ubatã', -14.2095, -39.5190], ['Camamu', -13.9463, -39.1238]
  ];
  const ROTAS = [['Itamaraty', 'Ibirapitanga', 15], ['Itamaraty', 'Ubaitaba', 40], ['Itamaraty', 'Gandu', 60], ['Itamaraty', 'Itabuna', 115],
    ['Ibirapitanga', 'Ubaitaba', 30], ['Ibirapitanga', 'Gandu', 45], ['Ibirapitanga', 'Itabuna', 105], ['Ibirapitanga', 'Valença', 110],
    ['Ubaitaba', 'Gandu', 75], ['Ubaitaba', 'Itabuna', 80], ['Ubaitaba', 'Ilhéus', 95], ['Gandu', 'Itabuna', 150], ['Gandu', 'Ilhéus', 170],
    ['Gandu', 'Valença', 75], ['Gandu', 'Salvador', 290], ['Itabuna', 'Ilhéus', 32], ['Valença', 'Salvador', 270]];

  window.LiteTeste.sementes = function () {
    const lugar = CIDADES.map(function (c, i) { return { id: i + 1, nome: c[0], tipo: 'cidade', cidade_de_referencia: null, latitude: c[1], longitude: c[2] }; });
    const L = function (nome) { return lugar.find(function (l) { return l.nome === nome; }).id; };
    const viagem = [];
    function v(id, motorista, veiculo, de, para, quando, total, livres, preco, mais) {
      viagem.push(Object.assign({ id: id, motorista: motorista, veiculo: veiculo, origem: L(de), destino: L(para), paradas: [], data_hora: quando,
        vagas_total: total, vagas_livres: livres, ponto_encontro: null, preco_vaga: preco, leva_carga: false, observacoes: null,
        cancelada_em: null, criada_em: em(-6, '10:00') }, mais || {}));
    }
    // Hoje e nos próximos dias
    v(101, ANA, 2, 'Gandu', 'Itabuna', em(0, '07:30'), 3, 2, 24, { ponto_encontro: 'Praça central, em frente ao coreto.' });
    v(102, LUCAS, 3, 'Gandu', 'Itabuna', em(0, '10:15'), 3, 1, 0, { ponto_encontro: 'Rodoviária de Gandu' });
    v(103, MARIANA, 4, 'Gandu', 'Ibirapitanga', em(0, '13:45'), 4, 3, null, { ponto_encontro: 'Posto na saída da cidade', leva_carga: true });
    v(104, ANA, 2, 'Gandu', 'Itabuna', em(1, '07:30'), 3, 2, 12, { ponto_encontro: 'Praça central, em frente ao coreto.' });
    v(105, ANA, 2, 'Itabuna', 'Gandu', em(0, '17:30'), 2, 0, 12, { ponto_encontro: 'Praça Adami' });
    v(106, LUCAS, 3, 'Ubaitaba', 'Itabuna', em(1, '06:30'), 3, 0, 15, { ponto_encontro: 'Ponte de Ubaitaba' });
    v(107, LUCAS, 3, 'Itabuna', 'Gandu', em(2, '18:00'), 3, 3, 20, { paradas: [L('Ubaitaba'), L('Ibirapitanga')], ponto_encontro: 'Shopping' });
    v(108, MARIANA, 4, 'Ibirapitanga', 'Itamaraty', em(3, '08:00'), 4, 4, 5);
    // Já passaram: estas aparecem no Histórico
    v(121, ANA, 2, 'Gandu', 'Itabuna', em(-2, '15:00'), 3, 1, 12, { ponto_encontro: 'Praça central' });
    v(122, EU, 1, 'Ibirapitanga', 'Itamaraty', em(-9, '08:00'), 4, 0, 6, { ponto_encontro: 'Praça da Matriz' });
    v(123, LUCAS, 3, 'Gandu', 'Ubaitaba', em(-14, '14:30'), 3, 2, 0);
    v(124, LUCAS, 3, 'Ubaitaba', 'Itabuna', em(-5, '09:00'), 3, 2, 15, { ponto_encontro: 'Ponte de Ubaitaba' });
    v(125, MARIANA, 4, 'Ibirapitanga', 'Itamaraty', em(-3, '13:45'), 3, 2, 5);
    v(126, ANA, 2, 'Itabuna', 'Gandu', em(-20, '17:00'), 3, 3, 12, { cancelada_em: em(-21, '09:00') });
    // Antigas demais para o Histórico: só entram na conta de viagens do meu perfil (47 ao todo)
    for (let i = 0; i < 42; i++) v(200 + i, EU, 1, i % 2 ? 'Ibirapitanga' : 'Itabuna', i % 2 ? 'Itabuna' : 'Ibirapitanga', em(-100 - i * 6, '07:00'), 4, 0, 20);

    const reserva = [];
    function r(id, viagemId, passageiro, vagas, valor, por, situacao, criada, mais) {
      reserva.push(Object.assign({ id: id, viagem: viagemId, passageiro: passageiro, pedido_mural: null, vagas: vagas, valor_proposto: valor,
        proposto_por: por, contrapropostas_feitas: 0, situacao: situacao, cancelada_por: null, cancelada_em: null, faltou: null,
        observacoes: null, origem: null, destino: null, criada_em: criada }, mais || {}));
    }
    r(301, 104, EU, 2, 12, 'motorista', 'pendente', em(0, '06:10'), { pedido_mural: 401 });
    r(302, 105, EU, 2, 12, 'passageiro', 'aceita', em(-1, '19:00'));
    r(303, 106, EU, 1, 15, 'passageiro', 'aceita', em(-2, '19:00'));
    r(304, 121, EU, 2, 12, 'passageiro', 'aceita', em(-4, '12:00'));
    r(305, 123, EU, 1, 0, 'passageiro', 'aceita', em(-16, '12:00'));
    r(306, 124, EU, 1, 15, 'passageiro', 'aceita', em(-7, '12:00'));
    r(307, 125, EU, 1, 5, 'passageiro', 'aceita', em(-5, '12:00'));
    r(308, 126, EU, 1, 12, 'passageiro', 'cancelada', em(-22, '12:00'), { cancelada_por: ANA, cancelada_em: em(-21, '09:00') });
    r(311, 122, ANA, 2, 6, 'passageiro', 'aceita', em(-11, '12:00'));
    r(312, 122, LUCAS, 1, 6, 'passageiro', 'aceita', em(-11, '13:00'));
    r(313, 122, MARIANA, 1, 6, 'passageiro', 'aceita', em(-11, '14:00'));

    const mensagem = [];
    function m(id, reservaId, autor, texto, quando) { mensagem.push({ id: id, reserva: reservaId, autor: autor, texto: texto, foto: null, criada_em: quando }); }
    m(501, 307, MARIANA, 'Vamos sair às 13:45.', em(-3, '11:20'));
    m(502, 303, EU, 'Amanhã às 06:30 na ponte?', em(-1, '18:02'));
    m(503, 303, LUCAS, 'Combinado, até lá!', em(-1, '18:10'));
    m(504, 302, ANA, 'Oi, Mateus! Tudo certo para hoje?', em(0, '06:20'));
    m(505, 302, EU, 'Tudo certo, Ana!', em(0, '06:23'));
    m(506, 302, EU, 'Você me encontra no coreto da praça?', em(0, '06:24'));
    m(507, 302, ANA, 'Sim, já estou a caminho.', em(0, '06:35'));
    m(508, 302, ANA, 'Chego em cinco minutos.', em(0, '06:36'));
    m(509, 302, ANA, 'Estou perto da praça.', em(0, '06:41'));

    return {
      versao: 3,
      seguinte: 1000,
      arquivos: {},
      agenda: [],
      perfil: [
        { id: EU, nome: 'Mateus Oliveira', foto: 'piloto/fotos/mateus.jpg', eh_moderador: false, suspenso: false, bio: 'Costumo viajar entre Ibirapitanga e Itabuna.', apoio: [], som_no_carro: null, criado_em: em(-400, '09:00') },
        { id: ANA, nome: 'Ana Souza', foto: 'piloto/fotos/ana.jpg', eh_moderador: false, suspenso: false, bio: 'Vou a Itabuna aos sábados. Gosto de viajar com calma e sair no horário.', apoio: [], som_no_carro: null, criado_em: em(-380, '09:00') },
        { id: LUCAS, nome: 'Lucas Reis', foto: 'piloto/fotos/lucas.jpg', eh_moderador: false, suspenso: false, bio: 'Faço Ubaitaba, Gandu e Itabuna toda semana.', apoio: [], som_no_carro: 'musica', criado_em: em(-300, '09:00') },
        { id: MARIANA, nome: 'Mariana Costa', foto: 'piloto/fotos/mariana.jpg', eh_moderador: false, suspenso: false, bio: '', apoio: [], som_no_carro: null, criado_em: em(-30, '09:00') }
      ],
      // Só no laboratório: o banco de verdade não guarda a cidade da pessoa nem publica o total de
      // viagens dos outros. O app só mostra esses dois dados se eles vierem. Veja o relatório.
      ilustrativo: {
        [EU]: { cidade: 'Ibirapitanga, BA', cidade_de_agora: 'Gandu, BA' },
        [ANA]: { cidade: 'Gandu, BA', viagens_concluidas: 41 },
        [LUCAS]: { cidade: 'Ubaitaba, BA', viagens_concluidas: 22 },
        [MARIANA]: { cidade: 'Ibirapitanga, BA', viagens_concluidas: 6 }
      },
      notas_antigas: { [EU]: { soma: 186, quantidade: 38 }, [ANA]: { soma: 157, quantidade: 32 }, [LUCAS]: { soma: 82, quantidade: 17 } },
      contato: [{ perfil: EU, telefone_whatsapp: '7300000001' }, { perfil: ANA, telefone_whatsapp: '7300000002' },
        { perfil: LUCAS, telefone_whatsapp: '7300000003' }, { perfil: MARIANA, telefone_whatsapp: '7300000004' }],
      veiculo: [{ id: 1, dono: EU, tipo: 'carro', modelo: 'Uno', cor: 'vermelho' }, { id: 2, dono: ANA, tipo: 'carro', modelo: 'Gol', cor: 'prata' },
        { id: 3, dono: LUCAS, tipo: 'carro', modelo: 'Onix', cor: 'branco' }, { id: 4, dono: MARIANA, tipo: 'caminhonete', modelo: 'Strada', cor: 'cinza' }],
      lugar: lugar,
      rota: ROTAS.map(function (x, i) { const a = L(x[0]), b = L(x[1]); return { id: i + 1, lugar_a: Math.min(a, b), lugar_b: Math.max(a, b), distancia_km: x[2] }; }),
      viagem: viagem,
      pedido_mural: [
        { id: 401, passageiro: EU, origem: L('Gandu'), destino: L('Itabuna'), data: dataDe(1), vagas: 2, valor_oferecido: 12, leva_carga: false, observacoes: null, situacao: 'aberto', criado_em: em(-1, '20:00') },
        { id: 402, passageiro: MARIANA, origem: L('Ibirapitanga'), destino: L('Itabuna'), data: dataDe(0), vagas: 1, valor_oferecido: 20, leva_carga: false, observacoes: 'Levo uma mochila.', situacao: 'aberto', criado_em: em(-1, '21:00') },
        { id: 403, passageiro: LUCAS, origem: L('Gandu'), destino: L('Valença'), data: dataDe(2), vagas: 2, valor_oferecido: null, leva_carga: false, observacoes: null, situacao: 'aberto', criado_em: em(-1, '22:00') }
      ],
      reserva: reserva,
      mensagem: mensagem,
      leitura_conversa: [{ reserva: 302, pessoa: EU, lida_ate: 506 }, { reserva: 303, pessoa: EU, lida_ate: 502 }, { reserva: 307, pessoa: EU, lida_ate: 501 }],
      avaliacao: [{ id: 601, reserva: 305, encomenda: null, quem_avaliou: EU, quem_foi_avaliado: LUCAS, estrelas: 5, antiga: true, criada_em: em(-12, '10:00') },
        { id: 602, reserva: 307, encomenda: null, quem_avaliou: EU, quem_foi_avaliado: MARIANA, estrelas: 5, criada_em: em(-1, '15:00') }],
      aviso: [
        { id: 701, para_quem: EU, tipo: 'mensagem', texto: 'Ana mandou mensagem: "Estou perto da praça."', link: 'conversa.html?reserva=302', lido: false, criado_em: em(0, '06:40') },
        { id: 702, para_quem: EU, tipo: 'alerta_viagem', texto: 'Saiu uma viagem que você queria: Gandu → Itabuna, 26/12 às 07:30. Toque para ver.', link: 'viagem.html?id=101', lido: false, criado_em: em(0, '06:30') },
        { id: 703, para_quem: EU, tipo: 'reserva_aceita', texto: 'Ana aceitou. Sua vaga está confirmada: Itabuna → Gandu, 26/12 às 17:30. Combine pelo WhatsApp.', link: 'minhas-viagens.html', lido: true, criado_em: em(-1, '19:30') }
      ],
      alerta_viagem: [
        { id: 801, dono: EU, origem: L('Gandu'), destino: L('Itabuna'), data: dataDe(1), criado_em: em(-1, '12:00') },
        { id: 802, dono: EU, origem: L('Ibirapitanga'), destino: L('Itamaraty'), data: dataDe(2), criado_em: em(-2, '12:00') }
      ],
      bloqueio: [], denuncia: [], encomenda: [], aviso_preferencia: [], push_inscricao: [],
      funcionalidade: [{ nome: 'leva_pra_mim', ligada: false }]
    };
  };

  // Situações prontas, para comparar com cada página do PDF. Dá para somar: 'pdf-confirmada+nomes-longos'
  window.LiteTeste.situacoes = {
    // Os nomes de lugar mais compridos do app e rateio de três algarismos, em todas as telas
    'nomes-longos': function (b) {
      [['Gandu', 'Vila Operária 4 (Michelin)', 'Camamu'], ['Itabuna', 'Dandara dos Palmares', 'Camamu']].forEach(function (t) {
        const camamu = b.lugar.find(function (l) { return l.nome === t[2]; }).id;
        Object.assign(b.lugar.find(function (l) { return l.nome === t[0]; }), { nome: t[1], tipo: 'povoado', cidade_de_referencia: camamu });
      });
      b.viagem.forEach(function (v) { if (v.preco_vaga) v.preco_vaga = v.preco_vaga * 10 + 5.5; });
      b.reserva.forEach(function (r) { if (r.valor_proposto) r.valor_proposto = r.valor_proposto * 10 + 5.5; });
      b.perfil.find(function (p) { return p.id === MARIANA; }).nome = 'Mariana Aparecida dos Santos Nascimento';
    },
    // Como no app de verdade: sem cidade no perfil e sem total de viagens dos outros
    'sem-fontes': function (b) { b.ilustrativo = {}; },
    // Perfil da Ana sem viagem publicada, e sem reserva confirmada entre vocês
    'ana-sem-viagem': function (b) { b.viagem = b.viagem.filter(function (v) { return v.motorista !== ANA || new Date(v.data_hora) < ZERO || b.reserva.some(function (r) { return r.viagem === v.id; }); }); b.viagem.forEach(function (v) { if (v.motorista === ANA) v.vagas_livres = 0; }); },
    'ana-sem-reserva': function (b) { b.reserva.forEach(function (r) { const v = b.viagem.find(function (x) { return x.id === r.viagem; }); if (v && r.situacao === 'aceita' && (v.motorista === ANA || r.passageiro === ANA)) r.situacao = 'recusada'; }); },
    // Duas conversas liberadas com a Ana, em viagens diferentes: "Mensagem" precisa perguntar qual
    'ana-varias': function (b) {
      const v = b.viagem.find(function (x) { return x.motorista === ANA && new Date(x.data_hora) > ZERO && !b.reserva.some(function (r) { return r.viagem === x.id && r.situacao === 'aceita'; }); });
      b.reserva.push({ id: 330, viagem: v.id, passageiro: EU, pedido_mural: null, vagas: 1, valor_proposto: 12, proposto_por: 'passageiro', contrapropostas_feitas: 0,
        situacao: 'aceita', cancelada_por: null, cancelada_em: null, faltou: null, observacoes: null, origem: null, destino: null, criada_em: em(-1, '18:00') });
    },
    'pdf-responder': function (b) {   // 5B: a oferta da Ana para hoje, sem outra confirmada
      b.reserva = b.reserva.filter(function (r) { return ![302, 303, 306].includes(r.id); });
      b.reserva.find(function (r) { return r.id === 301; }).viagem = 101;
      b.pedido_mural = b.pedido_mural.filter(function (p) { return p.passageiro !== EU; });
      b.reserva.push({ id: 302, viagem: 105, passageiro: EU, pedido_mural: null, vagas: 2, valor_proposto: 12, proposto_por: 'passageiro', contrapropostas_feitas: 0,
        situacao: 'recusada', cancelada_por: null, cancelada_em: null, faltou: null, observacoes: null, origem: null, destino: null, criada_em: em(-1, '19:00') });
    },
    'pdf-confirmada': function (b) {  // 6A, 7C, 8C e 10B: a viagem de hoje às 07:30 já confirmada
      b.reserva = b.reserva.filter(function (r) { return ![301, 306].includes(r.id); });
      b.reserva.find(function (r) { return r.id === 302; }).viagem = 101;
      b.pedido_mural = b.pedido_mural.filter(function (p) { return p.passageiro !== EU; });
      b.viagem.find(function (v) { return v.id === 106; }).data_hora = em(6, '06:30');
    },
    'pdf-perfil': function (b) {      // 13A+C: a próxima viagem publicada da Ana é a de domingo
      b.viagem = b.viagem.filter(function (v) { return v.id !== 101; });
    }
  };
})();
