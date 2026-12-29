// Lite Teste: faz o papel do Supabase. Entra no lugar de lib/supabase.js.
// Responde às mesmas consultas que o app já faz (tabelas, funções, fotos e canal ao vivo), com os
// dados de dados.js guardados só neste navegador. As regras seguem os arquivos de banco/.
// O que ele não conhece dá erro na tela: nunca inventa uma resposta.
(function () {
  'use strict';
  const EU = LiteTeste.eu;
  const GAVETA = 'lite_teste_banco';
  const agoraISO = function () { return new Date().toISOString(); };

  // ---------- Os dados ----------
  let b = null;
  function guardar() {
    try { localStorage.setItem(GAVETA, JSON.stringify(b)); }
    catch (erro) { console.log(erro); LiteTeste.recado('O aparelho não deixou guardar os dados do teste.'); }
  }
  function abrir() {
    const nova = LiteTeste.sementes();
    try { b = JSON.parse(localStorage.getItem(GAVETA) || 'null'); } catch (erro) { console.log(erro); }
    if (!b || b.versao !== nova.versao) { b = nova; guardar(); }
    if (LiteTeste.relogioVoltou) {
      // O relógio voltou às 06:42: o que foi feito "depois" passa a ter acabado de acontecer
      const agora = agoraISO();
      ['mensagem', 'aviso', 'alerta_viagem', 'reserva', 'pedido_mural'].forEach(function (t) {
        b[t].forEach(function (x) { ['criada_em', 'criado_em'].forEach(function (k) { if (x[k] > agora) x[k] = agora; }); });
      });
      // Fora da conta de 5 minutos: quem voltou ao teste começa com o limite de mensagens livre
      b.livre_desde = agora;
      guardar();
    }
  }
  abrir();
  // Outra aba do teste pode ter mudado os dados
  window.addEventListener('storage', function (e) { if (e.key === GAVETA && e.newValue) b = JSON.parse(e.newValue); });

  LiteTeste.reiniciar = function (situacao) {
    b = LiteTeste.sementes();
    if (situacao) situacao.split('+').forEach(function (s) { LiteTeste.situacoes[s](b); });
    guardar();
    // Só o que é do teste e do app neste endereço. O app de verdade mora em outro endereço.
    Object.keys(localStorage).filter(function (k) { return /^(lite_(rascunhos|lugar|historico|fotos|listas|favoritos|enderecos|repetir|envio|preferencias)|caronas-)/.test(k); })
      .forEach(function (k) { localStorage.removeItem(k); });
    ['lite_lugar_na_conversa', 'lite_lugar_no_mural', 'lite_retrato_do_perfil', 'lite_depois_de_entrar'].forEach(function (k) { sessionStorage.removeItem(k); });
    localStorage.removeItem('lite_teste_sem_sinal');
    localStorage.removeItem('lite_teste_falha_alertas');
    localStorage.removeItem('lite_teste_falha_reservas');
    LiteTeste.reiniciarRelogio();
  };

  // O atalho 10B de teste.html abre em "Concluídas", como no PDF. Vale só nessa chegada: no app, o Histórico
  // sempre abre em "Todas".
  document.addEventListener('DOMContentLoaded', function () {
    const filtro = sessionStorage.getItem('lite_teste_filtro');
    if (!filtro || !/historico-viagens\.html$/.test(location.pathname)) return;
    sessionStorage.removeItem('lite_teste_filtro');
    const chip = document.querySelector('.chip-filtro[data-filtro="' + filtro + '"]');
    if (chip) chip.click();
  });

  const achar = function (t, id) { return b[t].find(function (x) { return x.id === Number(id) || x.id === id; }); };
  const nomeDe = function (id) { return (achar('perfil', id) || {}).nome || 'Pessoa'; };
  const lugarDe = function (id) { return (achar('lugar', id) || {}).nome || '?'; };
  function erroDoBanco(frase, mais) { const e = new Error(frase); return Object.assign(e, { code: 'P0001' }, mais); }

  // ---------- Quem vê o quê (o mesmo resultado das regras do banco) ----------
  const bloqueados = function () { return b.bloqueio.map(function (x) { return x.quem_bloqueou === EU ? x.quem_foi_bloqueado : x.quem_bloqueou; }); };
  const minhaReserva = function (r) { const v = achar('viagem', r.viagem); return r.passageiro === EU || (v && v.motorista === EU); };
  const REGRAS = {
    reserva: minhaReserva,
    viagem: function (v) { return !bloqueados().includes(v.motorista) || b.reserva.some(function (r) { return r.viagem === v.id && r.passageiro === EU; }); },
    pedido_mural: function (p) { return !bloqueados().includes(p.passageiro); },
    mensagem: function (m) { const r = achar('reserva', m.reserva); return !!r && minhaReserva(r); },
    aviso: function (a) { return a.para_quem === EU; },
    contato: function (c) { return c.perfil === EU; },
    avaliacao: function (a) { return a.quem_avaliou === EU; },
    bloqueio: function (x) { return x.quem_bloqueou === EU; },
    denuncia: function () { return false; }
  };
  function linhas(tabela) {
    if (tabela === 'nota_perfil') {
      return b.perfil.map(function (p) {
        const antes = b.notas_antigas[p.id] || { soma: 0, quantidade: 0 };
        const novas = b.avaliacao.filter(function (a) { return a.quem_foi_avaliado === p.id && !a.antiga; });
        const quantidade = antes.quantidade + novas.length;
        const soma = antes.soma + novas.reduce(function (n, a) { return n + a.estrelas; }, 0);
        return { perfil: p.id, media: Math.round(soma / quantidade * 10) / 10, quantidade: quantidade };
      }).filter(function (n) { return n.quantidade; });
    }
    if (!Array.isArray(b[tabela])) throw Object.assign(new Error('O simulador não tem a tabela ' + tabela), { code: 'TESTE' });
    return b[tabela].filter(REGRAS[tabela] || function () { return true; });
  }

  // ---------- Consultas ----------
  const LIGACOES = {
    viagem: { perfil: 'motorista', veiculo: 'veiculo' },
    reserva: { viagem: 'viagem', perfil: 'passageiro', pedido_mural: 'pedido_mural' },
    pedido_mural: { perfil: 'passageiro' },
    encomenda: { perfil: 'remetente' },
    bloqueio: { perfil: 'quem_foi_bloqueado' }
  };
  // "id, perfil(id, nome), quem:perfil!reserva_passageiro_fkey(id)" vira uma lista de campos
  function lerCampos(texto) {
    const campos = [];
    let nivel = 0, atual = '';
    (texto + ',').split('').forEach(function (c) {
      if (c === '(') nivel++;
      if (c === ')') nivel--;
      if (c === ',' && !nivel) { if (atual.trim()) campos.push(atual.trim()); atual = ''; } else atual += c;
    });
    return campos.map(function (c) {
      const m = /^(?:(\w+)\s*:\s*)?(\w+|\*)(?:!(\w+))?\s*(?:\(([\s\S]*)\))?$/.exec(c);
      if (!m) throw new Error('O simulador não entendeu "' + c + '"');
      return { nome: m[1] || m[2], fonte: m[2], ligacao: m[3], dentro: m[4] === undefined ? null : lerCampos(m[4]) };
    });
  }
  function montar(tabela, linha, campos, filtrosDeDentro) {
    const saida = {};
    campos.forEach(function (c) {
      if (c.fonte === '*' ) { Object.assign(saida, linha); return; }
      if (!c.dentro) { saida[c.nome] = linha[c.fonte] === undefined ? null : linha[c.fonte]; return; }
      const outra = c.fonte;
      const chave = c.ligacao ? c.ligacao.replace(tabela + '_', '').replace('_fkey', '') : (LIGACOES[tabela] || {})[outra];
      if (chave) {
        const alvo = linha[chave] == null ? null : b[outra].find(function (x) { return x.id === linha[chave]; });
        saida[c.nome] = alvo ? montar(outra, alvo, c.dentro) : null;
      } else {
        const volta = LIGACOES[outra][tabela];
        saida[c.nome] = linhas(outra).filter(function (x) { return x[volta] === linha.id; })
          .filter(function (x) { return (filtrosDeDentro || []).filter(function (f) { return f.em === outra; }).every(function (f) { return f.serve(x); }); })
          .map(function (x) { return montar(outra, x, c.dentro); });
      }
    });
    return saida;
  }
  const EH_DATA = /^\d{4}-\d\d-\d\dT/;
  function comparar(x, y) {
    if (EH_DATA.test(x) && EH_DATA.test(y)) return Date.parse(x) - Date.parse(y);
    if (typeof x === 'number' || typeof x === 'boolean') return Number(x) - (y === 'true' ? 1 : y === 'false' ? 0 : Number(y));
    return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
  }
  function condicao(coluna, op, valor) {
    return function (x) {
      const v = x[coluna];
      if (op === 'is') return v === (valor === 'null' ? null : valor) || (valor == null && v == null);
      if (op === 'in') return valor.some(function (y) { return v != null && comparar(v, y) === 0; });
      if (op === 'cs') return String(valor).replace(/[{}]/g, '').split(',').filter(Boolean).map(Number).every(function (n) { return (v || []).includes(n); });
      if (v == null || valor == null) return false;
      const d = comparar(v, valor);
      return op === 'eq' ? d === 0 : op === 'neq' ? d !== 0 : op === 'gt' ? d > 0 : op === 'gte' ? d >= 0 : op === 'lt' ? d < 0 : d <= 0;
    };
  }
  function lerOu(texto) {   // 'a.eq.1,and(b.gt."x",c.lt.2)'
    const partes = [];
    let nivel = 0, aspas = false, atual = '';
    (texto + ',').split('').forEach(function (c) {
      if (c === '"') aspas = !aspas;
      if (!aspas && (c === '(' || c === '{')) nivel++;
      if (!aspas && (c === ')' || c === '}')) nivel--;
      if (c === ',' && !nivel && !aspas) { partes.push(atual); atual = ''; } else atual += c;
    });
    return partes.map(function (p) {
      const e = /^and\(([\s\S]*)\)$/.exec(p);
      if (e) { const todas = lerOu(e[1]); return function (x) { return todas.every(function (f) { return f(x); }); }; }
      const m = /^(\w+)\.(\w+)\.([\s\S]*)$/.exec(p);
      return condicao(m[1], m[2], m[3].replace(/^"|"$/g, ''));
    });
  }

  const espera = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function semSinal() { return { data: null, count: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' } }; }
  function emErro(erro) {
    if (!erro.code) console.error('[Lite Teste]', erro);
    return { data: null, count: null, error: { message: erro.message, details: erro.details || '', hint: '', code: erro.code || 'TESTE' } };
  }

  function Consulta(tabela, deFuncao) {
    const c = { tabela: tabela, acao: 'ler', campos: null, filtros: [], dentro: [], ordem: [], limite: null, uma: null, opcoes: {}, abortada: false };
    const q = {
      fetch: function () { return Promise.reject(new TypeError('Lite Teste: sem rede')); },   // comum.js troca esta função; aqui ela não é usada
      select: function (campos, opcoes) { c.campos = lerCampos(campos || '*'); Object.assign(c.opcoes, opcoes); return q; },
      insert: function (d) { c.acao = 'incluir'; c.dados = d; return q; },
      upsert: function (d, o) { c.acao = 'juntar'; c.dados = d; c.conflito = o && o.onConflict; return q; },
      update: function (d) { c.acao = 'mudar'; c.dados = d; return q; },
      delete: function () { c.acao = 'apagar'; return q; },
      or: function (t) { const l = lerOu(t); c.filtros.push(function (x) { return l.some(function (f) { return f(x); }); }); return q; },
      not: function (col, op, v) { const f = condicao(col, op, v); c.filtros.push(function (x) { return !f(x); }); return q; },
      match: function (o) { Object.keys(o).forEach(function (k) { q.eq(k, o[k]); }); return q; },
      order: function (col, o) { c.ordem.push([col, o && o.ascending === false ? -1 : 1]); return q; },
      limit: function (n) { c.limite = n; return q; },
      range: function (de, ate) { c.de = de; c.limite = ate - de + 1; return q; },
      single: function () { c.uma = 'uma'; return q; },
      maybeSingle: function () { c.uma = 'talvez'; return q; },
      abortSignal: function (s) { if (s) s.addEventListener('abort', function () { c.abortada = true; }); return q; },
      then: function (deu, falhou) { return executar(c, deFuncao).then(deu, falhou); }
    };
    q.catch = function (f) { return q.then(undefined, f); };
    q.finally = function (f) { return executar(c, deFuncao).finally(f); };
    ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'is', 'in'].forEach(function (op) {
      q[op] = function (col, v) {
        const ponto = col.split('.');
        const f = condicao(ponto[ponto.length - 1], op, v);
        if (ponto.length > 1) c.dentro.push({ em: ponto[0], serve: f }); else c.filtros.push(f);
        return q;
      };
    });
    return q;
  }

  async function executar(c, deFuncao) {
    await espera(60 + Math.random() * 60);
    if (c.abortada) return emErro(Object.assign(new Error('AbortError'), { code: '' }));
    if (!navigator.onLine) return semSinal();
    try {
      if (c.tabela === 'alerta_viagem' && localStorage.getItem('lite_teste_falha_alertas') === '1') throw Object.assign(new Error('Falha simulada nos alertas'), { code: 'TESTE' });
      if (c.tabela === 'reserva' && localStorage.getItem('lite_teste_falha_reservas') === '1') throw Object.assign(new Error('Falha simulada nas reservas'), { code: 'TESTE' });
      if (deFuncao) {
        const r = deFuncao();
        if (!r || !r.linhas) return { data: r === undefined ? null : r, error: null, count: null };
        c.prontas = r.linhas;
      }
      const serve = function (x) { return c.filtros.every(function (f) { return f(x); }); };
      let saida;
      if (c.acao === 'ler') {
        saida = (c.prontas || linhas(c.tabela)).filter(serve);
        c.ordem.slice().reverse().forEach(function (o) { saida = saida.slice().sort(function (x, y) { return comparar(x[o[0]], y[o[0]]) * o[1]; }); });
      } else saida = gravar(c, serve);
      const total = saida.length;
      if (c.de) saida = saida.slice(c.de);
      if (c.limite != null) saida = saida.slice(0, c.limite);
      if (c.campos) saida = saida.map(function (x) { return montar(c.tabela, x, c.campos, c.dentro); });
      saida = JSON.parse(JSON.stringify(saida));
      // A cidade e o total de viagens ilustrativos: ninguém pede, porque o banco não tem. Ver dados.js
      if (c.tabela === 'perfil' && c.acao === 'ler') saida.forEach(function (p) { Object.assign(p, b.ilustrativo[p.id]); });
      if (c.uma) {
        if (saida.length > 1 || (c.uma === 'uma' && !saida.length)) throw Object.assign(new Error('linhas demais ou nenhuma'), { code: 'PGRST116' });
        return { data: saida[0] || null, error: null, count: null };
      }
      return { data: c.opcoes.head ? null : c.acao !== 'ler' && !c.campos ? null : saida, error: null, count: c.opcoes.count ? total : null };
    } catch (erro) { return emErro(erro); }
  }

  const PADROES = {
    alerta_viagem: function () { return { dono: EU, origem: null, data: null, criado_em: agoraISO() }; },
    pedido_mural: function () { return { situacao: 'aberto', criado_em: agoraISO(), observacoes: null, leva_carga: false }; },
    avaliacao: function () { return { encomenda: null, criada_em: agoraISO() }; },
    bloqueio: function () { return { criado_em: agoraISO() }; },
    viagem: function () { return { cancelada_em: null, criada_em: agoraISO(), paradas: [] }; }
  };
  const UNICAS = { veiculo: ['dono'], contato: ['perfil'], aviso_preferencia: ['pessoa'], bloqueio: ['quem_bloqueou', 'quem_foi_bloqueado'], avaliacao: ['reserva', 'quem_avaliou'] };
  function gravar(c, serve) {
    if (!Array.isArray(b[c.tabela])) throw Object.assign(new Error('O simulador não grava em ' + c.tabela), { code: 'TESTE' });
    let saida = [];
    if (c.acao === 'mudar') { saida = linhas(c.tabela).filter(serve); saida.forEach(function (x) { Object.assign(x, c.dados); }); }
    else if (c.acao === 'apagar') { saida = linhas(c.tabela).filter(serve); b[c.tabela] = b[c.tabela].filter(function (x) { return !saida.includes(x); }); }
    else [].concat(c.dados).forEach(function (d) {
      const chaves = c.conflito ? c.conflito.split(',') : UNICAS[c.tabela] || ['id'];
      const igual = b[c.tabela].find(function (x) { return chaves.every(function (k) { return d[k] !== undefined && x[k] === d[k]; }); });
      if (igual && c.acao === 'incluir') throw Object.assign(new Error('duplicate key value'), { code: '23505' });
      if (igual) { Object.assign(igual, d); saida.push(igual); return; }
      if (c.tabela === 'avaliacao') conferirAvaliacao(d);
      const nova = Object.assign({}, PADROES[c.tabela] ? PADROES[c.tabela]() : {}, d);
      if (nova.id === undefined && !['contato', 'bloqueio', 'aviso_preferencia'].includes(c.tabela)) nova.id = ++b.seguinte;
      b[c.tabela].push(nova);
      saida.push(nova);
    });
    guardar();
    return saida;
  }
  // 24 horas a 8 dias, uma nota por autor e reserva, só entre quem viajou junto (banco/09 e 24)
  function conferirAvaliacao(d) {
    const r = achar('reserva', d.reserva);
    const v = r && achar('viagem', r.viagem);
    const saiu = v && Date.parse(v.data_hora);
    const outra = v && (v.motorista === EU ? r.passageiro : v.motorista);
    const pode = v && r.situacao === 'aceita' && !v.cancelada_em && d.quem_avaliou === EU && d.quem_foi_avaliado === outra &&
      Date.now() >= saiu + 24 * 3600000 && Date.now() <= saiu + 8 * 86400000 && d.estrelas >= 1 && d.estrelas <= 5;
    if (!pode) throw Object.assign(new Error('new row violates row-level security policy'), { code: '42501' });
  }

  // ---------- Ao vivo ----------
  const canais = [];
  function aoVivo(tabela, evento, nova) {
    canais.forEach(function (canal) {
      canal.ouvintes.forEach(function (o) {
        if (o.tipo !== 'postgres_changes' || o.filtro.table !== tabela || (o.filtro.event !== '*' && o.filtro.event !== evento)) return;
        const f = /^(\w+)=eq\.(.+)$/.exec(o.filtro.filter || '');
        if (f && String(nova[f[1]]) !== f[2]) return;
        o.fazer({ eventType: evento, new: Object.assign({}, nova), old: {} });
      });
    });
  }
  function canal(nome) {
    const c = { topic: nome, state: 'closed', ouvintes: [],
      on: function (tipo, filtro, fazer) { c.ouvintes.push({ tipo: tipo, filtro: filtro, fazer: fazer }); return c; },
      subscribe: function (aviso) {
        canais.push(c);
        setTimeout(function () {
          c.state = 'joined';
          if (aviso) aviso('SUBSCRIBED');
          c.ouvintes.forEach(function (o) { if (o.tipo === 'system') o.fazer({ status: 'ok' }); });
        }, 80);
        return c;
      },
      unsubscribe: function () { canais.splice(canais.indexOf(c), 1); c.state = 'closed'; return Promise.resolve('ok'); } };
    return c;
  }

  // ---------- Conversas (banco/41 e 42) ----------
  function outraDa(r) { const v = achar('viagem', r.viagem); return v.motorista === EU ? r.passageiro : v.motorista; }
  function ultimaDa(id) { return b.mensagem.filter(function (m) { return m.reserva === id; }).pop() || null; }
  function lidaAte(id) { return (b.leitura_conversa.find(function (l) { return l.reserva === id && l.pessoa === EU; }) || {}).lida_ate || 0; }
  function resumos() {
    return b.reserva.filter(minhaReserva).map(function (r) {
      const v = achar('viagem', r.viagem), ultima = ultimaDa(r.id), lida = lidaAte(r.id);
      const aberta = r.situacao === 'aceita' && !v.cancelada_em && Date.parse(v.data_hora) >= Date.now() - 2 * 86400000;
      return { r: r, v: v, ultima: ultima, lida: lida, grupo: !aberta ? 2 : Date.parse(v.data_hora) > Date.now() ? 0 : 1,
        nao: b.mensagem.filter(function (m) { return m.reserva === r.id && m.id > lida && m.autor !== EU; }).length,
        conferencia: (ultima ? ultima.id : 0) * 31 + lida * 7 + r.id + r.situacao.length };
    }).filter(function (x) { return x.ultima || (x.r.situacao === 'aceita' && Date.parse(x.v.data_hora) > Date.now() - 60 * 86400000); });
  }
  function totais(todos) {
    return { total: todos.reduce(function (n, x) { return n + x.nao; }, 0), marca: todos.reduce(function (n, x) { return n + x.conferencia; }, 0) };
  }
  function motivo(id) {
    const r = achar('reserva', id);
    if (!r) return 'Essa reserva não existe mais.';
    const v = achar('viagem', r.viagem);
    if (!minhaReserva(r)) return 'Você não faz parte dessa reserva.';
    if (r.situacao !== 'aceita') return 'A conversa só funciona com a reserva aceita.';
    if (v.cancelada_em) return 'Essa viagem foi cancelada.';
    if (Date.parse(v.data_hora) < Date.now() - 2 * 86400000) return 'Essa viagem já passou. A conversa ficou só para ler.';
    return null;
  }
  function novaMensagem(reserva, autor, texto, foto) {
    const m = { id: ++b.seguinte, reserva: reserva, autor: autor, texto: texto, foto: foto || null, criada_em: agoraISO() };
    b.mensagem.push(m);
    guardar();
    setTimeout(function () {
      aoVivo('mensagem', 'INSERT', m);
      aoVivo('leitura_conversa', 'UPDATE', { reserva: reserva, pessoa: EU, ultima: m.id, lida_ate: lidaAte(reserva) });
    }, 30);
    return m;
  }
  function avisar(tipo, texto, link) {
    const a = { id: ++b.seguinte, para_quem: EU, tipo: tipo, texto: texto, link: link, lido: false, criado_em: agoraISO() };
    b.aviso.push(a);
    guardar();
    setTimeout(function () { aoVivo('aviso', 'INSERT', a); }, 30);
  }

  // ---------- Reservas (banco/31, 32 e 39) ----------
  function reservaAberta(id) {
    const r = achar('reserva', id);
    if (!r) throw erroDoBanco('Essa reserva não existe.');
    if (!minhaReserva(r)) throw erroDoBanco('Essa reserva não é sua.');
    const v = achar('viagem', r.viagem);
    return { r: r, v: v, lado: v.motorista === EU ? 'motorista' : 'passageiro', pd: r.pedido_mural ? achar('pedido_mural', r.pedido_mural) : null };
  }
  function aceitar(r, v, pd) {
    if (v.cancelada_em) throw erroDoBanco('Essa viagem foi cancelada.');
    if (Date.parse(v.data_hora) < Date.now()) throw erroDoBanco('Essa viagem já saiu.');
    if (pd && pd.situacao !== 'aberto') throw erroDoBanco('Esse pedido já foi confirmado com outra pessoa.');
    if (r.vagas > v.vagas_livres) throw erroDoBanco('Não há mais vagas suficientes. Sobraram ' + v.vagas_livres + '.');
    v.vagas_livres -= r.vagas;
    r.situacao = 'aceita';
    if (pd) pd.situacao = 'atendido';
  }
  const caminhoDa = function (v) { return [v.origem].concat(v.paradas || [], [v.destino]); };
  const rotaDe = function (x, y) { return b.rota.find(function (r) { return r.lugar_a === Math.min(x, y) && r.lugar_b === Math.max(x, y); }); };
  const semAcento = function (t) { return String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
  function busca(tabela, texto) {
    const procura = semAcento(texto).split(/\s*(?:→|->|\bpara\b|\ba\b|\s)\s*/).filter(function (p) { return p.length > 1; });
    return { linhas: linhas(tabela).filter(function (x) {
      const onde = semAcento(caminhoDa(x).map(lugarDe).join(' '));
      return procura.every(function (p) { return onde.includes(p); });
    }) };
  }

  const FUNCOES = {
    meu_perfil: function () { return { linhas: b.perfil.filter(function (p) { return p.id === EU; }) }; },
    buscar_viagens: function (p) { return busca('viagem', p.p_texto); },
    buscar_pedidos: function (p) { return busca('pedido_mural', p.p_texto); },
    preco_sugerido: function (p) {
      const r = rotaDe(p.p_origem, p.p_destino);
      return r ? [{ distancia_km: r.distancia_km, sugerido: Math.max(1, Math.round(r.distancia_km * 0.3)), rota_conhecida: true }] : [];
    },
    rota_conhecida_da_viagem: function (p) { const v = achar('viagem', p.p_viagem); return !!(v && rotaDe(v.origem, v.destino)); },
    rota_conhecida_do_trecho: function (p) { const x = achar('pedido_mural', p.p_pedido); return !!(x && rotaDe(x.origem, x.destino)); },
    minhas_nao_lidas: function () { return totais(resumos()); },
    minhas_conversas: function (p) {
      const todos = resumos();
      const servem = todos.filter(function (x) { return (!p.p_so || p.p_so.includes(x.r.id)) && !(p.p_fora || []).includes(x.r.id); })
        .sort(function (x, y) {
          return x.grupo - y.grupo || (x.grupo === 0 ? Date.parse(x.v.data_hora) - Date.parse(y.v.data_hora) : 0) ||
            ((y.ultima || {}).id || 0) - ((x.ultima || {}).id || 0);
        });
      const pagina = servem.slice(0, p.p_limite || 40);
      return Object.assign(totais(todos), { mais: servem.length > pagina.length, conversas: pagina.map(function (x) {
        const pd = x.r.pedido_mural && achar('pedido_mural', x.r.pedido_mural);
        return { reserva: { id: x.r.id, situacao: x.r.situacao, vagas: x.r.vagas, valor_proposto: x.r.valor_proposto, origem: x.r.origem, destino: x.r.destino,
            pedido: pd ? { origem: pd.origem, destino: pd.destino } : null }, viagem: Object.assign({}, x.v),
          outra: montar('x', achar('perfil', outraDa(x.r)), lerCampos('id, nome, foto')), ultima: x.ultima, lida_ate: x.lida, nao_lidas: x.nao, conferencia: x.conferencia };
      }) });
    },
    marcar_conversa_lida: function (p) {
      const antes = lidaAte(p.p_reserva);
      const pulou = b.mensagem.some(function (m) { return m.reserva === p.p_reserva && m.autor !== EU && m.id > antes && m.id < (p.p_desde || 0); });
      const ate = Math.max.apply(null, [0].concat(b.mensagem.filter(function (m) { return m.reserva === p.p_reserva && m.id <= p.p_ate; }).map(function (m) { return m.id; })));
      if (!pulou && ate > antes) {
        let l = b.leitura_conversa.find(function (x) { return x.reserva === p.p_reserva && x.pessoa === EU; });
        if (!l) b.leitura_conversa.push(l = { reserva: p.p_reserva, pessoa: EU });
        l.lida_ate = ate;
        // O aviso dessa conversa também sai do sino, como no banco
        if (!resumos().find(function (x) { return x.r.id === p.p_reserva; }).nao) {
          b.aviso.forEach(function (a) { if (a.link === 'conversa.html?reserva=' + p.p_reserva) a.lido = true; });
        }
        guardar();
      }
      return FUNCOES.minhas_conversas({ p_so: [p.p_reserva] });
    },
    motivo_sem_conversa: function (p) { return motivo(p.p_reserva); },
    aviso_da_conversa: function () { return null; },
    enviar_mensagem: function (p) {
      const texto = String(p.p_texto || '').trim();
      const porque = motivo(p.p_reserva);
      if (porque) throw erroDoBanco(porque);
      if (!texto && !p.p_foto) throw erroDoBanco('Escreva a mensagem.');
      if (texto.length > 500) throw erroDoBanco('Mensagem muito grande (no máximo 500 letras).');
      const janela = b.mensagem.filter(function (m) {
        return m.autor === EU && Date.parse(m.criada_em) > Date.now() - 300000 && (!b.livre_desde || m.criada_em > b.livre_desde); });
      if (janela.length >= 40) {
        const falta = Math.max(1, Date.parse(janela[janela.length - 40].criada_em) + 300000 - Date.now());
        const s = Math.ceil(falta / 1000);
        throw erroDoBanco('Você atingiu 40 mensagens em 5 minutos. Pode enviar de novo em ' + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') + '.',
          { details: JSON.stringify({ motivo: 'limite_de_mensagens', falta_ms: falta }) });
      }
      const m = novaMensagem(p.p_reserva, EU, texto, p.p_foto);
      const resposta = b.agenda.some(function (a) { return a.tipo === 'responder' && a.reserva === p.p_reserva; });
      if (!resposta) b.agenda.push({ tipo: 'responder', reserva: p.p_reserva, em: Date.now() + 4000 });
      guardar();
      return m.id;
    },
    aceitar_reserva: function (p) {
      const x = reservaAberta(p.p_reserva), r = x.r;
      const igual = r.valor_proposto === p.p_valor && r.vagas === p.p_vagas &&
        (r.origem || (x.pd && x.pd.origem) || x.v.origem) === p.p_origem && (r.destino || (x.pd && x.pd.destino) || x.v.destino) === p.p_destino;
      if (r.situacao === 'aceita' && r.proposto_por !== x.lado && igual) return 'aceita';
      if (!['pendente', 'contraproposta'].includes(r.situacao)) throw erroDoBanco('Essa proposta não está mais aberta. Veja a situação em Minhas viagens.');
      if (!igual || r.proposto_por === x.lado) throw erroDoBanco('A proposta mudou. Confira o valor e o trecho antes de confirmar.');
      aceitar(r, x.v, x.pd);
      guardar();
      return 'aceita';
    },
    responder_reserva: function (p) {
      const x = reservaAberta(p.p_reserva), r = x.r;
      if (!['pendente', 'contraproposta'].includes(r.situacao)) throw erroDoBanco('Essa reserva já foi respondida.');
      if (r.proposto_por === x.lado) throw erroDoBanco('Agora é a vez da outra pessoa responder.');
      if (p.p_acao === 'recusar') r.situacao = 'recusada';
      else if (p.p_acao === 'contraproposta') {
        if (r.contrapropostas_feitas >= 1) throw erroDoBanco('Já houve uma contraproposta. Agora é aceitar ou recusar.');
        if (p.p_valor == null || p.p_valor < 0) throw erroDoBanco('Escreva o novo valor.');
        Object.assign(r, { valor_proposto: p.p_valor, proposto_por: x.lado, contrapropostas_feitas: 1, situacao: 'contraproposta' });
        b.agenda.push({ tipo: 'aceitar', reserva: r.id, em: Date.now() + 8000 });
      } else aceitar(r, x.v, x.pd);
      guardar();
      return r.situacao;
    },
    cancelar_reserva: function (p) {
      const x = reservaAberta(p.p_reserva), r = x.r;
      if (!['pendente', 'contraproposta', 'aceita'].includes(r.situacao)) throw erroDoBanco('Essa reserva já foi encerrada.');
      if (Date.parse(x.v.data_hora) < Date.now()) throw erroDoBanco('A viagem já saiu. Se a outra pessoa não apareceu, use "Não apareceu".');
      if (r.situacao === 'aceita') { x.v.vagas_livres = Math.min(x.v.vagas_total, x.v.vagas_livres + r.vagas); if (x.pd) x.pd.situacao = 'aberto'; }
      Object.assign(r, { situacao: 'cancelada', cancelada_por: EU, cancelada_em: agoraISO() });
      guardar();
      return 'cancelada';
    },
    cancelar_viagem: function (p) {
      const v = achar('viagem', p.p_viagem);
      if (!v || v.motorista !== EU) throw erroDoBanco('Essa viagem não é sua.');
      if (v.cancelada_em) throw erroDoBanco('Essa viagem já foi cancelada.');
      v.cancelada_em = agoraISO();
      b.reserva.forEach(function (r) { if (r.viagem === v.id && ['pendente', 'contraproposta', 'aceita'].includes(r.situacao)) Object.assign(r, { situacao: 'cancelada', cancelada_por: EU, cancelada_em: agoraISO() }); });
      guardar();
      return 'cancelada';
    },
    marcar_nao_apareceu: function (p) { const x = reservaAberta(p.p_reserva); Object.assign(x.r, { situacao: 'nao_apareceu', faltou: outraDa(x.r) }); guardar(); return 'ok'; },
    pedir_vaga: function (p) {
      const v = achar('viagem', p.p_viagem);
      if (!v || bloqueados().includes(v.motorista)) throw erroDoBanco('Essa viagem não existe mais.');
      if (v.motorista === EU) throw erroDoBanco('Essa viagem é sua.');
      if (v.cancelada_em) throw erroDoBanco('Essa viagem foi cancelada.');
      if (Date.parse(v.data_hora) < Date.now()) throw erroDoBanco('Essa viagem já saiu.');
      if (!(p.p_vagas >= 1 && p.p_vagas <= 4)) throw erroDoBanco('Peça de 1 a 4 vagas.');
      if (p.p_vagas > v.vagas_livres) throw erroDoBanco('Só sobraram ' + v.vagas_livres + ' vaga(s) nessa viagem.');
      if (p.p_valor == null && rotaDe(v.origem, v.destino)) throw erroDoBanco('Escreva o valor por vaga.');
      if (b.reserva.some(function (r) { return r.viagem === v.id && r.passageiro === EU && ['pendente', 'contraproposta', 'aceita'].includes(r.situacao); })) {
        throw erroDoBanco('Você já tem uma reserva nessa viagem. Veja em Minhas viagens.');
      }
      const r = { id: ++b.seguinte, viagem: v.id, passageiro: EU, pedido_mural: null, vagas: p.p_vagas, valor_proposto: p.p_valor, proposto_por: 'passageiro',
        contrapropostas_feitas: 0, situacao: 'pendente', cancelada_por: null, cancelada_em: null, faltou: null, observacoes: p.p_observacoes || null,
        origem: p.p_origem || v.origem, destino: p.p_destino || v.destino, criada_em: agoraISO() };
      b.reserva.push(r);
      b.agenda.push({ tipo: 'aceitar', reserva: r.id, em: Date.now() + 12000 });
      guardar();
      return r.id;
    },
    oferecer_vaga: function (p) {
      const v = achar('viagem', p.p_viagem), pd = achar('pedido_mural', p.p_pedido);
      if (!v || v.motorista !== EU || !pd) throw erroDoBanco('Essa viagem ou esse pedido não existe mais.');
      if (pd.vagas > v.vagas_livres) throw erroDoBanco('Não há vagas suficientes nessa viagem.');
      const r = { id: ++b.seguinte, viagem: v.id, passageiro: pd.passageiro, pedido_mural: pd.id, vagas: pd.vagas, valor_proposto: p.p_valor, proposto_por: 'motorista',
        contrapropostas_feitas: 0, situacao: 'pendente', cancelada_por: null, cancelada_em: null, faltou: null, observacoes: null,
        origem: pd.origem, destino: pd.destino, criada_em: agoraISO() };
      b.reserva.push(r);
      b.agenda.push({ tipo: 'aceitar', reserva: r.id, em: Date.now() + 12000 });
      guardar();
      return r.id;
    },
    publicar_viagem: function (p) {
      const antes = b.viagem.find(function (v) { return v.envio === p.p_envio; });
      if (antes) return { id: antes.id, repetida: true, igual: true, cancelada: !!antes.cancelada_em };
      const vei = b.veiculo.find(function (x) { return x.dono === EU; });
      Object.assign(vei, { tipo: p.p_veiculo_tipo, modelo: p.p_veiculo_modelo, cor: p.p_veiculo_cor });
      const v = { id: ++b.seguinte, envio: p.p_envio, motorista: EU, veiculo: vei.id, origem: p.p_origem, destino: p.p_destino, paradas: p.p_paradas || [], data_hora: p.p_data_hora,
        vagas_total: p.p_vagas, vagas_livres: p.p_vagas, ponto_encontro: p.p_ponto_encontro, preco_vaga: p.p_preco, leva_carga: !!p.p_leva_carga, observacoes: p.p_observacoes,
        cancelada_em: null, criada_em: agoraISO() };
      b.viagem.push(v);
      guardar();
      return { id: v.id, repetida: false, igual: true, cancelada: false };
    },
    denunciar: function (p) { b.denuncia.push({ id: ++b.seguinte, quem_foi_denunciado: p.p_pessoa, motivo: p.p_motivo, viagem: p.p_viagem }); guardar(); return null; },
    telefone_de: function (p) { return (b.contato.find(function (c) { return c.perfil === p.outra; }) || {}).telefone_whatsapp || null; },
    criar_lugar: function (p) { const l = { id: ++b.seguinte, nome: p.p_nome, tipo: 'povoado', cidade_de_referencia: p.p_cidade, latitude: null, longitude: null }; b.lugar.push(l); guardar(); return l.id; },
    guardar_distancias_do_lugar: function () { return null; }
  };

  // ---------- O que a outra pessoa faz sozinha, alguns segundos depois ----------
  const RESPOSTAS = ['Combinado!', 'Certo, já anotei.', 'Pode deixar.', 'Tudo bem, até já.'];
  setInterval(function () {
    if (!navigator.onLine || !b.agenda.length) return;
    const vez = b.agenda.filter(function (a) { return a.em <= Date.now() || a.em > Date.now() + 60000; });
    if (!vez.length) return;
    b.agenda = b.agenda.filter(function (a) { return !vez.includes(a); });
    guardar();
    vez.forEach(function (a) {
      const r = achar('reserva', a.reserva);
      if (!r) return;
      const outra = outraDa(r);
      if (a.tipo === 'responder') novaMensagem(r.id, outra, RESPOSTAS[b.seguinte % RESPOSTAS.length]);
      if (a.tipo === 'aceitar' && ['pendente', 'contraproposta'].includes(r.situacao)) {
        const v = achar('viagem', r.viagem);
        try { aceitar(r, v, r.pedido_mural && achar('pedido_mural', r.pedido_mural)); } catch (erro) { console.log(erro); r.situacao = 'recusada'; }
        guardar();
        avisar('reserva_' + r.situacao, (r.situacao === 'aceita' ? nomeDe(outra).split(' ')[0] + ' aceitou. Reserva confirmada: ' : 'A reserva foi recusada: ') + lugarDe(v.origem) + ' → ' + lugarDe(v.destino) + '.', 'minhas-viagens.html');
      }
    });
  }, 1000);
  LiteTeste.mensagemDaAna = function () {
    const r = b.reserva.find(function (x) { return x.situacao === 'aceita' && outraDa(x) === LiteTeste.eu.replace(/1$/, '2') && !motivo(x.id); });
    if (!r) return false;
    novaMensagem(r.id, outraDa(r), 'Cheguei no ponto de encontro.');
    avisar('mensagem', 'Ana mandou mensagem: "Cheguei no ponto de encontro."', 'conversa.html?reserva=' + r.id);
    return true;
  };

  // ---------- Fotos ----------
  const paraTexto = function (blob) { return new Promise(function (r) { const l = new FileReader(); l.onload = function () { r(l.result); }; l.readAsDataURL(blob); }); };
  function gavetaDeFotos(balde) {
    return {
      upload: async function (nome, blob) { if (!navigator.onLine) return semSinal(); b.arquivos[balde + '/' + nome] = await paraTexto(blob); guardar(); return { data: { path: nome }, error: null }; },
      remove: async function (nomes) {
        const foram = nomes.filter(function (n) { return b.arquivos[balde + '/' + n] && !b.mensagem.some(function (m) { return m.foto === n; }); });
        foram.forEach(function (n) { delete b.arquivos[balde + '/' + n]; });
        guardar();
        return { data: foram.map(function (n) { return { name: n }; }), error: null };
      },
      list: async function () { return { data: [], error: null }; },
      createSignedUrl: async function (nome) {
        const f = b.arquivos[balde + '/' + nome];
        return f ? { data: { signedUrl: f }, error: null } : { data: null, error: { message: 'não achei a foto', code: '404' } };
      },
      getPublicUrl: function (nome) { return { data: { publicUrl: b.arquivos[balde + '/' + nome] || 'icons/sem-foto.svg' } }; }
    };
  }
  // comum.js baixa as fotos do app por fetch, no endereço do banco: aqui elas saem dos arquivos do teste
  const fetchFechado = window.fetch;
  window.fetch = function (endereco, opcoes) {
    const m = /^https:\/\/simulador\.invalid\/storage\/v1\/object\/authenticated\/([^?]+)/.exec(String(endereco));
    if (!m) return fetchFechado(endereco, opcoes);
    const f = b.arquivos[m[1]];
    return f ? fetchFechado(f) : Promise.resolve(new Response('', { status: 404 }));
  };

  // ---------- A porta de entrada que o app conhece ----------
  window.supabase = { createClient: function () {
    const ouvintes = [];
    const sessao = function () { try { return JSON.parse(localStorage.getItem('sb-simulador-auth-token') || 'null'); } catch (erro) { return null; } };
    return {
      from: function (tabela) { return Consulta(tabela); },
      rpc: function (nome, valores) {
        if (!FUNCOES[nome]) return Consulta('nada', function () { throw erroDoBanco('Esta parte não faz parte do teste das 13 telas.'); });
        const tabela = { meu_perfil: 'perfil', buscar_viagens: 'viagem', buscar_pedidos: 'pedido_mural' }[nome] || 'nada';
        return Consulta(tabela, function () { return FUNCOES[nome](valores || {}); });
      },
      auth: {
        getSession: async function () { return { data: { session: sessao() }, error: null }; },
        getUser: async function () { return { data: { user: (sessao() || {}).user || null }, error: null }; },
        onAuthStateChange: function (f) { ouvintes.push(f); setTimeout(function () { f('INITIAL_SESSION', sessao()); }); return { data: { subscription: { unsubscribe: function () {} } } }; },
        signInWithOAuth: async function (p) {
          LiteTeste.entrar();
          location.replace((p && p.options && p.options.redirectTo) || 'entrar.html');
          return { data: {}, error: null };
        },
        signOut: async function () { LiteTeste.sair(); ouvintes.forEach(function (f) { f('SIGNED_OUT', null); }); return { error: null }; }
      },
      storage: { from: gavetaDeFotos },
      functions: { invoke: async function () { return { data: null, error: { message: 'As notificações do celular ficam fora do teste.' } }; } },
      channel: canal,
      removeChannel: function (c) { return c.unsubscribe(); },
      removeAllChannels: function () { canais.length = 0; return Promise.resolve([]); },
      realtime: { onHeartbeat: function () {}, isConnected: function () { return true; }, connect: function () {}, disconnect: function () { return Promise.resolve(); }, sendHeartbeat: function () {} }
    };
  } };
})();
