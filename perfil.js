// Perfil: ver o meu ou o de outra pessoa (perfil.html?id=...), editar, sair e excluir conta.
// O cartão e o retorno ao mesmo ponto da tela ficam em perfil-cartao.js.

const NOMES_VEICULO = { carro: 'Carro', moto: 'Moto', caminhonete: 'Caminhonete' };

let eu = null;          // { usuario, perfil }

const $ = function (id) { return document.getElementById(id); };

const ID_PEDIDO = new URLSearchParams(location.search).get('id');
const EH_MEU = !ID_PEDIDO || ID_PEDIDO === contaDaTela;

function prepararMeuPerfil() {
  $('meus-botoes').hidden = false;
  $('carregando').hidden = true;
  $('cartao').hidden = false;
  $('cartao').setAttribute('aria-busy', 'true');
  if (!cartao.nome) {
    // Primeira abertura: as linhas que sempre existem já ocupam o lugar delas
    pintarCartao({ nome: '', nota: 'Carregando…', telefone: '\u00a0' });
    $('ver-numeros').hidden = false;
  }
}

// ---------- Meu perfil ----------
// Cada parte chega por si e entra no lugar dela. O que já está na tela só sai quando a resposta
// nova chega, e só vale a resposta da última vez que a tela pediu.
let vezDoPerfil = 0;
async function carregarMeuPerfil() {
  const minha = ++vezDoPerfil;
  function vale() { return minha === vezDoPerfil && !largando; }
  const guardado = lerRetratoDoPerfil();
  // Depois de uma edição, a cópia guardada para uso sem sinal pode ser de antes dela
  const editado = !!(guardado && guardado.editado);
  function ler(consulta) { return editado ? lerDoBancoAgora(consulta) : consulta; }
  function mostrar(d) {
    if (!vale()) return false;
    pintarCartao(d);
    guardar();
    return true;
  }
  let confirmado = !editado;
  function guardar() {
    if (!cartao.nome) return;
    const semTelefone = Object.assign({}, cartao);
    delete semTelefone.telefone;
    guardarRetratoDoPerfil(semTelefone, !confirmado);
  }

  try {
    const novo = await exigirCadastro(editado);
    if (!novo || !vale()) return;
    eu = novo;
    prepararMeuPerfil();
    confirmado = true;
    const p = eu.perfil;
    mostrar({ nome: p.nome, bio: p.bio || '', apoio: textosDoApoio(p.apoio), som: textosDoSom(p.som_no_carro), moderador: !!p.eh_moderador });
    trocarFoto(p.foto || '', vale, guardar);
  } catch (erro) {
    if (!vale()) return;
    console.log(erro);
    // Sem autorização, o que estava na tela sai. Nas outras falhas, continua o que já se sabia.
    const semAutorizacao = /^PGRST30/.test(erro.code || '') || erro.semConfirmacao;
    if (cartao.nome && !semAutorizacao) {
      if ($('ver-telefone').textContent === TELEFONE_CONFERINDO) pintarCartao({ telefone: 'WhatsApp indisponível agora' });
      $('cartao').removeAttribute('aria-busy');
      return;
    }
    sessionStorage.removeItem(RETRATO_DO_PERFIL);
    $('cartao').hidden = true;
    $('meus-botoes').hidden = !!semAutorizacao;
    $('carregando').hidden = false;
    $('carregando').textContent = 'Não consegui carregar o perfil.';
    mostrarErro(erro);
    return;
  }

  const id = eu.usuario.id;
  await Promise.all([
    (async function () {
      const { data, error } = await ler(banco.from('veiculo').select('tipo, modelo, cor').eq('dono', id).maybeSingle());
      if (error) console.log(error); else mostrar({ veiculo: textoDoVeiculo(data) });
    })(),
    (async function () {
      const { data, error } = await ler(banco.from('contato').select('telefone_whatsapp').eq('perfil', id).maybeSingle());
      if (error) console.log(error);
      if (error && $('ver-telefone').textContent.startsWith('WhatsApp (')) return;  // já estava na tela
      mostrar({ telefone: error ? 'WhatsApp indisponível agora' : textoDoTelefone(data && data.telefone_whatsapp) });
    })(),
    (async function () {
      const rep = (await carregarNiveis([id]))[id];
      const jaSabia = /^(★|Novo)/.test(cartao.nota || '');
      if (!(rep && rep.indisponivel && jaSabia)) mostrar({ nota: textoDaPessoa(rep) });
    })(),
    (async function () {
      const viagens = await quantasViagens();
      if (viagens !== null) mostrar({ viagens: viagens });
      else if (cartao.viagens === undefined && vale()) $('ver-numeros').hidden = true;
    })(),
    (async function () { mostrar({ push: await textoDoPush() }); })(),
    mostrarBloqueados()
  ].map(function (p) { return p.catch(function (erro) { console.log(erro); }); }));
  if (vale()) $('cartao').removeAttribute('aria-busy');
}

// A foto nova só entra depois de baixada; até lá fica a que estava, ou o círculo neutro
function trocarFoto(foto, vale, guardar) {
  function por(fotinha, endereco) {
    if (!vale()) return;
    pintarFoto(endereco);
    cartao.foto = foto;
    cartao.fotinha = fotinha;
    guardar();
  }
  if (!foto) { por('', ''); return; }
  const nova = new Image();
  nova.onload = function () {
    let fotinha;
    try { fotinha = fotinhaDaFoto(nova, foto); } catch (erro) { console.log(erro); }
    por(fotinha, nova.src);
  };
  porFoto(nova, foto, function () {
    // Não baixou: a mesma foto continua na tela. Sem ela, a primeira letra do nome
    if (vale() && !(cartao.fotinha && cartao.foto === foto)) pintarFoto('');
  });
}

function textoDoVeiculo(v) { return v ? [NOMES_VEICULO[v.tipo], v.modelo, v.cor].filter(Boolean).join(' · ') : ''; }
// O próprio telefone só aparece no meu perfil
function textoDoTelefone(telefone) {
  return telefone ? 'WhatsApp ' + telefoneBonito(telefone) + ' (só você vê)' : 'Falta cadastrar seu WhatsApp';
}

// Viagens feitas: as que dirigi (já passaram, não canceladas)
// mais as que fui de passageiro (vaga aceita, viagem já passou). Sem resposta, null.
async function quantasViagens() {
  try {
    const agora = new Date().toISOString();
    const [dirigi, fui] = await Promise.all([
      banco.from('viagem').select('id', { count: 'exact', head: true })
        .eq('motorista', eu.usuario.id).is('cancelada_em', null).lt('data_hora', agora),
      banco.from('reserva').select('viagem(data_hora, cancelada_em)')
        .eq('passageiro', eu.usuario.id).eq('situacao', 'aceita')
    ]);
    if (dirigi.error) throw dirigi.error;
    if (fui.error) throw fui.error;
    const comoPassageiro = (fui.data || []).filter(function (r) {
      return r.viagem && !r.viagem.cancelada_em && r.viagem.data_hora < agora;
    }).length;
    return (dirigi.count || 0) + comoPassageiro;
  } catch (erro) { console.log(erro); return null; }
}

// ---------- Avisos no celular (a chave fica em "Avisos no celular") ----------
async function textoDoPush() {
  const situacao = await situacaoDosAvisosNoCelular();
  const textos = { 'ligado': 'Ligados', 'desligado': 'Desligados', 'bloqueado': 'Bloqueados', 'nao-funciona': 'Não funcionam aqui' };
  return '· ' + textos[situacao];
}

// ---------- Perfil de outra pessoa ----------
async function carregarOutraPessoa() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    const r = await banco.from('perfil').select(CAMPOS_PUBLICOS_DO_PERFIL).eq('id', ID_PEDIDO).maybeSingle();
    if (r.error) throw r.error;
    if (!r.data) { $('carregando').textContent = 'Perfil não encontrado.'; return; }
    const perfil = r.data;
    const rv = await banco.from('veiculo').select('tipo, modelo, cor').eq('dono', perfil.id).maybeSingle();
    if (rv.error) throw rv.error;

    pintarCartao({ nome: perfil.nome, bio: perfil.bio || '', apoio: textosDoApoio(perfil.apoio),
      som: textosDoSom(perfil.som_no_carro), veiculo: textoDoVeiculo(rv.data) });
    trocarFoto(perfil.foto || '', function () { return !largando; }, function () {});
    await mostrarNotaDaPessoa();
    await prepararBotoesDeOutraPessoa(perfil);
    // O voltar volta para a tela de antes
    $('botao-voltar').addEventListener('click', function (e) {
      if (history.length > 1) { e.preventDefault(); history.back(); }
    });
    $('carregando').hidden = true;
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar o perfil.';
    mostrarErro(erro);
  }
}

async function mostrarNotaDaPessoa(doBanco) {
  const niveis = await carregarNiveis([ID_PEDIDO], doBanco);
  pintarCartao({ nota: textoDaPessoa(niveis[ID_PEDIDO]) });
}

// ---------- Sair e excluir ----------

$('botao-sair').addEventListener('click', sair);

$('botao-excluir').addEventListener('click', async function () {
  const certeza = await mostrarAviso('Excluir minha conta?',
    'Seu perfil, telefone, veículo, viagens, pedidos e conversas serão apagados. As conversas somem também para a outra pessoa.\n' +
    'Avaliações e denúncias que você fez ficam, mas sem o seu nome.\n' +
    'Com viagem confirmada, cancele antes de excluir.\nIsso não pode ser desfeito.',
    [
      { texto: 'Não, voltar', valor: false, principal: true },
      { texto: 'Sim, excluir tudo', valor: true }
    ]);
  if (!certeza) return;

  // Primeiro a conta. Se o banco recusar ou a internet cair, nada foi apagado:
  // as fotos e os avisos deste aparelho continuam como estavam.
  try {
    await excluirContaNoBanco();
  } catch (erro) {
    if (!erro.semResposta) { mostrarErro(erro); return; }
    mostrarAviso('Não deu para confirmar',
      'A internet falhou e não sabemos se a conta foi excluída.\n' +
      'Quando tiver sinal, toque de novo em "Excluir conta".');
    return;
  }

  // Daqui em diante a conta não existe mais. Uma falha não pode parecer que a exclusão
  // não aconteceu: as fotos que sobrarem são apagadas pelo Supabase (função limpar-fotos).
  await comPrazo(apagarMinhasFotos());
  await encerrarConta();
  localStorage.removeItem(chaveDaPreferencia(contaDaTela));
  localStorage.removeItem('lite_suporte_textos_' + contaDaTela);  // suporte.html
  apagarListasDaConta(contaDaTela);
  await mostrarAviso('Conta excluída', 'Sua conta foi apagada. Se sobrar alguma foto sua, a limpeza automática apaga depois.\n' +
    'Seus favoritos e endereços salvos também saíram deste aparelho. As preferências continuam: a Privacidade explica como apagar.');
  location.href = './';
});

// Pede a exclusão ao banco. Erro com código é resposta do banco (por exemplo, viagem
// confirmada). Sem código, a resposta se perdeu no caminho e a conta pode já ter sido
// excluída: pedir de novo é seguro, porque numa conta que não existe mais ele só confirma.
async function excluirContaNoBanco() {
  for (let tentativa = 1; ; tentativa++) {
    const { error } = await banco.rpc('excluir_minha_conta');
    if (!error) return;
    if (error.code) throw error;
    if (tentativa === 3) {
      error.semResposta = true;
      throw error;
    }
    await new Promise(function (r) { setTimeout(r, 1500); });
  }
}

// Só depois da exclusão. O login deste aparelho ainda vale por alguns minutos e deixa
// apagar as próprias fotos na hora. As das conversas ficam com a função limpar-fotos.
async function apagarMinhasFotos() {
  const id = contaDaTela;
  await banco.storage.from('fotos').remove([id + '.jpg']);
  const { data } = await banco.storage.from('coisas').list(id, { limit: 1000 });
  if (data && data.length) {
    await banco.storage.from('coisas').remove(data.map(function (f) { return id + '/' + f.name; }));
  }
}

// Espera no máximo 8 segundos e nunca dá erro
function comPrazo(promessa) {
  return Promise.race([
    promessa.catch(function (erro) { console.log(erro); }),
    new Promise(function (r) { setTimeout(r, 8000); })
  ]);
}

// ---------- Denunciar e bloquear (perfil de outra pessoa) ----------

async function prepararBotoesDeOutraPessoa(perfil) {
  const { data, error } = await banco.from('bloqueio').select('quem_foi_bloqueado')
    .eq('quem_bloqueou', eu.usuario.id).eq('quem_foi_bloqueado', perfil.id).maybeSingle();
  if (error) throw error;
  mostrarBloqueio(!!data);
  $('botao-denunciar').onclick = function () { denunciarPessoa(perfil); };
  $('botao-bloquear').onclick = async function () {
    const bloqueado = $('botao-bloquear').dataset.bloqueado === 'sim';
    if (!bloqueado) {
      const certeza = await mostrarAviso('Bloquear ' + perfil.nome + '?',
        'Vocês não vão mais aparecer um para o outro nos murais.\nReservas já confirmadas continuam valendo: se precisar, cancele em Minhas viagens.\nA pessoa não é avisada.',
        [{ texto: 'Sim, bloquear', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
      if (!certeza) return;
    }
    if (!navigator.onLine) { await mostrarAviso('Sem internet', 'Precisa de internet para fazer isso.'); return; }
    try {
      const r = bloqueado
        ? await banco.from('bloqueio').delete().eq('quem_bloqueou', eu.usuario.id).eq('quem_foi_bloqueado', perfil.id)
        : await banco.from('bloqueio').insert({ quem_bloqueou: eu.usuario.id, quem_foi_bloqueado: perfil.id });
      if (r.error) throw r.error;
      mostrarBloqueio(!bloqueado);
      await mostrarAviso('Pronto', bloqueado ? 'Desbloqueado.' : 'Bloqueado.');
    } catch (erro) {
      mostrarErro(erro);
    }
  };
  prepararFavorito(perfil);
  $('outros-botoes').hidden = false;
}

// ---------- Favoritos (guardados neste aparelho, a mesma lista de favoritos.html) ----------

function prepararFavorito(perfil) {
  function mostrar() {
    const ja = ehFavorito(perfil.id);
    $('texto-favorito').textContent = ja ? 'Tirar dos favoritos' : 'Guardar nos favoritos';
    $('botao-favorito').classList.toggle('favorito-ligado', ja);
  }
  $('botao-favorito').onclick = function () {
    let salvou;
    if (ehFavorito(perfil.id)) {
      salvou = tirarFavorito(perfil.id);
    } else {
      salvou = guardarFavorito({
        perfilId: perfil.id,
        nome: perfil.nome,
        veiculo: $('ver-veiculo').hidden ? '' : $('ver-veiculo').textContent,
        nota: /^★/.test(cartao.nota || '') ? cartao.nota.replace(/^★\s*/, '') : ''
      });
    }
    if (!salvou && !largando) mostrarAviso('Não salvou', TEXTO_NAO_SALVOU);
    mostrar();
  };
  mostrar();
}

function mostrarBloqueio(bloqueado) {
  $('botao-bloquear').dataset.bloqueado = bloqueado ? 'sim' : 'nao';
  $('texto-bloquear').textContent = bloqueado ? 'Desbloquear' : 'Bloquear';
  $('aviso-bloqueado').hidden = !bloqueado;
}

// ---------- Minhas pessoas bloqueadas ----------

async function mostrarBloqueados() {
  const { data, error } = await banco.from('bloqueio')
    .select('quem_foi_bloqueado, perfil!bloqueio_quem_foi_bloqueado_fkey(id, nome, foto)')
    .eq('quem_bloqueou', eu.usuario.id);
  if (error) { console.log(error); return; }
  const lista = $('lista-bloqueados');
  lista.innerHTML = '';
  data.forEach(function (b) {
    const pessoa = b.perfil || { id: b.quem_foi_bloqueado, nome: 'Pessoa', foto: null };
    const li = document.createElement('li');
    li.className = 'cartao';
    const a = document.createElement('a');
    a.className = 'cartao-pessoa';
    a.href = 'perfil.html?id=' + pessoa.id;
    const foto = document.createElement('img');
    foto.className = 'foto-pequena';
    porFoto(foto, pessoa.foto);
    foto.alt = '';
    const nome = document.createElement('strong');
    nome.textContent = pessoa.nome;
    a.appendChild(foto);
    a.appendChild(nome);
    li.appendChild(a);
    const desfazer = document.createElement('button');
    desfazer.className = 'botao-secundario';
    desfazer.textContent = 'Desbloquear';
    desfazer.addEventListener('click', async function () {
      const r = await banco.from('bloqueio').delete().eq('quem_bloqueou', eu.usuario.id).eq('quem_foi_bloqueado', pessoa.id);
      if (r.error) { mostrarErro(r.error); return; }
      mostrarBloqueados();
    });
    li.appendChild(desfazer);
    lista.appendChild(li);
  });
  $('secao-bloqueados').hidden = !data.length;
}

// ---------- Começo ----------
if (EH_MEU) {
  // O menu não depende do banco. Com o login vencido, primeiro ele se confirma.
  if (contaDaTela && !loginVencido()) prepararMeuPerfil();
  if (retrato) voltarAoLugarNoPerfil();   // de novo: o tamanho da letra só vale depois de comum.js
  carregarMeuPerfil();
  document.addEventListener('click', function (e) {
    const link = e.target.closest('.menu-perfil a[href]');
    if (link) anotarLugarNoPerfil(link, !e.detail);
  }, true);
  window.addEventListener('pageshow', function (e) {
    // O navegador devolveu a tela inteira, sem recarregar
    if (!e.persisted || largando) return;
    if (loginVencido()) { document.documentElement.style.visibility = 'hidden'; location.reload(); return; }
    const r = lerRetratoDoPerfil();
    if (r) pintarCartao(r.cartao);
    focarOpcaoUsada();   // o navegador tira o foco do que ficou escondido enquanto a tela estava guardada
    carregarMeuPerfil();
  });
} else {
  carregarOutraPessoa();
  quandoVoltarInteira(function () { if (cartao.nome) mostrarNotaDaPessoa(true); });
}
