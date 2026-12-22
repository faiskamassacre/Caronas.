// Perfil: ver o meu ou o de outra pessoa (perfil.html?id=...), editar, sair e excluir conta.

const NOMES_VEICULO = { carro: 'Carro', moto: 'Moto', caminhonete: 'Caminhonete' };

let eu = null;          // { usuario, perfil }
let meuVeiculo = null;  // linha da tabela veiculo, ou null (o veículo agora é escolhido em "Vou viajar")
let meuTelefone = '';

const $ = function (id) { return document.getElementById(id); };

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;

    const idPedido = new URLSearchParams(location.search).get('id');
    const ehMeu = !idPedido || idPedido === eu.usuario.id;

    let perfil = eu.perfil;
    if (!ehMeu) {
      const r = await banco.from('perfil').select(CAMPOS_PUBLICOS_DO_PERFIL).eq('id', idPedido).maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) { $('carregando').textContent = 'Perfil não encontrado.'; return; }
      perfil = r.data;
    }

    const rv = await banco.from('veiculo').select('tipo, modelo, cor').eq('dono', perfil.id).maybeSingle();
    if (rv.error) throw rv.error;

    if (ehMeu) {
      meuVeiculo = rv.data;
      const rc = await banco.from('contato').select('telefone_whatsapp').eq('perfil', perfil.id).maybeSingle();
      if (rc.error) throw rc.error;
      meuTelefone = rc.data ? rc.data.telefone_whatsapp : '';
    }

    mostrarCartao(perfil, rv.data, ehMeu ? meuTelefone : null);
    const niveis = await carregarNiveis([perfil.id]);
    $('ver-nota').textContent = textoDaPessoa(niveis[perfil.id]);
    $('meus-botoes').hidden = !ehMeu;
    if (ehMeu) {
      $('item-moderador').hidden = !eu.perfil.eh_moderador;
      mostrarSituacaoDoPush();
      mostrarQuantasViagens();
      await mostrarBloqueados();
    } else {
      await prepararBotoesDeOutraPessoa(perfil);
    }
    if (!ehMeu) {
      // Perfil de outra pessoa: o voltar volta para a tela de antes
      $('botao-voltar').addEventListener('click', function (e) {
        if (history.length > 1) { e.preventDefault(); history.back(); }
      });
    }
    $('carregando').hidden = true;
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar o perfil.';
    mostrarErro(erro);
  }
})();

function mostrarCartao(perfil, veiculo, telefone) {
  // Sem foto: círculo com a primeira letra do nome
  function semFoto() { $('ver-foto').hidden = true; $('ver-inicial').hidden = false; }
  semFoto();
  $('ver-inicial').textContent = (perfil.nome || '?').trim().charAt(0).toUpperCase();
  if (perfil.foto) {
    $('ver-foto').alt = 'Foto de ' + perfil.nome;
    $('ver-foto').onload = function () { $('ver-foto').hidden = false; $('ver-inicial').hidden = true; };
    porFoto($('ver-foto'), perfil.foto, semFoto);
  }
  $('ver-nome').textContent = perfil.nome;
  $('ver-bio').textContent = perfil.bio || '';
  $('ver-bio').hidden = !perfil.bio;
  const preferencias = (perfil.apoio || []).map(function (a) { return NOMES_APOIO[a]; })
    .concat(perfil.som_no_carro ? [NOMES_SOM[perfil.som_no_carro]] : []).filter(Boolean);
  $('ver-preferencias').innerHTML = '';
  preferencias.forEach(function (texto) {
    const li = document.createElement('li');
    li.textContent = texto;
    $('ver-preferencias').appendChild(li);
  });
  $('ver-preferencias').hidden = !preferencias.length;

  if (veiculo) {
    const partes = [NOMES_VEICULO[veiculo.tipo], veiculo.modelo, veiculo.cor].filter(Boolean);
    $('ver-veiculo').textContent = partes.join(' · ');
    $('ver-veiculo').hidden = false;
  } else {
    $('ver-veiculo').hidden = true;
  }

  // O próprio telefone só aparece no meu perfil
  if (telefone !== null) {
    $('ver-telefone').textContent = telefone
      ? 'WhatsApp ' + telefoneBonito(telefone) + ' (só você vê)'
      : 'Falta cadastrar seu WhatsApp';
    $('ver-telefone').hidden = false;
  }
  $('cartao').hidden = false;
}

// Viagens feitas: as que dirigi (já passaram, não canceladas)
// mais as que fui de passageiro (vaga aceita, viagem já passou)
async function mostrarQuantasViagens() {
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
    $('ver-viagens').textContent = (dirigi.count || 0) + comoPassageiro;
    $('ver-numeros').hidden = false;
  } catch (erro) { console.log(erro); }
}

// ---------- Sair e excluir ----------

$('botao-sair').addEventListener('click', sair);

// ---------- Avisos no celular (a chave fica em "Avisos no celular") ----------
async function mostrarSituacaoDoPush() {
  const situacao = await situacaoDosAvisosNoCelular();
  const textos = { 'ligado': 'Ligados', 'desligado': 'Desligados', 'bloqueado': 'Bloqueados', 'nao-funciona': 'Não funcionam aqui' };
  $('push-situacao').textContent = '· ' + textos[situacao];
}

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
  await Promise.all([comPrazo(apagarMinhasFotos()), comPrazo(desligarAvisosNoCelular())]);
  saindo = true;
  await comPrazo(banco.auth.signOut({ scope: 'local' }));
  // Sem sinal, o signOut não consegue terminar: tira o login do aparelho mesmo assim
  localStorage.removeItem(CHAVE_DO_LOGIN);
  await apagarDadosGuardados();
  localStorage.removeItem(chaveDaPreferencia(eu.usuario.id));
  localStorage.removeItem('lite_suporte_textos_' + eu.usuario.id);  // suporte.html
  apagarListasDaConta(eu.usuario.id);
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
  const id = eu.usuario.id;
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
        nota: $('ver-nota').textContent.replace(/^★\s*/, '')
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
