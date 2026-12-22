// =====================================================================
// Lite Caronas: função "limpar-fotos" (Edge Function do Supabase)
// Apaga as fotos que ficaram sem dono depois que uma conta foi excluída.
//
// Copie TODO este arquivo para o editor de Edge Functions do Supabase,
// com o nome limpar-fotos (passo a passo no README).
// Não precisa colar chave nenhuma.
//
// Quem chama é o banco (banco/34-limpeza-de-fotos.sql), com uma senha que
// só ele e esta função leem. Quem chama não escolhe o que apagar: a lista
// vem sempre do banco, e só tem fotos de contas que não existem mais.
// =====================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

// Cada volta apaga até 200 fotos. O que sobrar fica para a próxima chamada.
const MAXIMO_DE_VOLTAS = 10;

function chaveSecreta(): string {
  try {
    const chaves = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    if (chaves.default) return chaves.default;
  } catch (_) { /* usa a antiga abaixo */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

const banco = createClient(Deno.env.get('SUPABASE_URL') || '', chaveSecreta(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

function resposta(dados: unknown, status = 200): Response {
  return new Response(JSON.stringify(dados), { status, headers: { 'Content-Type': 'application/json' } });
}

function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

async function pedidoDoBanco(req: Request): Promise<boolean> {
  const { data, error } = await banco.from('limpeza_chave').select('segredo').eq('id', 1).maybeSingle();
  if (error) throw error;
  return !!data?.segredo && iguais(req.headers.get('x-lite-segredo') || '', data.segredo);
}

async function limpar() {
  let apagadas = 0;
  let falhou = false;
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
        console.error('falha ao limpar', balde, r.error.message);
      } else {
        nestaVolta += r.data.length;
      }
    }
    apagadas += nestaVolta;
    if (!nestaVolta) falhou = true;
  }
  return { apagadas, falhou };
}

Deno.serve(async (req) => {
  try {
    if (!(await pedidoDoBanco(req))) return resposta({ erro: 'sem permissão' }, 401);
    const r = await limpar();
    return resposta(r, r.falhou ? 500 : 200);
  } catch (e) {
    console.error(e);
    return resposta({ erro: 'falhou' }, 500);
  }
});
