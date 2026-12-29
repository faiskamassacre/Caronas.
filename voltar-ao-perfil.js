// A seta "Voltar para o perfil" das telas que se abrem pelo Perfil.
// Volta para a entrada do Perfil que já está no histórico, em vez de criar outra: a pessoa encontra
// a tela como deixou e o "voltar" do Android não passa duas vezes pelo mesmo lugar. Quem abriu a
// tela direto (atalho, link) vai para o Perfil, que toma o lugar dela no histórico.
// Fica separado de comum.js porque Suporte e Idioma não usam aquele arquivo.
// Uma seta com data-tambem="outra-tela.html" também volta para aquela tela, quando foi ela que abriu esta.
function voltarAoPerfil(tambem) {
  const perfil = new URL('perfil.html', location.href);
  function ehOPerfil(endereco) {
    if (!endereco) return false;
    const e = new URL(endereco);
    if (tambem && e.pathname === new URL(tambem, location.href).pathname) return true;
    return e.pathname === perfil.pathname && !e.searchParams.get('id');  // com id, é o de outra pessoa
  }
  if (window.navigation && window.navigation.currentEntry) {
    // Pula as entradas desta mesma tela (janelas abertas) e olha a tela que veio antes
    const entradas = window.navigation.entries();
    const atual = window.navigation.currentEntry.index;
    let i = atual - 1;
    while (i >= 0 && entradas[i].url && new URL(entradas[i].url).pathname === location.pathname) i--;
    if (i >= 0 && ehOPerfil(entradas[i].url)) { history.go(i - atual); return; }
  } else if (ehOPerfil(document.referrer) && history.length > 1) {
    // Navegador sem a lista de entradas: "pos" conta as que esta tela criou (comum.js)
    history.go(-1 - ((history.state && history.state.pos) || 0));
    return;
  }
  location.replace(perfil.href);
}
document.addEventListener('click', function (e) {
  const seta = e.target.closest && e.target.closest('a.botao-voltar[href="perfil.html"]');
  if (!seta || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  voltarAoPerfil(seta.dataset.tambem);
});
