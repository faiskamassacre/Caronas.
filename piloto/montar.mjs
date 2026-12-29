// Monta o Lite Teste: copia as telas do app e troca só a ligação com o banco pelo simulador.
// Uso: node piloto/montar.mjs <pasta-de-saida>
// Nada desta pasta "piloto" é usado pelo app publicado.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const saida = path.resolve(process.argv[2] || '');
if (!process.argv[2] || saida === app || app.startsWith(saida + path.sep)) throw new Error('Diga uma pasta de saída fora do app.');
fs.rmSync(saida, { recursive: true, force: true });
fs.mkdirSync(saida, { recursive: true });

const FORA = ['config.js', 'sw.js', 'teste-banco.html', 'manifest.webmanifest'];
for (const nome of fs.readdirSync(app)) {
  if (/\.(html|js|css)$/.test(nome) && !FORA.includes(nome)) fs.copyFileSync(path.join(app, nome), path.join(saida, nome));
}
for (const pasta of ['fontes', 'icons', 'imagens']) fs.cpSync(path.join(app, pasta), path.join(saida, pasta), { recursive: true });
fs.cpSync(path.join(app, 'piloto', 'fotos'), path.join(saida, 'piloto', 'fotos'), { recursive: true });
for (const nome of ['guarda.js', 'dados.js', 'simulador.js', 'teste.css']) fs.copyFileSync(path.join(app, 'piloto', nome), path.join(saida, 'piloto', nome));
fs.copyFileSync(path.join(app, 'piloto', 'config.js'), path.join(saida, 'config.js'));
fs.copyFileSync(path.join(app, 'piloto', 'teste.html'), path.join(saida, 'teste.html'));
fs.writeFileSync(path.join(saida, 'manifest.webmanifest'), JSON.stringify({
  id: './lite-teste', name: 'Lite Teste', short_name: 'Lite Teste', description: 'Versão de teste, com dados fictícios.', lang: 'pt-BR',
  start_url: './index.html', scope: './', display: 'standalone', background_color: '#101113', theme_color: '#101113',
  icons: [{ src: 'icons/icone-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icons/icone-512.png', sizes: '512x512', type: 'image/png' }]
}, null, 2));

// A revisão aparece em "Opções do teste" e em revisao.txt, para ninguém confundir um piloto com outro
let revisao = 'sem git';
try {
  const git = (...a) => execFileSync('git', ['-C', app, ...a], { encoding: 'utf8' }).trim();
  revisao = git('rev-parse', '--short=7', 'HEAD') + (git('status', '--porcelain') ? ' com mudanças' : '');
} catch (erro) { console.log('Sem a revisão do git:', erro.message); }
fs.writeFileSync(path.join(saida, 'revisao.txt'), 'LC-09.3 · ' + revisao + '\n');

function trocar(texto, de, para, onde) {
  if (!texto.includes(de)) throw new Error('Não achei "' + de + '" em ' + onde);
  return texto.split(de).join(para);
}
// connect-src: mesmo que tudo o mais falhe, o navegador só deixa falar com este próprio endereço
const TRANCA = '<meta http-equiv="Content-Security-Policy" content="connect-src \'self\' data: blob:; img-src \'self\' data: blob:; form-action \'self\'">\n' +
  '  <meta name="robots" content="noindex">\n  <script src="piloto/guarda.js"></script>\n  <link rel="stylesheet" href="piloto/teste.css">';
for (const nome of fs.readdirSync(saida).filter((n) => n.endsWith('.html'))) {
  const arquivo = path.join(saida, nome);
  let t = fs.readFileSync(arquivo, 'utf8');
  if (!/<meta charset="?utf-8"?>/i.test(t)) throw new Error('Sem charset em ' + nome);
  t = t.replace(/(<meta charset="?utf-8"?>)/i, (m) => m + '\n  ' + TRANCA);
  t = t.replaceAll('<script src="lib/supabase.js"></script>', '<script src="piloto/dados.js"></script>\n  <script src="piloto/simulador.js"></script>');
  // Os mapas da internet não carregam aqui: fica o desenho que já vem com o app
  t = t.replace(/\s*<script src="lib\/leaflet\/leaflet\.js"><\/script>/, '').replace(/\s*<link rel="stylesheet" href="lib\/leaflet\/leaflet\.css">/, '');
  if (nome === 'teste.html') t = trocar(t, '%REVISAO%', revisao, nome);
  if (nome === 'index.html') t = t.replace(/<\/title>/, '</title>\n  <meta name="claude:search" content="Versão de teste do Lite Caronas com as 13 telas novas: Início, Mural, detalhes da viagem, Viagens, Mensagens, Perfil, Histórico e Notificações. Os dados são fictícios e ficam só no navegador. Nada aqui se liga ao aplicativo publicado.">');
  fs.writeFileSync(arquivo, t);
}
// A ligação de emergência passa pelo guarda, que só mostra um recado
const mv = path.join(saida, 'minhas-viagens.js');
fs.writeFileSync(mv, trocar(fs.readFileSync(mv, 'utf8'), "location.href = 'tel:' + escolha", "LiteTeste.externo('tel:' + escolha)", 'minhas-viagens.js'));

// Conferência: nada do projeto de verdade pode ter vindo junto
const PROIBIDO = /supabase\.co|eqdmpj|sb_publishable|99906|location\.href = ['"]tel:/;
const arquivos = fs.readdirSync(saida, { recursive: true }).filter((n) => fs.statSync(path.join(saida, n)).isFile());
for (const n of arquivos.filter((n) => /\.(html|js|css|json|webmanifest)$/.test(n))) {
  const achou = PROIBIDO.exec(fs.readFileSync(path.join(saida, n), 'utf8'));
  if (achou) throw new Error('Não pode ir no teste: "' + achou[0] + '" em ' + n);
}
console.log(arquivos.length + ' arquivos em ' + saida);
