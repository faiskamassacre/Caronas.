// Perfil: ver o meu ou o de outra pessoa (perfil.html?id=...), editar, sair e excluir conta.

const NOMES_VEICULO = { carro: 'Carro', moto: 'Moto', caminhonete: 'Caminhonete' };

let eu = null;          // { usuario, perfil }
let meuVeiculo = null;  // linha da tabela veiculo, ou null
let meuTelefone = '';
let arquivoDaFoto = null;

const $ = function (id) { return document.getElementById(id); };

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;

    const idPedido = new URLSearchParams(location.search).get('id');
    const ehMeu = !idPedido || idPedido === eu.usuario.id;

    let perfil = eu.perfil;
    if (!ehMeu) {
      const r = await banco.from('perfil').select('id, nome, foto').eq('id', idPedido).maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) { $('carregando').textContent = 'Perfil não encontrado.'; return; }
      perfil = r.data;
    }

    const rv = await banco.from('veiculo').select('*').eq('dono', perfil.id).maybeSingle();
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
      $('link-moderador').hidden = !eu.perfil.eh_moderador;
      mostrarSituacaoDoPush();
      mostrarQuantasViagens();
      await mostrarBloqueados();
    } else {
      await prepararBotoesDeOutraPessoa(perfil);
    }
    $('carregando').hidden = true;
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar o perfil.';
    mostrarErro(erro);
  }
})();

function mostrarCartao(perfil, veiculo, telefone) {
  // Sem foto: círculo com a primeira letra do nome
  $('ver-foto').hidden = !perfil.foto;
  $('ver-inicial').hidden = !!perfil.foto;
  $('ver-inicial').textContent = (perfil.nome || '?').trim().charAt(0).toUpperCase();
  if (perfil.foto) {
    $('ver-foto').src = enderecoDaFoto(perfil.foto);
    $('ver-foto').alt = 'Foto de ' + perfil.nome;
  }
  $('ver-nome').textContent = perfil.nome;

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

// ---------- Editar ----------

function abrirEdicao() {
  $('foto').src = enderecoDaFoto(eu.perfil.foto);
  $('nome').value = eu.perfil.nome;
  $('telefone').value = telefoneBonito(meuTelefone);
  const tipo = meuVeiculo ? meuVeiculo.tipo : '';
  document.querySelector('input[name=tipo][value="' + tipo + '"]').checked = true;
  $('modelo').value = meuVeiculo ? meuVeiculo.modelo || '' : '';
  $('cor').value = meuVeiculo ? meuVeiculo.cor || '' : '';
  $('detalhes-veiculo').hidden = !tipo;
  arquivoDaFoto = null;
  $('erro').textContent = '';

  $('cartao').hidden = true;
  $('meus-botoes').hidden = true;
  $('secao-bloqueados').hidden = true;
  $('formulario').hidden = false;
  $('nome').focus();
}

function fecharEdicao() {
  $('formulario').hidden = true;
  $('cartao').hidden = false;
  $('meus-botoes').hidden = false;
  $('secao-bloqueados').hidden = !$('lista-bloqueados').children.length;
}

$('botao-editar').addEventListener('click', abrirEdicao);
$('cancelar-edicao').addEventListener('click', fecharEdicao);

$('opcoes-veiculo').addEventListener('change', function () {
  $('detalhes-veiculo').hidden = !document.querySelector('input[name=tipo]:checked').value;
});

$('arquivo-foto').addEventListener('change', function (e) {
  arquivoDaFoto = e.target.files[0] || null;
  if (arquivoDaFoto) $('foto').src = URL.createObjectURL(arquivoDaFoto);
});

$('telefone').addEventListener('input', function () {
  const n = soNumeros(this.value).slice(0, 11);
  this.value = n.length > 2 ? telefoneBonito(n) || n : n;
});

$('formulario').addEventListener('submit', async function (e) {
  e.preventDefault();
  $('erro').textContent = '';

  const nome = $('nome').value.trim();
  const telefone = soNumeros($('telefone').value);
  const tipo = document.querySelector('input[name=tipo]:checked').value;
  if (nome.length < 2) { $('erro').textContent = 'Escreva seu nome.'; return; }
  if (telefone.length < 10 || telefone.length > 11) {
    $('erro').textContent = 'Escreva o telefone com DDD, por exemplo (73) 99999-0000.';
    return;
  }

  const botao = this.querySelector('[type=submit]');
  botao.disabled = true;
  botao.textContent = 'Salvando...';
  try {
    const id = eu.usuario.id;
    const foto = arquivoDaFoto ? await enviarFoto(eu.usuario, arquivoDaFoto) : eu.perfil.foto;

    const r1 = await banco.from('perfil').update({ nome: nome, foto: foto }).eq('id', id);
    if (r1.error) throw r1.error;

    const r2 = await banco.from('contato').upsert({ perfil: id, telefone_whatsapp: telefone });
    if (r2.error) throw r2.error;

    if (tipo) {
      const r3 = await banco.from('veiculo').upsert(
        { dono: id, tipo: tipo, modelo: $('modelo').value.trim() || null, cor: $('cor').value.trim() || null },
        { onConflict: 'dono' });
      if (r3.error) throw r3.error;
    } else if (meuVeiculo) {
      const r3 = await banco.from('veiculo').delete().eq('dono', id);
      if (r3.error) throw r3.error;
    }

    await mostrarAviso('Pronto', 'Seu perfil foi salvo.');
    location.reload();
  } catch (erro) {
    botao.disabled = false;
    botao.textContent = 'Salvar';
    mostrarErro(erro);
  }
});

// ---------- Sair e excluir ----------

$('botao-sair').addEventListener('click', sair);

// ---------- Avisos no celular (com o app fechado) ----------
async function mostrarSituacaoDoPush() {
  const situacao = await situacaoDosAvisosNoCelular();
  const textos = {
    'ligado': 'Ligados. Toque para desligar.',
    'desligado': 'Desligados. Toque para ligar.',
    'bloqueado': 'Bloqueados pelo navegador. Toque para ver como liberar.',
    'nao-funciona': 'Este navegador não mostra. No Android, use o Chrome.'
  };
  $('push-situacao').textContent = textos[situacao];
  const botao = $('botao-push');
  botao.disabled = situacao === 'nao-funciona';
  botao.dataset.situacao = situacao;
}
$('botao-push').addEventListener('click', async function () {
  const botao = $('botao-push');
  botao.disabled = true;
  if (botao.dataset.situacao === 'ligado') {
    await desligarAvisosNoCelular();
    localStorage.setItem('caronas-push-depois', String(Date.now()));
    await mostrarAviso('Avisos desligados', 'Você não vai mais receber avisos com o app fechado neste aparelho. Os avisos continuam aparecendo dentro do app.');
  } else if (await ligarAvisosNoCelular()) {
    await mostrarAviso('Avisos ligados! 🔔', 'Pronto! Quando alguém pedir vaga, responder ou cancelar, o aviso aparece no celular, mesmo com o app fechado.');
  }
  botao.disabled = false;
  mostrarSituacaoDoPush();
});

$('botao-excluir').addEventListener('click', async function () {
  const certeza = await mostrarAviso('Excluir minha conta?',
    'Seu perfil, telefone, veículo, viagens e pedidos serão apagados para sempre.\n' +
    'Avaliações e denúncias que você fez ficam, mas sem o seu nome.\nIsso não pode ser desfeito.',
    [
      { texto: 'Não, voltar', valor: false, principal: true },
      { texto: 'Sim, excluir tudo', valor: true }
    ]);
  if (!certeza) return;

  try {
    // Apaga a foto (se não existir, tudo bem)
    await banco.storage.from('fotos').remove([eu.usuario.id + '.jpg']);
    await desligarAvisosNoCelular();
    const { error } = await banco.rpc('excluir_minha_conta');
    if (error) throw error;
    await banco.auth.signOut({ scope: 'local' });
    await apagarDadosGuardados();
    await mostrarAviso('Conta excluída', 'Sua conta e seus dados foram apagados.');
    location.href = './';
  } catch (erro) {
    mostrarErro(erro);
  }
});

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
  $('outros-botoes').hidden = false;
}

function mostrarBloqueio(bloqueado) {
  $('botao-bloquear').dataset.bloqueado = bloqueado ? 'sim' : 'nao';
  if (bloqueado) $('botao-bloquear').textContent = 'Desbloquear'; else comIcone($('botao-bloquear'), 'ban', 'Bloquear');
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
    foto.src = enderecoDaFoto(pessoa.foto);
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
