# O que pode ser publicado

Hoje o GitHub Pages publica a branch `main` inteira, a partir da raiz (há um `.nojekyll` e nenhum
workflow). Por isso, se `piloto/` entrar na `main`, o simulador e os dados fictícios ficam abertos
no endereço do app. **Isso é um bloqueio antes da integração do PR 90.**

`node publicacao/montar.mjs <pasta>` separa só o app e para com erro se sobrar algo do teste ou se
faltar algum arquivo que as telas pedem. `node publicacao/montar.mjs --conferir-teste <pasta>`
confere o contrário: que o piloto não leva credencial, cliente do banco nem service worker.

## Antes de integrar, escolha um caminho

**A. Tirar o piloto da branch (recomendado, não muda nenhuma configuração).** O último commit antes do merge:

    git rm -r piloto publicacao
    git commit -m "Tira o simulador antes de integrar"

O simulador continua no histórico: `git checkout <commit anterior> -- piloto publicacao` traz de volta.

**B. Publicar só a pasta separada.** Depende de uma configuração externa, que só o proprietário muda:

1. No GitHub, abra o repositório e toque em **Settings**, depois em **Pages**.
2. Em **Build and deployment**, no campo **Source**, troque **Deploy from a branch** por **GitHub Actions**.
3. No PR, copie `publicacao/pages.yml.modelo` para `.github/workflows/pages.yml`.
4. Só então integre. Para voltar atrás, escolha de novo **Deploy from a branch**, `main`, `/ (root)`.

Se o passo 2 não for feito, o caminho B não protege nada: o Pages continua publicando a `main` inteira.
