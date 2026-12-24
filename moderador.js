// Painel do moderador: denúncias (arquivar, avisar, suspender), contas suspensas,
// preço por km, lugares e rotas. Só abre para quem tem "eh_moderador" no perfil.

const $ = function (id) { return document.getElementById(id); };
const MOTIVOS = { comportamento: 'Comportamento ruim', golpe: 'Golpe ou cobrança errada', perfil_falso: 'Perfil falso', outro: 'Outro motivo' };
const AVISO_PADRAO = 'O moderador recebeu reclamações sobre você. Siga as regras do app para não ter a conta suspensa.';

let eu = null;
let lugares = [];

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    if (!eu.perfil.eh_moderador) {
      $('carregando').textContent = 'Esta tela é só para o moderador.';
      return;
    }
    await carregarTudo();
    $('conteudo').hidden = false;
    $('carregando').hidden = true;
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar.';
    mostrarErro(erro);
  }
})();

async function carregarTudo() {
  lugares = await carregarLugares();
  await Promise.all([carregarDenuncias(), carregarSuspensos(), carregarFuncoes(), carregarFaltas(),
    carregarRegistro(), carregarPreco(), carregarRotas()]);
  mostrarLugares();
}

function nomeDoLugar(id) {
  const l = lugares.find(function (x) { return x.id === id; });
  return l ? l.nome : '?';
}

function quando(data) {
  return new Date(data).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
}

function cartaoDaPessoa(pessoa, legenda) {
  const li = document.createElement('li');
  li.className = 'cartao';
  const a = document.createElement('a');
  a.className = 'cartao-pessoa';
  a.href = 'perfil.html?id=' + pessoa.id;
  const foto = document.createElement('img');
  foto.className = 'foto-pequena';
  porFoto(foto, pessoa.foto);
  foto.alt = '';
  const nomes = document.createElement('span');
  const nome = document.createElement('strong');
  nome.textContent = pessoa.nome;
  const sub = document.createElement('small');
  sub.textContent = legenda;
  nomes.appendChild(nome);
  nomes.appendChild(sub);
  a.appendChild(foto);
  a.appendChild(nomes);
  li.appendChild(a);
  return li;
}

function botao(rotulo, classe, acao) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = classe;
  b.textContent = rotulo;
  b.addEventListener('click', acao);
  return b;
}

async function moderar(pessoa, acao, texto, mensagem) {
  if (!navigator.onLine) { await mostrarAviso('Sem internet', 'Precisa de internet para fazer isso.'); return; }
  try {
    const { error } = await banco.rpc('moderar', { p_pessoa: pessoa.id, p_acao: acao, p_texto: texto || null });
    if (error) throw error;
    await mostrarAviso('Pronto', mensagem);
  } catch (erro) {
    await mostrarErro(erro);
  }
  await Promise.all([carregarDenuncias(), carregarSuspensos()]);
}

// ---------- Pedir o motivo (flags e "Não apareceu" sempre ficam no registro) ----------
function pedirMotivo(titulo, explicacao) {
  return new Promise(function (resolver) {
    const fundo = document.createElement('div');
    fundo.className = 'aviso';
    fundo.setAttribute('role', 'dialog');
    fundo.setAttribute('aria-modal', 'true');
    fundo.setAttribute('aria-labelledby', 'motivo-titulo');
    fundo.innerHTML = '<form class="aviso-caixa formulario" novalidate>' +
      '<h2 id="motivo-titulo"></h2><p data-explicacao></p>' +
      '<label class="campo"><span>Motivo</span><input id="motivo-texto" type="text" maxlength="300" autocomplete="off"></label>' +
      '<p class="erro-texto" role="alert"></p>' +
      '<button type="submit" class="botao-ok">Confirmar</button>' +
      '<button type="button" class="botao-secundario" data-sair>Voltar</button></form>';
    fundo.querySelector('h2').textContent = titulo;
    fundo.querySelector('[data-explicacao]').textContent = explicacao;
    document.body.appendChild(fundo);
    const soltarFoco = prenderFoco(fundo);
    const campo = fundo.querySelector('#motivo-texto');
    campo.focus();
    fundo.querySelector('[data-sair]').addEventListener('click', function () { fundo.remove(); soltarFoco(); resolver(null); });
    fundo.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      const motivo = campo.value.trim();
      if (motivo.length < 3) { fundo.querySelector('.erro-texto').textContent = 'Escreva o motivo.'; return; }
      fundo.remove();
      soltarFoco();
      resolver(motivo);
    });
  });
}

// ---------- Funções do app (flags) ----------

async function carregarFuncoes() {
  const { data, error } = await banco.from('funcionalidade').select('nome, ligada, descricao, mudada_em').order('nome');
  const lista = $('lista-funcoes');
  lista.innerHTML = '';
  if (error) { console.log(error); return; }   // tabela ainda não existe (SQL 27 não rodou)
  data.forEach(function (f) {
    const li = document.createElement('li');
    li.className = 'cartao';
    const nome = document.createElement('p');
    nome.className = 'cartao-rota';
    nome.textContent = f.descricao;
    const estado = document.createElement('p');
    estado.className = 'cartao-info';
    estado.textContent = (f.ligada ? 'Ligada' : 'Desligada') + ' desde ' + quando(f.mudada_em);
    li.appendChild(nome);
    li.appendChild(estado);
    li.appendChild(botao(f.ligada ? 'Desligar' : 'Ligar', f.ligada ? 'botao-perigo' : 'botao-secundario', async function () {
      const motivo = await pedirMotivo(f.ligada ? 'Desligar?' : 'Ligar?', f.descricao);
      if (!motivo) return;
      const { error: e } = await banco.rpc('mudar_funcionalidade', { p_nome: f.nome, p_ligada: !f.ligada, p_motivo: motivo });
      if (e) { mostrarErro(e); return; }
      await mostrarAviso('Pronto', f.ligada ? 'Desligada. Some do app de todo mundo.' : 'Ligada. Aparece no app de todo mundo.');
      await Promise.all([carregarFuncoes(), carregarRegistro()]);
    }));
    lista.appendChild(li);
  });
}

// ---------- "Não apareceu" ----------

async function carregarFaltas() {
  const { data, error } = await banco.rpc('lista_nao_apareceu');
  const lista = $('lista-faltas');
  lista.innerHTML = '';
  if (error) { console.log(error); $('sem-faltas').hidden = false; return; }
  data.forEach(function (f) {
    const li = document.createElement('li');
    li.className = 'cartao';
    const rota = document.createElement('p');
    rota.className = 'cartao-rota';
    rota.textContent = nomeDoLugar(f.origem) + ' → ' + nomeDoLugar(f.destino) + ' · ' + quando(f.data_hora);
    const quem = document.createElement('p');
    quem.className = 'cartao-info';
    quem.textContent = 'Motorista: ' + (f.motorista_nome || 'conta excluída') + ' · Passageiro: ' +
      (f.passageiro_nome || 'conta excluída') + ' · Marcado que faltou: ' + (f.faltou_nome || '?');
    li.appendChild(rota);
    li.appendChild(quem);
    li.appendChild(botao('Desfazer "Não apareceu"', 'botao-secundario', async function () {
      const motivo = await pedirMotivo('Desfazer "Não apareceu"?',
        'A reserva volta a ficar confirmada e não conta mais como falta de ' + (f.faltou_nome || 'ninguém') + '.');
      if (!motivo) return;
      const { error: e } = await banco.rpc('desfazer_nao_apareceu', { p_reserva: f.reserva, p_motivo: motivo });
      if (e) { mostrarErro(e); return; }
      await mostrarAviso('Pronto', 'Desfeito. Ficou no registro.');
      await Promise.all([carregarFaltas(), carregarRegistro()]);
    }));
    lista.appendChild(li);
  });
  $('sem-faltas').hidden = data.length > 0;
}

// ---------- Registro do moderador (últimas 20 ações) ----------

const NOMES_DAS_ACOES = { mudar_funcionalidade: 'Função do app', desfazer_nao_apareceu: 'Desfez "Não apareceu"' };

async function carregarRegistro() {
  const { data, error } = await banco.from('registro_moderacao')
    .select('quando, acao, alvo, antes, depois, motivo').order('quando', { ascending: false }).limit(20);
  const lista = $('lista-registro');
  lista.innerHTML = '';
  if (error) { console.log(error); $('sem-registro').hidden = false; return; }
  data.forEach(function (r) {
    const li = document.createElement('li');
    li.className = 'cartao';
    const titulo = document.createElement('p');
    titulo.className = 'cartao-rota';
    titulo.textContent = (NOMES_DAS_ACOES[r.acao] || r.acao) + ' · ' + new Date(r.quando).toLocaleString('pt-BR',
      { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const detalhe = document.createElement('p');
    detalhe.className = 'cartao-info';
    detalhe.textContent = r.alvo + ': ' + (r.antes || '') + ' → ' + (r.depois || '') + ' · Motivo: ' + r.motivo;
    li.appendChild(titulo);
    li.appendChild(detalhe);
    lista.appendChild(li);
  });
  $('sem-registro').hidden = data.length > 0;
}

// ---------- Denúncias ----------

async function carregarDenuncias() {
  const { data, error } = await banco.from('denuncia')
    .select('id, motivo, criada_em, viagem, quem_denunciou, quem_foi_denunciado, ' +
            'msg:mensagem!denuncia_mensagem_fkey(texto), ' +
            'denunciado:perfil!denuncia_quem_foi_denunciado_fkey(id, nome, foto), ' +
            'denunciante:perfil!denuncia_quem_denunciou_fkey(nome)')
    .eq('situacao', 'aberta')
    .order('criada_em');
  if (error) throw error;

  // Junta as denúncias por pessoa denunciada
  const porPessoa = {};
  data.forEach(function (d) {
    if (!d.denunciado) return;
    const g = porPessoa[d.quem_foi_denunciado] || (porPessoa[d.quem_foi_denunciado] = { pessoa: d.denunciado, itens: [] });
    g.itens.push(d);
  });
  const grupos = Object.values(porPessoa).sort(function (a, b) { return b.itens.length - a.itens.length; });

  const lista = $('lista-denuncias');
  lista.innerHTML = '';
  grupos.forEach(function (g) { lista.appendChild(cartaoDenuncia(g.pessoa, g.itens)); });
  $('sem-denuncias').hidden = grupos.length > 0;
}

function cartaoDenuncia(pessoa, itens) {
  const quantas = itens.length;
  const pessoasDiferentes = new Set(itens.map(function (d) { return d.quem_denunciou; })).size;
  const li = cartaoDaPessoa(pessoa, quantas + (quantas === 1 ? ' denúncia' : ' denúncias') +
    (pessoasDiferentes >= 3 ? ' · De ' + pessoasDiferentes + ' pessoas diferentes' : ''));

  const motivos = document.createElement('ul');
  motivos.className = 'denuncia-motivos';
  itens.forEach(function (d) {
    const m = document.createElement('li');
    m.textContent = MOTIVOS[d.motivo] + ' · por ' + (d.denunciante ? d.denunciante.nome : 'conta excluída') +
      ' · ' + quando(d.criada_em) + (d.viagem ? ' · ' : '');
    if (d.viagem) {
      const a = document.createElement('a');
      a.href = 'viagem.html?id=' + d.viagem;
      a.textContent = 'ver viagem';
      m.appendChild(a);
    }
    if (d.msg) {
      const citada = document.createElement('q');
      citada.className = 'denuncia-mensagem';
      citada.textContent = d.msg.texto;
      m.appendChild(document.createElement('br'));
      m.appendChild(document.createTextNode('Mensagem denunciada: '));
      m.appendChild(citada);
    }
    motivos.appendChild(m);
  });
  li.appendChild(motivos);

  const caixa = document.createElement('div');
  caixa.className = 'lista-botoes botoes-resposta';

  caixa.appendChild(botao('Arquivar (está tudo bem)', 'botao-secundario', async function () {
    const certeza = await mostrarAviso('Arquivar?', 'As denúncias contra ' + pessoa.nome + ' serão fechadas e a pessoa volta aos murais.',
      [{ texto: 'Sim, arquivar', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
    if (certeza) moderar(pessoa, 'arquivar', null, 'Denúncias arquivadas.');
  }));

  // Avisar: abre um campo com o texto do aviso
  const form = document.createElement('form');
  form.className = 'formulario';
  form.hidden = true;
  const rotulo = document.createElement('label');
  rotulo.className = 'campo';
  const span = document.createElement('span');
  span.textContent = 'Recado para ' + pessoa.nome.split(' ')[0];
  const texto = document.createElement('textarea');
  texto.rows = 4;
  texto.maxLength = 300;
  texto.value = AVISO_PADRAO;
  const dica = document.createElement('small');
  dica.textContent = 'A pessoa vê esse recado quando abrir o app. Ela não fica sabendo quem denunciou.';
  rotulo.appendChild(span);
  rotulo.appendChild(texto);
  rotulo.appendChild(dica);
  form.appendChild(rotulo);
  const enviar = document.createElement('button');
  enviar.type = 'submit';
  enviar.className = 'botao-ok';
  enviar.textContent = 'Enviar aviso';
  form.appendChild(enviar);
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    moderar(pessoa, 'avisar', texto.value, 'Aviso enviado. As denúncias foram fechadas.');
  });
  const avisar = botao('Avisar a pessoa', 'botao-ok', function () { avisar.hidden = true; form.hidden = false; texto.focus(); });
  caixa.appendChild(avisar);
  caixa.appendChild(form);

  caixa.appendChild(botao('Suspender conta', 'botao-perigo', async function () {
    const certeza = await mostrarAviso('Suspender ' + pessoa.nome + '?',
      'A pessoa não entra mais no app.\nAs viagens, reservas e pedidos futuros dela serão cancelados.\nVocê pode reativar a conta depois.',
      [{ texto: 'Sim, suspender', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
    if (certeza) moderar(pessoa, 'suspender', null, 'Conta suspensa.');
  }));

  li.appendChild(caixa);
  return li;
}

// ---------- Contas suspensas ----------

async function carregarSuspensos() {
  const consulta = await bancoPreparado()
    ? banco.rpc('contas_suspensas')
    : banco.from('perfil').select('id, nome, foto').eq('suspenso', true);
  const { data, error } = await consulta.order('nome');
  if (error) throw error;
  const lista = $('lista-suspensos');
  lista.innerHTML = '';
  data.forEach(function (p) {
    const li = cartaoDaPessoa(p, 'Conta suspensa');
    const caixa = document.createElement('div');
    caixa.className = 'lista-botoes botoes-resposta';
    caixa.appendChild(botao('Reativar conta', 'botao-secundario', async function () {
      const certeza = await mostrarAviso('Reativar ' + p.nome + '?', 'A pessoa volta a entrar no app e a aparecer nos murais.',
        [{ texto: 'Sim, reativar', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
      if (certeza) moderar(p, 'reativar', null, 'Conta reativada.');
    }));
    li.appendChild(caixa);
    lista.appendChild(li);
  });
  $('secao-suspensos').hidden = !data.length;
}

// ---------- Preço ----------

async function carregarPreco() {
  const { data, error } = await banco.from('configuracao').select('valor_por_km').eq('id', 1).maybeSingle();
  if (error) throw error;
  if (data) {
    $('valor-km').value = valorNoCampo(data.valor_por_km);
  }
}

function numero(campo) { return Number(String(campo.value).replace(',', '.')); }

$('form-preco').addEventListener('submit', async function (e) {
  e.preventDefault();
  const valor = numero($('valor-km'));
  if (!(valor > 0)) { mostrarAviso('Confira o valor', 'O valor por km precisa ser maior que zero.'); return; }
  const { error } = await banco.from('configuracao').update({ valor_por_km: valor }).eq('id', 1);
  if (error) { mostrarErro(error); return; }
  mostrarAviso('Pronto', 'Preço salvo. Vale para as próximas viagens e pedidos.');
});

// ---------- Lugares ----------

function mostrarLugares() {
  const lista = $('lista-lugares');
  lista.innerHTML = '';
  lugares.forEach(function (l) {
    const li = document.createElement('li');
    li.className = 'linha-lugar';
    const nome = document.createElement('span');
    nome.textContent = l.tipo === 'cidade' ? l.nome + ' (cidade)' : nomeComCidade(l, lugares);
    li.appendChild(nome);
    const trocar = document.createElement('button');
    trocar.type = 'button';
    trocar.className = 'link-botao';
    trocar.textContent = 'Trocar nome';
    trocar.setAttribute('aria-label', 'Trocar o nome de ' + l.nome);
    trocar.addEventListener('click', function () { trocarNomeDoLugar(l); });
    const apagar = document.createElement('button');
    apagar.type = 'button';
    apagar.className = 'link-botao texto-perigo';
    apagar.textContent = 'Apagar';
    apagar.setAttribute('aria-label', 'Apagar ' + l.nome);
    apagar.addEventListener('click', function () { apagarLugar(l); });
    li.appendChild(trocar);
    li.appendChild(apagar);
    lista.appendChild(li);
  });
  const cidades = lugares.filter(function (l) { return l.tipo === 'cidade'; });
  preencherLugares($('lugar-cidade'), cidades);
  preencherLugares($('rota-a'), lugares);
  preencherLugares($('rota-b'), lugares);
}

async function recarregarTudoDosLugares() {
  lugares = await carregarLugares();
  mostrarLugares();
  await carregarRotas();
}

// Trocar o nome (ex.: corrigir um lugar escrito por alguém)
function trocarNomeDoLugar(l) {
  const fundo = document.createElement('div');
  fundo.className = 'aviso';
  fundo.setAttribute('role', 'dialog');
  fundo.setAttribute('aria-modal', 'true');
  fundo.setAttribute('aria-labelledby', 'trocar-nome-titulo');
  fundo.innerHTML = '<form class="aviso-caixa formulario" novalidate>' +
    '<h2 id="trocar-nome-titulo">Trocar o nome</h2>' +
    '<label class="campo"><span>Nome novo</span><input id="nome-novo" type="text" maxlength="50" autocomplete="off"></label>' +
    '<button type="submit" class="botao-ok">Salvar nome</button>' +
    '<button type="button" class="botao-secundario" data-sair>Voltar</button></form>';
  document.body.appendChild(fundo);
  const soltarFoco = prenderFoco(fundo);
  const campo = fundo.querySelector('#nome-novo');
  campo.value = l.nome;
  campo.focus();
  fundo.querySelector('[data-sair]').addEventListener('click', function () { fundo.remove(); soltarFoco(); });
  fundo.querySelector('form').addEventListener('submit', async function (e) {
    e.preventDefault();
    const nome = campo.value.trim().replace(/\s+/g, ' ');
    if (nome.length < 2) return;
    const { error } = await banco.from('lugar').update({ nome: nome }).eq('id', l.id);
    fundo.remove();
    soltarFoco();
    if (error) {
      if (error.code === '23505') { mostrarAviso('Já existe', 'Já tem um lugar com esse nome.'); return; }
      mostrarErro(error);
      return;
    }
    await recarregarTudoDosLugares();
    mostrarAviso('Pronto', 'O nome agora é "' + nome + '".');
  });
}

async function apagarLugar(l) {
  const certeza = await mostrarAviso('Apagar "' + l.nome + '"?',
    'O lugar e as rotas dele saem da lista. Só dá para apagar se nenhuma viagem ou pedido usar esse lugar.',
    [{ texto: 'Não, voltar', valor: false, principal: true }, { texto: 'Sim, apagar', valor: true }]);
  if (!certeza) return;
  const { error } = await banco.rpc('apagar_lugar', { p_lugar: l.id });
  if (error) { mostrarErro(error); return; }
  await recarregarTudoDosLugares();
  mostrarAviso('Pronto', '"' + l.nome + '" foi apagado.');
}

$('lugar-tipo').addEventListener('change', function () {
  $('campo-cidade-ref').hidden = $('lugar-tipo').value === 'cidade';
});

$('form-lugar').addEventListener('submit', async function (e) {
  e.preventDefault();
  const nome = $('lugar-nome').value.trim();
  if (nome.length < 2) { mostrarAviso('Falta o nome', 'Escreva o nome do lugar.'); return; }
  const tipo = $('lugar-tipo').value;
  const cidade = tipo === 'povoado' && $('lugar-cidade').value ? Number($('lugar-cidade').value) : null;
  const { error } = await banco.from('lugar').insert({ nome: nome, tipo: tipo, cidade_de_referencia: cidade });
  if (error) {
    if (error.code === '23505') { mostrarAviso('Já existe', 'Já tem um lugar com esse nome.'); return; }
    mostrarErro(error);
    return;
  }
  $('lugar-nome').value = '';
  lugares = await carregarLugares();
  mostrarLugares();
  await carregarRotas();
  mostrarAviso('Pronto', nome + ' foi adicionado. Agora cadastre as rotas (distâncias) dele lá embaixo.');
});

// ---------- Rotas ----------

async function carregarRotas() {
  const { data, error } = await banco.from('rota').select('id, lugar_a, lugar_b, distancia_km');
  if (error) throw error;
  data.sort(function (x, y) {
    return (nomeDoLugar(x.lugar_a) + nomeDoLugar(x.lugar_b)).localeCompare(nomeDoLugar(y.lugar_a) + nomeDoLugar(y.lugar_b), 'pt-BR');
  });
  const corpo = $('lista-rotas');
  corpo.innerHTML = '';
  data.forEach(function (r) {
    const tr = document.createElement('tr');
    const nome = document.createElement('td');
    nome.textContent = nomeDoLugar(r.lugar_a) + ' ↔ ' + nomeDoLugar(r.lugar_b);
    const tdKm = document.createElement('td');
    const km = document.createElement('input');
    km.type = 'text';
    km.inputMode = 'decimal';
    km.min = '0.1';
    km.step = '0.1';
    km.value = valorNoCampo(r.distancia_km);
    km.setAttribute('aria-label', 'Distância em km de ' + nome.textContent);
    tdKm.appendChild(km);
    const tdBotao = document.createElement('td');
    tdBotao.appendChild(botao('Salvar', 'botao-secundario', async function () {
      const valor = numero(km);
      if (!(valor > 0)) { mostrarAviso('Confira', 'A distância precisa ser maior que zero.'); return; }
      const { error } = await banco.from('rota').update({ distancia_km: valor }).eq('id', r.id);
      if (error) { mostrarErro(error); return; }
      mostrarAviso('Pronto', 'Distância salva.');
    }));
    tr.appendChild(nome);
    tr.appendChild(tdKm);
    tr.appendChild(tdBotao);
    corpo.appendChild(tr);
  });
}

$('form-rota').addEventListener('submit', async function (e) {
  e.preventDefault();
  const a = Number($('rota-a').value);
  const b = Number($('rota-b').value);
  const km = numero($('rota-km'));
  if (!a || !b) { mostrarAviso('Faltou o lugar', 'Escolha os dois lugares.'); return; }
  if (a === b) { mostrarAviso('Confira', 'Os dois lugares precisam ser diferentes.'); return; }
  if (!(km > 0)) { mostrarAviso('Confira', 'A distância precisa ser maior que zero.'); return; }
  // O banco guarda cada par uma vez só, com o menor número primeiro
  const { error } = await banco.from('rota').insert({ lugar_a: Math.min(a, b), lugar_b: Math.max(a, b), distancia_km: km });
  if (error) {
    if (error.code === '23505') { mostrarAviso('Já existe', 'Essa rota já está na lista. Mude a distância nela.'); return; }
    mostrarErro(error);
    return;
  }
  $('rota-km').value = '';
  await carregarRotas();
  mostrarAviso('Pronto', 'Rota adicionada.');
});
