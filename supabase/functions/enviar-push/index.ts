// =====================================================================
// Lite Caronas: função "enviar-push" (Edge Function do Supabase)
// Manda a notificação para o celular quando o banco cria um aviso.
//
// Copie TODO este arquivo para o editor de Edge Functions do Supabase,
// com o nome enviar-push (passo a passo no README).
// Não precisa colar chave nenhuma: a função usa as chaves que o próprio
// Supabase já entrega para ela, e cria sozinha as chaves de envio.
//
// Ela aceita dois pedidos:
//   { "acao": "chave" }  -> devolve a chave pública de envio (o app usa ao ligar os avisos)
//   { "aviso": 123 }     -> manda o aviso 123 para os aparelhos da pessoa (o banco usa)
// Mesmo que alguém de fora chame a função, ela só manda avisos que existem,
// são recentes e ainda não foram enviados: não dá para inventar notificação.
// Desde o arquivo 29-segredo-push.sql, o pedido de envio também precisa
// trazer a senha que o banco guarda (cabeçalho x-lite-segredo).
// =====================================================================

import * as webpush from 'jsr:@negrel/webpush@0.5.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

// Endereço do app (aparece para o serviço de notificação do Google como contato)
const ENDERECO_DO_APP = 'https://faiskamassacre.github.io/Caronas./';
const TITULO = 'Lite Caronas';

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

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function resposta(dados: unknown, status = 200): Response {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

// ---------- Chaves de envio (VAPID) ----------
let servidor: webpush.ApplicationServer | null = null;
let chavePublica = '';

async function prepararChaves() {
  if (servidor) return;
  let { data, error } = await banco.from('push_chave').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  if (!data) {
    // Primeira vez: cria e guarda as chaves
    const novas = await webpush.generateVapidKeys({ extractable: true });
    const exportadas = await webpush.exportVapidKeys(novas);
    const publica = await webpush.exportApplicationServerKey(novas);
    const r = await banco.from('push_chave').upsert(
      { id: 1, publica, privada: exportadas.privateKey, publica_jwk: exportadas.publicKey },
      { onConflict: 'id', ignoreDuplicates: true },
    );
    if (r.error) throw r.error;
    // Lê de novo (se duas chamadas criaram ao mesmo tempo, vale a que ficou)
    const lido = await banco.from('push_chave').select('*').eq('id', 1).single();
    if (lido.error) throw lido.error;
    data = lido.data;
  }
  const vapidKeys = await webpush.importVapidKeys({ publicKey: data.publica_jwk, privateKey: data.privada });
  servidor = await webpush.ApplicationServer.new({ contactInformation: ENDERECO_DO_APP, vapidKeys });
  chavePublica = data.publica;
}

// ---------- Senha do banco (só o banco sabe) ----------
function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

async function pedidoDoBanco(req: Request): Promise<boolean> {
  const { data, error } = await banco.from('push_chave').select('segredo_banco').eq('id', 1).maybeSingle();
  if (error) throw error;
  const senha = data?.segredo_banco;
  // Antes de rodar o arquivo 29 não existe senha: continua aceitando
  if (!senha) return true;
  return iguais(req.headers.get('x-lite-segredo') || '', senha);
}

// ---------- Enviar um aviso ----------
async function enviarAviso(id: number) {
  // "Pega" o aviso uma vez só: marca como enviado e já recebe os dados dele
  const dezMinutosAtras = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: avisos, error } = await banco.from('aviso')
    .update({ push_enviado: true })
    .eq('id', id).eq('push_enviado', false).gte('criado_em', dezMinutosAtras)
    .select('id, para_quem, tipo, texto, link');
  if (error) throw error;
  if (!avisos || avisos.length === 0) return { enviados: 0 };
  const aviso = avisos[0];

  const { data: aparelhos, error: erro2 } = await banco.from('push_inscricao')
    .select('id, endpoint, p256dh, auth').eq('pessoa', aviso.para_quem);
  if (erro2) throw erro2;
  if (!aparelhos || aparelhos.length === 0) return { enviados: 0 };

  await prepararChaves();
  const mensagem = JSON.stringify({
    id: aviso.id,
    titulo: TITULO,
    texto: aviso.texto,
    link: aviso.link || 'avisos.html',
    para: aviso.para_quem,  // o celular só mostra o aviso inteiro para esta conta
  });

  let enviados = 0;
  for (const a of aparelhos) {
    try {
      const inscrito = servidor!.subscribe({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } });
      await inscrito.pushTextMessage(mensagem, { urgency: webpush.Urgency.High, ttl: 24 * 60 * 60 });
      enviados++;
    } catch (e) {
      const status = e instanceof webpush.PushMessageError ? e.response.status : 0;
      // Aparelho que desligou os avisos ou desinstalou: apaga
      if (status === 404 || status === 410) {
        await banco.from('push_inscricao').delete().eq('id', a.id);
      } else {
        console.error('falha ao enviar', status, String(e));
      }
    }
  }
  return { enviados };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const corpo = await req.json().catch(() => ({}));
    if (corpo.acao === 'chave') {
      await prepararChaves();
      return resposta({ chave: chavePublica });
    }
    // Aceita { aviso: id } (do banco) e também o formato dos "Database Webhooks"
    const id = Number(corpo.aviso ?? corpo.record?.id);
    if (Number.isInteger(id) && id > 0) {
      if (!(await pedidoDoBanco(req))) return resposta({ erro: 'sem permissão' }, 401);
      return resposta(await enviarAviso(id));
    }
    return resposta({ erro: 'pedido desconhecido' }, 400);
  } catch (e) {
    console.error(e);
    return resposta({ erro: 'falhou' }, 500);
  }
});
