// Cadastro: nome, foto, telefone e o aviso de 18 anos com os termos.

let usuario = null;
let arquivoDaFoto = null;
let fotoDoGoogle = null;

const formulario = document.getElementById('formulario');
const campoNome = document.getElementById('nome');
const campoTelefone = document.getElementById('telefone');
const imagemFoto = document.getElementById('foto');
const textoErro = document.getElementById('erro');

(async function comecar() {
  try {
    usuario = await usuarioDaTela();
    if (!usuario) { location.replace('entrar.html'); return; }

    // Já tem cadastro? Continua o que ia fazer antes de entrar, ou vai para o início.
    const perfil = await meuPerfil(usuario);
    if (perfil) { await seguirDepoisDeEntrar(perfil); return; }

    // Preenche com o que veio do Google
    const dados = usuario.user_metadata || {};
    campoNome.value = dados.full_name || dados.name || '';
    fotoDoGoogle = dados.avatar_url || dados.picture || null;
    porFoto(imagemFoto, fotoDoGoogle);

    document.getElementById('carregando').hidden = true;
    formulario.hidden = false;
  } catch (erro) {
    mostrarErro(erro);
  }
})();

// Foto escolhida no aparelho
document.getElementById('arquivo-foto').addEventListener('change', function (e) {
  const escolhida = e.target.files[0];
  e.target.value = ''; // deixa escolher a mesma foto de novo
  if (!escolhida) return;
  recortarFoto(escolhida).then(function (recortada) {
    if (!recortada) return;
    arquivoDaFoto = recortada;
    porFoto(imagemFoto, URL.createObjectURL(recortada));
  });
});

// Telefone vai ficando formatado enquanto digita
campoTelefone.addEventListener('input', function () {
  const n = soNumeros(campoTelefone.value).slice(0, 11);
  campoTelefone.value = n.length > 2 ? telefoneBonito(n) || n : n;
});

document.getElementById('cancelar').addEventListener('click', sair);

formulario.addEventListener('submit', async function (e) {
  e.preventDefault();
  textoErro.textContent = '';

  const nome = campoNome.value.trim();
  const telefone = soNumeros(campoTelefone.value);
  if (nome.length < 2) { textoErro.textContent = 'Escreva seu nome.'; campoNome.focus(); return; }
  if (telefone.length < 10 || telefone.length > 11) {
    textoErro.textContent = 'Escreva o telefone com DDD, por exemplo (73) 99999-0000.';
    campoTelefone.focus();
    return;
  }

  // Aviso de 18 anos e termos
  const resposta = await mostrarAviso('Antes de continuar',
    'Este app é só para maiores de 18 anos.\n' +
    'O app é só um mural: a viagem e o pagamento são combinados entre as pessoas.\n' +
    'Toque em "Ler os termos" se quiser ver as regras completas.',
    [
      { texto: 'Tenho 18 anos ou mais e aceito os termos e a privacidade', valor: 'sim', principal: true },
      { texto: 'Ler os termos', valor: 'ler' },
      { texto: 'Tenho menos de 18 anos', valor: 'nao' }
    ]);

  if (resposta === 'ler') { window.open('termos.html', '_blank'); return; }
  if (resposta === 'nao') {
    await mostrarAviso('Que pena!', 'O app é só para maiores de 18 anos. Você vai sair agora.');
    sair();
    return;
  }
  if (resposta !== 'sim') return;  // voltou sem escolher

  const botao = formulario.querySelector('[type=submit]');
  botao.disabled = true;
  botao.textContent = 'Salvando...';
  try {
    const foto = arquivoDaFoto ? await enviarFoto(usuario, arquivoDaFoto) : fotoDoGoogle;
    const agora = new Date().toISOString();

    const r1 = await banco.from('perfil').insert({
      id: usuario.id, nome: nome, foto: foto,
      confirmou_18_em: agora, aceitou_termos_em: agora
    });
    if (r1.error) throw r1.error;

    const r2 = await banco.from('contato').insert({ perfil: usuario.id, telefone_whatsapp: telefone });
    if (r2.error) throw r2.error;

    await mostrarAviso('Pronto!', 'Seu cadastro foi feito. Boas viagens!');
    await seguirDepoisDeEntrar({ id: usuario.id });
  } catch (erro) {
    botao.disabled = false;
    botao.textContent = 'Continuar';
    mostrarErro(erro);
  }
});
