// Tela inicial.

// Quem já fez o cadastro vê "Olá, Nome"
(async function () {
  try {
    const usuario = await usuarioDaTela(avisarNoInicio);
    if (!usuario) return;
    const perfil = await meuPerfil(usuario);
    if (!perfil) return;
    document.getElementById('saudacao').textContent = 'Olá, ' + perfil.nome.split(' ')[0] + '!';
    // Avisos que chegarem com o app aberto (as bolinhas ficam no ícone do Perfil)
    ouvirAvisos(usuario);
    // Viagens que saem hoje
    mostrarSaindoHoje(usuario);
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

// Login vencido e internet fraca: no Início é só uma faixa no alto, que não atrapalha a busca
function avisarNoInicio(confirmou) {
  const faixa = document.createElement('div');
  faixa.id = 'recado-do-login';
  faixa.className = 'faixa';
  faixa.setAttribute('role', 'status');
  comIcone(faixa, 'wifi-off', 'Internet fraca: login não confirmado.');
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'link-botao';
  botao.textContent = 'Tentar de novo';
  botao.addEventListener('click', function () { location.reload(); });
  faixa.appendChild(botao);
  document.body.prepend(faixa);
  confirmou.then(function () { faixa.remove(); }, function () {});
}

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
      await mostrarAviso('Notificações ligadas! 🔔', 'Pronto! As notificações vão aparecer no celular mesmo com o app fechado.\nPara desligar, vá em Perfil.');
    } else if (Notification.permission === 'denied') {
      convite.hidden = true;
    }
  };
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

// "Saindo hoje": as próximas viagens de hoje com vaga (até 3)
async function mostrarSaindoHoje(usuario) {
  try {
    const agora = new Date();
    const fim = new Date(agora); fim.setHours(23, 59, 59, 999);
    const [r, lugares] = await Promise.all([
      banco.from('viagem')
        .select('id, motorista, origem, destino, data_hora, vagas_livres, preco_vaga, perfil(nome)')
        .is('cancelada_em', null).gt('vagas_livres', 0)
        .gte('data_hora', agora.toISOString()).lt('data_hora', fim.toISOString())
        .order('data_hora').limit(3),
      carregarLugares()
    ]);
    if (r.error) throw r.error;
    const nome = function (id) { return nomeComCidade(lugares.find(function (l) { return l.id === id; }), lugares); };
    const lista = document.getElementById('lista-hoje');
    lista.innerHTML = '';
    (r.data || []).forEach(function (v) {
      const a = document.createElement('a');
      a.className = 'menu-item';
      a.href = 'viagem.html?id=' + v.id;
      const hora = new Date(v.data_hora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const quem = v.motorista === usuario.id ? 'Você' : (v.perfil ? v.perfil.nome.split(' ')[0] : '');
      const vagas = v.vagas_livres + (v.vagas_livres === 1 ? ' vaga' : ' vagas');
      a.innerHTML = '<span class="menu-icone">' + icone('car') + '</span>' +
        '<span class="menu-texto"><span class="menu-titulo"></span><small></small></span>' +
        '<span class="hoje-preco"></span>';
      a.querySelector('.menu-titulo').textContent = nome(v.origem) + ' → ' + nome(v.destino);
      a.querySelector('small').textContent = [hora, quem, vagas].filter(Boolean).join(' · ');
      a.querySelector('.hoje-preco').textContent = dinheiro(v.preco_vaga);
      lista.appendChild(a);
    });
    if (!lista.children.length) {
      lista.innerHTML = '<p class="hoje-vazio">Nenhuma viagem saindo hoje ainda. <a href="mural.html?tipo=viagens">Ver o mural</a></p>';
    }
    document.getElementById('saindo-hoje').hidden = false;
  } catch (erro) { console.log(erro); }
}
