// =====================================================================
// Lite Caronas: função "limpar-fotos" (Edge Function do Supabase)
// Apaga as fotos que ficaram sem dono depois que uma conta foi excluída.
//
// Copie TODO este arquivo para o editor de Edge Functions do Supabase,
// com o nome limpar-fotos (passo a passo no README).
// Nunca cole uma chave aqui: este código é público.
//
// Quem chama é o banco (banco/34-limpeza-de-fotos.sql), com a chave secreta
// "limpar_fotos" do projeto no cabeçalho "apikey". É o padrão do Supabase
// para um serviço chamar outro. Sem essa chave, a resposta é 401.
// Quem chama não escolhe o que apagar: a lista vem sempre do banco, e só
// tem fotos de contas que não existem mais.
// =====================================================================

import { withSupabase } from 'npm:@supabase/server@1';

// Cada volta apaga até 200 fotos. O que sobrar fica para a próxima chamada.
const MAXIMO_DE_VOLTAS = 10;

// Nos registros (logs) entram só o balde e o código do erro: nunca o nome
// do arquivo (que tem o número da conta), a mensagem inteira ou a chave.
function codigoDoErro(e: unknown): string {
  const erro = (e || {}) as { code?: unknown; statusCode?: unknown; status?: unknown; name?: unknown };
  return String(erro.code || erro.statusCode || erro.status || erro.name || 'desconhecido').slice(0, 40);
}

export default {
  fetch: withSupabase(
    { auth: 'secret:limpar_fotos', cors: 'disabled', errors: { detailed: false } },
    async (_req, { supabaseAdmin: banco }) => {
      let apagadas = 0;
      let falhou = false;
      try {
        for (let volta = 0; volta < MAXIMO_DE_VOLTAS && !falhou; volta++) {
          const { data, error } = await banco.rpc('fotos_para_limpar');
          if (error) throw error;
          const fotos = (data || []) as { balde: string; caminho: string }[];
          if (!fotos.length) break;

          const porBalde = new Map<string, string[]>();
          for (const f of fotos) porBalde.set(f.balde, [...(porBalde.get(f.balde) || []), f.caminho]);

          // Um balde com problema não impede a limpeza dos outros
          let nestaVolta = 0;
          for (const [balde, caminhos] of porBalde) {
            const r = await banco.storage.from(balde).remove(caminhos);
            if (r.error) {
              falhou = true;
              console.error('falha ao limpar', balde, codigoDoErro(r.error));
            } else {
              nestaVolta += r.data.length;
            }
          }
          apagadas += nestaVolta;
          if (!nestaVolta) falhou = true;
        }
      } catch (e) {
        falhou = true;
        console.error('falha ao limpar', codigoDoErro(e));
      }
      return Response.json({ apagadas, falhou }, { status: falhou ? 500 : 200 });
    },
  ),
};
