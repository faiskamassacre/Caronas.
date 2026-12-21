// "Leva pra mim?": mandar uma coisa com quem já vai viajar.
// Uma tela só. A foto é opcional.

const $ = function (id) { return document.getElementById(id); };

let eu = null;
let lugares = [];
let preco = null;          // { sugerido, rota_conhecida } ou null
let valorMexido = false;   // a pessoa já mudou o valor? então não troca sozinho
let fotoEscolhida = null;  // arquivo da foto (opcional)

(async function comecar() {
  try {
    eu = await exigirCadastro();
    if (!eu) return;
    if (!(await levaPraMimLigado())) {
      $('carregando').textContent = 'O "Leva pra mim?" está desligado por enquanto. ' +
        'Quem já combinou uma entrega acompanha em Minhas viagens.';
      return;
    }
    lugares = await carregarLugares();
    preencherLugares($('origem'), lugares, true);
    preencherLugares($('destino'), lugares, true);
    const hoje = dataLocal(new Date());
    $('data').min = hoje;
    $('data').value = hoje;
    // Veio do mural? Já preenche a rota da busca
    const q = new URLSearchParams(location.search);
    if (q.get('origem')) $('origem').value = q.get('origem');
    if (q.get('destino')) $('destino').value = q.get('destino');
    if (q.get('data') && q.get('data') >= hoje) $('data').value = q.get('data');
    atualizarPreco();
    $('carregando').hidden = true;
    $('formulario').hidden = false;
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar.';
    mostrarErro(erro);
  }
})();

// "Outro lugar" e "minha localização", igual às caronas
async function recarregarLugares() {
  lugares = await carregarLugares();
  preencherLugares($('origem'), lugares, true);
  preencherLugares($('destino'), lugares, true);
}
ligarMinhaLocalizacao($('origem'), function () { return lugares; });
ligarOutroLugar($('origem'), function () { return lugares; }, recarregarLugares);
ligarOutroLugar($('destino'), function () { return lugares; }, recarregarLugares);

// ---------- Foto (opcional) ----------
function aoEscolherFoto(e) {
  const arquivo = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!arquivo) return;
  fotoEscolhida = arquivo;
  $('previa-foto').src = URL.createObjectURL(arquivo);
  $('previa-foto').hidden = false;
  $('texto-foto').textContent = 'Trocar a foto';
}
// Toca no espaço da foto: escolhe entre a câmera e a galeria
$('caixa-foto').addEventListener('click', async function () {
  const onde = await mostrarAviso('Foto da coisa', 'De onde vem a foto?', [
    { texto: 'Tirar foto agora', valor: 'camera', principal: true },
    { texto: 'Escolher da galeria', valor: 'galeria', principal: true },
    { texto: 'Voltar', valor: false }
  ]);
  if (onde) $('foto-' + onde).click();
});
$('foto-camera').addEventListener('change', aoEscolherFoto);
$('foto-galeria').addEventListener('change', aoEscolherFoto);

// ---------- Valor sugerido pelo tamanho ----------
function tamanhoEscolhido() {
  const marcado = document.querySelector('input[name="tamanho"]:checked');
  return marcado ? marcado.value : 'medio';
}

async function atualizarPreco() {
  const origem = Number($('origem').value);
  const destino = Number($('destino').value);
  preco = null;
  if (!origem || !destino || origem === destino) {
    $('valor-ajuda').textContent = 'Escolha a rota para ver o valor sugerido.';
    return;
  }
  try {
    const { data, error } = await banco.rpc('preco_da_coisa', { p_origem: origem, p_destino: destino, p_tamanho: tamanhoEscolhido() });
    if (error) throw error;
    preco = data && data.length ? data[0] : null;
  } catch (erro) {
    console.log(erro);
  }
  if (preco && preco.sugerido != null) {
    if (!valorMexido) $('valor').value = valorNoCampo(preco.sugerido);
    $('valor-ajuda').textContent = 'Valor sugerido: ' + dinheiro(preco.sugerido) +
      '. ' + (preco.rota_conhecida ? 'É só uma referência: vocês podem combinar outro valor.' : TEXTO_A_COMBINAR);
  } else {
    if (!valorMexido) $('valor').value = '';
    $('valor-ajuda').textContent = 'Essa rota não tem valor sugerido. ' + TEXTO_A_COMBINAR;
  }
}
$('origem').addEventListener('change', atualizarPreco);
$('destino').addEventListener('change', atualizarPreco);
document.querySelectorAll('input[name="tamanho"]').forEach(function (r) { r.addEventListener('change', atualizarPreco); });
$('valor').addEventListener('input', function () { valorMexido = true; });

// Telefone bonitinho enquanto digita
$('telefone').addEventListener('blur', function () {
  const n = soNumeros(this.value);
  if (n.length >= 10) this.value = telefoneBonito(n);
});

// ---------- Enviar a foto (pasta "coisas/<meu id>/") ----------
async function enviarFotoDaCoisa(arquivo) {
  const blob = await reduzirFoto(arquivo, 800);
  const nome = eu.usuario.id + '/' + Date.now() + '.jpg';
  const { error } = await banco.storage.from('coisas').upload(nome, blob, { contentType: 'image/jpeg' });
  if (error) throw error;
  return banco.storage.from('coisas').getPublicUrl(nome).data.publicUrl;
}

// ---------- Publicar ----------
$('formulario').addEventListener('submit', async function (e) {
  e.preventDefault();
  const erro = this.querySelector('.erro-texto');
  erro.textContent = '';

  const descricao = $('descricao').value.trim();
  const origem = Number($('origem').value);
  const destino = Number($('destino').value);
  const quemRecebe = $('quem-recebe').value.trim();
  const telefone = soNumeros($('telefone').value);
  const valor = lerValor($('valor'));

  function falta(texto, campo) { erro.textContent = texto; if (campo) campo.focus(); }
  if (descricao.length < 2) return falta('Escreva o que é a coisa.', $('descricao'));
  if (!origem || !destino) return falta('Escolha de onde sai e para onde vai.');
  if (origem === destino) return falta('A saída e o destino precisam ser diferentes.');
  if (!$('data').value || $('data').value < dataLocal(new Date())) return falta('Escolha um dia de hoje em diante.', $('data'));
  if (quemRecebe.length < 2) return falta('Escreva o nome de quem vai receber.', $('quem-recebe'));
  if (telefone.length < 10 || telefone.length > 11) return falta('Escreva o telefone de quem recebe, com DDD. Ex.: (73) 99999-0000.', $('telefone'));
  if (Number.isNaN(valor)) return falta('O valor está errado. Ex.: 10 ou 7,50.', $('valor'));
  if (!$('regras').checked) return falta('Confirme que não é nada proibido (a caixinha no fim).');
  if (!navigator.onLine) { mostrarAviso('Sem internet', 'Precisa de internet para publicar.'); return; }

  const botao = $('publicar');
  botao.disabled = true;
  botao.textContent = 'Publicando...';
  try {
    let foto = null;
    if (fotoEscolhida) {
      try {
        foto = await enviarFotoDaCoisa(fotoEscolhida);
      } catch (erroDaFoto) {
        console.log(erroDaFoto);
        const seguir = await mostrarAviso('A foto não foi', 'Não consegui enviar a foto. Quer publicar sem ela?',
          [{ texto: 'Publicar sem foto', valor: true, principal: true }, { texto: 'Voltar', valor: false }]);
        if (!seguir) throw null;
      }
    }
    const { error } = await banco.rpc('publicar_coisa', {
      p_origem: origem,
      p_destino: destino,
      p_data: $('data').value,
      p_descricao: descricao,
      p_tamanho: tamanhoEscolhido(),
      p_foto: foto,
      p_quem_recebe: quemRecebe,
      p_telefone: telefone,
      p_onde: $('onde').value.trim() || null,
      p_valor: valor
    });
    if (error) throw error;
    $('formulario').hidden = true;
    $('pronto').hidden = false;
    window.scrollTo(0, 0);
  } catch (erroAoPublicar) {
    botao.disabled = false;
    botao.textContent = 'Publicar pedido';
    if (erroAoPublicar) mostrarErro(erroAoPublicar);
  }
});

// Endereços salvos (Perfil > Endereços salvos) como atalho em "Onde entregar"
atalhosDeEnderecos(document.getElementById('onde'));
