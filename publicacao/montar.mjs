// Separa o que pode ser publicado do que é só de trabalho e de teste, e confere os dois conjuntos.
// Uso: node publicacao/montar.mjs <pasta-de-saida>                 monta e confere o app publicável
//      node publicacao/montar.mjs --conferir-teste <pasta>         confere uma pasta feita por piloto/montar.mjs
// Só copia e confere: não publica nada e não muda nenhuma configuração.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const conferirTeste = process.argv[2] === '--conferir-teste';
const pasta = path.resolve(process.argv[conferirTeste ? 3 : 2] || '');
const TEXTO = /\.(html|js|css|json|webmanifest|svg)$/;
const todos = (d) => fs.readdirSync(d, { recursive: true }).filter((n) => fs.statSync(path.join(d, n)).isFile()).map((n) => n.split(path.sep).join('/'));
const erros = [];

if (conferirTeste) conferirOTeste(); else montarOPublicavel();
if (erros.length) { console.error(erros.join('\n')); console.error(erros.length + ' problema(s).'); process.exit(1); }

function montarOPublicavel() {
  if (!process.argv[2] || pasta === app || app.startsWith(pasta + path.sep) || pasta.startsWith(app + path.sep)) throw new Error('Diga uma pasta de saída fora do repositório.');
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });
  // Lista do que entra. O que não está aqui fica de fora: piloto, publicacao, design, banco, supabase e o README
  for (const nome of fs.readdirSync(app)) {
    if (/\.(html|js|css)$/.test(nome) || ['manifest.webmanifest', '.nojekyll'].includes(nome)) fs.copyFileSync(path.join(app, nome), path.join(pasta, nome));
  }
  for (const nome of ['fontes', 'icons', 'imagens', 'lib']) fs.cpSync(path.join(app, nome), path.join(pasta, nome), { recursive: true });

  const arquivos = todos(pasta);
  const tem = new Set(arquivos);
  // 1. Nada do teste veio junto: login simulado, dados fictícios, painel ou caminho para o simulador
  const DO_TESTE = /piloto\/|LiteTeste|lite[_-]teste|Lite Teste|sb-simulador|@teste\.invalid|dados fictícios|00000000-0000-4000-8000-|\bteste\.html/i;
  for (const n of arquivos) {
    if (/^(piloto|publicacao|design|banco|supabase|\.git)/.test(n) || /(^|\/)teste\.(html|css)$/.test(n)) erros.push('Não pode ser publicado: ' + n);
    if (!TEXTO.test(n)) continue;
    const achou = DO_TESTE.exec(fs.readFileSync(path.join(pasta, n), 'utf8'));
    if (achou) erros.push('Sobra do teste em ' + n + ': "' + achou[0] + '"');
  }
  // 2. O app de verdade está inteiro: ligação, service worker e tudo o que as telas pedem
  for (const n of ['index.html', 'config.js', 'lib/supabase.js', 'sw.js', 'comum.js', 'telas-lc09.css', 'manifest.webmanifest', '.nojekyll']) if (!tem.has(n)) erros.push('Falta no app: ' + n);
  if (!/serviceWorker\.register\('\.?\/?sw\.js'/.test(fs.readFileSync(path.join(pasta, 'comum.js'), 'utf8'))) erros.push('O app não registra o sw.js');
  const existe = (deOnde, alvo) => {
    const limpo = alvo.split(/[?#]/)[0];
    if (!limpo || limpo === './' || /^([a-z]+:|\/\/)/i.test(limpo) || /[${}+' ]/.test(limpo)) return;
    const n = path.posix.normalize(path.posix.join(path.posix.dirname(deOnde), limpo));
    if (!tem.has(n) && !tem.has(path.posix.join(n, 'index.html'))) erros.push(deOnde + ' pede ' + alvo + ', que não está no material publicável');
  };
  for (const n of arquivos.filter((x) => x.endsWith('.html'))) {
    const t = fs.readFileSync(path.join(pasta, n), 'utf8').replace(/<script(?![^>]*src=)[\s\S]*?<\/script>/g, '');
    for (const m of t.matchAll(/\s(?:src|href)="([^"]+)"/g)) existe(n, m[1]);
  }
  for (const n of arquivos.filter((x) => x.endsWith('.css') && !x.startsWith('lib/'))) for (const m of fs.readFileSync(path.join(pasta, n), 'utf8').matchAll(/url\(["']?([^"')]+)["']?\)/g)) existe(n, m[1]);
  const lista = /const ARQUIVOS = \[([\s\S]*?)\];/.exec(fs.readFileSync(path.join(pasta, 'sw.js'), 'utf8'));
  for (const m of lista[1].matchAll(/'([^']+)'/g)) existe('sw.js', m[1]);
  if (!erros.length) console.log(arquivos.length + ' arquivos publicáveis em ' + pasta + '. Nenhuma sobra do teste, nenhum arquivo faltando.');
}

function conferirOTeste() {
  const arquivos = todos(pasta);
  for (const n of ['sw.js', 'lib/supabase.js', 'teste-banco.html']) if (arquivos.includes(n)) erros.push('Não pode ir no teste: ' + n);
  // O endereço e a chave de verdade saem do config.js do app: assim a conferência não precisa repeti-los aqui
  const segredos = [...fs.readFileSync(path.join(app, 'config.js'), 'utf8').matchAll(/['"]([^'"\s]{12,})['"]/g)].map((m) => m[1]);
  const NAO = /supabase\.co\b|sb_publishable_|sb_secret_|eyJ[A-Za-z0-9_-]{20,}\.eyJ|client_secret|service_role/;
  for (const n of arquivos.filter((x) => TEXTO.test(x))) {
    const t = fs.readFileSync(path.join(pasta, n), 'utf8');
    const achou = NAO.exec(t);
    if (achou) erros.push('Credencial ou endereço de verdade em ' + n + ': "' + achou[0].slice(0, 16) + '..."');
    if (n !== 'config.js') for (const s of segredos) if (t.includes(s)) erros.push('Valor do config.js de verdade em ' + n);
    if (!n.endsWith('.html')) continue;
    if (!t.includes("connect-src 'self'")) erros.push('Sem a tranca de rede: ' + n);
    if (t.indexOf('piloto/guarda.js') < 0 || t.indexOf('piloto/guarda.js') > (t.search(/<script src="(?!piloto\/guarda)/) + 1 || Infinity)) erros.push('O guarda precisa ser o primeiro arquivo de ' + n);
    for (const m of t.matchAll(/<(?:script|img|iframe)[^>]+src="(https?:[^"]+)"|<link[^>]+href="(https?:[^"]+)"/g)) erros.push('Carrega de fora em ' + n + ': ' + (m[1] || m[2]));
  }
  if (!erros.length) console.log(arquivos.length + ' arquivos de teste em ' + pasta + '. Sem credencial, sem cliente do banco, sem service worker e sem endereço de fora.');
}
