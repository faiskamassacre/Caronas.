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
    // Avisos não lidos (e os que chegarem com o app aberto)
    let naoLidos = await avisosNaoLidos();
    mostrarBolinhaDeAvisos(naoLidos);
    ouvirAvisos(usuario, function () { naoLidos++; mostrarBolinhaDeAvisos(naoLidos); });
    // Recado do moderador (se houver)
    await mostrarAvisosDoModerador();
    // Moderador: atalho para o painel com o número de denúncias abertas
    if (perfil.eh_moderador) {
      document.getElementById('atalho-moderador').hidden = false;
      const d = await denunciasAbertas();
      if (d > 0) {
        const bolinha = document.getElementById('contador-denuncias');
        bolinha.textContent = d;
        bolinha.setAttribute('aria-label', d + (d === 1 ? ' denúncia nova' : ' denúncias novas'));
        bolinha.hidden = false;
      }
    }
  } catch (erro) { console.log(erro); }
})();

function mostrarBolinhaDeAvisos(n) {
  const bolinha = document.getElementById('contador-avisos');
  bolinha.textContent = n;
  bolinha.setAttribute('aria-label', n + (n === 1 ? ' aviso novo' : ' avisos novos'));
  bolinha.hidden = n < 1;
}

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
