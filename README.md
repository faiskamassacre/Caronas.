# Caronas Itamaraty

App comunitário de caronas para Itamaraty, Ibirapitanga e região (Bahia).
Feito como PWA: HTML, CSS e JavaScript simples, sem framework e sem compilação.

## Arquivos

| Arquivo | Para que serve |
| --- | --- |
| `index.html` | A tela inicial |
| `estilo.css` | Cores, tamanhos e letras |
| `app.js` | O que acontece quando toca nos botões, e a faixa "Sem internet" |
| `manifest.webmanifest` | Nome, ícone e cores do app quando instalado |
| `sw.js` | Guarda o app no aparelho para abrir sem internet |
| `icons/` | Ícones do app |

Quando mudar algum arquivo, aumente a versão em `sw.js` (por exemplo, de `caronas-v1` para `caronas-v2`) para o celular pegar a versão nova.

## Publicar no GitHub Pages

1. No GitHub, abra o repositório e toque em **Settings**.
2. No menu, toque em **Pages**.
3. Em **Branch**, escolha `main` e a pasta `/ (root)`, e toque em **Save**.
4. Espere uns 2 minutos. O endereço do app aparece no topo dessa mesma página.

## Instalar no celular ou tablet

1. Abra o endereço do app no **Chrome**.
2. Toque nos três pontinhos e em **Adicionar à tela inicial** (ou **Instalar app**).

## Progresso

- [x] Etapa 1: tela inicial publicada e instalável
