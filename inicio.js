// Tela inicial.

// Quem já fez o cadastro vê "Olá, Nome"
(async function () {
  try {
    const usuario = await usuarioLogado();
    if (!usuario) return;
    const perfil = await meuPerfil(usuario);
    if (!perfil) return;
    document.getElementById('saudacao').textContent = 'Olá, ' + perfil.nome.split(' ')[0] + '!';
    // Número de reservas esperando minha resposta (e viagens para avaliar)
    const n = await reservasEsperandoMinhaResposta(usuario);
    if (n > 0) {
      const bolinha = document.getElementById('contador-reservas');
      bolinha.textContent = n;
      bolinha.setAttribute('aria-label', n + ' esperando por você');
      bolinha.hidden = false;
    }
  } catch (erro) { console.log(erro); }
})();

// Botões de telas que ainda vão ser feitas: pedem login e depois avisam "Em breve"
document.querySelectorAll('[data-destino]').forEach(function (botao) {
  botao.addEventListener('click', async function () {
    const usuario = await usuarioLogado();
    if (!usuario) { location.href = 'entrar.html'; return; }
    mostrarAviso('Em breve', 'A parte "' + botao.dataset.destino + '" ainda está sendo feita. Volte em breve!');
  });
});

// Botões que já abrem uma tela
document.querySelectorAll('[data-pagina]').forEach(function (botao) {
  botao.addEventListener('click', function () { location.href = botao.dataset.pagina; });
});
