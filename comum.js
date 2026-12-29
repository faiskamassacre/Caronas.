// Código usado por todas as telas do app.
// Precisa vir depois de config.js e lib/supabase.js.

// Endereço da pasta do app (funciona no GitHub Pages e no computador)
const PASTA_DO_APP = new URL('./', location.href).href;

// ---------- De quem é esta tela ----------
// Cada tela pertence à conta que estava no aparelho quando ela abriu. Se a conta sair ou
// trocar (aqui, em outra aba ou enquanto algo carrega), a tela some antes de mostrar a próxima.

// Quem está com a sessão aberta no aparelho agora (null: ninguém). Lê direto do aparelho:
// responde na hora e funciona sem internet.
const CHAVE_DO_LOGIN = 'sb-' + new URL(SUPABASE_URL).hostname.split('.')[0] + '-auth-token';
function loginGuardado() {
  try { return JSON.parse(localStorage.getItem(CHAVE_DO_LOGIN) || 'null'); }
  catch (erro) { return null; }
}
function contaDoAparelho() {
  const sessao = loginGuardado();
  return (sessao && sessao.user && sessao.user.id) || null;
}
// Cada vez que alguém entra é um login novo, mesmo que seja a mesma pessoa. O token traz o
// número desse login (session_id), que continua igual quando ele é renovado.
function lerToken(token) {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); }
  catch (erro) { return {}; }
}
function entradaDaSessao(sessao) {
  const conta = sessao && sessao.user && sessao.user.id;
  return conta ? conta + ' ' + (lerToken(sessao.access_token).session_id || '') : null;
}
function entradaDoAparelho() { return entradaDaSessao(loginGuardado()); }
let contaDaTela = contaDoAparelho();
let entradaDaTela = entradaDoAparelho();
let saindo = false;    // esta tela está encerrando a própria sessão e ainda vai dar um recado
let largando = false;
// O endereço da volta do Google traz o login, ou o erro. A biblioteca apaga isso logo que lê.
const voltandoDoGoogle = /[#?&](access_token|code|error)=/.test(location.search + location.hash);
const CHAVE_DESTINO = 'lite_depois_de_entrar';   // parte "Retomar a ação depois de entrar"
const CHAVE_ULTIMA_CONTA = 'lite_ultima_conta';  // a conta que usou esta aba e não tocou em Sair
const TENTATIVA = 'lite_tentativa_';              // + número: o destino de cada toque em "Entrar com Google"
const CHAVE_SAIDA = 'lite_ultima_saida';          // muda cada vez que alguém toca em Sair neste aparelho
let encerrada = false; // o login desta tela já foi encerrado: nada dela mexe mais no login do aparelho
// Acessibilidade e Multimídia só têm escolhas da pessoa e já se atualizam sozinhas na troca
const TROCA_SOZINHA = document.documentElement.dataset.troca === 'sozinha';

// Marca o histórico do navegador: o "voltar" não pode reabrir para uma conta a tela de outra,
// com a rota no endereço ou o formulário preenchido.
// "pos" é o lugar desta entrada dentro da tela (parte "Voltar", mais abaixo).
let lugarNoHistorico = lugarDoEstado(history.state);
function lugarDoEstado(estado) {
  const e = estado || {};
  return { pos: e.pos || 0, janela: e.janela || 0, passo: e.passo || 1, endereco: location.href };
}
function estadoDaTela(estado) { return Object.assign({}, estado, { conta: contaDaTela, pos: lugarNoHistorico.pos }); }

function largarTela() {
  if (largando) return;
  largando = true;
  document.documentElement.style.visibility = 'hidden';
  // Tira a marca da conta anterior: no próprio Início, o replace abaixo é um recarregar, que
  // mantém o estado do histórico, e a tela ficaria recarregando sem parar.
  history.replaceState(null, '');
  const limpar = contaDoAparelho() ? Promise.resolve() : apagarDadosGuardados();
  esquecerDestino(true);
  limpar.then(function () { location.replace(PASTA_DO_APP); });
}

// Devolve false se a conta mudou (e a tela já está saindo)
function conferirConta() {
  if (largando) return false;
  const agora = entradaDoAparelho();
  if (agora === entradaDaTela || (saindo && !agora)) return true;
  if (entradaDaTela && !TROCA_SOZINHA) { largarTela(); return false; }
  entradaDaTela = agora;   // acabou de entrar
  contaDaTela = contaDoAparelho();
  history.replaceState(estadoDaTela(history.state), '');
  anotarContaParaUsoSemSinal();
  return true;
}

// Devolve uma função que diz se este aparelho continua com o login desta tela, ou com nenhum.
// Quem está saindo confere antes de cada mudança: a resposta pode chegar com outro login dentro.
function ninguemEntrouDepois() {
  const entrada = entradaDaTela;
  return function () { const agora = entradaDoAparelho(); return !agora || agora === entrada; };
}

// O login que vai escrito em cada pedido ao banco
function entradaDoPedido(cabecalhos) {
  const dados = lerToken(new Headers(cabecalhos).get('authorization') || '');
  return dados.sub ? dados.sub + ' ' + (dados.session_id || '') : null;
}

// Espera o aparelho ficar com sinal (true) ou sem sinal (false)
function quandoOSinalFor(ligado) {
  if (navigator.onLine === ligado) return Promise.resolve();
  return new Promise(function (resolver) {
    window.addEventListener(ligado ? 'online' : 'offline', resolver, { once: true });
  });
}

// Leitura que o banco não responde neste tempo é cancelada, e a tela oferece tentar de novo
const LIMITE_DA_LEITURA = 20000;
async function buscarComLimite(endereco, opcoes) {
  const metodo = (opcoes && opcoes.method) || 'GET';
  // Só leituras: cancelar uma ação no meio deixaria a dúvida se ela valeu
  if (!/^(GET|HEAD)$/.test(metodo) || String(endereco).indexOf('/rest/v1/') < 0) return fetch(endereco, opcoes);
  const controle = new AbortController();
  if (opcoes.signal) opcoes.signal.addEventListener('abort', function () { controle.abort(); });
  const tempo = setTimeout(function () { controle.abort(); }, LIMITE_DA_LEITURA);
  try {
    const resposta = await fetch(endereco, Object.assign({}, opcoes, { signal: controle.signal }));
    // O prazo vale até o fim: a internet pode cair com a resposta pela metade
    const corpo = resposta.body ? await resposta.arrayBuffer() : null;
    return new Response(corpo, { status: resposta.status, statusText: resposta.statusText, headers: resposta.headers });
  } finally { clearTimeout(tempo); }
}

// Todo pedido ao banco passa por aqui: não manda uma ação desta tela com o login de outra
// conta e joga fora a resposta que chegar depois da troca.
async function pedirAoBanco(endereco, opcoes) {
  // Renovar o login sem sinal: em vez de insistir por 25 segundos e desistir por mais 60,
  // espera o sinal e renova uma vez só, assim que ele volta
  if (String(endereco).indexOf('grant_type=refresh_token') > 0) await quandoOSinalFor(true);
  const mudou = new Error('A conta mudou neste aparelho.');
  if (!conferirConta()) throw mudou;
  const entrada = entradaDoPedido(opcoes && opcoes.headers);
  if (entrada && entradaDaTela && entrada !== entradaDaTela) throw mudou;
  const resposta = await buscarComLimite(endereco, opcoes);
  if (entrada && !conferirConta()) throw mudou;
  return resposta;
}

// Onde a biblioteca guarda o login. Uma resposta atrasada desta tela (renovar ou sair) não
// recria o login que já foi encerrado nem mexe no login de quem entrou depois.
function loginEhDestaTela() {
  return !encerrada && (!entradaDaTela || entradaDoAparelho() === entradaDaTela);
}
const guardaDoLogin = {
  getItem: function (chave) { return localStorage.getItem(chave); },
  setItem: function (chave, valor) {
    if (chave !== CHAVE_DO_LOGIN || loginEhDestaTela()) localStorage.setItem(chave, valor);
  },
  removeItem: function (chave) {
    if (chave !== CHAVE_DO_LOGIN) { localStorage.removeItem(chave); return; }
    if (!loginEhDestaTela()) return;
    localStorage.removeItem(chave);
    if (saindo) encerrada = true;
  }
};

// Ligação com o banco (Supabase)
const banco = supabase.createClient(SUPABASE_URL, SUPABASE_CHAVE_PUBLICA,
  { auth: { storage: guardaDoLogin }, global: { fetch: pedirAoBanco } });

// Leitura que só vale se vier do banco agora: com "no-store", o sw.js não responde com o que está guardado
function lerDoBancoAgora(consulta) {
  const pedir = consulta.fetch;
  consulta.fetch = function (endereco, opcoes) { return pedir(endereco, Object.assign({}, opcoes, { cache: 'no-store' })); };
  return consulta;
}

// ---------- Login vencido ----------
// O login vale 1 hora e a biblioteca o renova pela internet. Enquanto a renovação não vem:
//   - sem sinal: responde na hora que não há login; os pedidos saem sem ele e o sw.js mostra
//     o que este aparelho guardou para a conta
//   - com sinal, mas sem resposta: dá erro. Nada é pedido como visitante, porque as listas
//     viriam vazias e pareceriam certas
function loginVencido() {
  const sessao = loginGuardado();
  return !!sessao && (sessao.expires_at || 0) * 1000 - Date.now() < 90000;  // a mesma folga da biblioteca
}
function erroSemConfirmacao() {
  const erro = new Error('Não consegui confirmar o seu login agora.');
  erro.semConfirmacao = true;
  return erro;
}
const lerSessao = banco.auth.getSession.bind(banco.auth);
banco.auth.getSession = async function () {
  if (!loginVencido()) return lerSessao();
  const semSinal = quandoOSinalFor(false).then(function () { return { data: { session: null }, error: null }; });
  const resposta = await (navigator.onLine ? Promise.race([lerSessao(), semSinal]) : semSinal);
  if (!resposta.data.session && navigator.onLine && loginGuardado()) throw erroSemConfirmacao();
  return resposta;
};

// ---------- Funções que o moderador liga e desliga (flags) ----------
// Ficam guardadas no aparelho para valer também sem internet.
// Enquanto não souber, considera DESLIGADA (ex.: "Leva pra mim?").
const CHAVE_FUNCIONALIDADES = 'lite-funcionalidades';
function funcionalidadeLigada(nome) {
  try { return !!JSON.parse(localStorage.getItem(CHAVE_FUNCIONALIDADES) || '{}')[nome]; }
  catch (erro) { return false; }
}
// Elementos com class="so-leva-pra-mim" só aparecem com o "Leva pra mim?" ligado (estilo.css)
function aplicarFuncionalidades() {
  document.documentElement.classList.toggle('com-leva-pra-mim', funcionalidadeLigada('leva_pra_mim'));
}
aplicarFuncionalidades();
const funcionalidadesProntas = (async function () {
  try {
    const { data, error } = await banco.from('funcionalidade').select('nome, ligada');
    if (error || !data) return null;
    const mapa = {};
    data.forEach(function (f) { mapa[f.nome] = f.ligada; });
    localStorage.setItem(CHAVE_FUNCIONALIDADES, JSON.stringify(mapa));
    aplicarFuncionalidades();
    return mapa;
  } catch (erro) {
    return null;
  }
})();
async function levaPraMimLigado() {
  const mapa = await funcionalidadesProntas;
  return mapa ? !!mapa.leva_pra_mim : funcionalidadeLigada('leva_pra_mim');
}

// ---------- Login e perfil ----------

// Devolve o usuário logado, ou null. Se o login venceu e a internet não confirma a renovação
// em 1,5 segundo, dá erro (semConfirmacao): a tela não fica esperando sem dizer nada.
const LIMITE_DO_LOGIN = 1500;
async function usuarioLogado() {
  let tempo;
  const limite = new Promise(function (resolver, rejeitar) {
    if (loginVencido()) tempo = setTimeout(function () { rejeitar(erroSemConfirmacao()); }, LIMITE_DO_LOGIN);
  });
  const { data } = await Promise.race([banco.auth.getSession(), limite])
    .finally(function () { clearTimeout(tempo); });
  if (data.session) return data.session.user;
  // Sem sinal, o login pode não conseguir se renovar: usa o que está guardado no aparelho
  const guardado = navigator.onLine ? null : loginGuardado();
  return (guardado && guardado.user) || null;
}

// O usuário logado, para abrir uma tela. Se o login não se confirma, avisa e continua
// esperando: a tela segue sozinha quando a confirmação chega.
// "recado(confirmou)" mostra o aviso até a promessa "confirmou" se cumprir.
async function usuarioDaTela(recado) {
  try { return await usuarioLogado(); }
  catch (erro) {
    if (!erro.semConfirmacao) throw erro;
    const confirmou = banco.auth.getSession();
    (recado || avisarLoginSemConfirmacao)(confirmou);
    // Se a biblioteca desistir, o aviso continua na tela com o botão de tentar de novo
    const { data } = await confirmou.catch(function () { return new Promise(function () {}); });
    atualizarBolinhas();
    return data.session ? data.session.user : usuarioLogado();
  }
}
function avisarLoginSemConfirmacao(confirmou) {
  mostrarAviso('Internet fraca', 'Não consegui confirmar o seu login agora. Assim que a internet responder, a tela abre sozinha.', [
    { texto: 'Tentar de novo', valor: 'de-novo', principal: true },
    { texto: 'Ir para o Início', valor: 'inicio' }
  ], confirmou).then(function (escolha) {
    if (escolha === 'de-novo') location.reload();
    if (escolha === 'inicio') location.href = './';
  });
}

// O banco já tem o script 36? Devolve true, false, ou null se não deu para saber.
// Depois do primeiro "sim", este aparelho nunca mais volta ao jeito antigo.
const CHAVE_BANCO_PREPARADO = 'lite_banco_36';
let perguntaDoPreparo = null;
function bancoPreparado() {
  if (localStorage.getItem(CHAVE_BANCO_PREPARADO)) return Promise.resolve(true);
  if (!navigator.onLine) return Promise.resolve(null);  // sem sinal, a pergunta só atrasaria a tela
  if (!perguntaDoPreparo) {
    perguntaDoPreparo = banco.rpc('meu_perfil', {}, { get: true }).select('id').then(function (r) {
      if (!r.error) {
        try { localStorage.setItem(CHAVE_BANCO_PREPARADO, '1'); } catch (erro) { console.log(erro); }
        return true;
      }
      if (r.error.code === 'PGRST202') return false;  // a função não existe
      perguntaDoPreparo = null;                       // sem resposta: pergunta de novo depois
      return null;
    });
  }
  return perguntaDoPreparo;
}

// Devolve o perfil do usuário logado, ou null se ainda não fez o cadastro.
// Os campos internos (moderador, suspensão, datas) só vêm para a própria pessoa.
// agora: não aceita o que o sw.js guardou para uso sem sinal.
async function meuPerfil(usuario, agora) {
  const consulta = (await bancoPreparado()
    ? banco.rpc('meu_perfil', {}, { get: true })
    : banco.from('perfil').select('*')).eq('id', usuario.id).maybeSingle();
  const { data, error } = await (agora ? lerDoBancoAgora(consulta) : consulta);
  if (error) throw error;
  return data;
}

// O Perfil guarda nesta aba um retrato do cartão (perfil-cartao.js). Uma edição confirmada pelo
// banco entra nele na hora; o Perfil confere depois, sem aceitar resposta antiga.
function lerRetratoDoPerfil() {
  try {
    const r = JSON.parse(sessionStorage.getItem(RETRATO_DO_PERFIL_GUARDADO) || 'null');
    return r && r.entrada === entradaDaTela ? r : null;
  } catch (erro) { console.log(erro); return null; }
}
function guardarRetratoDoPerfil(cartao, editado) {
  if (largando || !entradaDaTela || entradaDoAparelho() !== entradaDaTela) return;
  try {
    sessionStorage.setItem(RETRATO_DO_PERFIL_GUARDADO, JSON.stringify({
      entrada: entradaDaTela, ondeEstaOLogin: CHAVE_DO_LOGIN, em: Date.now(), editado: !!editado, cartao: cartao }));
  } catch (erro) { console.log(erro); sessionStorage.removeItem(RETRATO_DO_PERFIL_GUARDADO); }
}
function anotarEdicaoDoPerfil(mudou) {
  const r = lerRetratoDoPerfil();
  if (r) guardarRetratoDoPerfil(Object.assign(r.cartao, mudou), true);
}
function textosDoApoio(apoio) { return (apoio || []).map(function (a) { return NOMES_APOIO[a]; }).filter(Boolean); }
function textosDoSom(som) { return [NOMES_SOM[som]].filter(Boolean); }
// A foto em 240 px, para caber no retrato. Foto de outro site (conta Google): fica o endereço dela
function fotinhaDaFoto(img, foto) {
  if (/^https:/.test(foto) && !fotoDoApp(foto)) return foto;
  const tela = document.createElement('canvas');
  tela.width = tela.height = 240;
  const lado = Math.min(img.naturalWidth, img.naturalHeight);
  tela.getContext('2d').drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, 240, 240);
  return tela.toDataURL('image/jpeg', 0.8);
}

// O que aparece no perfil de outra pessoa
const CAMPOS_PUBLICOS_DO_PERFIL = 'id, nome, foto, bio, apoio, som_no_carro';

// Manda para a tela de entrar se não estiver logado,
// e para o cadastro se ainda não tiver perfil.
// Devolve { usuario, perfil }.
async function exigirCadastro(agora) {
  const usuario = await usuarioDaTela();
  if (!usuario) { irParaEntrar(); return null; }
  const envios = await enviarPreferenciasDoPerfil(usuario.id);
  if (Object.values(envios).includes('recusada')) {
    mostrarAviso('Não foi possível salvar', 'Uma escolha que você fez para o seu perfil não foi aceita. Confira em Acessibilidade e em Multimídia.');
  }
  const perfil = await meuPerfil(usuario, agora);
  if (!perfil) { irParaCadastro(); return null; }
  if (perfil.suspenso) {
    await encerrarConta();
    await mostrarAviso('Conta suspensa', 'Sua conta foi suspensa pelo moderador e não pode mais entrar no app.');
    location.href = './';
    return null;
  }
  ouvirAvisos(usuario);
  return { usuario, perfil };
}

async function sair() {
  // O aparelho sai de qualquer jeito. Se o servidor não confirmou, o Início conta.
  if (!await encerrarConta()) sessionStorage.setItem('lite-saida-sem-resposta', '1');
  location.href = './';
}

// Espera a promessa terminar, dar erro ou passar do prazo, o que vier primeiro
function ateOPrazo(promessa, ms) {
  return new Promise(function (resolver) {
    const tempo = setTimeout(resolver, ms);
    promessa.catch(function (erro) { console.log(erro); }).then(function () { clearTimeout(tempo); resolver(); });
  });
}

// Encerra a conta neste aparelho em até 5 segundos ao todo, com ou sem internet:
//   - até 3,5 segundos para avisar o servidor (notificações e login)
//   - até 1 segundo para apagar o que está no aparelho
// O que o servidor não confirmar não segura a saída. Devolve se o servidor confirmou.
async function encerrarConta() {
  saindo = true;
  esquecerDestino(true);
  avisarSaida();
  banco.removeAllChannels().catch(function (erro) { console.log(erro); });  // nada mais chega ao vivo para esta conta
  let confirmou = false;
  const valendo = ninguemEntrouDepois();
  const avisos = Promise.all([esquecerContaParaUsoSemSinal(), desligarAvisosNoCelular(), fecharNotificacoes()]);
  if (navigator.onLine) {
    // Desligar as notificações no banco precisa do login. O signOut espera por isso, mas só até
    // 2 segundos. "local": encerra só o login deste aparelho. O padrão encerra todos os da
    // pessoa e, se chegasse atrasado, derrubaria o login novo de quem saiu e entrou de novo.
    const login = ateOPrazo(avisos, 2000).then(async function () {
      if (!valendo()) return;
      const { error } = await banco.auth.signOut({ scope: 'local' });
      confirmou = !error;
    });
    await ateOPrazo(Promise.all([avisos, login]), 3500);
  } else await ateOPrazo(avisos, 1000);
  // Se o signOut já tirou o login, o que estiver no aparelho agora é de quem entrou em outra aba
  if (!encerrada && valendo()) localStorage.removeItem(CHAVE_DO_LOGIN);
  encerrada = true;
  await ateOPrazo(apagarDadosGuardados(), 1000);
  return confirmou;
}

// Apaga os dados do banco guardados para uso sem sinal (ao sair ou trocar de conta)
const DADOS_SEM_SINAL = 'caronas-dados-2';  // o mesmo nome do sw.js
const DADOS_ATE_V74 = 'caronas-dados';      // não dizia de que conta era cada resposta
const RASCUNHOS = 'lite_rascunhos_';               // + número da conta
const LUGAR_NA_CONVERSA = 'lite_lugar_na_conversa'; // onde a pessoa estava lendo, só nesta aba
const LUGAR_NO_MURAL = 'lite_lugar_no_mural';       // o ponto da lista onde ela estava (mural.js), idem
const RETRATO_DO_PERFIL_GUARDADO = 'lite_retrato_do_perfil'; // o cartão do Perfil, idem (perfil-cartao.js)
async function apagarDadosGuardados() {
  const valendo = ninguemEntrouDepois();
  // O que a pessoa escreveu e não enviou nas conversas (conversas.js)
  if (contaDaTela && contaDoAparelho() !== contaDaTela) {
    localStorage.removeItem(RASCUNHOS + contaDaTela);
    sessionStorage.removeItem(LUGAR_NA_CONVERSA);
    sessionStorage.removeItem(LUGAR_NO_MURAL);
    sessionStorage.removeItem(RETRATO_DO_PERFIL_GUARDADO);
  }
  try {
    if (window.caches) {
      // Apaga tudo de uma vez, porque a tela pode estar fechando
      const velhos = caches.delete(DADOS_ATE_V74);
      if (valendo()) await caches.delete(DADOS_SEM_SINAL);
      else if (contaDoAparelho() !== contaDaTela) {
        // Outra pessoa já entrou: só sai o que é da conta desta tela
        const caixa = await caches.open(DADOS_SEM_SINAL);
        const daConta = (await caixa.keys()).filter(function (k) { return k.url.endsWith('conta-do-aparelho=' + contaDaTela); });
        await Promise.all(daConta.map(function (k) { return caixa.delete(k); }));
      }
      await velhos;
    }
  } catch (erro) { console.log(erro); }
  if (valendo()) localStorage.removeItem('caronas-push-conferido');
}
// Sem sinal, o login pode vencer e o pedido sai sem o número da conta. Este recado diz ao
// sw.js de quem são as respostas guardadas que ele pode mostrar.
async function anotarContaParaUsoSemSinal() {
  try {
    if (!window.caches) return;
    await caches.delete(DADOS_ATE_V74);  // durante a atualização, o sw.js antigo pode ter criado de novo
    if (!contaDaTela || saindo) return;
    const conta = contaDaTela;
    const caixa = await caches.open(DADOS_SEM_SINAL);
    await caixa.put('conta-do-aparelho', new Response(conta));
    if (saindo || contaDoAparelho() !== conta) await esquecerContaParaUsoSemSinal();  // saiu nesse meio-tempo
  } catch (erro) { console.log(erro); }
}
// Ao sair: sem este recado, o sw.js não mostra nenhum aviso nem dado guardado da conta
async function esquecerContaParaUsoSemSinal() {
  if (!window.caches) return;
  const valendo = ninguemEntrouDepois();
  const conta = contaDaTela;
  const caixa = await caches.open(DADOS_SEM_SINAL);
  const recado = await caixa.match('conta-do-aparelho');
  if (recado && await recado.text() === conta && (valendo() || contaDoAparelho() !== conta)) {
    await caixa.delete('conta-do-aparelho');
  }
}

(function vigiarConta() {
  // "Voltar" até uma tela que era de outra conta: não mostra
  const dona = history.state && history.state.conta;
  if (dona && dona !== contaDaTela && !TROCA_SOZINHA) { largarTela(); return; }
  if (contaDaTela) history.replaceState(estadoDaTela(history.state), '');
  anotarContaParaUsoSemSinal();

  // Tela que o navegador guarda inteira para o "voltar": volta escondida até conferir de quem é
  window.addEventListener('pagehide', function (e) {
    if (e.persisted) document.documentElement.style.visibility = 'hidden';
  });
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    largando = false;
    if (encerrada) { largarTela(); return; }
    saindo = false;
    if (!conferirConta()) return;
    aplicarAcessibilidade();   // pode ter mudado enquanto esta tela estava guardada
    document.documentElement.style.visibility = '';
  });
  window.addEventListener('focus', conferirConta);
  window.addEventListener('storage', conferirConta);
  document.addEventListener('visibilitychange', conferirConta);
})();
banco.auth.onAuthStateChange(function (evento) {
  if (evento === 'SIGNED_OUT' && !contaDoAparelho()) apagarDadosGuardados();
  conferirConta();
});

// ---------- Voltar: um caminho só ----------
// A seta da tela, o gesto do Android e o "voltar" do navegador passam todos pelo histórico:
//   - cada janela aberta (aviso, recorte de foto...) e cada passo de um formulário tem uma entrada
//   - voltar fecha a janela de cima; sem janela, volta um passo; no primeiro passo, sai da tela
// Janela fechada por um botão deixa a entrada dela sobrando. O app tira essa sobra logo depois e,
// se a pessoa voltar antes disso, passa por ela sem gastar o toque.
const janelas = [];            // funções que fecham as janelas abertas; a de cima é a última
let passosDaTela = null;       // { atual, mostrar, base }, nas telas feitas em passos
let aoChegar = null;           // o próximo popstate foi pedido pelo próprio app
let indoEmbora = false;        // o navegador já está indo para outra tela
window.addEventListener('beforeunload', function () { indoEmbora = true; });
window.addEventListener('pageshow', function () { indoEmbora = false; });

// Uma entrada nova ou, se a atual é sobra de uma janela já fechada, a própria sobra
function entrarNoHistorico(extra, endereco) {
  const sobra = lugarNoHistorico.janela > janelas.length;
  if (!sobra) lugarNoHistorico = Object.assign({}, lugarNoHistorico, { pos: lugarNoHistorico.pos + 1 });
  const estado = estadoDaTela(extra);
  if (sobra) history.replaceState(estado, '', endereco || location.href);
  else history.pushState(estado, '', endereco || location.href);
  lugarNoHistorico = lugarDoEstado(estado);
}

// Troca a entrada atual, sem criar outra
function marcarEntrada(extra, endereco) {
  const estado = estadoDaTela(extra);
  if (lugarNoHistorico.janela) estado.janela = lugarNoHistorico.janela;
  history.replaceState(estado, '', endereco || location.href);
  lugarNoHistorico = lugarDoEstado(estado);
}

// Avisa que abriu uma janela. fechar: o que fazer quando a pessoa volta.
// Devolve a função que a janela chama quando fecha sozinha (por um botão).
function abrirJanela(fechar) {
  janelas.push(fechar);
  if (lugarNoHistorico.janela < janelas.length) {
    entrarNoHistorico(Object.assign({}, history.state, { janela: janelas.length }));
  }
  return function () {
    const i = janelas.indexOf(fechar);
    if (i < 0) return;
    janelas.splice(i, 1);
    setTimeout(tirarSobra, 300);  // dá tempo de o botão levar a outra tela ou abrir outra janela
  };
}
function tirarSobra() {
  const sobra = lugarNoHistorico.janela - janelas.length;
  if (sobra <= 0 || indoEmbora || largando || aoChegar) return;
  aoChegar = function () {
    ficarNaRolagem();
    // Outra janela abriu bem nessa hora: devolve a entrada dela
    if (janelas.length > lugarNoHistorico.janela) entrarNoHistorico(Object.assign({}, history.state, { janela: janelas.length }));
  };
  history.go(-sobra);
}

// Ao recuar, o navegador volta a rolagem para onde ela estava quando a janela abriu. Este recuo é do
// app, não da pessoa: se ela já rolou a tela depois de fechar a janela, fica onde está.
function ficarNaRolagem() {
  const x = scrollX, y = scrollY;
  requestAnimationFrame(function () {
    if (scrollX !== x || scrollY !== y) scrollTo({ left: x, top: y, behavior: 'instant' });
  });
}

// Tela em passos. mostrar(passo) desenha o passo e devolve false se ele não vale mais
// (os dados mudaram, ou a tela foi recarregada e o formulário está vazio).
function ligarPassos(mostrar) {
  passosDaTela = { atual: 1, mostrar: mostrar, base: lugarNoHistorico.pos };
  if (lugarNoHistorico.passo !== 1) {
    history.replaceState(estadoDaTela({ passo: 1 }), '');
    lugarNoHistorico = lugarDoEstado(history.state);
  }
}
function avancarPasso(passo) {
  passosDaTela.atual = passo;
  entrarNoHistorico({ passo: passo });
  passosDaTela.mostrar(passo);
}
// Enviou: o formulário não reabre mais, nem voltando nem avançando.
// guardar: o que a tela precisa para mostrar de novo o "Pronto" se for recarregada.
function terminarPassos(guardar) {
  passosDaTela.atual = 'pronto';
  const marcar = function () {
    history.replaceState(estadoDaTela({ passo: 'pronto', pronto: guardar || true }), '');
    lugarNoHistorico = lugarDoEstado(history.state);
  };
  const volta = passosDaTela.base - lugarNoHistorico.pos;
  if (!volta) { marcar(); return; }
  aoChegar = marcar;
  history.go(volta);
}

window.addEventListener('popstate', function (e) {
  const dona = e.state && e.state.conta;
  if (!conferirConta()) return;
  if (dona && dona !== contaDaTela && !TROCA_SOZINHA) { largarTela(); return; }
  const antes = lugarNoHistorico;
  lugarNoHistorico = lugarDoEstado(e.state);
  if (aoChegar) { const terminar = aoChegar; aoChegar = null; terminar(); return; }
  const agora = lugarNoHistorico;
  let mudou = agora.endereco !== antes.endereco;
  let vale = true;
  while (janelas.length > agora.janela) { mudou = true; janelas.pop()(); }
  if (passosDaTela && agora.passo !== passosDaTela.atual) {
    vale = passosDaTela.atual !== 'pronto' && passosDaTela.mostrar(agora.passo) !== false;
    if (vale) { passosDaTela.atual = agora.passo; mudou = true; }
  }
  // Voltou por uma sobra, ou para um passo que não vale mais: segue voltando
  if (!mudou && agora.pos < antes.pos) { history.back(); return; }
  // Avançou para um passo que não vale mais: fica onde estava
  if (!vale && agora.pos > antes.pos) { aoChegar = function () {}; history.go(antes.pos - agora.pos); }
});

// Tem tela do app antes desta? (Aberta por uma notificação, por exemplo, não tem.)
function temParaOndeVoltar() {
  return window.navigation ? window.navigation.canGoBack : history.length > 1;
}
document.addEventListener('click', function (e) {
  const seta = e.target.closest && e.target.closest('a.voltar[href="javascript:history.back()"]');
  if (!seta) return;
  e.preventDefault();
  // data-sem-origem: para onde vai quem abriu esta tela direto. Sem ele, o Início.
  if (temParaOndeVoltar()) history.back(); else location.replace(seta.dataset.semOrigem || './');
});

// "Concluir", nas telas que salvam sozinhas: volta para a tela de antes ou, sem ela, para semOrigem
function concluirTela(semOrigem) {
  if (temParaOndeVoltar()) history.back(); else location.replace(semOrigem);
}

// ---------- Janela aberta: o foco fica nela ----------
// Enquanto uma janela está aberta, a tela de trás sai do teclado e do leitor de tela ("inert"), e o
// foco dá a volta dentro da janela. Quando ela fecha, o foco volta para o controle que a abriu.
const presas = [];             // janelas abertas: { janela, antes, origem, reserva }. A de cima é a última
let parados = [];              // o que está "inert" por causa da janela de cima
let ultimoControle = null;     // o último controle usado fora das janelas
const FOCAVEIS = 'a[href], button, input, select, textarea, [tabindex]';
document.addEventListener('focusin', function (e) {
  if (!e.target.closest('[aria-modal="true"]')) ultimoControle = e.target;
});

function pararFundo() {
  parados.forEach(function (n) { n.inert = false; });
  parados = [];
  const topo = presas[presas.length - 1];
  if (!topo || !topo.janela.isConnected) return;
  for (let no = topo.janela; no !== document.body; no = no.parentElement) {
    Array.from(no.parentElement.children).forEach(function (irmao) {
      if (irmao === no || irmao.inert || irmao.tagName === 'SCRIPT') return;
      irmao.inert = true;
      parados.push(irmao);
    });
  }
}
function controlesDa(janela) {
  return Array.from(janela.querySelectorAll(FOCAVEIS)).filter(function (n) {
    return n.tabIndex >= 0 && !n.disabled && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden';
  });
}
function aceitaFoco(controle) {
  return controle && controle.isConnected && !controle.disabled && !controle.closest('[inert]') &&
    controle.getClientRects().length && getComputedStyle(controle).visibility !== 'hidden';
}
// Devolve a função que solta. Quem chama põe o foco no controle certo da janela.
// origem (opcional): devolve quem recebe o foco na volta quando o controle que abriu a janela não
// tinha foco ou sumiu (a lista foi desenhada de novo, o item foi excluído).
function prenderFoco(janela, origem) {
  const ativo = document.activeElement;
  const dentro = presas.some(function (p) { return p.janela.contains(ativo); });
  const presa = { janela: janela, antes: ativo && ativo !== document.body && !janela.contains(ativo) &&
    (dentro || !ativo.closest('[aria-modal="true"]')) ? ativo : null, origem: origem, reserva: ultimoControle };
  presas.push(presa);
  pararFundo();
  const darAVolta = function (e) {
    if (e.key !== 'Tab') return;
    const lista = controlesDa(janela);
    if (!lista.length) { e.preventDefault(); return; }
    const ponta = e.shiftKey ? lista[0] : lista[lista.length - 1];
    if (document.activeElement !== ponta && janela.contains(document.activeElement)) return;
    e.preventDefault();
    (e.shiftKey ? lista[lista.length - 1] : lista[0]).focus();
  };
  janela.addEventListener('keydown', darAVolta);
  return function () {
    const i = presas.indexOf(presa);
    if (i < 0) return;
    presas.splice(i, 1);
    janela.removeEventListener('keydown', darAVolta);
    pararFundo();
    // Uma janela aberta de dentro desta, que continua aberta, passa a voltar para quem abriu esta
    presas.forEach(function (p) {
      if (janela.contains(p.antes)) { p.antes = presa.antes; p.origem = presa.origem; p.reserva = presa.reserva; }
    });
    // Se quem fechou já levou o foco para outro lugar, fica lá
    const agora = document.activeElement;
    if (agora && agora !== document.body && !janela.contains(agora)) return;
    const volta = aceitaFoco(presa.antes) ? presa.antes : (presa.origem && presa.origem()) || presa.reserva;
    if (aceitaFoco(volta)) volta.focus({ preventScroll: true });
  };
}

// Põe uma janela escrita na tela no caminho do Voltar: ele chama fechar, a mesma função do X.
// Abrir e fechar continua sendo só trocar o aria-hidden; a entrada no histórico é por conta daqui.
// (conversas.js chama abrirJanela por conta própria e não usa esta função.)
const voltarFecha = new Map();   // janela -> { fechar, origem }
function voltarFechaJanela(janela, fechar, origem) { voltarFecha.set(janela, { fechar: fechar, origem: origem }); }

// As janelas que já vêm escritas na tela abrem e fecham trocando o aria-hidden
(function vigiarJanelasDaTela() {
  const soltar = new Map();
  const vigia = new MutationObserver(function (mudancas) {
    const janelas = new Set(mudancas.map(function (m) { return m.target; }));
    janelas.forEach(function (j) {   // primeiro as que fecharam
      if (j.getAttribute('aria-hidden') !== 'false' && soltar.has(j)) { soltar.get(j)(); soltar.delete(j); }
    });
    janelas.forEach(function (j) {
      if (j.getAttribute('aria-hidden') !== 'false' || soltar.has(j)) return;
      const volta = voltarFecha.get(j);
      const fechou = volta && abrirJanela(volta.fechar);
      const soltarFoco = prenderFoco(j, volta && volta.origem);
      soltar.set(j, function () { if (fechou) fechou(); soltarFoco(); });
      if (j.contains(document.activeElement)) return;
      // Ela aparece aos poucos: até ficar visível, nada nela aceita foco
      (function focar(vezes) {
        if (!soltar.has(j) || j.contains(document.activeElement)) return;
        const lista = controlesDa(j);
        if (lista.length) lista[0].focus({ preventScroll: true });
        else if (vezes) requestAnimationFrame(function () { focar(vezes - 1); });
      })(30);
    });
  });
  document.querySelectorAll('[aria-modal="true"][aria-hidden]').forEach(function (j) {
    vigia.observe(j, { attributes: true, attributeFilter: ['aria-hidden'] });
  });
})();

// ---------- Retomar a ação depois de entrar ----------
// Quem tocou em "Vou viajar" sem login volta para "Vou viajar" depois de entrar. Fica guardado
// só o nome da tela (desta lista) e números, datas e opções conferidos aqui.
// Retomar abre a tela e mais nada: quem publica, pede ou confirma é a pessoa.
const VALIDADE_DO_DESTINO = 30 * 60000;
const NUMERO = /^[1-9]\d{0,14}$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const TELAS_PARA_RETOMAR = {
  'viagem-nova.html': { origem: NUMERO, destino: NUMERO, data: DIA, pedido: NUMERO },
  'pedido-novo.html': { origem: NUMERO, destino: NUMERO, data: DIA },
  'mural.html': { tipo: /^(viagens|pedidos|coisas)$/, origem: NUMERO, destino: NUMERO, data: DIA, ordem: /^(proximas|recentes)$/, foco: /^destino$/ },
  'viagem.html': { id: NUMERO, origem: NUMERO, destino: NUMERO },
  'oferecer.html': { pedido: NUMERO },
  'coisa-nova.html': {},
  'minhas-viagens.html': {},
  'conversas.html': {},
  'avisos.html': {},
  'perfil.html': {}
};
function nomeDaTela() { return location.pathname.split('/').pop() || 'index.html'; }

// Só o que está na lista passa; o resto do endereço é jogado fora
function destinoConferido(tela, valores) {
  const regras = Object.prototype.hasOwnProperty.call(TELAS_PARA_RETOMAR, tela) && TELAS_PARA_RETOMAR[tela];
  if (!regras) return null;
  const certos = {};
  Object.keys(regras).forEach(function (nome) {
    const valor = valores[nome];
    if (typeof valor === 'string' && regras[nome].test(valor)) certos[nome] = valor;
  });
  if (tela === 'viagem.html' && !certos.id) return null;
  if (tela === 'oferecer.html' && !certos.pedido) return null;
  return { tela: tela, valores: certos };
}
function guardarDestino() {
  const destino = destinoConferido(nomeDaTela(), Object.fromEntries(new URLSearchParams(location.search)));
  try {
    if (!destino) { sessionStorage.removeItem(CHAVE_DESTINO); return; }
    destino.em = Date.now();
    destino.de = contaDaTela || sessionStorage.getItem(CHAVE_ULTIMA_CONTA);
    anotarSaidaVista();
    sessionStorage.setItem(CHAVE_DESTINO, JSON.stringify(destino));
  } catch (erro) { console.log(erro); }
}
// deConta: a conta saiu ou trocou; quem entrar depois começa do zero
function esquecerDestino(deConta) {
  try {
    // A tentativa que saiu desta aba vai junto; as de outras abas, não
    localStorage.removeItem(TENTATIVA + sessionStorage.getItem(TENTATIVA));
    sessionStorage.removeItem(TENTATIVA);
    sessionStorage.removeItem(CHAVE_DESTINO);
    if (deConta) sessionStorage.removeItem(CHAVE_ULTIMA_CONTA);
  } catch (erro) { console.log(erro); }
}

// A volta do Google pode abrir em outra janela (com o app instalado, o Android a entrega ao app) e
// pode haver mais de um login começado, em abas diferentes. Por isso cada toque em "Entrar com
// Google" é uma tentativa com número próprio: o destino fica no aparelho com esse número, e o
// endereço da volta traz o número, e só ele. Quem recebe a volta usa o destino daquela tentativa,
// nunca o que a aba guardava. Sem número, ou com um que não está aqui, vai para o Início.
function voltaDoGoogle() {
  const endereco = PASTA_DO_APP + 'cadastro.html';
  try {
    const numero = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (n) { return n.toString(16).padStart(2, '0'); }).join('');
    apagarTentativas(true);
    localStorage.removeItem(TENTATIVA + sessionStorage.getItem(TENTATIVA));  // o toque anterior desta aba
    const guardado = sessionStorage.getItem(CHAVE_DESTINO);
    if (guardado) localStorage.setItem(TENTATIVA + numero, guardado);
    sessionStorage.setItem(TENTATIVA, numero);
    return endereco + '?tentativa=' + numero;
  } catch (erro) { console.log(erro); return endereco; }
}
function receberDestinoDoGoogle() {
  const chave = TENTATIVA + new URLSearchParams(location.search).get('tentativa');
  const guardado = localStorage.getItem(chave);
  localStorage.removeItem(chave);   // uma vez só, use ou não
  esquecerDestino();                // o que esta aba guardava pode ser de outra tentativa
  if (!guardado) return;
  const destino = JSON.parse(guardado);
  // Vale só para a conta que entrou nesta tentativa. Se dois logins chegam juntos, o aparelho fica com um.
  const conta = lerToken(new URLSearchParams(location.hash.slice(1)).get('access_token') || '').sub;
  if (conta && destino.de && destino.de !== conta) return;
  if (conta) destino.de = conta;
  sessionStorage.setItem(CHAVE_DESTINO, JSON.stringify(destino));
  anotarSaidaVista();
}
// Todas, ou só as que passaram da validade
function apagarTentativas(soVencidas) {
  Object.keys(localStorage).forEach(function (chave) {
    if (chave.indexOf(TENTATIVA) !== 0) return;
    let em = 0;
    try { em = JSON.parse(localStorage.getItem(chave)).em; } catch (erro) { console.log(erro); }
    if (!soVencidas || !(Math.abs(Date.now() - em) < VALIDADE_DO_DESTINO)) localStorage.removeItem(chave);
  });
}

// Quem toca em Sair numa aba sai do aparelho todo. As outras abas podem não estar no app nessa
// hora para saber. Quando voltam, a marca mudou: o que elas guardavam da conta não vale mais, e
// o link aberto dali em diante é de quem entrar.
function avisarSaida() {
  try {
    localStorage.setItem(CHAVE_SAIDA, String(Date.now()));
    apagarTentativas();
  } catch (erro) { console.log(erro); }
}
function anotarSaidaVista() { sessionStorage.setItem(CHAVE_SAIDA, localStorage.getItem(CHAVE_SAIDA) || ''); }
function saiuDepoisDisso() {
  const vista = sessionStorage.getItem(CHAVE_SAIDA);
  // Sem marca: a conta foi anotada pela v79, que não sabia de saídas em outras abas
  if (vista === null) return !!sessionStorage.getItem(CHAVE_ULTIMA_CONTA);
  return vista !== (localStorage.getItem(CHAVE_SAIDA) || '');
}

// "replace": a tela fechada não fica no histórico, e o voltar não cai nela para ser mandado de novo a Entrar
function irParaEntrar() { guardarDestino(); location.replace('entrar.html'); }
function irParaCadastro() { guardarDestino(); location.replace('cadastro.html'); }

// Usa o destino guardado (uma vez só). Devolve o endereço, ou null para ir ao Início.
async function destinoDepoisDeEntrar(perfil) {
  let guardado = null;
  try { guardado = JSON.parse(sessionStorage.getItem(CHAVE_DESTINO) || 'null'); } catch (erro) { console.log(erro); }
  esquecerDestino();
  if (!guardado || perfil.suspenso || !(Math.abs(Date.now() - guardado.em) < VALIDADE_DO_DESTINO)) return null;
  if (guardado.de && guardado.de !== perfil.id) return null;  // era de outra conta
  const destino = destinoConferido(guardado.tela, guardado.valores || {});
  if (!destino) return null;
  if (destino.tela === 'viagem.html') {
    const { data, error } = await lerDoBancoAgora(banco.from('viagem').select('id').eq('id', destino.valores.id).maybeSingle());
    if (!error && !data) {
      await mostrarAviso('Viagem indisponível', 'A viagem que você ia abrir não está mais disponível. Procure outra no mural.');
      return null;
    }
  }
  const busca = new URLSearchParams(destino.valores).toString();
  return destino.tela + (busca ? '?' + busca : '');
}
async function seguirDepoisDeEntrar(perfil) { location.replace(await destinoDepoisDeEntrar(perfil) || './'); }

(function vigiarDestino() {
  try {
    if (saiuDepoisDisso()) esquecerDestino(true);
    if (nomeDaTela() === 'cadastro.html' && voltandoDoGoogle) receberDestinoDoGoogle();
  } catch (erro) { console.log(erro); }
  // Abriu qualquer outra tela do app: desistiu de entrar
  if (!['entrar.html', 'cadastro.html', 'termos.html', 'privacidade.html'].includes(nomeDaTela())) esquecerDestino();
  try {
    if (contaDaTela) { sessionStorage.setItem(CHAVE_ULTIMA_CONTA, contaDaTela); anotarSaidaVista(); }
  } catch (erro) { console.log(erro); }
})();

// ---------- Aviso na tela (popup) ----------
// mostrarAviso('Título', 'Texto', [{ texto: 'Sim', valor: true, principal: true }, { texto: 'Não', valor: false }])
// O texto pode ser uma lista de parágrafos; { forte: 'texto' } sai em negrito.
// Devolve o "valor" do botão tocado. "ate" é opcional: uma promessa que fecha o aviso sozinha.
// Voltar é o mesmo que tocar na saída (valor false ou null) ou no único botão. Se a janela só tem
// escolhas, devolve undefined: quem chamou não pode tratar isso como uma escolha.
function mostrarAviso(titulo, texto, botoes, ate) {
  botoes = botoes || [{ texto: 'Entendi', valor: true, principal: true }];
  return new Promise(function (resolver) {
    const fundo = document.createElement('div');
    fundo.className = 'aviso';
    fundo.setAttribute('role', 'alertdialog');
    fundo.setAttribute('aria-modal', 'true');
    const caixa = document.createElement('div');
    caixa.className = 'aviso-caixa';
    const h2 = document.createElement('h2');
    h2.textContent = titulo;
    h2.id = 'aviso-titulo-' + Date.now();
    fundo.setAttribute('aria-labelledby', h2.id);
    caixa.appendChild(h2);
    const recado = document.createElement('div');
    recado.id = h2.id + '-texto';
    fundo.setAttribute('aria-describedby', recado.id);
    caixa.appendChild(recado);
    (Array.isArray(texto) ? texto : String(texto).split('\n')).forEach(function (paragrafo) {
      const p = document.createElement('p');
      const forte = paragrafo.forte && document.createElement('strong');
      if (forte) { forte.textContent = paragrafo.forte; p.appendChild(forte); }
      else p.textContent = paragrafo;
      recado.appendChild(p);
    });
    botoes.forEach(function (b) {
      const botao = document.createElement('button');
      botao.className = b.principal ? 'botao-ok' : b.perigo ? 'botao-perigo' : 'botao-secundario';
      if (b.icone) comIcone(botao, b.icone, b.texto); else botao.textContent = b.texto;
      botao.addEventListener('click', function () { fechar(b.valor); });
      caixa.appendChild(botao);
    });
    const saida = botoes.find(function (b) { return b.valor === false || b.valor === null; }) || (botoes.length === 1 && botoes[0]);
    const fechou = abrirJanela(function () { fechar(saida ? saida.valor : undefined); });
    function fechar(valor) {
      if (!fundo.isConnected) return;
      fundo.remove();
      fechou();
      soltarFoco();
      resolver(valor);
    }
    if (ate) ate.then(function () { if (fundo.isConnected) fechar(); }, function () {});
    fundo.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && saida) { e.preventDefault(); fechar(saida.valor); }
    });
    fundo.appendChild(caixa);
    document.body.appendChild(fundo);
    const soltarFoco = prenderFoco(fundo);
    caixa.querySelector('button').focus({ preventScroll: true });  // o título continua à vista
  });
}

// A resposta não chegou inteira: não dá para saber se o banco gravou. Quando o banco
// responde (mesmo recusando), o erro sempre traz um código. Login não confirmado: nem saiu.
function semRespostaDoBanco(erro) {
  return !(erro && erro.code) && !/confirmar o seu login/.test(erro && erro.message);
}

// Mostra um erro de forma simples. Os detalhes técnicos vão só para o console.
//   opcoes.enviando: era um envio, que pode ter sido gravado mesmo sem a resposta
//   opcoes.tentar:   era uma leitura; função do botão "Tentar de novo"
async function mostrarErro(erro, opcoes) {
  console.error(erro);
  opcoes = opcoes || {};
  // Regras do banco (ex.: "Só sobraram 2 vagas") já vêm com uma frase pronta
  if (erro && erro.code === 'P0001') return mostrarAviso('Não deu certo', erro.message);
  // Dois toques ao mesmo tempo no mesmo pedido: o banco guarda só uma reserva
  if (erro && erro.code === '23505' && String(erro.message).indexOf('reserva_ativa_unica') >= 0) {
    return mostrarAviso('Não deu certo', 'Já existe uma reserva dessa pessoa nessa viagem. Veja em Minhas viagens.');
  }
  if (opcoes.enviando && semRespostaDoBanco(erro)) {
    const ver = await mostrarAviso('Envio sem confirmação', 'A conexão caiu. Confira em Minhas viagens se o envio foi concluído.', [
      { texto: 'Ver em Minhas viagens', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
    if (ver) location.href = 'minhas-viagens.html';
    return;
  }
  let titulo = 'Algo deu errado';
  let texto = 'Não deu certo agora. Tente de novo daqui a pouco. Se continuar, fale com o Suporte.';
  if (!navigator.onLine) {
    titulo = 'Sem internet';
    texto = 'Precisa de internet. Tente de novo quando tiver sinal.';
  } else if (/AbortError|confirmar o seu login/.test(erro && erro.message)) {
    // A resposta não chegou a tempo (LIMITE_DA_LEITURA) ou o login vencido não se confirmou
    titulo = 'Internet fraca';
    texto = 'A resposta não chegou. Tente de novo daqui a pouco.';
  } else if (/fetch|network|load failed/i.test(erro && erro.message)) {
    titulo = 'A conexão caiu';
    texto = 'Confira a internet e tente de novo.';
  }
  if (!opcoes.tentar) return mostrarAviso(titulo, texto);
  const denovo = await mostrarAviso(titulo, texto, [
    { texto: 'Tentar de novo', valor: true, principal: true }, { texto: 'Fechar', valor: false }]);
  if (denovo) opcoes.tentar();
}
function recarregarTela() { location.reload(); }

// Número único de um envio
function numeroDoEnvio() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = b[6] & 15 | 64;
  b[8] = b[8] & 63 | 128;
  const h = Array.from(b, function (x) { return x.toString(16).padStart(2, '0'); }).join('');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}

// ---------- Ícones (Lucide, desenhados em icons/icones.svg) ----------
// icone('car') devolve o desenho pronto para pôr dentro de um botão ou título.
function icone(nome) {
  return '<svg class="icone" aria-hidden="true" focusable="false"><use href="icons/icones.svg#' + nome + '"></use></svg>';
}
// Põe um ícone e um texto dentro de um elemento (o texto é seguro, sem HTML)
function comIcone(elemento, nome, texto) {
  elemento.innerHTML = icone(nome);
  const s = document.createElement('span');
  s.textContent = texto;
  elemento.appendChild(s);
}

// ---------- Barra de baixo (Início, Viagens, Perfil) ----------
let bolinhasMarcadas = null;   // usadas por atualizarBolinhas, que a barra já chama ao ser montada
let ultimasBolinhas = 0;
// A tela só precisa ter <nav id="barra-baixo" data-ativa="inicio"></nav>.
(function montarBarraDeBaixo() {
  const lugar = document.getElementById('barra-baixo');
  if (!lugar) return;
const iconesBarra = {
    inicio: '<svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="18" r="2.3"/><circle cx="18" cy="6" r="2.3"/><path d="M8.3 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.7"/></svg>',
    viagens: '<svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>',
    mural: '<svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    conversas: '<svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>',
    perfil: '<svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>'
  };
  const itens = [
    ['inicio', './', 'Início', ''],
    ['viagens', 'minhas-viagens.html', 'Viagens', 'contador-reservas'],
    ['mural', 'mural.html', 'Mural', ''],
    ['conversas', 'conversas.html', 'Mensagens', 'contador-conversas'],
    ['perfil', 'perfil.html', 'Perfil', '']
  ];
  lugar.className = 'barra-baixo';
  lugar.setAttribute('aria-label', 'Menu principal');
  lugar.innerHTML = itens.map(function (i) {
    const ativa = i[0] === lugar.dataset.ativa;
    return '<a class="barra-item' + (ativa ? ' ativa' : '') + '" href="' + i[1] + '"' + (ativa ? ' aria-current="page"' : '') + '>' +
      '<span class="barra-icone" aria-hidden="true">' + iconesBarra[i[0]] + '</span>' + i[2] +
      (i[3] ? '<span id="' + i[3] + '" class="contador-bolinha" hidden></span>' : '') + '</a>';
  }).join('');
  document.body.classList.add('com-barra');
  atualizarBolinhas();
})();

// Bolinhas com número no menu: reservas esperando em Viagens, mensagens não lidas em Mensagens
// e avisos não lidos no sino e em Meu perfil (contador-avisos). Vários pedidos seguidos (uma rajada de avisos) viram um só.
function atualizarBolinhas() {
  if (!bolinhasMarcadas) {
    bolinhasMarcadas = new Promise(function (resolver) {
      setTimeout(resolver, Math.max(0, ultimasBolinhas + 1000 - Date.now()));
    }).then(function () {
      bolinhasMarcadas = null;
      ultimasBolinhas = Date.now();
      return buscarBolinhas();
    });
  }
  return bolinhasMarcadas;
}
async function buscarBolinhas() {
  try {
    const usuario = await usuarioLogado();
    if (!usuario) return;
    // Em Conversas, o total vem junto com a lista
    if (!naoLidas.tela) conferirMensagens();
    const [avisos, reservas] = await Promise.all([avisosNaoLidos(), reservasEsperandoMinhaResposta(usuario)]);
    preencherBolinha('contador-reservas', reservas, ' esperando por você');
    preencherBolinha('contador-avisos', avisos, avisos === 1 ? ' notificação nova' : ' notificações novas');
  } catch (erro) { console.log(erro); }
}

function preencherBolinha(id, n, texto) {
  const bolinha = document.getElementById(id);
  if (!bolinha) return;
  bolinha.textContent = n > 999 ? '999+' : n;
  bolinha.setAttribute('aria-label', n + texto);
  bolinha.hidden = !n;
}

// ---------- Mensagens não lidas ----------
// O banco conta (41-mensagens-nao-lidas.sql): cada pessoa tem, em cada conversa, a última mensagem
// que já apareceu para ela. O sino é outra coisa: marcar os avisos como lidos não mexe aqui.
//   - ao vivo: um canal por pessoa avisa "a conversa X mudou", sem o texto
//   - o app pergunta então só por aquela conversa, ou só pelo total, fora de Conversas
//   - ao ligar o canal, voltar o sinal ou voltar para a tela, confere tudo: o que chegou no
//     intervalo não se perde
//   - de tempo em tempo confere mesmo com o canal ligado, porque ele pode ficar mudo sem avisar.
//     Se algo mudou e o canal não disse, a ligação é refeita
// Os pedidos vão um de cada vez. Assim, uma resposta antiga nunca chega depois de uma mais nova.
const naoLidas = {
  total: null,           // null: ainda não sabe. Nunca mostra zero sem saber
  marca: null,           // muda quando qualquer conversa muda (a da última resposta do banco)
  velho: false,          // sem resposta do banco agora: é o último número que se sabe
  semContagem: false,    // o banco ainda não tem o script 41
  aoVivo: false,         // o canal está recebendo
  tela: null             // conversas.js: { mudou(linha), conferiu(resposta), aberta() }
};
const LIMITE_DA_CONFERENCIA = 8000;
let filaDeMensagens = Promise.resolve();
function naFilaDeMensagens(fazer) {
  const vez = filaDeMensagens.then(fazer);
  filaDeMensagens = vez.catch(function () {});
  return vez;
}

// Só dentro da fila. Devolve a resposta, ou null se o banco ainda não tem o script 41.
async function pedirMensagens(funcao, valores, gravar) {
  const consulta = banco.rpc(funcao, valores || {}, { get: !gravar });
  // As perguntas daqui são pequenas e podem ser repetidas, marcar como lida também. Um pedido
  // pendurado seguraria a fila, então desiste logo e tenta de novo. A lista inteira tem mais tempo.
  const limite = new AbortController();
  const inteira = funcao === 'minhas_conversas' && !valores.p_so;
  const fim = setTimeout(function () { limite.abort(); }, inteira ? LIMITE_DA_LEITURA : LIMITE_DA_CONFERENCIA);
  consulta.abortSignal(limite.signal);
  const { data, error } = await (gravar ? consulta : lerDoBancoAgora(consulta));
  clearTimeout(fim);
  naoLidas.semContagem = !!error && error.code === 'PGRST202';
  if (naoLidas.semContagem) {
    naoLidas.total = null;
    mostrarTotalDeMensagens();
    return null;
  }
  if (error) { naoLidas.velho = true; mostrarTotalDeMensagens(); throw error; }
  if (!conferirConta()) throw new Error('A conta mudou neste aparelho.');
  naoLidas.total = data.total;
  naoLidas.marca = data.marca;
  naoLidas.velho = false;
  mostrarTotalDeMensagens();
  guardarNaCaixa('total-de-mensagens', data.total);
  ouvirConversas();
  return data;
}

function rotuloDeNaoLidas(n) { return n === 1 ? ' mensagem não lida' : ' mensagens não lidas'; }
function mostrarTotalDeMensagens() {
  const n = naoLidas.total || 0;
  preencherBolinha('contador-conversas', n, rotuloDeNaoLidas(n) + (naoLidas.velho ? ', sem atualização agora' : ''));
}

let conferenciaMarcada = null;
let ultimaConferencia = 0;
// ronda: é a conferência de tempo em tempo, e não a resposta a algo que aconteceu
function conferirMensagens(ronda) {
  if (!conferenciaMarcada) {
    conferenciaMarcada = naFilaDeMensagens(async function () {
      // Numa rajada, espera um pouco e pergunta uma vez por várias mensagens
      await new Promise(function (r) { setTimeout(r, Math.max(0, ultimaConferencia + 300 - Date.now())); });
      conferenciaMarcada = null;
      ultimaConferencia = Date.now();
      if (!contaDaTela || saindo) return;
      const antes = naoLidas.marca;
      const data = await pedirMensagens('minhas_nao_lidas');
      if (ronda === true && data && antes !== null && data.marca !== antes) desconfiarDoCanal();
      if (data && naoLidas.tela) naoLidas.tela.conferiu(data);
    }).catch(async function (erro) {
      console.log(erro);
      if (naoLidas.total !== null || naoLidas.semContagem) return;
      // Nada confirmado nesta tela ainda: mostra o último número que este aparelho recebeu
      const guardado = await lerDaCaixa('total-de-mensagens');
      if (guardado === null || naoLidas.total !== null) return;
      naoLidas.total = guardado;
      mostrarTotalDeMensagens();
    });
  }
  return conferenciaMarcada;
}

let canalDeConversas = null;
let ultimoRecado = 0;        // quando o canal disse alguma coisa
let ultimaLigacao = 0;       // quando a ligação foi refeita por último
let entreLigacoes = 20000;   // cresce enquanto refazer não resolve
function ouvirConversas() {
  if (canalDeConversas || !contaDaTela || !banco.channel) return;
  const mudou = function (recado) {
    naoLidas.aoVivo = true;
    ultimoRecado = Date.now();
    entreLigacoes = 20000;
    if (document.hidden || !recado.new || !conferirConta()) return;  // escondida, confere tudo quando voltar
    if (naoLidas.tela) naoLidas.tela.mudou(recado.new);
    // Leu tudo em outro aparelho: o aviso dessa conversa também saiu do sino
    else if (recado.new.lida_ate >= recado.new.ultima) atualizarBolinhas();
    else conferirMensagens();
  };
  const filtro = { schema: 'public', table: 'leitura_conversa', filter: 'pessoa=eq.' + contaDaTela };
  try {
    // Canal separado do de avisos: se este falhar, os avisos continuam chegando
    canalDeConversas = banco.channel('conversas-' + contaDaTela)
      .on('postgres_changes', Object.assign({ event: 'INSERT' }, filtro), mudou)
      .on('postgres_changes', Object.assign({ event: 'UPDATE' }, filtro), mudou)
      // "SUBSCRIBED" chega antes de o banco começar a mandar. Só este recado diz que começou.
      .on('system', {}, function (recado) {
        naoLidas.aoVivo = recado.status === 'ok';
        if (naoLidas.aoVivo) conferirMensagens();
      })
      .subscribe(function (situacao) { if (situacao !== 'SUBSCRIBED') naoLidas.aoVivo = false; });
    // Depois de uma queda, a biblioteca liga de novo sozinha. Aqui só se percebe mais cedo.
    banco.realtime.onHeartbeat(function (situacao) {
      if (situacao === 'timeout' || situacao === 'disconnected') naoLidas.aoVivo = false;
    });
  } catch (erro) { console.log(erro); }
}

// A ronda achou mudança. Se o canal não falou dela pouco antes nem logo depois, ele está mudo.
function desconfiarDoCanal() {
  const desde = Date.now() - 5000;
  setTimeout(function () { if (ultimoRecado < desde) refazerLigacao(); }, 3000);
}
// Derruba e liga de novo. Todos os canais da tela voltam juntos, e cada um confere o que perdeu.
async function refazerLigacao() {
  if (!canalDeConversas || saindo || document.hidden || !navigator.onLine) return;
  if (Date.now() - ultimaLigacao < entreLigacoes) return;
  ultimaLigacao = Date.now();
  entreLigacoes = Math.min(entreLigacoes * 2, 300000);
  naoLidas.aoVivo = false;
  try {
    await banco.realtime.disconnect();
    if (!saindo) banco.realtime.connect();
  } catch (erro) { console.log(erro); }
}

(function vigiarMensagens() {
  if (!document.getElementById('barra-baixo')) return;
  let escondidaEm = 0;
  function voltou() {
    if (document.hidden) { escondidaEm = Date.now(); return; }
    if (!navigator.onLine || !conferirConta()) return;
    // O aparelho pode ter derrubado a ligação enquanto a tela estava escondida ou sem sinal
    if (canalDeConversas && !banco.realtime.isConnected()) banco.realtime.connect();
    else if (canalDeConversas && Date.now() - escondidaEm > 10000) banco.realtime.sendHeartbeat();
    conferirMensagens();
  }
  document.addEventListener('visibilitychange', voltou);
  window.addEventListener('online', voltou);
  window.addEventListener('pageshow', function (e) { if (e.persisted) voltou(); });
  window.addEventListener('offline', function () { naoLidas.aoVivo = false; naoLidas.velho = true; mostrarTotalDeMensagens(); });
  // Garantia, com uma pergunta pequena. Em Conversas: a cada 20 segundos, ou 10 sem o canal.
  // Nas outras telas: a cada minuto, ou 20 segundos sem o canal.
  let batidas = 0;
  let semCanal = 0;
  setInterval(function () {
    batidas++;
    if (document.hidden || !navigator.onLine || naoLidas.semContagem || !contaDaTela || saindo) { semCanal = 0; return; }
    if (canalDeConversas && canalDeConversas.state !== 'joined') naoLidas.aoVivo = false;
    semCanal = naoLidas.aoVivo ? 0 : semCanal + 1;
    if (semCanal > 2) refazerLigacao();   // a biblioteca já teve tempo de ligar sozinha
    const cada = naoLidas.tela ? (naoLidas.aoVivo ? 2 : 1) : (naoLidas.aoVivo ? 6 : 2);
    if (batidas % cada === 0) conferirMensagens(true);
  }, 10000);
})();

// Última resposta certa, para mostrar sem internet. Fica na caixa que o app apaga quando a
// pessoa sai, com o número da conta: nunca serve para outra.
function enderecoNaCaixa(nome) { return PASTA_DO_APP + nome + '?conta-do-aparelho=' + contaDaTela; }
async function guardarNaCaixa(nome, dados) {
  try {
    if (!window.caches || !contaDaTela) return;
    const caixa = await caches.open(DADOS_SEM_SINAL);
    if (saindo || contaDoAparelho() !== contaDaTela) return;
    await caixa.put(enderecoNaCaixa(nome), new Response(JSON.stringify(dados)));
    if (saindo || contaDoAparelho() !== contaDaTela) await caixa.delete(enderecoNaCaixa(nome));  // saiu nesse meio-tempo
  } catch (erro) { console.log(erro); }
}
async function lerDaCaixa(nome) {
  try {
    const guardado = window.caches && await caches.match(enderecoNaCaixa(nome), { cacheName: DADOS_SEM_SINAL });
    return guardado && conferirConta() ? await guardado.json() : null;
  } catch (erro) { console.log(erro); return null; }
}

// ---------- Faixa "Sem internet" ----------
function prepararFaixaSemInternet() {
  let faixa = document.getElementById('faixa-sem-internet');
  if (!faixa) {
    faixa = document.createElement('div');
    faixa.id = 'faixa-sem-internet';
    faixa.className = 'faixa';
    faixa.setAttribute('role', 'status');
    comIcone(faixa, 'wifi-off', 'Sem internet. Mostrando o que já foi carregado.');
    // O estilo vai junto: várias telas têm visual próprio e não usam o estilo.css
    const estilo = document.createElement('style');
    estilo.textContent =
      '#faixa-sem-internet { display: flex; align-items: center; justify-content: center; gap: .5rem; box-sizing: border-box;' +
      ' padding: .6rem 1rem; background: #111111; color: #ffffff; font-size: .9rem; font-weight: 600; line-height: 1.35; text-align: center; }' +
      '#faixa-sem-internet[hidden] { display: none; }' +
      '#faixa-sem-internet .icone { color: #ffd23f; }' +
      '#faixa-sem-internet .icone, #faixa-aviso-novo .icone { width: 1.25em; height: 1.25em; flex-shrink: 0; vertical-align: -.25em; }';
    document.head.appendChild(estilo);
    document.body.prepend(faixa);
  }
  function atualizar() { faixa.hidden = navigator.onLine; }
  window.addEventListener('online', atualizar);
  window.addEventListener('offline', atualizar);
  atualizar();
}
prepararFaixaSemInternet();

// ---------- Service worker (app instalável e abre sem internet) ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').then(function (registro) {
      // Esta tela já abriu inteira: a versão nova que estiver pronta pode entrar em uso
      function trocar() { if (registro.waiting) registro.waiting.postMessage('pode-trocar'); }
      function acompanhar() { if (registro.installing) registro.installing.addEventListener('statechange', trocar); }
      registro.addEventListener('updatefound', acompanhar);
      acompanhar();
      trocar();
    }).catch(function (erro) {
      console.log('Service worker não registrado:', erro);
    });
  });
}

// ---------- Ajudas ----------

// Só os números do telefone: "(73) 99999-0001" vira "73999990001"
function soNumeros(texto) { return String(texto || '').replace(/\D/g, ''); }

// Mostra o telefone bonitinho: "73999990001" vira "(73) 99999-0001"
function telefoneBonito(numeros) {
  const n = soNumeros(numeros);
  if (n.length === 11) return '(' + n.slice(0, 2) + ') ' + n.slice(2, 7) + '-' + n.slice(7);
  if (n.length === 10) return '(' + n.slice(0, 2) + ') ' + n.slice(2, 6) + '-' + n.slice(6);
  return n;
}

// "2026-12-17" com a data do aparelho (sem mudar o fuso)
function dataLocal(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// Valor no campo com vírgula: 12.5 vira "12,5" (no Brasil o teclado do celular usa vírgula)
function valorNoCampo(n) { return n == null || n === '' ? '' : String(Number(n)).replace('.', ','); }

// 30 vira "R$ 30,00" e 1200 vira "R$ 1.200,00"
function dinheiro(valor) {
  if (valor == null || valor === '') return 'A combinar';
  return 'R$ ' + Number(valor).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.');
}

// Total do rateio. A conta é feita em centavos inteiros, para não sobrar fração.
// ---------- Peças das telas novas (LC-09.2). O visual está em telas-lc09.css ----------

// Rateio curto: "R$ 24", "R$ 12,50", "Sem rateio" (zero combinado) ou "A combinar" (sem valor)
function rateioCurto(valor) {
  if (valor == null || valor === '') return 'A combinar';
  if (Number(valor) === 0) return 'Sem rateio';
  return dinheiro(valor).replace(/,00$/, '').replace('R$ ', 'R$\u00a0');
}
function rateioPorVaga(valor) { return Number(valor) ? rateioCurto(valor) + ' por vaga' : rateioCurto(valor); }

// Origem em cima do destino, ligados por uma linha
function blocoDaRota(origem, destino) {
  const bloco = document.createElement('div');
  bloco.className = 'lc-rota';
  // Nome comprido, como "Vila Operária 4 (Michelin)", ganha mais largura antes de quebrar em linhas
  if (Math.max(String(origem).length, String(destino).length) > 16) bloco.classList.add('lc-comprida');
  [['De ', origem], ['Para ', destino]].forEach(function (ponta) {
    const p = document.createElement('p');
    const s = document.createElement('span');
    s.className = 'so-leitor';
    s.textContent = ponta[0];
    p.append(s, ponta[1]);
    bloco.appendChild(p);
  });
  return bloco;
}

function maiuscula(texto) { return texto.charAt(0).toUpperCase() + texto.slice(1); }
// "26 dez."
function diaEMes(data) { return new Date(data).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace(' de ', ' '); }
// "Sáb., 26 dez."
function diaDaSemanaCurto(data) {
  return maiuscula(new Date(data).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')) + '., ' + diaEMes(data);
}
// "Hoje, 26 dez.", "Amanhã, 27 dez." ou "Seg., 28 dez."
function diaProximo(data) {
  const dia = dataLocal(new Date(data));
  const amanha = new Date();
  amanha.setDate(amanha.getDate() + 1);
  if (dia === dataLocal(new Date())) return 'Hoje, ' + diaEMes(data);
  if (dia === dataLocal(amanha)) return 'Amanhã, ' + diaEMes(data);
  return diaDaSemanaCurto(data);
}

// Nota com a estrela amarela: "4,9 (32)" ou, por extenso, "4,9 · 32 avaliações".
// Sem resposta do banco não vira "Novo no app": isso só vale quando se sabe que não há avaliação.
function porNota(elemento, rep, porExtenso) {
  elemento.textContent = '';
  if (!rep || rep.indisponivel || !rep.quantidade) { elemento.textContent = textoDaPessoa(rep); return; }
  elemento.insertAdjacentHTML('beforeend', '<svg class="icone lc-estrela" aria-hidden="true" focusable="false"><use href="icons/icones.svg#estrela-cheia"></use></svg>');
  const leitor = document.createElement('span');
  leitor.className = 'so-leitor';
  leitor.textContent = 'Nota ';
  const media = rep.media.toFixed(1).replace('.', ',');
  elemento.append(leitor, porExtenso
    ? media + ' · ' + rep.quantidade + (rep.quantidade === 1 ? ' avaliação' : ' avaliações')
    : media + ' (' + rep.quantidade + ')');
}

// "Gol prata"; sem modelo, "Carro prata"
function nomeDoVeiculo(veiculo) {
  if (!veiculo) return '';
  const tipos = { carro: 'Carro', moto: 'Moto', caminhonete: 'Caminhonete' };
  return [veiculo.modelo || tipos[veiculo.tipo] || 'Veículo', veiculo.cor].filter(Boolean).join(' ');
}

function totalDoRateio(valorPorVaga, vagas) { return Math.round(Number(valorPorVaga) * 100) * vagas / 100; }
function textoDasVagas(vagas) { return vagas + (vagas === 1 ? ' vaga' : ' vagas'); }
// "R$ 12,00 por vaga · Total: R$ 24,00" (o total só aparece com mais de uma vaga)
function textoDoValor(valor, vagas) {
  if (valor == null || valor === '') return 'Valor a combinar';
  const texto = dinheiro(valor) + ' por vaga' + (vagas > 1 ? ' · Total: ' + dinheiro(totalDoRateio(valor, vagas)) : '');
  return texto.replace(/R\$ /g, 'R$\u00a0');   // o número não se separa do "R$" na quebra de linha
}
// Conta que aparece enquanto a pessoa escreve o valor: "2 vagas × R$ 12,00 = R$ 24,00 no total"
function mostrarConta(lugar, campo, vagas) {
  const valor = lerValor(campo);
  lugar.textContent = valor == null || Number.isNaN(valor) || vagas < 2 ? ''
    : textoDasVagas(vagas) + ' × ' + dinheiro(valor) + ' = ' + dinheiro(totalDoRateio(valor, vagas)) + ' no total';
}

// Lê um campo de valor em reais. Vazio = null ("a combinar"). Devolve NaN se estiver errado.
function lerValor(campo) {
  const texto = String(campo.value).trim();
  if (texto === '') return null;
  const n = Number(texto.replace(',', '.'));
  // Só centavos inteiros: o valor da tela é o mesmo que fica gravado
  return isNaN(n) || n < 0 ? NaN : Math.round(n * 100) / 100;
}
const TEXTO_A_COMBINAR = 'Pode deixar em branco: aparece "A combinar" e vocês acertam o valor pelo WhatsApp.';

// Lista de cidades e povoados, em ordem alfabética
async function carregarLugares() {
  const { data, error } = await banco.from('lugar').select('id, nome, tipo, cidade_de_referencia, latitude, longitude').order('nome');
  if (error) throw error;
  return data;
}

// Nome para mostrar: povoado/lugar novo aparece com a cidade de perto
function nomeComCidade(l, lugares) {
  if (!l || l.tipo === 'cidade' || !l.cidade_de_referencia) return l ? l.nome : '';
  const c = (lugares || []).find(function (x) { return x.id === l.cidade_de_referencia; });
  return c ? l.nome + ' (perto de ' + c.nome + ')' : l.nome;
}

// Preenche uma caixa de escolha (select) com os lugares.
// comOutro: põe no fim a opção "Outro lugar (escrever)".
function preencherLugares(select, lugares, comOutro) {
  const atual = select.value;
  select.innerHTML = '<option value="">Escolha...</option>';
  lugares.forEach(function (l) {
    const op = document.createElement('option');
    op.value = l.id;
    op.textContent = nomeComCidade(l, lugares);
    select.appendChild(op);
  });
  if (comOutro) {
    const op = document.createElement('option');
    op.value = 'outro';
    op.textContent = '+ Outro lugar (escrever)';
    select.appendChild(op);
  }
  if (atual && atual !== 'outro') select.value = atual;
  campoDeDigitarLugar(select);
}

// ---------- Escrever o nome do lugar (com sugestões) ----------
// Em vez da lista enorme, a pessoa toca no campo, o teclado abre, ela digita
// e as cidades que combinam aparecem logo embaixo. Um toque na sugestão escolhe
// e já leva para o próximo campo. A caixa de escolha (select) continua por baixo,
// escondida, e é ela que o resto do app usa.
function semAcento(texto) {
  return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

const AVISO_ESCOLHA_O_LUGAR = 'Toque no nome da cidade na lista para confirmar.';

// Frase para quando falta a rota: diz se é só tocar na lista
function erroDaRota(origem, destino) {
  return [origem, destino].some(function (s) { return !s.value && s._digitar && s._digitar.campo.value.trim(); })
    ? AVISO_ESCOLHA_O_LUGAR : 'Escolha de onde sai e para onde vai.';
}

function campoDeDigitarLugar(select) {
  if (select._digitar) { select._digitar.sincronizar(); return; }

  const id = (select.id || 'lugar') + '-digitar';
  const caixa = document.createElement('div');
  caixa.className = 'digitar-lugar';
  const campo = document.createElement('input');
  campo.type = 'text';
  campo.id = id;
  campo.className = 'digitar-lugar-campo';
  campo.autocomplete = 'off';
  campo.spellcheck = false;
  campo.setAttribute('autocapitalize', 'words');
  campo.setAttribute('role', 'combobox');
  campo.setAttribute('aria-autocomplete', 'list');
  campo.setAttribute('aria-expanded', 'false');
  campo.setAttribute('enterkeyhint', 'next');
  const lista = document.createElement('ul');
  lista.className = 'digitar-lugar-lista';
  lista.id = id + '-lista';
  lista.setAttribute('role', 'listbox');
  lista.hidden = true;
  campo.setAttribute('aria-controls', lista.id);
  const limpar = document.createElement('button');
  limpar.type = 'button';
  limpar.className = 'digitar-lugar-limpar';
  limpar.setAttribute('aria-label', 'Apagar');
  limpar.textContent = '✕';
  caixa.appendChild(campo);
  caixa.appendChild(limpar);
  caixa.appendChild(lista);
  select.insertAdjacentElement('beforebegin', caixa);
  select.classList.add('select-escondido');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  // Quando o código muda select.value, o texto do campo acompanha
  const original = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(select, 'value', {
    configurable: true,
    get: function () { return original.get.call(select); },
    set: function (v) { original.set.call(select, v); sincronizar(); }
  });
  select.addEventListener('change', function () { sincronizar(); });

  const dica = document.createElement('small');
  dica.className = 'digitar-lugar-dica';
  dica.id = id + '-dica';
  dica.setAttribute('role', 'status');
  select.insertAdjacentElement('afterend', dica);

  let marcada = -1;
  let opcoesVisiveis = [];
  let porEscolher = false;   // a pessoa digitou e ainda não escolheu: o texto dela fica
  let editando = false;

  function pedirEscolha(sim) {
    dica.textContent = sim ? AVISO_ESCOLHA_O_LUGAR : '';
    if (sim) { campo.setAttribute('aria-invalid', 'true'); campo.setAttribute('aria-describedby', dica.id); }
    else { campo.removeAttribute('aria-invalid'); campo.removeAttribute('aria-describedby'); }
  }
  function opcaoAtual() { return select.options[select.selectedIndex]; }
  function sincronizar() {
    if (editando) return;
    porEscolher = false;
    pedirEscolha(false);
    const op = opcaoAtual();
    campo.placeholder = select.options[0] ? select.options[0].textContent.replace('Escolha...', 'Digite o nome da cidade') : '';
    campo.value = op && op.value && op.value !== 'outro' ? op.textContent : '';
    limpar.hidden = !campo.value;
  }

  function mostrar() {
    const busca = semAcento(campo.value);
    const todas = opcoesDeLugar();
    // Primeiro o nome exato, depois quem começa assim, quem tem uma palavra assim e quem
    // contém o texto. Por último, os lugares que só ficam "perto de" uma cidade com esse nome.
    const grupos = [[], [], [], [], []];
    if (busca) todas.forEach(function (o) {
      const nome = nomeSemReferencia(o);
      const grupo = nome === busca ? 0 : nome.startsWith(busca) ? 1
        : nome.split(/[\s-]+/).some(function (p) { return p.startsWith(busca); }) ? 2
        : nome.includes(busca) ? 3 : semAcento(o.textContent).includes(busca) ? 4 : -1;
      if (grupo >= 0) grupos[grupo].push(o);
    });
    const achadas = busca ? [].concat.apply([], grupos) : todas;
    opcoesVisiveis = achadas.slice(0, 40);
    const temOutro = Array.from(select.options).some(function (o) { return o.value === 'outro'; });
    lista.innerHTML = '';
    opcoesVisiveis.forEach(function (o, i) {
      const li = document.createElement('li');
      li.id = id + '-op-' + i;
      li.setAttribute('role', 'option');
      li.dataset.valor = o.value;
      li.textContent = o.textContent;
      lista.appendChild(li);
    });
    if (!opcoesVisiveis.length) {
      const li = document.createElement('li');
      li.className = 'digitar-lugar-nada';
      li.textContent = 'Nenhuma cidade com esse nome.';
      lista.appendChild(li);
    }
    if (temOutro) {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.id = id + '-op-outro';
      li.className = 'digitar-lugar-outro';
      li.dataset.valor = 'outro';
      li.textContent = '+ Outro lugar (escrever)';
      lista.appendChild(li);
      opcoesVisiveis = opcoesVisiveis.concat([{ value: 'outro' }]);
    }
    // Enter escolhe a marcada. Com dois lugares de nome igual, ou só "perto de", a pessoa escolhe.
    marcada = busca && grupos[0].length < 2 && grupos[0].concat(grupos[1], grupos[2], grupos[3]).length ? 0 : -1;
    pintar();
    lista.hidden = false;
    campo.setAttribute('aria-expanded', 'true');
  }
  function esconder() {
    lista.hidden = true;
    campo.setAttribute('aria-expanded', 'false');
    campo.removeAttribute('aria-activedescendant');
  }
  function pintar() {
    Array.from(lista.querySelectorAll('[role=option]')).forEach(function (li, i) {
      const sim = i === marcada;
      li.classList.toggle('marcada', sim);
      li.setAttribute('aria-selected', sim ? 'true' : 'false');
      if (sim) { campo.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); }
    });
  }

  function opcoesDeLugar() {
    return Array.from(select.options).filter(function (o) { return o.value && o.value !== 'outro'; });
  }
  // "Faisqueira (perto de Ubaitaba)" vira "faisqueira"
  function nomeSemReferencia(o) { return semAcento(o.textContent.replace(/ \(perto de .*\)$/, '')); }

  // Mudou o texto: o lugar escolhido antes não vale mais
  function soltarEscolha() {
    porEscolher = !!campo.value.trim();
    if (!select.value) return;
    editando = true;
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    editando = false;
  }
  // O texto é o nome exato de um lugar só: vale como escolha. Senão, fica e pede para tocar na lista.
  function resolverTexto() {
    if (!porEscolher) return;
    const busca = semAcento(campo.value);
    const todas = opcoesDeLugar();
    let iguais = todas.filter(function (o) { return semAcento(o.textContent) === busca; });
    const mesmoNome = todas.filter(function (o) { return nomeSemReferencia(o) === busca; });
    if (mesmoNome.length > 1 && !busca.includes('(')) iguais = [];
    else if (!iguais.length) iguais = mesmoNome;
    if (iguais.length !== 1) { pedirEscolha(true); return; }
    esconder();
    select.value = iguais[0].value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function escolher(valor) {
    esconder();
    if (valor === 'outro') {
      select.value = 'outro';
      select.dispatchEvent(new Event('change'));
      return;
    }
    select.value = valor;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    irParaOProximo();
  }
  // Depois de escolher, o próximo campo de lugar vazio já fica pronto para digitar
  function irParaOProximo() {
    const form = select.form || document;
    const campos = Array.from(form.querySelectorAll('.digitar-lugar-campo'));
    const proximo = campos.slice(campos.indexOf(campo) + 1).find(function (c) {
      const sel = c.closest('.digitar-lugar').nextElementSibling;
      return !c.value && !c.closest('[hidden]') && !(sel && sel.hasAttribute('data-sem-pular'));
    });
    if (proximo) proximo.focus();
    else campo.blur();
  }

  campo.addEventListener('focus', function () { campo.select(); mostrar(); });
  campo.addEventListener('input', function () { limpar.hidden = !campo.value; pedirEscolha(false); soltarEscolha(); mostrar(); });
  campo.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (lista.hidden) mostrar(); marcada = Math.min(marcada + 1, opcoesVisiveis.length - 1); pintar(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); marcada = Math.max(marcada - 1, 0); pintar(); }
    else if (e.key === 'Enter') {
      if (!lista.hidden && marcada >= 0 && opcoesVisiveis[marcada]) { e.preventDefault(); escolher(opcoesVisiveis[marcada].value); }
    } else if (e.key === 'Escape') esconder();
  });
  // pointerdown para escolher antes do campo perder o foco
  lista.addEventListener('pointerdown', function (e) {
    const li = e.target.closest('[role=option]');
    if (!li) return;
    e.preventDefault();
    escolher(li.dataset.valor);
  });
  campo.addEventListener('blur', function () {
    setTimeout(function () {
      if (document.activeElement === campo) return;
      esconder();
      resolverTexto();
    }, 150);
  });
  limpar.addEventListener('click', function () {
    const tinha = select.value;
    select.value = '';
    if (tinha) select.dispatchEvent(new Event('change', { bubbles: true }));
    campo.focus();
  });

  // Digitou e já tocou em Continuar: resolve antes de o formulário conferir
  if (select.form) select.form.addEventListener('submit', resolverTexto, true);

  select._digitar = { campo: campo, sincronizar: function () { if (!porEscolher) sincronizar(); } };
  sincronizar();
}

// Janela para escrever um lugar que não está na lista.
// Devolve o id do lugar (novo ou que já existia) ou null se desistir.
function escreverLugarNovo(lugares) {
  return new Promise(function (resolver) {
    const fundo = document.createElement('div');
    fundo.className = 'aviso';
    fundo.setAttribute('role', 'dialog');
    fundo.setAttribute('aria-modal', 'true');
    fundo.setAttribute('aria-labelledby', 'lugar-novo-titulo');
    const cidades = lugares.filter(function (l) { return l.tipo === 'cidade'; });
    fundo.innerHTML =
      '<form class="aviso-caixa formulario" novalidate>' +
      '<h2 id="lugar-novo-titulo">Outro lugar</h2>' +
      '<p>Escreva o nome do lugar (fazenda, povoado, ponto conhecido) e diga de qual cidade fica perto.</p>' +
      '<label class="campo"><span>Nome do lugar</span>' +
      '<input id="lugar-novo-nome" type="text" maxlength="50" autocomplete="off" placeholder="Ex.: Fazenda Boa Vista"></label>' +
      '<label class="campo"><span>Fica perto de qual cidade?</span><select id="lugar-novo-cidade"></select></label>' +
      '<button type="button" class="link-botao" id="lugar-novo-aqui"></button>' +
      '<p class="nota" id="lugar-novo-posicao" aria-live="polite">Se você está nesse lugar agora, toque acima: o app calcula a distância pela estrada até as cidades (guarda só a posição aproximada do lugar, uns 1 km).</p>' +
      '<p class="erro-texto" role="alert"></p>' +
      '<button type="submit" class="botao-ok">Usar esse lugar</button>' +
      '<button type="button" class="botao-secundario" data-sair>Voltar</button>' +
      '</form>';
    document.body.appendChild(fundo);
    const soltarFoco = prenderFoco(fundo);
    preencherLugares(fundo.querySelector('#lugar-novo-cidade'), cidades);
    const form = fundo.querySelector('form');
    const erro = fundo.querySelector('.erro-texto');
    // "Estou nesse lugar agora": pega a posição e já escolhe a cidade mais perto
    let posicao = null;
    const botaoAqui = fundo.querySelector('#lugar-novo-aqui');
    const textoPosicao = fundo.querySelector('#lugar-novo-posicao');
    comIcone(botaoAqui, 'map-pin', 'Estou nesse lugar agora');
    botaoAqui.addEventListener('click', async function () {
      botaoAqui.disabled = true;
      comIcone(botaoAqui, 'map-pin', 'Procurando...');
      try {
        const pos = await pegarPosicao();
        posicao = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        const perto = lugarMaisPerto(cidades, posicao.lat, posicao.lon);
        if (perto && perto.km <= 60) {
          const caixa = fundo.querySelector('#lugar-novo-cidade');
          caixa.value = String(perto.lugar.id);
          caixa.dispatchEvent(new Event('change'));
        }
        comIcone(botaoAqui, 'circle-check', 'Posição marcada');
        textoPosicao.textContent = 'Pronto. Ao salvar, o app calcula a distância pela estrada até as cidades.';
      } catch (falha) {
        console.log(falha);
        posicao = null;
        comIcone(botaoAqui, 'map-pin', 'Estou nesse lugar agora');
        textoPosicao.textContent = 'Não consegui pegar sua localização. Pode salvar assim mesmo: o preço usa a distância da cidade de perto.';
      }
      botaoAqui.disabled = false;
    });
    const fechou = abrirJanela(function () { fechar(null); });
    function fechar(valor) {
      if (!fundo.isConnected) return;  // já voltou enquanto o lugar era criado
      fundo.remove();
      fechou();
      soltarFoco();
      resolver(valor);
    }
    fundo.querySelector('[data-sair]').addEventListener('click', function () { fechar(null); });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      erro.textContent = '';
      const nome = fundo.querySelector('#lugar-novo-nome').value.trim();
      const cidade = Number(fundo.querySelector('#lugar-novo-cidade').value);
      if (nome.length < 3) { erro.textContent = 'Escreva o nome do lugar.'; return; }
      if (!cidade) { erro.textContent = 'Escolha de qual cidade fica perto.'; return; }
      const botao = form.querySelector('.botao-ok');
      botao.disabled = true;
      const { data, error } = await banco.rpc('criar_lugar', { p_nome: nome, p_cidade: cidade });
      botao.disabled = false;
      if (error) {
        if (error.code === 'P0001') erro.textContent = error.message;
        else erro.textContent = navigator.onLine ? 'Não deu certo. Tente de novo.' : 'Precisa de internet para criar um lugar.';
        return;
      }
      if (posicao && data) {
        botao.disabled = true;
        botao.textContent = 'Calculando a distância...';
        await guardarDistanciasDoLugar(data, posicao, cidades);
      }
      fechar(data);
    });
    fundo.querySelector('#lugar-novo-nome').focus();
  });
}

// Distância pela estrada do lugar novo até as cidades (OSRM, servidor da FOSSGIS, um pedido só).
// Sem resposta do OSRM, usa a linha reta × 1,3. O banco confere os números antes de guardar.
async function guardarDistanciasDoLugar(lugarId, posicao, cidades) {
  const lat = Math.round(posicao.lat * 100) / 100, lon = Math.round(posicao.lon * 100) / 100;
  const comPosicao = cidades.filter(function (c) { return c.latitude != null && c.longitude != null; });
  if (!comPosicao.length) return;
  let kms = null;
  const controle = new AbortController();
  const tempo = setTimeout(function () { controle.abort(); }, 8000);
  try {
    const pontos = [[lon, lat]].concat(comPosicao.map(function (c) { return [Number(c.longitude), Number(c.latitude)]; }))
      .map(function (p) { return p[0].toFixed(5) + ',' + p[1].toFixed(5); }).join(';');
    const resposta = await fetch('https://routing.openstreetmap.de/routed-car/table/v1/driving/' + pontos +
      '?sources=0&annotations=distance', { signal: controle.signal });
    const dados = resposta.ok ? await resposta.json() : null;
    if (dados && dados.code === 'Ok') {
      kms = comPosicao.map(function (c, i) {
        const metros = dados.distances[0][i + 1];
        return metros == null ? null : { cidade: c.id, km: Math.max(1, Math.round(metros / 1000)) };
      }).filter(Boolean);
    }
  } catch (erro) {
    console.log(erro);
  } finally {
    clearTimeout(tempo);
  }
  if (!kms) {
    kms = comPosicao.map(function (c) {
      return { cidade: c.id, km: Math.max(1, Math.round(distanciaKm(lat, lon, Number(c.latitude), Number(c.longitude)) * 1.3)) };
    });
  }
  const { error } = await banco.rpc('guardar_distancias_do_lugar', { p_lugar: lugarId, p_lat: lat, p_lon: lon, p_kms: kms });
  if (error) console.log(error);
}

// Caixinha logo embaixo do campo, onde ficam "Usar minha localização" e "Outro lugar"
function caixaDeAcoes(select) {
  const rotulo = select.closest('.campo') || select;
  let caixa = rotulo.nextElementSibling;
  if (!caixa || !caixa.classList.contains('acoes-lugar')) {
    caixa = document.createElement('div');
    caixa.className = 'acoes-lugar';
    rotulo.insertAdjacentElement('afterend', caixa);
  }
  return caixa;
}

// ---------- Usar minha localização ----------
// Pega o GPS do aparelho e escolhe a cidade cadastrada mais perto; depois pergunta
// ao OpenStreetMap o bairro e, se ele estiver na lista, escolhe o bairro.
// A posição da pessoa não é guardada em lugar nenhum.
const DISTANCIA_MAXIMA_KM = 40;

function distanciaKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * r / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

// Povoado só é escolhido pela localização se a pessoa estiver bem perto dele
const RAIO_DO_POVOADO_KM = 2.5;

function lugarMaisPerto(lugares, lat, lon) {
  let melhor = null;
  lugares.forEach(function (l) {
    if (l.latitude == null || l.longitude == null) return;
    const d = distanciaKm(lat, lon, Number(l.latitude), Number(l.longitude));
    if (!melhor || d < melhor.km) melhor = { lugar: l, km: d };
  });
  return melhor;
}

function pegarPosicao() {
  return new Promise(function (resolver, rejeitar) {
    if (!navigator.geolocation) { rejeitar({ code: 'sem-gps' }); return; }
    navigator.geolocation.getCurrentPosition(resolver, rejeitar,
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 5 * 60 * 1000 });
  });
}

// Tira acentos e maiúsculas, para comparar nomes ("São Raimundo" = "sao raimundo")
function nomeSimples(texto) {
  return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Pergunta ao OpenStreetMap (Nominatim, grátis) o endereço daquele ponto.
// Uma pergunta por toque no botão. Se falhar (sem internet, demora), devolve null.
// A resposta fica guardada no aparelho (30 dias) para o mesmo ponto (uns 100 m),
// assim o app não pergunta de novo ao OpenStreetMap (regra de uso do Nominatim).
const ENDERECOS_GUARDADOS = 'caronas-enderecos';
function enderecoGuardado(chave) {
  try {
    const tudo = JSON.parse(localStorage.getItem(ENDERECOS_GUARDADOS) || '{}');
    const item = tudo[chave];
    return item && Date.now() - item.em < 30 * 24 * 3600 * 1000 ? item.endereco : null;
  } catch (erro) { return null; }
}
function guardarEndereco(chave, endereco) {
  try {
    const tudo = JSON.parse(localStorage.getItem(ENDERECOS_GUARDADOS) || '{}');
    tudo[chave] = { em: Date.now(), endereco: endereco };
    // Guarda só os 20 mais novos
    const chaves = Object.keys(tudo).sort(function (a, b) { return tudo[b].em - tudo[a].em; });
    chaves.slice(20).forEach(function (k) { delete tudo[k]; });
    localStorage.setItem(ENDERECOS_GUARDADOS, JSON.stringify(tudo));
  } catch (erro) { console.log(erro); }
}

async function enderecoDoPonto(lat, lon) {
  const chave = lat.toFixed(3) + ',' + lon.toFixed(3);
  const guardado = enderecoGuardado(chave);
  if (guardado) return guardado;
  const controle = new AbortController();
  const tempo = setTimeout(function () { controle.abort(); }, 8000);
  try {
    const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1' +
      '&accept-language=pt-BR&lat=' + lat.toFixed(5) + '&lon=' + lon.toFixed(5);
    const resposta = await fetch(url, { signal: controle.signal });
    if (!resposta.ok) return null;
    const dados = await resposta.json();
    if (!dados || !dados.address) return null;
    guardarEndereco(chave, dados.address);
    return dados.address;
  } catch (erro) {
    console.log(erro);
    return null;
  } finally {
    clearTimeout(tempo);
  }
}

// Procura, entre os lugares que ficam perto da cidade, um com o nome do bairro do endereço
function lugarDoEndereco(lugares, cidade, endereco) {
  const nomes = ['neighbourhood', 'suburb', 'quarter', 'city_district', 'residential',
    'hamlet', 'village', 'isolated_dwelling', 'farm']
    .map(function (k) { return endereco[k]; })
    .filter(function (n) { return n && nomeSimples(n) !== nomeSimples(cidade.nome); });
  const daCidade = lugares.filter(function (l) { return l.cidade_de_referencia === cidade.id; });
  for (const nome of nomes) {
    const procurado = nomeSimples(nome);
    const achado = daCidade.find(function (l) { return nomeSimples(l.nome) === procurado; }) ||
      daCidade.find(function (l) { return nomeSimples(l.nome).replace(/^(bairro|vila|jardim|jd) /, '') === procurado.replace(/^(bairro|vila|jardim|jd) /, ''); });
    if (achado) return { lugar: achado, bairro: nome };
  }
  return { lugar: null, bairro: nomes[0] || '' };
}

// Texto curto do endereço: "Rua X, 12 – Bairro Y"
function textoDoEndereco(endereco) {
  const rua = [endereco.road, endereco.house_number].filter(Boolean).join(', ');
  const bairro = endereco.neighbourhood || endereco.suburb || endereco.quarter ||
    endereco.hamlet || endereco.village || '';
  return [rua, bairro].filter(Boolean).join(' – ');
}

// soCidade: só escolhe a cidade (no mural, para não esconder viagens da cidade toda)
function ligarMinhaLocalizacao(select, pegarLugares, soCidade) {
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'link-botao botao-localizacao';
  comIcone(botao, 'map-pin', 'Usar minha localização');
  const caixa = caixaDeAcoes(select);
  caixa.insertBefore(botao, caixa.firstChild);
  // Linha com o endereço achado (só aparece depois de usar o botão)
  const linha = document.createElement('p');
  linha.className = 'nota endereco-achado';
  linha.setAttribute('aria-live', 'polite');
  linha.hidden = true;
  caixa.appendChild(linha);
  function limparLinha() { linha.hidden = true; linha.textContent = ''; }
  let peloBotao = false;

  botao.addEventListener('click', async function () {
    botao.disabled = true;
    comIcone(botao, 'map-pin', 'Procurando...');
    limparLinha();
    try {
      const pos = await pegarPosicao();
      const lat = pos.coords.latitude, lon = pos.coords.longitude;
      const lugares = pegarLugares();
      const perto = lugarMaisPerto(lugares.filter(function (l) { return l.tipo === 'cidade'; }), lat, lon);
      // Está num povoado da lista (bem perto dele e mais perto que da cidade)?
      const povoado = soCidade ? null : lugarMaisPerto(lugares.filter(function (l) { return l.tipo === 'povoado'; }), lat, lon);
      const noPovoado = povoado && perto && povoado.km <= RAIO_DO_POVOADO_KM && povoado.km < perto.km;
      if (!perto) {
        await mostrarAviso('Não deu', 'As cidades ainda não têm posição cadastrada. Escolha na lista.');
      } else if (perto.km > DISTANCIA_MAXIMA_KM) {
        await mostrarAviso('Longe das cidades do app',
          'Você está a uns ' + Math.round(perto.km) + ' km de ' + perto.lugar.nome + ', a cidade mais perto do app.\n' +
          'Escolha na lista ou use "Outro lugar".');
      } else {
        // Primeiro a cidade; depois tenta achar o bairro pelo endereço
        let escolhido = noPovoado ? povoado.lugar : perto.lugar;
        if (!soCidade && !noPovoado) comIcone(botao, 'map-pin', 'Procurando o bairro...');
        const endereco = soCidade || noPovoado ? null : await enderecoDoPonto(lat, lon);
        if (endereco) {
          const achado = lugarDoEndereco(lugares, perto.lugar, endereco);
          if (achado.lugar) escolhido = achado.lugar;
          const texto = textoDoEndereco(endereco);
          if (texto || (!achado.lugar && achado.bairro)) {
            linha.textContent = 'Você está em: ' + (texto || achado.bairro) +
              (achado.lugar || !achado.bairro ? '.' : '. Esse bairro ainda não está na lista, então escolhemos a cidade.') +
              ' (endereço: © OpenStreetMap)';
            linha.hidden = false;
          }
        }
        select.value = String(escolhido.id);
        peloBotao = true;
        select.dispatchEvent(new Event('change'));
        peloBotao = false;
        comIcone(botao, 'map-pin', nomeComCidade(escolhido, lugares) + ' (pela sua localização)');
        botao.disabled = false;
        return;
      }
    } catch (erro) {
      console.log(erro);
      if (erro && erro.code === 1) {
        await mostrarAviso('Localização bloqueada',
          'O navegador não deixou o app ver sua localização.\n' +
          'Para liberar: toque no desenho ao lado do endereço do site (no alto da tela), depois em "Permissões" ou "Local", e escolha "Permitir".\n' +
          'Ou escolha a cidade na lista.');
      } else {
        await mostrarAviso('Não achei sua localização',
          'Confira se a localização (GPS) do aparelho está ligada e tente de novo. Ou escolha a cidade na lista.');
      }
    }
    comIcone(botao, 'map-pin', 'Usar minha localização');
    botao.disabled = false;
  });
  // Se a pessoa trocar na lista, o botão volta ao normal
  select.addEventListener('change', function (e) {
    if (!peloBotao) { comIcone(botao, 'map-pin', 'Usar minha localização'); limparLinha(); }
  });
}

// Liga a opção "Outro lugar" de uma caixa de escolha.
// pegarLugares(): a lista atual; aoCriar(id): recarrega as listas e escolhe o lugar novo.
function ligarOutroLugar(select, pegarLugares, aoCriar) {
  let anterior = select.value;
  // Botão "Outro lugar" logo embaixo da caixa de escolha
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'link-botao botao-outro-lugar';
  comIcone(botao, 'plus', 'Outro lugar (escrever)');
  const rotulo = select.closest('.campo');
  const nomeDoCampo = rotulo && rotulo.querySelector('span') ? rotulo.querySelector('span').textContent : '';
  if (nomeDoCampo) botao.setAttribute('aria-label', 'Outro lugar em "' + nomeDoCampo + '" (escrever)');
  caixaDeAcoes(select).appendChild(botao);
  botao.addEventListener('click', function () {
    if (select.value !== 'outro') anterior = select.value;
    select.value = 'outro';
    select.dispatchEvent(new Event('change'));
  });
  select.addEventListener('focus', function () { if (select.value !== 'outro') anterior = select.value; });
  select.addEventListener('change', async function (e) {
    if (select.value !== 'outro') { anterior = select.value; return; }
    e.stopImmediatePropagation();
    const id = await escreverLugarNovo(pegarLugares());
    if (!id) { select.value = anterior; return; }
    await aoCriar(id);
    select.value = String(id);
    anterior = select.value;
    select.dispatchEvent(new Event('change'));
  });
}

// Preço sugerido de uma rota: { distancia_km, sugerido, rota_conhecida } ou null
// (sugestão apenas; rota_conhecida = valor obrigatório, senão pode ser "a combinar")
async function buscarPreco(origem, destino) {
  const { data, error } = await banco.rpc('preco_sugerido', { p_origem: origem, p_destino: destino });
  if (error) throw error;
  return data && data.length ? data[0] : null;
}

// Mostra uma lista de "nome: valor" num <dl>
function preencherResumo(lista, linhas) {
  lista.innerHTML = '';
  linhas.forEach(function (l) {
    const dt = document.createElement('dt'); dt.textContent = l[0];
    const dd = document.createElement('dd'); dd.textContent = l[1];
    lista.appendChild(dt); lista.appendChild(dd);
  });
}

// ---------- Abrir no GPS ----------
// Abre o aplicativo de mapa/GPS que a pessoa já tem (OsmAnd, MapFactor, Google Maps, Waze...)
// no lugar indicado. No Android o próprio celular pergunta qual aplicativo usar.
// O ponto é o centro da cidade ou do povoado (o ponto de encontro vai escrito no nome).
function posicaoDoLugar(lugar, lugares) {
  if (!lugar) return null;
  if (lugar.latitude != null && lugar.longitude != null) {
    return { lat: Number(lugar.latitude), lon: Number(lugar.longitude) };
  }
  const cidade = lugares.find(function (l) { return l.id === lugar.cidade_de_referencia; });
  return cidade && cidade.latitude != null ? { lat: Number(cidade.latitude), lon: Number(cidade.longitude) } : null;
}

function enderecoDoGps(lat, lon, nome) {
  const ponto = lat.toFixed(5) + ',' + lon.toFixed(5);
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) {
    return 'geo:' + ponto + '?q=' + ponto + '(' + encodeURIComponent(String(nome || '').replace(/[()]/g, '')) + ')';
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return 'https://maps.apple.com/?ll=' + ponto + '&q=' + encodeURIComponent(nome || '');
  }
  return 'https://www.openstreetmap.org/?mlat=' + lat.toFixed(5) + '&mlon=' + lon.toFixed(5) + '#map=15/' + lat.toFixed(5) + '/' + lon.toFixed(5);
}

// Cria o botão "Abrir no GPS" (ou null, se o lugar não tem posição)
function botaoDoGps(lugarId, lugares, pontoDeEncontro, classe) {
  const lugar = lugares.find(function (l) { return l.id === lugarId; });
  const pos = posicaoDoLugar(lugar, lugares);
  if (!pos) return null;
  const nome = pontoDeEncontro ? pontoDeEncontro + ' - ' + lugar.nome : lugar.nome;
  const b = document.createElement('a');
  b.className = classe || 'botao-secundario';
  b.href = enderecoDoGps(pos.lat, pos.lon, nome);
  b.target = '_blank';
  b.rel = 'noopener';
  comIcone(b, 'navigation', 'Abrir no GPS');
  b.setAttribute('aria-label', 'Abrir ' + lugar.nome + ' no aplicativo de GPS');
  return b;
}

// ---------- Previsão do tempo (Open-Meteo, grátis) ----------
// Só para viagens dos próximos 15 dias. Fica guardada por 3 horas.
// Devolve um texto curto ("Chuva forte prevista: 25 mm, 80% de chance") ou null.
async function previsaoDoDia(lat, lon, quando) {
  const dia = new Date(quando);
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const dias = Math.floor((dia - hoje) / 86400000);
  if (dias < 0 || dias > 15) return null;
  const data = dia.getFullYear() + '-' + String(dia.getMonth() + 1).padStart(2, '0') + '-' + String(dia.getDate()).padStart(2, '0');
  const chave = 'caronas-tempo:' + lat.toFixed(2) + ',' + lon.toFixed(2) + ':' + data;
  try {
    const guardado = JSON.parse(sessionStorage.getItem(chave) || 'null');
    if (guardado && Date.now() - guardado.em < 3 * 3600 * 1000) return guardado.texto;
  } catch (erro) { /* segue */ }
  const controle = new AbortController();
  const tempo = setTimeout(function () { controle.abort(); }, 8000);
  try {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(2) + '&longitude=' + lon.toFixed(2) +
      '&daily=precipitation_sum,precipitation_probability_max&timezone=America%2FBahia' +
      '&start_date=' + data + '&end_date=' + data;
    const resposta = await fetch(url, { signal: controle.signal });
    if (!resposta.ok) return null;
    const d = (await resposta.json()).daily;
    if (!d || !d.precipitation_sum) return null;
    const mm = d.precipitation_sum[0], chance = d.precipitation_probability_max ? d.precipitation_probability_max[0] : null;
    if (mm == null) return null;
    let texto;
    if (mm >= 20) texto = 'Chuva forte prevista';
    else if (mm >= 5) texto = 'Chuva prevista';
    else if (mm >= 1) texto = 'Pode chover um pouco';
    else texto = 'Sem chuva prevista';
    if (mm >= 1) texto += ' (' + Math.round(mm) + ' mm' + (chance != null ? ', ' + chance + '% de chance' : '') + ')';
    if (mm >= 20) texto += '. Cuidado com estrada de terra.';
    try { sessionStorage.setItem(chave, JSON.stringify({ em: Date.now(), texto: texto })); } catch (erro) { /* segue */ }
    return texto;
  } catch (erro) {
    console.log(erro);
    return null;
  } finally {
    clearTimeout(tempo);
  }
}

// Tempo agora no lugar onde a pessoa está (Open-Meteo). Fica guardado por 30 minutos.
// Devolve { graus, icone, texto } ou null.
async function tempoAgora(lat, lon) {
  const chave = 'caronas-tempo-agora:' + lat.toFixed(2) + ',' + lon.toFixed(2);
  try {
    const guardado = JSON.parse(sessionStorage.getItem(chave) || 'null');
    if (guardado && Date.now() - guardado.em < 30 * 60 * 1000) return guardado.tempo;
  } catch (erro) { /* segue */ }
  const controle = new AbortController();
  const espera = setTimeout(function () { controle.abort(); }, 8000);
  try {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(2) + '&longitude=' + lon.toFixed(2) +
      '&current=temperature_2m,weather_code,is_day&hourly=precipitation_probability&forecast_hours=6&timezone=America%2FBahia';
    const resposta = await fetch(url, { signal: controle.signal });
    if (!resposta.ok) return null;
    const d = await resposta.json();
    if (!d.current || d.current.temperature_2m == null) return null;
    const codigo = d.current.weather_code, dia = d.current.is_day !== 0;
    const chances = (d.hourly && d.hourly.precipitation_probability) || [];
    const maior = chances.reduce(function (a, b) { return Math.max(a, b || 0); }, 0);
    let icone = dia ? 'sun' : 'moon';
    if (codigo === 2) icone = dia ? 'cloud-sun' : 'cloud';
    else if (codigo === 3 || codigo === 45 || codigo === 48) icone = 'cloud';
    else if (codigo >= 51 && codigo <= 82) icone = 'cloud-rain';
    else if (codigo >= 95) icone = 'cloud-lightning';
    let texto;
    if (codigo >= 51) texto = 'Chovendo';
    else if (maior >= 50) texto = 'Chuva mais tarde';
    else texto = 'Sem chuva';
    const tempo = { graus: Math.round(d.current.temperature_2m), icone: icone, texto: texto };
    try { sessionStorage.setItem(chave, JSON.stringify({ em: Date.now(), tempo: tempo })); } catch (erro) { /* segue */ }
    return tempo;
  } catch (erro) {
    console.log(erro);
    return null;
  } finally {
    clearTimeout(espera);
  }
}

// Abre o WhatsApp da pessoa com uma mensagem pronta
function abrirWhatsApp(telefone, texto) {
  const numero = soNumeros(telefone);
  const comPais = numero.length <= 11 ? '55' + numero : numero;
  window.open('https://wa.me/' + comPais + '?text=' + encodeURIComponent(texto), '_blank');
}

// "qui., 17 de dez. · 07:00"
function diaEHora(dataHora) {
  const d = new Date(dataHora);
  return d.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' +
    d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

// Número de reservas esperando minha resposta (para o número no atalho)
async function reservasEsperandoMinhaResposta(usuario) {
  const [rr, ra] = await Promise.all([
    banco.from('reserva')
      .select('id, proposto_por, passageiro, situacao, viagem(motorista, data_hora, cancelada_em)')
      .in('situacao', ['pendente', 'contraproposta', 'aceita']),
    banco.from('avaliacao').select('reserva').eq('quem_avaliou', usuario.id)
  ]);
  if (rr.error) throw rr.error;
  const avaliadas = new Set((ra.data || []).map(function (a) { return a.reserva; }));
  const agora = new Date();
  return rr.data.filter(function (r) {
    if (!r.viagem) return false;
    if (r.situacao === 'aceita') return podeAvaliar(r, agora) && !avaliadas.has(r.id);
    if (new Date(r.viagem.data_hora) < agora) return false;
    const meuLado = r.viagem.motorista === usuario.id ? 'motorista' : 'passageiro';
    return r.proposto_por !== meuLado;
  }).length;
}

// Avaliação: abre 24 horas depois da saída e fica aberta por 7 dias
// (o banco confere a mesma regra). Quem não pode avaliar esta reserva: null.
function prazoDaAvaliacao(r) {
  if (r.situacao !== 'aceita' || !r.viagem || r.viagem.cancelada_em) return null;
  const saida = new Date(r.viagem.data_hora).getTime();
  return { abre: saida + 24 * 3600000, fecha: saida + 8 * 86400000 };
}
function podeAvaliar(r, agora) {
  const prazo = prazoDaAvaliacao(r);
  const t = (agora || new Date()).getTime();
  return !!prazo && t >= prazo.abre && t <= prazo.fecha;
}

// Quando a avaliação abre e quando fecha, para quem ainda não avaliou
function textoDoPrazo(r) {
  const prazo = prazoDaAvaliacao(r);
  if (!prazo) return '';
  const agora = Date.now();
  if (agora < prazo.abre) return 'Você poderá avaliar em ' + diaEHoraDoPrazo(prazo.abre) + '.';
  if (agora <= prazo.fecha) return 'Avalie até ' + diaEHoraDoPrazo(prazo.fecha) + '.';
  return 'O prazo para avaliar terminou em ' + diaEHoraDoPrazo(prazo.fecha) + '.';
}
function diaEHoraDoPrazo(t) {
  const d = new Date(t);
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' }) + ', às ' + horaDoApp(d);
}

const SIGNIFICADO_ESTRELAS = ['', 'Muito ruim', 'Ruim', 'Normal', 'Boa', 'Ótima'];
function textoDasEstrelas(n) { return n + (n === 1 ? ' estrela' : ' estrelas'); }

// Grava a nota de uma reserva. Viagens e Histórico usam este mesmo caminho.
// Devolve { estrelas, jaExistia }. As estrelas são as que estão no banco: se já havia uma nota
// (outra aba, ou um envio cuja resposta se perdeu), vale a que ficou gravada.
// Erro sem código (semRespostaDoBanco): não deu para saber se gravou. A próxima tentativa confere
// antes de enviar.
const notasSemConfirmacao = new Set();
async function gravarAvaliacao(reservaId, autorId, destinatarioId, estrelas) {
  async function notaNoBanco() {
    const { data, error } = await lerDoBancoAgora(banco.from('avaliacao').select('estrelas')
      .eq('reserva', reservaId).eq('quem_avaliou', autorId).maybeSingle());
    if (error) throw error;
    notasSemConfirmacao.delete(reservaId);
    return data && data.estrelas;
  }
  if (notasSemConfirmacao.has(reservaId)) {
    const antes = await notaNoBanco();
    if (antes) return { estrelas: antes, jaExistia: true };
  }
  const { error } = await banco.from('avaliacao').insert({
    reserva: reservaId, quem_avaliou: autorId, quem_foi_avaliado: destinatarioId, estrelas: estrelas });
  if (!error) return { estrelas: estrelas, jaExistia: false };
  if (error.code === '42501') {
    throw { code: 'P0001', recusada: true, message: 'Não dá para avaliar esta viagem agora. A avaliação abre 24 horas depois da saída e fica aberta por 7 dias.' };
  }
  const semResposta = semRespostaDoBanco(error);
  if (!semResposta && error.code !== '23505') throw error;
  if (semResposta) notasSemConfirmacao.add(reservaId);
  let gravada;
  try { gravada = await notaNoBanco(); } catch (erro) { console.log(erro); throw semResposta ? error : erro; }
  if (gravada) return { estrelas: gravada, jaExistia: !semResposta };
  notasSemConfirmacao.add(reservaId);   // o envio ainda pode chegar ao banco: a próxima tentativa confere
  throw { code: 'P0001', message: 'A conexão falhou e a sua nota ainda não aparece. Tente de novo.' };
}

// ---------- Reputação (estrelas) ----------
// O nível de cancelamento não aparece mais para os outros (decisão D-04):
// virou dado interno do moderador. Aqui só vêm as estrelas.

// Devolve { idDaPessoa: { media, quantidade } }
//   media e quantidade: nota em estrelas (só aparece depois da 1ª avaliação)
//   indisponivel: não deu para saber agora
// doBanco: não aceita a resposta guardada no aparelho (depois de enviar uma nota, ela é de antes)
async function carregarNiveis(ids, doBanco) {
  const unicos = Array.from(new Set(ids.filter(Boolean)));
  if (!unicos.length) return {};
  const consulta = banco.from('nota_perfil').select('perfil, media, quantidade').in('perfil', unicos);
  const ra = await (doBanco ? lerDoBancoAgora(consulta) : consulta);
  const mapa = {};
  function pegar(id) { return mapa[id] || (mapa[id] = {}); }
  // Sem resposta não é o mesmo que sem avaliações
  if (ra.error) { console.log(ra.error); unicos.forEach(function (id) { pegar(id).indisponivel = true; }); }
  else ra.data.forEach(function (n) { pegar(n.perfil).media = Number(n.media); pegar(n.perfil).quantidade = n.quantidade; });
  return mapa;
}

// Nota em estrelas: "★ 4,8 (3 avaliações)"
function textoDaNota(media, quantidade) {
  return '★ ' + media.toFixed(1).replace('.', ',') + ' (' + quantidade + (quantidade === 1 ? ' avaliação)' : ' avaliações)');
}

// Texto curto para mostrar no cartão: "★ 4,8 (3 avaliações)" ou "Novo no app", que só vale com a resposta do banco
function textoDaPessoa(rep) {
  rep = rep || {};
  if (rep.indisponivel) return 'Avaliações indisponíveis agora';
  return rep.quantidade ? textoDaNota(rep.media, rep.quantidade) : 'Novo no app';
}

// O navegador devolveu a tela inteira, sem recarregar: o que ela mostra pode ter mudado no banco
function quandoVoltarInteira(fazer) {
  window.addEventListener('pageshow', function (e) { if (e.persisted && !largando) fazer(); });
}

// Abre o WhatsApp para escolher um contato (ex.: compartilhar a viagem com a família)
function compartilharNoWhatsApp(texto) {
  window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank');
}

// O link de uma viagem leva só o número dela. Quem abre sem ter entrado passa por Entrar e volta
// para a mesma viagem ("Retomar a ação depois de entrar").
function linkDaViagem(id) { return PASTA_DO_APP + 'viagem.html?id=' + Number(id); }

// Divulgar uma viagem: rota, dia e link. Sem nomes, telefone, veículo nem ponto de encontro; o que
// vai para a família é outro texto, em Minhas viagens. rota: 'Itamaraty → Itabuna'
async function compartilharViagem(id, rota, dataHora) {
  const link = linkDaViagem(id);
  const texto = 'Carona ' + rota + '\n' + quandoPorExtenso(dataHora) + '\nVeja a viagem no Lite Caronas:';
  const opcoes = [{ texto: 'Enviar no WhatsApp', valor: 'whatsapp', principal: true }];
  if (navigator.share) opcoes.push({ texto: 'Enviar por outro app', valor: 'outro' });
  opcoes.push({ texto: 'Copiar o link', valor: 'copiar' }, { texto: 'Voltar', valor: null });
  const como = await mostrarAviso('Compartilhar viagem', 'A mensagem leva a rota, o dia e o link. Para ver a viagem, a pessoa entra no app com a conta Google e volta direto para ela.', opcoes);
  if (como === 'whatsapp') compartilharNoWhatsApp(texto + '\n' + link);
  if (como === 'copiar') await copiarLink(link);
  if (como === 'outro') {
    try { await navigator.share({ title: 'Carona ' + rota, text: texto, url: link }); }
    catch (erro) {
      if (erro.name === 'AbortError') return;   // a pessoa desistiu
      console.log(erro);
      await copiarLink(link);
    }
  }
}
async function copiarLink(link) {
  try {
    await navigator.clipboard.writeText(link);
    await mostrarAviso('Link copiado', 'Agora é só colar onde quiser.');
  } catch (erro) {
    console.log(erro);
    await mostrarAviso('Copie o link', ['O app não conseguiu copiar sozinho. Segure o dedo no link abaixo e escolha "Copiar":', link]);
  }
}
function quandoPorExtenso(dataHora) {
  const d = new Date(dataHora);
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'numeric' }) +
    ', às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

// ---------- Mostrar fotos ----------
// A foto do app é baixada com o login da pessoa e fica só na memória da tela: nenhum link
// que abra a foto é criado ou guardado. Se o banco não autorizar, aparece o desenho padrão.
const SEM_FOTO = 'icons/sem-foto.svg';

// No banco a foto está como caminho ("fotos/<id>.jpg?v=1") ou como o link público antigo.
// Devolve { balde, caminho, versao }, ou null se for um link de fora (foto da conta Google).
function fotoDoApp(foto) {
  const publico = SUPABASE_URL + '/storage/v1/object/public/';
  const resto = foto.indexOf(publico) === 0 ? foto.slice(publico.length) : foto;
  const m = /^(fotos|coisas)\/([\w\/.-]+)(\?v=\d+)?$/.exec(resto);
  return m && !resto.includes('..') ? { balde: m[1], caminho: m[2], versao: m[3] || '' } : null;
}

const fotosBaixadas = {};  // para não baixar duas vezes a mesma foto na mesma tela
function baixarFoto(f) {
  const nome = f.balde + '/' + f.caminho;
  const chave = nome + f.versao;
  if (!fotosBaixadas[chave]) {
    fotosBaixadas[chave] = (async function () {
      const { data } = await banco.auth.getSession();
      if (!data.session) return null;
      // "no-cache": o navegador sempre pergunta ao servidor antes de reaproveitar a foto,
      // então ela nunca aparece para uma conta que não pode ver
      const resposta = await pedirAoBanco(SUPABASE_URL + '/storage/v1/object/authenticated/' + nome + f.versao, {
        cache: 'no-cache',
        headers: { apikey: SUPABASE_CHAVE_PUBLICA, Authorization: 'Bearer ' + data.session.access_token }
      });
      if (!resposta.ok) return null;
      return URL.createObjectURL(await resposta.blob());
    })().catch(function (erro) { console.log(erro); return null; })
      .then(function (endereco) {
        if (!endereco) delete fotosBaixadas[chave];  // pode tentar de novo
        return endereco;
      });
  }
  return fotosBaixadas[chave];
}

async function enderecoDaFotoDoApp(f) {
  const preparado = await bancoPreparado();
  if (preparado === null) return null;
  if (preparado) return baixarFoto(f);
  // Banco ainda sem o script 36: as fotos continuam no link público de sempre
  return banco.storage.from(f.balde).getPublicUrl(f.caminho).data.publicUrl + f.versao;
}

// Põe a foto na imagem. Sem foto ou com falha: o desenho padrão, ou o que "semFoto" fizer.
function porFoto(img, foto, semFoto) {
  const vez = img.vezDaFoto = {};  // se a imagem mudar de foto no meio, vale a última
  function falhou() {
    if (img.vezDaFoto !== vez) return;
    img.onerror = null;
    if (semFoto) semFoto(); else img.src = SEM_FOTO;
  }
  function mostrar(endereco) {
    if (img.vezDaFoto !== vez) return;
    if (!endereco) { falhou(); return; }
    img.onerror = falhou;
    img.src = endereco;
  }
  img.onerror = null;
  if (!foto) { falhou(); return; }
  const doApp = fotoDoApp(foto);
  if (!doApp) { mostrar(foto); return; }
  if (!semFoto) img.src = SEM_FOTO;
  function buscar() { enderecoDaFotoDoApp(doApp).then(mostrar); }
  if (img.loading === 'lazy' && window.IntersectionObserver) quandoAparecer(img, buscar); else buscar();
}

// Nas listas compridas, só baixa a foto quando ela está chegando na tela
function quandoAparecer(elemento, fazer) {
  const vigia = new IntersectionObserver(function (vistos) {
    if (!vistos.some(function (v) { return v.isIntersecting; })) return;
    vigia.disconnect();
    fazer();
  }, { rootMargin: '300px' });
  vigia.observe(elemento);
}

// Telas que montam o desenho em texto: <img data-foto="..." data-iniciais="AB">.
// Sem foto ou com falha, ficam as iniciais.
function porFotos(raiz) {
  raiz.querySelectorAll('img[data-foto]').forEach(function (img) {
    const foto = img.dataset.foto;
    img.removeAttribute('data-foto');
    porFoto(img, foto, function () { img.replaceWith(img.dataset.iniciais || ''); });
  });
}

// Reduz a foto no próprio aparelho (máx. 400 px, cerca de 100 KB) antes de enviar
function reduzirFoto(arquivo, ladoMaximo) {
  return new Promise(function (resolver, rejeitar) {
    const imagem = new Image();
    imagem.onload = function () {
      const lado = ladoMaximo || 400;
      const escala = Math.min(1, lado / Math.max(imagem.width, imagem.height));
      const tela = document.createElement('canvas');
      tela.width = Math.round(imagem.width * escala);
      tela.height = Math.round(imagem.height * escala);
      tela.getContext('2d').drawImage(imagem, 0, 0, tela.width, tela.height);
      URL.revokeObjectURL(imagem.src);
      let qualidade = 0.8;
      (function tentar() {
        tela.toBlob(function (blob) {
          if (blob.size > 110 * 1024 && qualidade > 0.4) { qualidade -= 0.1; tentar(); }
          else resolver(blob);
        }, 'image/jpeg', qualidade);
      })();
    };
    imagem.onerror = function () { rejeitar(new Error('Não consegui abrir essa foto.')); };
    imagem.src = URL.createObjectURL(arquivo);
  });
}

// Foto pequena da coisa (toque para ver grande) ou o desenho de uma caixa
function miniaturaDaCoisa(c) {
  const caixa = document.createElement('span');
  caixa.className = 'coisa-miniatura';
  caixa.innerHTML = icone('package');
  if (!c.foto) return caixa;
  const a = document.createElement('a');
  a.className = 'coisa-miniatura';
  a.target = '_blank';
  a.rel = 'noopener';
  a.setAttribute('aria-label', 'Ver a foto de ' + c.descricao);
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.addEventListener('load', function () { a.href = img.src; });
  a.appendChild(img);
  porFoto(img, c.foto, function () { a.replaceWith(caixa); });
  return a;
}

// Envia a foto e devolve o que fica escrito no perfil: o caminho dela
// (ou o link de sempre, enquanto o banco não tem o script 36)
async function enviarFoto(usuario, arquivo) {
  const blob = await reduzirFoto(arquivo);
  const nome = usuario.id + '.jpg';
  const { error } = await banco.storage.from('fotos').upload(nome, blob, { upsert: true, contentType: 'image/jpeg' });
  if (error) throw error;
  const versao = '?v=' + Date.now(); // faz a foto nova aparecer na hora
  if (await bancoPreparado()) return 'fotos/' + nome + versao;
  return banco.storage.from('fotos').getPublicUrl(nome).data.publicUrl + versao;
}

// ---------- Denúncia e bloqueio (etapa 10) ----------

// Pergunta o motivo e envia a denúncia. Devolve true se enviou.
async function denunciarPessoa(pessoa, idDaViagem) {
  const motivo = await mostrarAviso('Denunciar ' + pessoa.nome + '?',
    'Escolha o motivo. Só o moderador vê a denúncia, e a pessoa não fica sabendo quem denunciou.',
    [
      { texto: 'Comportamento ruim', valor: 'comportamento', principal: true },
      { texto: 'Golpe ou cobrança errada', valor: 'golpe', principal: true },
      { texto: 'Perfil falso', valor: 'perfil_falso', principal: true },
      { texto: 'Outro motivo', valor: 'outro', principal: true },
      { texto: 'Voltar', valor: null }
    ]);
  if (!motivo) return false;
  if (!navigator.onLine) { await mostrarAviso('Sem internet', 'Precisa de internet para fazer isso.'); return false; }
  try {
    const { error } = await banco.rpc('denunciar', { p_pessoa: pessoa.id, p_motivo: motivo, p_viagem: idDaViagem || null });
    if (error) throw error;
    await mostrarAviso('Denúncia enviada', 'Obrigado. O moderador vai analisar.\nSe quiser parar de ver essa pessoa, toque em "Bloquear" no perfil dela.');
    return true;
  } catch (erro) {
    await mostrarErro(erro);
    return false;
  }
}

// Avisos do moderador ainda não lidos: mostra um por um e marca como lidos
async function mostrarAvisosDoModerador() {
  const { data, error } = await banco.from('aviso').select('id, texto')
    .eq('tipo', 'moderacao').eq('lido', false).order('criado_em');
  if (error || !data) return;
  for (const a of data) {
    await mostrarAviso('Aviso do moderador', a.texto);
    await banco.from('aviso').update({ lido: true }).eq('id', a.id);
  }
}

// Número de denúncias abertas (para a bolinha do moderador)
async function denunciasAbertas() {
  const { count, error } = await banco.from('denuncia').select('id', { count: 'exact', head: true }).eq('situacao', 'aberta');
  if (error) throw error;
  return count || 0;
}

// ---------- Avisos (etapa 11) ----------

// Quantos avisos ainda não foram lidos
async function avisosNaoLidos() {
  const { count, error } = await banco.from('aviso').select('id', { count: 'exact', head: true }).eq('lido', false);
  if (error) throw error;
  return count || 0;
}

// Com o app aberto, o aviso novo chega na hora (Supabase Realtime) e aparece
// numa faixa no alto da tela. "aoChegar" é opcional (ex.: atualizar a bolinha).
let canalDeAvisos = null;
function ouvirAvisos(usuario, aoChegar) {
  if (canalDeAvisos || !usuario || !banco.channel) return;
  try {
    canalDeAvisos = banco.channel('avisos-' + usuario.id)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'aviso', filter: 'para_quem=eq.' + usuario.id },
        function (mudanca) {
          const aviso = mudanca.new || {};
          mostrarFaixaDeAviso(aviso);
          atualizarBolinhas();
          document.dispatchEvent(new CustomEvent('lite:aviso-novo'));
          if (aoChegar) aoChegar(aviso);
        })
      .subscribe();
  } catch (erro) { console.log(erro); }
}

function mostrarFaixaDeAviso(aviso) {
  // Na conversa aberta, a mensagem nova já aparece na tela
  const reserva = aviso.tipo === 'mensagem' && Number((/[?&]reserva=(\d+)/.exec(aviso.link || '') || [])[1]);
  if (reserva && naoLidas.tela && naoLidas.tela.aberta() === reserva && !document.hidden) return;
  const velha = document.getElementById('faixa-aviso-novo');
  if (velha) velha.remove();
  const faixa = document.createElement('a');
  faixa.id = 'faixa-aviso-novo';
  faixa.className = 'faixa-aviso-novo';
  faixa.setAttribute('role', 'status');
  faixa.href = 'avisos.html';
  comIcone(faixa, 'bell', aviso.texto || 'Você tem uma notificação nova.');
  document.body.appendChild(faixa);
  if (presas.length) pararFundo();   // com uma janela aberta, a faixa também fica atrás dela
  setTimeout(function () { faixa.remove(); }, 8000);
}

// ---------- Avisos com o app fechado (notificação no celular) ----------
// Usa o "Web Push" do navegador + a função enviar-push do Supabase (grátis).

function avisosNoCelularFuncionam() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// De que login é cada inscrição deste aparelho. A anotação fica presa ao endereço de entrega
// (só o resumo dele, não o endereço): a de um login não apaga a de outro. O sw.js também lê.
// '': o login saiu. null: ligada antes da v77, ainda sem anotação.
const DONOS_DOS_AVISOS = 'caronas-avisos';  // o mesmo nome do sw.js
async function chaveDoDono(endereco) {
  const resumo = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endereco));
  return 'dono-' + Array.from(new Uint8Array(resumo), function (n) { return n.toString(16).padStart(2, '0'); }).join('');
}
async function donoDaInscricao(endereco) {
  const recado = await caches.match(await chaveDoDono(endereco), { cacheName: DONOS_DOS_AVISOS });
  return recado ? recado.text() : null;
}
async function anotarDono(endereco, entrada) {
  const caixa = await caches.open(DONOS_DOS_AVISOS);
  await caixa.put(await chaveDoDono(endereco), new Response(entrada));
}
function contaDaEntrada(entrada) { return String(entrada).split(' ')[0]; }

// 'nao-funciona' | 'bloqueado' | 'ligado' | 'desligado'
async function situacaoDosAvisosNoCelular() {
  if (!avisosNoCelularFuncionam()) return 'nao-funciona';
  if (Notification.permission === 'denied') return 'bloqueado';
  try {
    const registro = await navigator.serviceWorker.getRegistration();
    const inscricao = registro && await registro.pushManager.getSubscription();
    const dono = inscricao && await donoDaInscricao(inscricao.endpoint);
    const minha = inscricao && (dono === null || contaDaEntrada(dono) === contaDaTela);
    return minha && Notification.permission === 'granted' ? 'ligado' : 'desligado';
  } catch (erro) { console.log(erro); return 'desligado'; }
}

function base64ParaBytes(texto) {
  const base = (texto + '==='.slice((texto.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const bruto = atob(base);
  const bytes = new Uint8Array(bruto.length);
  for (let i = 0; i < bruto.length; i++) bytes[i] = bruto.charCodeAt(i);
  return bytes;
}

function mesmaChave(inscricao, chave) {
  const atual = inscricao.options && inscricao.options.applicationServerKey;
  if (!atual) return true;
  const a = new Uint8Array(atual), b = base64ParaBytes(chave);
  return a.length === b.length && a.every(function (x, i) { return x === b[i]; });
}

// Chave pública de envio (vem da função enviar-push; fica guardada no aparelho)
async function chaveDeEnvio() {
  const guardada = localStorage.getItem('caronas-chave-push');
  if (guardada) return guardada;
  const { data, error } = await banco.functions.invoke('enviar-push', { body: { acao: 'chave' } });
  if (error || !data || !data.chave) {
    console.log(error);
    throw new Error('A função enviar-push ainda não está pronta no Supabase.');
  }
  localStorage.setItem('caronas-chave-push', data.chave);
  return data.chave;
}

// Um de cada vez, também entre abas: o "desligar" do navegador vale para a inscrição que
// estiver ativa na hora, e não pode acertar a que outra conta acabou de ligar.
async function umPorVez(fazer) {
  if (!navigator.locks) return fazer();
  const espera = new AbortController();
  const tempo = setTimeout(function () {
    espera.abort(Object.assign(new Error('O celular ainda está desligando as notificações de antes. Tente de novo daqui a pouco.'),
      { code: 'P0001' }));
  }, 4000);
  try {
    return await navigator.locks.request('caronas-avisos', { signal: espera.signal }, function () {
      clearTimeout(tempo);
      return fazer();
    });
  } finally { clearTimeout(tempo); }
}

// Desliga no aparelho só a inscrição deste endereço, e só se "pode" ainda valer
function cancelarInscricao(endereco, pode) {
  return umPorVez(async function () {
    const registro = await navigator.serviceWorker.getRegistration();
    const atual = registro && await registro.pushManager.getSubscription();
    if (!atual || atual.endpoint !== endereco) return true;  // esta já não existe
    return pode() ? atual.unsubscribe() : false;
  });
}

// A inscrição que já estava no aparelho serve para quem está nesta tela?
// 'sim', 'nao' ou 'renovar' (a mesma pessoa entrou de novo: troca o endereço de entrega)
async function inscricaoServe(inscricao) {
  const dono = await donoDaInscricao(inscricao.endpoint);
  if (dono === entradaDaTela) return 'sim';
  if (dono) return contaDaEntrada(dono) === contaDaTela ? 'renovar' : 'nao';
  if (dono === '') return 'nao';
  // Ligada antes da v77: o banco só mostra a cada pessoa os aparelhos dela. Só conta (HEAD),
  // porque a esse pedido o sw.js nunca responde com o que está guardado.
  const { count, error } = await banco.from('push_inscricao').select('id', { count: 'exact', head: true })
    .eq('endpoint', inscricao.endpoint);
  if (error || count === null) throw error || new Error('Não consegui conferir as notificações.');
  return count ? 'sim' : 'nao';
}

// Liga os avisos neste aparelho. "silencioso": só confere/renova, sem perguntar nada.
async function ligarAvisosNoCelular(silencioso) {
  if (!avisosNoCelularFuncionam()) {
    if (!silencioso) await mostrarAviso('Não dá neste aparelho',
      'Este navegador não mostra notificações com o app fechado.\nNo Android, abra o app pelo Google Chrome.');
    return false;
  }
  if (!navigator.onLine) {
    if (!silencioso) await mostrarAviso('Sem internet', 'Precisa de internet para ligar as notificações. Tente de novo quando tiver sinal.');
    return false;
  }
  let permissao = Notification.permission;
  if (permissao === 'default' && !silencioso) permissao = await Notification.requestPermission();
  if (permissao !== 'granted') {
    if (!silencioso) await mostrarAviso('Notificações bloqueadas',
      'O navegador está bloqueando as notificações deste app.\n' +
      'Para liberar: toque no desenho ao lado do endereço do site (no alto da tela), depois em "Permissões" ou "Notificações", e escolha "Permitir".\n' +
      'Depois toque de novo em "Ligar notificações no celular".');
    return false;
  }
  // Tudo aqui é para o login desta tela. Se ele sair no meio, para.
  const entrada = entradaDaTela;
  const valendo = function () { return !saindo && !!entrada && entradaDoAparelho() === entrada; };
  try {
    const registro = await navigator.serviceWorker.ready;
    let inscricao = await registro.pushManager.getSubscription();
    let renovar = false;
    const antigo = inscricao && inscricao.endpoint;
    if (inscricao) {
      const serve = await inscricaoServe(inscricao);
      renovar = serve === 'renovar';
      if (serve !== 'sim') {
        // O endereço antigo ainda pode receber o que era do login anterior: não aproveita
        if (!await cancelarInscricao(inscricao.endpoint, valendo)) {
          throw new Error('Não consegui desligar as notificações do login anterior.');
        }
        inscricao = null;
      }
    }
    if (!inscricao && silencioso && !renovar) return false; // sem pedido da pessoa, não liga nada novo
    const chave = await chaveDeEnvio();
    if (inscricao && !mesmaChave(inscricao, chave)) {
      await cancelarInscricao(inscricao.endpoint, valendo);
      inscricao = null;
    }
    inscricao = await umPorVez(async function () {
      if (!valendo()) return null;
      const nova = inscricao ||
        await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ParaBytes(chave) });
      // Saiu enquanto ligava: não deixa ligada (a menos que já seja de quem entrou)
      if (!valendo()) {
        if (await donoDaInscricao(nova.endpoint) === null) await nova.unsubscribe();
        return null;
      }
      await anotarDono(nova.endpoint, entrada);
      return nova;
    });
    if (!inscricao || !valendo()) return false;
    const j = inscricao.toJSON();
    const { error } = await banco.rpc('guardar_aparelho_push',
      { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    if (error) {
      // O banco não guardou este aparelho: não fica "ligado" só aqui. Quem tenta de novo começa do zero.
      if (!silencioso) await cancelarInscricao(j.endpoint, valendo);
      throw error;
    }
    if (valendo()) localStorage.setItem('caronas-push-conferido', String(Date.now()));
    // O endereço trocado sai do banco (cada pessoa só consegue apagar os dela)
    if (antigo && antigo !== j.endpoint) {
      const troca = await banco.from('push_inscricao').delete().eq('endpoint', antigo);
      if (troca.error) console.log(troca.error);
    }
    return true;
  } catch (erro) {
    if (!silencioso) mostrarErro(erro); else console.log(erro);
    return false;
  }
}

// Desliga os avisos neste aparelho (também usado ao sair da conta). O aparelho e o banco são
// desligados ao mesmo tempo: um não espera o outro. Se o banco não responder, o endereço de
// entrega já não existe, e o enviar-push apaga a linha quando tentar usar.
// Uma resposta que chega depois que outro login entrou não desliga nada dele.
async function desligarAvisosNoCelular() {
  const valendo = ninguemEntrouDepois();
  try {
    if (!avisosNoCelularFuncionam()) return;
    const registro = await navigator.serviceWorker.getRegistration();
    const inscricao = registro && await registro.pushManager.getSubscription();
    if (!inscricao || !valendo()) return;
    const dono = await donoDaInscricao(inscricao.endpoint);
    if (!valendo() || (dono && contaDaEntrada(dono) !== contaDaTela)) return;
    const noBanco = Promise.resolve(banco.from('push_inscricao').delete().eq('endpoint', inscricao.endpoint));
    await Promise.all([
      ateOPrazo(anotarDono(inscricao.endpoint, ''), 4000),
      ateOPrazo(noBanco, 4000),
      ateOPrazo(cancelarInscricao(inscricao.endpoint, valendo), 4000)
    ]);
  } catch (erro) { console.log(erro); }
}

// Ao sair, tira da barra do celular as notificações da conta
async function fecharNotificacoes() {
  const valendo = ninguemEntrouDepois();
  if (!avisosNoCelularFuncionam()) return;
  const registro = await navigator.serviceWorker.getRegistration();
  const mostradas = registro ? await registro.getNotifications() : [];
  if (valendo()) mostradas.forEach(function (n) { n.close(); });
}

// Uma vez por dia, confere se o aparelho ligado continua certo no banco (sem perguntar nada)
async function conferirAvisosNoCelular() {
  if (!avisosNoCelularFuncionam() || Notification.permission !== 'granted') return;
  const registro = await navigator.serviceWorker.getRegistration();
  const inscricao = registro && await registro.pushManager.getSubscription();
  if (!inscricao) return;
  const ultima = Number(localStorage.getItem('caronas-push-conferido') || 0);
  // Se não está anotado que é deste login, confere já
  if (await donoDaInscricao(inscricao.endpoint) === entradaDaTela && Date.now() - ultima < 24 * 60 * 60 * 1000) return;
  await ligarAvisosNoCelular(true);
}

// ---------- Recortar a foto do perfil ----------
// Abre uma tela para a pessoa arrastar e dar zoom (com dois dedos ou na barrinha)
// e escolher a parte da foto que fica no círculo. Devolve a foto recortada (quadrada) ou null.
function recortarFoto(arquivo) {
  return new Promise(function (resolver) {
    const endereco = URL.createObjectURL(arquivo);
    const imagem = new Image();
    imagem.onerror = function () {
      URL.revokeObjectURL(endereco);
      mostrarAviso('Não deu', 'Não consegui abrir essa foto. Tente outra.');
      resolver(null);
    };
    imagem.onload = function () { abrir(); };
    imagem.src = endereco;

    function abrir() {
      const fundo = document.createElement('div');
      fundo.className = 'recorte-fundo';
      fundo.setAttribute('role', 'dialog');
      fundo.setAttribute('aria-modal', 'true');
      fundo.setAttribute('aria-label', 'Ajustar a foto');
      fundo.innerHTML =
        '<p class="recorte-titulo">Ajuste sua foto</p>' +
        '<p class="recorte-dica">Arraste para mover. Use dois dedos ou a barrinha para aproximar.</p>' +
        '<div class="recorte-palco"><div class="recorte-circulo" aria-hidden="true"></div></div>' +
        '<label class="recorte-zoom"><span aria-hidden="true">−</span>' +
        '<input type="range" min="1" max="4" step="0.01" value="1" aria-label="Aproximar a foto">' +
        '<span aria-hidden="true">+</span></label>' +
        '<div class="recorte-botoes"><button type="button" class="botao-secundario recorte-cancelar">Cancelar</button>' +
        '<button type="button" class="botao-ok recorte-usar">Usar foto</button></div>';
      document.body.appendChild(fundo);
      const soltarFoco = prenderFoco(fundo);

      const palco = fundo.querySelector('.recorte-palco');
      const barra = fundo.querySelector('input[type=range]');
      palco.insertBefore(imagem, palco.firstChild);
      imagem.className = 'recorte-imagem';
      imagem.alt = '';
      imagem.draggable = false;

      const ladoPalco = palco.clientWidth;                     // lado do quadrado
      const base = Math.max(ladoPalco / imagem.naturalWidth, ladoPalco / imagem.naturalHeight);
      let zoom = 1;
      let x = (ladoPalco - imagem.naturalWidth * base) / 2;
      let y = (ladoPalco - imagem.naturalHeight * base) / 2;

      function escala() { return base * zoom; }
      function prender() {
        const w = imagem.naturalWidth * escala(), h = imagem.naturalHeight * escala();
        x = Math.min(0, Math.max(ladoPalco - w, x));
        y = Math.min(0, Math.max(ladoPalco - h, y));
      }
      function desenhar() {
        prender();
        imagem.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + escala() + ')';
      }
      // Muda o zoom mantendo parado o ponto (px, py) do quadrado
      function mudarZoom(novo, px, py) {
        novo = Math.min(4, Math.max(1, novo));
        const antes = escala();
        zoom = novo;
        const depois = escala();
        x = px - (px - x) * depois / antes;
        y = py - (py - y) * depois / antes;
        barra.value = zoom;
        desenhar();
      }
      desenhar();

      // Arrastar e pinçar
      const dedos = new Map();
      let distanciaAntes = 0;
      palco.addEventListener('pointerdown', function (e) {
        palco.setPointerCapture(e.pointerId);
        dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (dedos.size === 2) {
          const [a, b] = Array.from(dedos.values());
          distanciaAntes = Math.hypot(a.x - b.x, a.y - b.y);
        }
      });
      palco.addEventListener('pointermove', function (e) {
        if (!dedos.has(e.pointerId)) return;
        const antes = dedos.get(e.pointerId);
        dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (dedos.size === 1) {
          x += e.clientX - antes.x;
          y += e.clientY - antes.y;
          desenhar();
        } else if (dedos.size === 2) {
          const [a, b] = Array.from(dedos.values());
          const distancia = Math.hypot(a.x - b.x, a.y - b.y);
          const caixa = palco.getBoundingClientRect();
          if (distanciaAntes) {
            mudarZoom(zoom * distancia / distanciaAntes, (a.x + b.x) / 2 - caixa.left, (a.y + b.y) / 2 - caixa.top);
          }
          distanciaAntes = distancia;
        }
      });
      function soltar(e) { dedos.delete(e.pointerId); distanciaAntes = 0; }
      palco.addEventListener('pointerup', soltar);
      palco.addEventListener('pointercancel', soltar);
      palco.addEventListener('wheel', function (e) {
        e.preventDefault();
        const caixa = palco.getBoundingClientRect();
        mudarZoom(zoom * (e.deltaY < 0 ? 1.1 : 0.9), e.clientX - caixa.left, e.clientY - caixa.top);
      }, { passive: false });
      barra.addEventListener('input', function () { mudarZoom(Number(barra.value), ladoPalco / 2, ladoPalco / 2); });

      const fechou = abrirJanela(function () { fechar(null); });
      function fechar(resultado) {
        if (!fundo.isConnected) return;
        fundo.remove();
        fechou();
        soltarFoco();
        URL.revokeObjectURL(endereco);
        resolver(resultado);
      }
      fundo.querySelector('.recorte-cancelar').addEventListener('click', function () { fechar(null); });
      fundo.querySelector('.recorte-usar').addEventListener('click', function () {
        const lado = 600;
        const tela = document.createElement('canvas');
        tela.width = lado;
        tela.height = lado;
        const s = escala();
        tela.getContext('2d').drawImage(imagem, -x / s, -y / s, ladoPalco / s, ladoPalco / s, 0, 0, lado, lado);
        tela.toBlob(function (blob) { fechar(blob); }, 'image/jpeg', 0.9);
      });
      fundo.querySelector('.recorte-usar').focus();
    }
  });
}

// A viagem serve para quem vai de "origem" para "destino"?
// Vale a saída, os lugares no caminho (paradas) e o destino, nessa ordem:
// numa viagem A -> C que passa por B, quem vai de B para C (ou de A para B) também acha.
function viagemServe(v, origem, destino) {
  const caminho = [v.origem].concat(v.paradas || [], [v.destino]).map(Number);
  const pega = origem ? caminho.indexOf(Number(origem)) : 0;
  const deixa = destino ? caminho.lastIndexOf(Number(destino)) : caminho.length - 1;
  if (pega < 0 || deixa < 0) return false;
  if (origem && destino) return pega < deixa;
  if (origem) return pega < caminho.length - 1;   // não serve pegar no destino final
  return deixa > 0;                              // não serve deixar na saída
}

// Trecho da reserva: onde a pessoa embarca e desce. Reservas antigas não têm
// trecho guardado: vale o do pedido do mural ou, sem ele, a viagem inteira.
function trechoDaReserva(r) {
  const v = r.viagem, p = r.pedido || {};
  const t = { origem: r.origem || p.origem || v.origem, destino: r.destino || p.destino || v.destino };
  t.parcial = t.origem !== v.origem || t.destino !== v.destino;
  t.embarcaNoCaminho = t.origem !== v.origem;   // o ponto de encontro da viagem não serve
  return t;
}

// ---------- Listas da pessoa neste aparelho (favoritos e endereços salvos) ----------
// Cada conta tem as suas. Sem conta, nada é lido nem gravado. Nada disso vai para o banco.
const LISTAS_DA_CONTA = {
  favoritos: { daConta: 'lite_favoritos_da_conta_', antiga: 'lite_favoritos_salvos', semDono: 'lite_sem_dono_favoritos' },
  enderecos: { daConta: 'lite_enderecos_da_conta_', antiga: 'lite_enderecos_salvos', semDono: 'lite_sem_dono_enderecos' }
};

function lerLista(qual) {
  if (!contaDaTela || contaDoAparelho() !== contaDaTela) return [];
  try {
    const lista = JSON.parse(localStorage.getItem(LISTAS_DA_CONTA[qual].daConta + contaDaTela) || '[]');
    return Array.isArray(lista) ? lista : [];
  } catch (e) { return []; }
}
// Devolve true se ficou guardado. Se a conta mudou depois que a tela abriu, não grava.
function gravarLista(qual, lista) {
  if (!contaDaTela || !conferirConta()) return false;
  try {
    localStorage.setItem(LISTAS_DA_CONTA[qual].daConta + contaDaTela, JSON.stringify(lista));
    return true;
  } catch (e) { console.log(e); return false; }
}
const TEXTO_NAO_SALVOU = 'Não foi possível salvar neste aparelho.';

// Só depois que o banco confirma a exclusão da conta
function apagarListasDaConta(conta) {
  Object.values(LISTAS_DA_CONTA).forEach(function (l) { localStorage.removeItem(l.daConta + conta); });
}

// Até a v74, a lista era uma só para o aparelho e não diz de quem é. Ela vai para uma gaveta
// que nenhuma tela lê, nem as versões antigas do app: não aparece, não muda de dono e não é
// apagada. Só sai do lugar antigo depois que a cópia foi conferida.
function guardarListasSemDono() {
  Object.values(LISTAS_DA_CONTA).forEach(function (l) {
    try {
      const velha = localStorage.getItem(l.antiga);
      if (!velha || velha === '[]') return;
      const gaveta = JSON.parse(localStorage.getItem(l.semDono) || '[]');
      if (!gaveta.includes(velha)) gaveta.push(velha);
      const texto = JSON.stringify(gaveta);
      localStorage.setItem(l.semDono, texto);
      if (localStorage.getItem(l.semDono) === texto) localStorage.removeItem(l.antiga);
    } catch (e) { console.log(e); }
  });
}
guardarListasSemDono();

// Põe a explicação num parágrafo da tela, se houver lista antiga neste aparelho
function explicarListaSemDono(qual, paragrafo) {
  const l = LISTAS_DA_CONTA[qual];
  let antiga = null;
  try { antiga = localStorage.getItem(l.semDono) || localStorage.getItem(l.antiga); } catch (e) { console.log(e); }
  paragrafo.hidden = !antiga || antiga === '[]';
  paragrafo.textContent = 'Este aparelho tem uma lista antiga, de antes de cada conta ter a sua. ' +
    'Como ela não diz de quem é, não aparece aqui. Nada foi apagado.';
}

// ---------- Favoritos ----------
// A mesma lista é usada em favoritos.html e no botão "Guardar nos favoritos" do perfil.
function lerFavoritos() { return lerLista('favoritos'); }
function ehFavorito(perfilId) {
  return lerFavoritos().some(function (f) { return f.tipo === 'motorista' && f.perfilId === perfilId; });
}
function guardarFavorito(pessoa) {
  const lista = lerFavoritos().filter(function (f) { return f.perfilId !== pessoa.perfilId; });
  lista.unshift(Object.assign({ id: 'fav-' + Date.now(), tipo: 'motorista' }, pessoa));
  return gravarLista('favoritos', lista);
}
function tirarFavorito(perfilId) {
  return gravarLista('favoritos', lerFavoritos().filter(function (f) { return f.perfilId !== perfilId; }));
}

// ---------- Preferências do aparelho (Acessibilidade, Multimídia, Idioma) ----------
// As telas de Preferências guardam as escolhas neste aparelho; aqui elas valem para o app todo.
const CHAVES_PREFERENCIA = {
  acessibilidade: 'lite_acessibilidade_config',
  multimidia: 'lite_multimidia_config',
  idioma: 'lite_idioma_config'
};
function preferenciaDoApp(qual) {
  try { return JSON.parse(localStorage.getItem(CHAVES_PREFERENCIA[qual]) || '{}') || {}; } catch (e) { return {}; }
}
function aplicarAcessibilidade() {
  const ac = preferenciaDoApp('acessibilidade');
  const raiz = document.documentElement;
  raiz.classList.toggle('fonte-grande', ac.tamanhoTexto === 'grande');
  raiz.classList.toggle('fonte-extra', ac.tamanhoTexto === 'extra');
  raiz.classList.toggle('alto-contraste', !!ac.altoContraste);
  raiz.classList.toggle('reduzir-animacoes', !!ac.reduzirAnimacoes);
  raiz.classList.toggle('botoes-ampliados', !!ac.botoesAmpliados);
}
aplicarAcessibilidade();
window.addEventListener('storage', function (e) { if (e.key === CHAVES_PREFERENCIA.acessibilidade) aplicarAcessibilidade(); });

// "Modo estrada": em sinal fraco, o mapa do Início usa a imagem parada (bem mais leve)
function modoEstradaLigado() {
  const mm = preferenciaDoApp('multimidia');
  return mm.modoEstrada !== false && !!(navigator.connection && (navigator.connection.saveData ||
    /(^|-)2g$|^3g$/.test(navigator.connection.effectiveType || '')));
}
// "Baixar mídia no 4G" desligado: fora do Wi-Fi, fotos da conversa só abrem quando a pessoa toca
function podeBaixarFotoAgora() {
  const mm = preferenciaDoApp('multimidia');
  if (mm.baixarMidia4G !== false) return true;
  const c = navigator.connection;
  return !(c && (c.type === 'cellular' || c.saveData));
}

// Hora no formato escolhido em Idioma (24h ou 12h)
function horaDoApp(data) {
  const d = new Date(data);
  if (preferenciaDoApp('idioma').formatoHora === '12h') {
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

// Som curto (mensagem enviada/chegou), se "Sons e vibração" estiver ligado
function tocarSom(tipo) {
  const mm = preferenciaDoApp('multimidia');
  if (mm.sonsVibracao === false) return;
  try {
    if (navigator.vibrate && tipo === 'chegou') navigator.vibrate(60);
    const Contexto = window.AudioContext || window.webkitAudioContext;
    if (!Contexto) return;
    const ctx = new Contexto();
    const osc = ctx.createOscillator();
    const volume = ctx.createGain();
    const [de, para] = tipo === 'chegou' ? [760, 620] : [540, 740];
    osc.type = 'sine';
    osc.frequency.setValueAtTime(de, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(para, ctx.currentTime + 0.08);
    volume.gain.setValueAtTime(0.001, ctx.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(volume);
    volume.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.13);
    setTimeout(function () { if (ctx.close) ctx.close(); }, 250);
  } catch (e) { console.log(e); }
}

// ---------- Endereços salvos (Perfil > Endereços salvos, neste aparelho) ----------
// Mostra os endereços salvos como botões embaixo de um campo de texto; tocar preenche o campo
function atalhosDeEnderecos(campo) {
  const lista = lerLista('enderecos');
  if (!campo || !lista.length) return;
  const caixa = document.createElement('div');
  caixa.className = 'atalhos-endereco';
  caixa.setAttribute('aria-label', 'Endereços salvos');
  lista.slice(0, 6).forEach(function (e) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'atalho-endereco';
    b.textContent = e.apelido || e.logradouro;
    b.addEventListener('click', function () {
      if (!conferirConta()) return;
      campo.value = [e.logradouro, e.referencia].filter(Boolean).join(', ').slice(0, Number(campo.maxLength) > 0 ? campo.maxLength : 120);
      campo.dispatchEvent(new Event('input', { bubbles: true }));
      campo.focus();
    });
    caixa.appendChild(b);
  });
  campo.insertAdjacentElement('afterend', caixa);
}

// ---------- Preferências que aparecem no perfil (apoio na viagem e som no carro) ----------
// Só mudam quando a pessoa toca nelas em Acessibilidade ou Multimídia. A escolha fica
// anotada no aparelho, no nome de quem escolheu, até o banco responder. Assim ela não se
// perde se a pessoa sair da tela na hora, e nunca vai para o perfil de outra conta.
// Cada anotação tem um número: a resposta de um toque antigo não mexe no mais novo.
//   { apoio: { id, valor }, som_no_carro: { id, valor } }
function chaveDaPreferencia(usuarioId) { return 'lite_preferencias_a_enviar_' + usuarioId; }
const escolhasNaMemoria = {};  // só quando o aparelho não deixa guardar

function lerEscolhas(usuarioId) {
  let guardadas = {};
  try { guardadas = JSON.parse(localStorage.getItem(chaveDaPreferencia(usuarioId)) || '{}') || {}; } catch (e) { console.log(e); }
  return Object.assign(guardadas, escolhasNaMemoria[usuarioId]);
}

// escolha = null tira a anotação. Devolve true se ficou guardado no aparelho.
function anotarEscolha(usuarioId, campo, escolha) {
  const chave = chaveDaPreferencia(usuarioId);
  const naMemoria = escolhasNaMemoria[usuarioId] || (escolhasNaMemoria[usuarioId] = {});
  delete naMemoria[campo];
  const todas = lerEscolhas(usuarioId);
  delete todas[campo];
  try {
    if (escolha) todas[campo] = escolha;
    if (Object.keys(todas).length) localStorage.setItem(chave, JSON.stringify(todas));
    else localStorage.removeItem(chave);
    return true;
  } catch (e) {
    console.log(e);
    if (escolha) naMemoria[campo] = escolha;
    // A escolha velha não pode ser enviada depois no lugar desta
    delete todas[campo];
    try {
      localStorage.removeItem(chave);
      if (Object.keys(todas).length) localStorage.setItem(chave, JSON.stringify(todas));
    } catch (e2) { console.log(e2); }
    return false;
  }
}

// Um envio de cada vez, na ordem dos toques
let filaDeEnvio = Promise.resolve();
function naFilaDeEnvio(tarefa) {
  const vez = filaDeEnvio.then(tarefa);
  filaDeEnvio = vez.catch(function (erro) { console.log(erro); });
  return vez;
}

// Manda uma escolha ao banco. Devolve:
//   'salva'       o banco confirmou
//   'pendente'    faltou conexão, e a escolha está guardada para enviar depois
//   'recusada'    não foi salva e não será enviada de novo
//   'substituida' já existe uma escolha mais nova (ou outra janela do app cuidou desta)
async function enviarEscolha(usuarioId, campo, id) {
  function aindaVale() { const e = lerEscolhas(usuarioId)[campo]; return e && e.id === id ? e : null; }
  const escolha = aindaVale();
  if (!escolha) return 'substituida';
  let resultado = 'pendente';
  try {
    const usuario = navigator.onLine ? await usuarioLogado() : null;
    if (usuario && usuario.id === usuarioId) {
      const { data, error, status } = await banco.from('perfil')
        .update({ [campo]: escolha.valor }).eq('id', usuarioId).select('id');
      if (!error) resultado = data && data.length ? 'salva' : 'recusada';
      else if (status >= 400 && status < 500 && ![401, 408, 429].includes(status)) resultado = 'recusada';
      if (error) console.log(error);
    }
  } catch (erro) { console.log(erro); }
  if (resultado === 'salva') {
    anotarEdicaoDoPerfil(campo === 'apoio' ? { apoio: textosDoApoio(escolha.valor) } : { som: textosDoSom(escolha.valor) });
  }
  if (!aindaVale()) return 'substituida';
  if (resultado === 'pendente' && !(escolhasNaMemoria[usuarioId] || {})[campo]) return 'pendente';
  anotarEscolha(usuarioId, campo, null);
  // Sem conexão e sem onde guardar: não dá para prometer que envia depois
  return resultado === 'pendente' ? 'recusada' : resultado;
}

function guardarPreferenciaNoPerfil(usuarioId, campo, valor) {
  const id = Date.now() + '-' + Math.random();
  anotarEscolha(usuarioId, campo, { id: id, valor: valor });
  return naFilaDeEnvio(function () { return enviarEscolha(usuarioId, campo, id); });
}

// Envia o que ficou para trás. Devolve { campo: resultado } do que tentou enviar.
function enviarPreferenciasDoPerfil(usuarioId) {
  return naFilaDeEnvio(async function () {
    const resultados = {};
    const escolhas = lerEscolhas(usuarioId);
    for (const campo of Object.keys(escolhas)) {
      resultados[campo] = await enviarEscolha(usuarioId, campo, escolhas[campo].id);
    }
    return resultados;
  });
}

// O que está no banco agora. Com "no-store", o sw.js não responde com o que está guardado.
async function lerPreferenciasConfirmadas(usuarioId) {
  const { data } = await banco.auth.getSession();
  if (!data.session || data.session.user.id !== usuarioId) throw new Error('sem sessão');
  const resposta = await fetch(SUPABASE_URL + '/rest/v1/perfil?select=apoio,som_no_carro&id=eq.' + usuarioId, {
    cache: 'no-store',
    headers: { apikey: SUPABASE_CHAVE_PUBLICA, Authorization: 'Bearer ' + data.session.access_token }
  });
  if (!resposta.ok) throw new Error('perfil: ' + resposta.status);
  return (await resposta.json())[0] || null;
}

// Liga uma preferência pública à tela. "mostrar(estado)" desenha; "avisar(texto)" dá o recado.
//   estado = { dono, pronto, motivo, valor, situacao }
//   situacao: 'confirmada', 'enviando', 'pendente' ou 'sem-confirmacao'
// Devolve a função que muda o valor.
function ligarPreferenciaDoPerfil(campo, vazio, mostrar, avisar) {
  const estado = { dono: null, pronto: false, motivo: 'Carregando...', valor: vazio, situacao: 'confirmada' };
  const NAO_SALVOU = 'Não foi possível salvar. Tente novamente.';
  let toque = 0, leitura = 0, confirmado = vazio;

  function parar(motivo) { estado.pronto = false; estado.motivo = motivo; mostrar(estado); }
  function confirmar(valor) {
    confirmado = valor == null ? vazio : valor;
    Object.assign(estado, { pronto: true, motivo: '', valor: confirmado, situacao: 'confirmada' });
    mostrar(estado);
  }

  async function ler() {
    const minha = ++leitura;
    const toqueAntes = toque;
    function velha() { return minha !== leitura || toqueAntes !== toque; }
    try {
      const usuario = await usuarioLogado();
      if (minha !== leitura) return;
      const id = usuario ? usuario.id : null;
      if (id !== estado.dono) {  // outra conta: nada da anterior fica na tela
        toque++;
        confirmado = vazio;
        Object.assign(estado, { dono: id, valor: vazio, situacao: 'confirmada' });
        return parar('Carregando...'), ler();
      }
      if (!navigator.onLine) return parar('Precisa de internet para ver e mudar o que aparece no seu perfil.');
      if (!id) return parar('Entre na sua conta para escolher o que aparece no seu perfil.');
      const envios = await enviarPreferenciasDoPerfil(id);
      if (envios[campo] === 'recusada') avisar(NAO_SALVOU);
      let perfil = null, falhou = null;
      try { perfil = await lerPreferenciasConfirmadas(id); } catch (erro) { console.log(erro); falhou = erro; }
      if (velha()) return;
      const pendente = lerEscolhas(id)[campo];
      if (perfil) confirmar(perfil[campo]);
      if (pendente) {
        Object.assign(estado, { pronto: true, motivo: '', valor: pendente.valor, situacao: 'pendente' });
        mostrar(estado);
      } else if (falhou) parar('Não consegui ler seu perfil agora. Abra esta tela de novo daqui a pouco.');
      else if (!perfil) parar('Termine seu cadastro para escolher o que aparece no seu perfil.');
    } catch (erro) {
      console.log(erro);
      if (!velha()) parar('Não consegui ler seu perfil agora. Abra esta tela de novo daqui a pouco.');
    }
  }

  async function mudar(valor) {
    if (!estado.pronto) return;
    const meu = ++toque;
    const dono = estado.dono;
    Object.assign(estado, { valor: valor, situacao: 'enviando' });
    mostrar(estado);
    const resultado = await guardarPreferenciaNoPerfil(dono, campo, valor);
    if (meu !== toque) return;  // houve outro toque (ou outra conta) depois deste
    if (resultado === 'salva') {
      confirmado = valor;
      estado.situacao = 'confirmada';
      mostrar(estado);
      avisar('Seu perfil foi atualizado.');
    } else if (resultado === 'pendente') {
      estado.situacao = 'pendente';
      mostrar(estado);
      avisar('Sem conexão agora: o app envia ao perfil depois.');
    } else if (resultado === 'substituida') {
      ler();
    } else {
      avisar(NAO_SALVOU);
      Object.assign(estado, { valor: confirmado, situacao: 'sem-confirmacao' });
      mostrar(estado);
      try {
        const perfil = await lerPreferenciasConfirmadas(dono);
        if (meu === toque && perfil) confirmar(perfil[campo]);
      } catch (erro) { console.log(erro); }
    }
  }

  window.addEventListener('online', ler);
  window.addEventListener('offline', ler);
  window.addEventListener('pageshow', function (e) { if (e.persisted) ler(); });  // voltou pelo histórico
  banco.auth.onAuthStateChange(function (evento, sessao) {
    const id = sessao ? sessao.user.id : null;
    if (evento !== 'INITIAL_SESSION' && id !== estado.dono) setTimeout(ler, 0);  // trocou de conta em outra janela
  });
  mostrar(estado);
  ler();
  return mudar;
}
const TEXTOS_DA_SITUACAO = {
  enviando: 'Salvando...',
  pendente: 'Ainda não está no seu perfil. O app envia quando a conexão voltar.',
  'sem-confirmacao': 'Sem confirmação: não deu para ver o que está no seu perfil agora.'
};
const NOMES_APOIO = { chatTexto: 'Prefere conversar por texto', ajudaEmbarque: 'Precisa de ajuda no embarque', cadeiraDobravel: 'Leva cadeira de rodas / andador' };
const NOMES_SOM = { musica: '🎵 Gosta de música no carro', som_baixo: '🔉 Prefere som baixo', silencio: '🤫 Prefere silêncio' };
