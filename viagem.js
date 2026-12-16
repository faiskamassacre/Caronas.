// Detalhes de uma viagem: viagem.html?id=123

const $ = function (id) { return document.getElementById(id); };
const NOMES_VEICULO = { carro: '🚗 Carro', moto: '🏍️ Moto', caminhonete: '🛻 Caminhonete' };

(async function comecar() {
  try {
    const eu = await exigirCadastro();
    if (!eu) return;
    const id = new URLSearchParams(location.search).get('id');
    const [rv, lugares] = await Promise.all([
      banco.from('viagem')
        .select('*, perfil(id, nome, foto), veiculo(tipo, modelo, cor)')
        .eq('id', id)
        .maybeSingle(),
      carregarLugares()
    ]);
    if (rv.error) throw rv.error;
    const v = rv.data;
    if (!v) { $('carregando').textContent = 'Essa viagem não existe mais.'; return; }

    const nomeDoLugar = function (lid) {
      const l = lugares.find(function (x) { return x.id === lid; });
      return l ? l.nome : '?';
    };
    const quando = new Date(v.data_hora);

    $('foto').src = enderecoDaFoto(v.perfil && v.perfil.foto);
    $('foto').alt = 'Foto de ' + (v.perfil ? v.perfil.nome : 'motorista');
    $('nome').textContent = v.perfil ? v.perfil.nome : 'Motorista';
    $('pessoa').href = 'perfil.html?id=' + v.motorista;

    const veiculo = v.veiculo ? [NOMES_VEICULO[v.veiculo.tipo], v.veiculo.modelo, v.veiculo.cor].filter(Boolean).join(' · ') : 'Não informado';
    preencherResumo($('detalhes'), [
      ['Rota', nomeDoLugar(v.origem) + ' → ' + nomeDoLugar(v.destino)],
      ['Passa por', v.paradas && v.paradas.length ? v.paradas.map(nomeDoLugar).join(', ') : 'Vai direto'],
      ['Quando', quando.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) +
                 ', às ' + quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })],
      ['Vagas livres', String(v.vagas_livres)],
      ['Veículo', veiculo],
      ['Ponto de encontro', v.ponto_encontro || 'A combinar'],
      ['Preço por vaga', v.preco_vaga != null ? dinheiro(v.preco_vaga) : 'A combinar'],
      ['Aceita carga', v.leva_carga ? 'Sim' : 'Não'],
      ['Observações', v.observacoes || 'Nenhuma']
    ]);

    const minha = v.motorista === eu.usuario.id;
    const acabou = v.cancelada_em || v.vagas_livres < 1 || quando < new Date();
    if (minha) {
      $('pedir-vaga').hidden = true;
    } else if (acabou) {
      $('pedir-vaga').disabled = true;
      $('pedir-vaga').textContent = v.cancelada_em ? 'Viagem cancelada' : (v.vagas_livres < 1 ? 'Sem vagas' : 'Essa viagem já saiu');
    }

    $('carregando').hidden = true;
    $('conteudo').hidden = false;
  } catch (erro) {
    $('carregando').textContent = 'Não consegui carregar a viagem.';
    mostrarErro(erro);
  }
})();

$('pedir-vaga').addEventListener('click', function () {
  mostrarAviso('Em breve', 'Pedir vaga chega na próxima etapa do app.');
});
