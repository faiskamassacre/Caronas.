// =====================================================================
// Lite Caronas: função "limpar-fotos" (Edge Function do Supabase)
// Apaga as fotos que ficaram sem dono depois que uma conta foi excluída.
//
// Copie TODO este arquivo para o editor de Edge Functions do Supabase,
// com o nome limpar-fotos (passo a passo no README).
// Não precisa colar chave nenhuma.
//
// Quem chama é o banco (banco/34-limpeza-de-fotos.sql), com uma senha que
// ele mesmo criou e que só serve para isto. Sem ela, a resposta é 401.
// Quem chama não escolhe o que apagar: a lista vem sempre do banco, e só
// tem fotos de contas que não existem mais.
// =====================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

// Cada volta apaga até 200 fotos. O que sobrar fica para a próxima chamada.
const MAXIMO_DE_VOLTAS = 10;

// Chave que o Supabase já entrega à função. Ela não sai daqui.
function chaveDoProjeto(): string {
  try {
    const chaves = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    if (chaves.default) return chaves.default;
  } catch (_) { /* usa a antiga abaixo */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

const banco = createClient(Deno.env.get('SUPABASE_URL') || '', chaveDoProjeto(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Nos registros (logs) entram só o balde e o código do erro: nunca o nome
// do arquivo (que tem o número da conta), a mensagem inteira ou a senha.
function codigoDoErro(e: unknown): string {
  const erro = (e || {}) as { code?: unknown; statusCode?: unknown; status?: unknown; name?: unknown };
  return String(erro.code || erro.statusCode || erro.status || erro.name || 'desconhecido').slice(0, 40);
}

// O que não tem o formato da senha é recusado sem nem perguntar ao banco
async function foiOBancoQueChamou(req: Request): Promise<boolean> {
  const senha = req.headers.get('x-limpeza-senha') || '';
  if (!/^[0-9a-f]{64}$/.test(senha)) return false;
  const { data, error } = await banco.rpc('senha_da_limpeza_confere', { p_senha: senha });
  if (error) throw error;
  return data === true;
}

Deno.serve(async (req) => {
  let apagadas = 0;
  let falhou = false;
  try {
    if (!(await foiOBancoQueChamou(req))) return Response.json({ erro: 'sem permissão' }, { status: 401 });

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
});
