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
    ouvirAvisos(usuario, function (aviso) {
      naoLidos++; mostrarBolinhaDeAvisos(naoLidos);
      if (aviso && aviso.tipo === 'mensagem') mostrarBolinhaDeConversas();
    });
    // Conversas com mensagem nova
    mostrarBolinhaDeConversas();
    // Avisos com o app fechado: convite (se ainda não respondeu) e conferência diária
    prepararConviteDoPush();
    conferirAvisosNoCelular();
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

// Mostra o convite só para quem ainda não decidiu (e some por 7 dias em "Agora não")
async function prepararConviteDoPush() {
  const situacao = await situacaoDosAvisosNoCelular();
  if (situacao !== 'desligado') return;
  const depois = Number(localStorage.getItem('caronas-push-depois') || 0);
  if (Date.now() - depois < 7 * 24 * 60 * 60 * 1000) return;
  const convite = document.getElementById('convite-push');
  convite.hidden = false;
  document.getElementById('convite-push-nao').onclick = function () {
    localStorage.setItem('caronas-push-depois', String(Date.now()));
    convite.hidden = true;
  };
  document.getElementById('convite-push-sim').onclick = async function () {
    if (await ligarAvisosNoCelular()) {
      convite.hidden = true;
      await mostrarAviso('Avisos ligados! 🔔', 'Pronto! Os avisos vão aparecer no celular mesmo com o app fechado.\nPara desligar, vá em Perfil.');
    } else if (Notification.permission === 'denied') {
      convite.hidden = true;
    }
  };
}

async function mostrarBolinhaDeConversas() {
  const { count, error } = await banco.from('aviso').select('id', { count: 'exact', head: true })
    .eq('tipo', 'mensagem').eq('lido', false);
  if (error) { console.log(error); return; }
  const bolinha = document.getElementById('contador-conversas');
  bolinha.textContent = count;
  bolinha.setAttribute('aria-label', count + (count === 1 ? ' conversa com mensagem nova' : ' conversas com mensagem nova'));
  bolinha.hidden = !count;
}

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
