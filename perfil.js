// Perfil: ver o meu ou o de outra pessoa (perfil.html?id=...), editar, sair e excluir conta.

const NOMES_VEICULO = { carro: '🚗 Carro', moto: '🏍️ Moto', caminhonete: '🛻 Caminhonete' };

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
    $('carregando').hidden = true;
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar o perfil.';
    mostrarErro(erro);
  }
})();

function mostrarCartao(perfil, veiculo, telefone) {
  $('ver-foto').src = enderecoDaFoto(perfil.foto);
  $('ver-foto').alt = 'Foto de ' + perfil.nome;
  $('ver-nome').textContent = perfil.nome;
  // Nota e nível de cancelamento entram nas etapas 8 e 9
  $('ver-nota').textContent = 'Novo no app';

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
      ? 'WhatsApp: ' + telefoneBonito(telefone) + ' (só você vê)'
      : 'Falta cadastrar seu WhatsApp. Toque em "Editar meu perfil".';
    $('ver-telefone').hidden = false;
  }
  $('cartao').hidden = false;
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
  $('formulario').hidden = false;
  $('nome').focus();
}

function fecharEdicao() {
  $('formulario').hidden = true;
  $('cartao').hidden = false;
  $('meus-botoes').hidden = false;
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

    location.reload();
  } catch (erro) {
    botao.disabled = false;
    botao.textContent = 'Salvar';
    mostrarErro(erro);
  }
});

// ---------- Sair e excluir ----------

$('botao-sair').addEventListener('click', sair);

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
    const { error } = await banco.rpc('excluir_minha_conta');
    if (error) throw error;
    await banco.auth.signOut({ scope: 'local' });
    await mostrarAviso('Conta excluída', 'Sua conta e seus dados foram apagados.');
    location.href = './';
  } catch (erro) {
    mostrarErro(erro);
  }
});
