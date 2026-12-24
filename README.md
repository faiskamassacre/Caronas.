# Caronas Itamaraty

App comunitário de caronas para Itamaraty, Ibirapitanga e região (Bahia).
Feito como PWA: HTML, CSS e JavaScript simples, sem framework e sem compilação.

## Arquivos

| Arquivo | Para que serve |
| --- | --- |
| `index.html` | A tela inicial |
| `estilo.css` | Cores, tamanhos e letras |
| `comum.js` | Código usado em todas as telas: banco, login, avisos, faixa "Sem internet", fotos |
| `inicio.js` | Botões da tela inicial |
| `entrar.html` | Botão "Entrar com Google" |
| `cadastro.html` / `cadastro.js` | Nome, foto, telefone e o aviso de 18 anos |
| `perfil.html` / `perfil.js` | Ver e editar perfil, veículo, sair e excluir conta |
| `viagem-nova.html` / `viagem-nova.js` | Publicar viagem em 3 passos: rota, detalhes e resumo |
| `pedido-novo.html` / `pedido-novo.js` | Publicar pedido de carona |
| `mural.html` / `mural.js` | Murais: viagens (`?tipo=viagens`) e pedidos (`?tipo=pedidos`), com filtro |
| `viagem.html` / `viagem.js` | Detalhes de uma viagem e Pedir vaga |
| `oferecer.html` / `oferecer.js` | Motorista oferece vaga num pedido do mural |
| `minhas-viagens.html` / `minhas-viagens.js` | Minhas viagens: reservas, viagens que vou dirigir, pedidos, cancelar, não apareceu, compartilhar |
| `avisos.html` / `avisos.js` | Lista de avisos (reservas e destino em comum) |
| `moderador.html` / `moderador.js` | Painel do moderador: denúncias, contas suspensas, preço por km, lugares e rotas |
| `termos.html` / `privacidade.html` | Termos de uso e política de privacidade |
| `lib/supabase.js` | Biblioteca oficial do Supabase (licença MIT) |
| `manifest.webmanifest` | Nome, ícone e cores do app quando instalado |
| `sw.js` | Guarda o app no aparelho para abrir sem internet |
| `icons/` | Ícones do app |
| `config.js` | Endereço e chave pública do Supabase |
| `banco/01-estrutura.sql` | Tabelas e regras de segurança (RLS) do banco |
| `banco/02-dados-iniciais.sql` | Cidades, distâncias e valor por km |
| `banco/03-permissoes.sql` | Permissões da API (projetos novos do Supabase vêm sem) |
| `banco/04-cadastro.sql` | Fotos, excluir conta e regra dos 18 anos |
| `banco/05-viagem.sql` | Preço sugerido, teto e regras da viagem |
| `banco/06-pedido.sql` | Regras do pedido de carona |
| `banco/07-reservas.sql` | Pedir vaga, oferecer vaga, aceitar, recusar e contraproposta |
| `banco/08-cancelamento.sql` | Cancelar reserva e viagem, não apareceu e nível de cancelamento |
| `banco/09-avaliacao.sql` | Nota média em estrelas de cada pessoa |
| `banco/10-moderacao.sql` | Denunciar, ações do moderador (arquivar, avisar, suspender, reativar) |
| `banco/11-avisos.sql` | Avisos automáticos (reservas e destino em comum) e Realtime |
| `banco/12-ajustes.sql` | Ajustes do teste completo: preço de povoado com rota direta, máximo pelo trecho do passageiro, viagem lotada recusa os pedidos que sobraram |
| `banco/14-cidades-da-regiao.sql` | As 20 cidades da região e a distância de estrada entre todas (190 rotas) |
| `banco/15-lugar-proprio.sql` | "Outro lugar": cada pessoa pode escrever um lugar que não está na lista (zona rural) |
| `banco/16-localizacao.sql` | Posição de cada cidade, para o botão "Usar minha localização" |
| `banco/17-alerta.sql` | Alerta de viagem: "Me avise quando tiver viagem" |
- [x] Conversa dentro do app depois da reserva aceita (rode `banco/18-chat.sql`); tela "💬 Conversas" na tela inicial
| `banco/18-chat.sql` | Conversa dentro do app (chat) depois da reserva aceita, com denúncia de mensagem |
| `banco/13-push.sql` | Avisos com o app fechado: aparelhos inscritos e chamada da função enviar-push |
| `supabase/functions/enviar-push/index.ts` | Função do Supabase que manda a notificação para o celular (grátis) |
| `banco/33-protecao-de-contas.sql` | Exclusão de conta e suspensão. Antes, rode `33-antes-copia.sql`; para desfazer, `33-voltar.sql` |
| `banco/34-limpeza-de-fotos.sql` | Apaga as fotos de contas excluídas (chama a função limpar-fotos). Para conferir, `34-conferir.sql`; para desfazer, `34-voltar.sql` |
| `banco/35-previa.sql` | Mostra o que a limpeza de 12 meses apagaria. Só lê: pode rodar a qualquer hora, mesmo sem instalar nada |
| `banco/35-limpeza-12-meses.sql` | Instala a limpeza de viagens, reservas e pedidos com mais de 12 meses. Fica **desligada**. Para ligar, `35-ligar.sql`; desligar, `35-desligar.sql`; conferir, `35-conferir.sql`; desfazer, `35-voltar.sql` |
| `banco/36-previa.sql` | Conta as fotos por tipo de endereço guardado, sem mostrar nomes nem links. Só lê |
| `banco/36-preparar.sql` | Dados que cada pessoa vê, parte 1: lugares, avaliações e fotos com login. Funciona com a versão antiga e a nova do app. Para desfazer, `36-voltar.sql` |
| `banco/37-campos-do-perfil.sql` | Parte 2: no perfil dos outros, só os campos que a tela mostra. Só depois da v75. Para desfazer, `37-voltar.sql` |
| `banco/38-fotos-privadas.sql` | Fecha os links diretos das fotos de perfil e de encomendas. **Não faz nada até trocar `NAO` por `SIM`** |
| `banco/39-publicar-e-aceitar.sql` | Publicar de novo depois de a internet cair não repete a viagem; aceitar confere o valor que a pessoa viu; avisos com trecho e total. **Antes** da v78, com cópia do banco conferida. Para desfazer, `39-voltar.sql` (os números de envio ficam guardados) |
| `banco/40-aviso-de-recusa.sql` | O aviso de recusa diz quem não aceitou, o trecho e a data, e leva ao pedido. Depois do 39, com cópia do banco conferida; a v78 e a v79 funcionam com e sem ele. Para desfazer, `40-voltar.sql` |
| `banco/41-mensagens-nao-lidas.sql` | Quantas mensagens cada pessoa ainda não leu em cada conversa, contadas pelo banco, e o aviso ao vivo para a lista. Depois do 40 e **antes** da v81, com cópia do banco conferida. Rode primeiro `41-previa.sql`, que só mostra como as conversas atuais vão começar. A v80 funciona com ele; a v81 funciona sem ele, sem os números. Para desfazer, `41-voltar.sql` (as leituras ficam guardadas) |
| `banco/42-limite-de-mensagens.sql` | Até 40 mensagens em 5 minutos por pessoa, somando todas as conversas, e quanto falta quando recusa. Depois do 41 e **antes** da v82, com cópia do banco conferida. Rode primeiro `42-previa.sql` e, no fim, `42-conferir.sql` (os dois só leem). A v81 funciona com ele; a v82 funciona sem ele, com o limite antigo e sem a contagem. Para desfazer, `42-voltar.sql`. Não rode de novo o 18 nem o 24 depois dele: o limite antigo voltaria |
| `supabase/functions/limpar-fotos/index.ts` | Função do Supabase que apaga as fotos que ficaram sem dono |
| `teste-banco.html` | Confere o que um estranho, sem login, consegue ver |

Quando mudar algum arquivo, aumente a versão em `sw.js` (por exemplo, de `caronas-v1` para `caronas-v2`) para o celular pegar a versão nova.

O app abre com os arquivos guardados no aparelho, sem esperar a internet. Quando sai uma versão nova, a primeira tela ainda abre com a antiga enquanto a nova é baixada; a nova vale a partir da tela seguinte. Por isso, **sem aumentar a versão, ninguém recebe a mudança**.

## Publicar no GitHub Pages

1. No GitHub, abra o repositório e toque em **Settings**.
2. No menu, toque em **Pages**.
3. Em **Branch**, escolha `main` e a pasta `/ (root)`, e toque em **Save**.
4. Espere uns 2 minutos. O endereço do app aparece no topo dessa mesma página.

## Instalar no celular ou tablet

1. Abra o endereço do app no **Chrome**.
2. Toque nos três pontinhos e em **Adicionar à tela inicial** (ou **Instalar app**).

## Mudar o visual

Cores, degradês, sombras, fonte, tamanho das letras e cantos ficam no começo do `estilo.css`, dentro de `:root`.
Cada valor tem um comentário dizendo onde aparece. Trocando esses valores, o app inteiro muda junto.

## Ligar os avisos com o app fechado (grátis)

É feito uma vez só, no Supabase:

1. No Supabase, abra o projeto e toque em **Edge Functions** (menu da esquerda).
2. Toque em **Deploy a new function** e depois em **Via Editor**.
3. Apague todo o código de exemplo que aparece no editor.
4. Copie todo o código de `supabase/functions/enviar-push/index.ts` e cole no editor.
5. No campo do nome da função, escreva `enviar-push` (exatamente assim).
6. Toque em **Deploy function** e espere aparecer que deu certo.
7. Abra a função `enviar-push`, vá em **Details** e **desligue** a opção **Verify JWT** (ou "Enforce JWT verification"). Salve.
   (Pode desligar sem medo: a função só manda avisos que o próprio banco criou.)
8. Rode `banco/13-push.sql` no SQL Editor. Deve aparecer "tudo certo".

Depois disso, no app, a pessoa toca em **Ligar avisos no celular** (tela inicial ou Perfil) e aceita.
Não precisa colar nenhuma chave: a função cria as chaves de envio sozinha.

## Ligar a limpeza de fotos de contas excluídas (grátis)

É feito uma vez só, no Supabase, depois do `banco/33-protecao-de-contas.sql`:

1. Em **Edge Functions**, toque em **Deploy a new function** e depois em **Via Editor**.
2. Apague o código de exemplo e cole todo o código de `supabase/functions/limpar-fotos/index.ts`.
3. No campo do nome, escreva `limpar-fotos` (exatamente assim) e toque em **Deploy function**.
4. Abra a função, vá em **Details** e **desligue** a opção **Verify JWT**. Salve.
   (A própria função confere se quem chamou foi o banco.)
5. Rode `banco/34-limpeza-de-fotos.sql` no SQL Editor. Deve aparecer "tudo certo".
6. Rode `banco/34-conferir.sql`, espere 1 minuto e rode de novo. Deve aparecer "a função limpar-fotos está funcionando".

Não precisa criar nem colar nenhuma chave: o banco cria sozinho uma senha que só serve para pedir a limpeza.

## Limpeza de 12 meses (instala desligada)

Viagens, reservas, conversas e pedidos com mais de 12 meses. No SQL Editor, depois do `banco/34-limpeza-de-fotos.sql`:

1. Rode `banco/35-previa.sql`. Ele só mostra contagens e não muda nada.
2. Rode `banco/35-limpeza-12-meses.sql`. Deve aparecer "tudo certo. A limpeza está DESLIGADA".
3. **Ligar é uma decisão separada.** Faça antes uma cópia do banco e das fotos, rode a prévia de novo e leia o começo do `banco/35-ligar.sql`.
   Do jeito que está no repositório, esse arquivo não liga nada: é preciso trocar `NAO` por `SIM`.
4. No mesmo dia em que ligar, atualize o texto "Por quanto tempo" da `privacidade.html`.

`banco/35-desligar.sql` para a limpeza, mas **não traz de volta** o que já foi apagado. Só uma cópia guardada antes traz.

## Dados que cada pessoa vê e fotos com login

São etapas separadas, nesta ordem, no SQL Editor. Cada uma é uma decisão à parte:

1. `banco/36-previa.sql` (só lê) e `banco/36-preparar.sql`. Pode ser antes ou depois do merge da v75.
2. Depois do merge, abra o app em cada aparelho e confira que ele está na v75.
3. `banco/37-campos-do-perfil.sql`. Uma tela da v74 ainda aberta mostra erro até ser recarregada.
4. `banco/38-fotos-privadas.sql`, trocando `NAO` por `SIM`. No mesmo dia, atualize "Fotos de perfil e de encomendas" na `privacidade.html`.

Para voltar o app à v74, rode **antes** o `banco/37-voltar.sql`. Depois do 38, a v74 fica sem fotos: não abra as pastas de novo por causa disso.

**Não rode mais** os scripts 03, 04, 09 e 22 neste banco: eles desfazem partes destes.

## Criar o banco no Supabase (grátis)

1. Entre em supabase.com, toque em **Start your project** e entre com sua conta do GitHub.
2. Toque em **New project**. Nome: `caronas`. Crie uma senha forte para o banco e guarde. Região: **South America (São Paulo)**. Plano: **Free**.
3. Espere o projeto ficar pronto (uns 2 minutos).
4. No menu da esquerda, abra o **SQL Editor**. Cole todo o conteúdo de `banco/01-estrutura.sql` e toque em **Run**. Deve aparecer "Success".
5. Num SQL novo, cole `banco/03-permissoes.sql` e toque em **Run**.
6. Antes do próximo passo, confira as distâncias em `banco/02-dados-iniciais.sql`: são aproximadas. Depois cole o arquivo num SQL novo e toque em **Run**.
7. Toque em **Connect** (no topo) ou vá em **Project Settings > API Keys**. Copie o endereço do projeto (Project URL) e a chave pública (**publishable** ou **anon**). Nunca use a chave **secret** / **service_role**.
8. No GitHub, edite `config.js` e cole os dois valores no lugar de `COLE-AQUI...`.
9. Abra `teste-banco.html` no endereço do app (por exemplo `.../teste-banco.html`) e toque em **Testar agora**. Tudo deve ficar com ✅.

O projeto grátis do Supabase pausa depois de 7 dias sem uso. Se pausar, é só reativar no painel.

## Ligar o login com Google (grátis)

**No Google Cloud** (console.cloud.google.com, entre com sua conta Google):

1. No topo, crie um projeto novo chamado `caronas`.
2. No menu, abra **APIs e serviços > Tela de consentimento OAuth** (ou **Google Auth Platform**) e toque em **Começar**.
   Nome do app: `Caronas Itamaraty`. E-mail de suporte: o seu. Público: **Externo**. Contato: o seu e-mail. Aceite e crie.
3. Em **Clientes**, toque em **Criar cliente**. Tipo: **Aplicativo da Web**.
   - Origens JavaScript autorizadas: `https://faiskamassacre.github.io`
   - URIs de redirecionamento autorizados: `https://eqdmpjuhtmdozqjwnbpq.supabase.co/auth/v1/callback`
4. Toque em **Criar** e copie o **ID do cliente** e a **Chave secreta do cliente**. (A chave secreta vai só no Supabase, nunca no código.)
5. Em **Público**, toque em **Publicar app**, para qualquer pessoa conseguir entrar.

**No Supabase:**

6. **Authentication > Sign In / Providers > Google**: ligue, cole o ID e a chave secreta do cliente e salve.
7. **Authentication > URL Configuration**:
   - Site URL: `https://faiskamassacre.github.io/Caronas./`
   - Redirect URLs: adicione `https://faiskamassacre.github.io/Caronas./**`
8. No **SQL Editor**, rode `banco/04-cadastro.sql`.

**Virar moderador:** entre no app uma vez, faça o cadastro, e depois rode no SQL Editor (trocando o e-mail):

```sql
update public.perfil set eh_moderador = true
where id = (select id from auth.users where email = 'SEU-EMAIL@gmail.com');
```

**Contato na privacidade:** fica em `config.js` (`CONTATO_DO_RESPONSAVEL`).

## Progresso

- [x] Etapa 1: tela inicial publicada e instalável
- [x] Etapa 2: banco, RLS, lugares e rotas
- [x] Etapa 3: cadastro, perfil, termos e excluir conta
- [x] Etapa 4: publicar viagem com preço sugerido
- [x] Etapa 5: publicar pedido de carona
- [x] Etapa 6: murais e busca por paradas
- [x] Etapa 7: reservas, contraproposta e WhatsApp
- [x] Etapa 8: minhas viagens e cancelamento (rode `banco/08-cancelamento.sql`)
- [x] Etapa 9: avaliação com estrelas (rode `banco/09-avaliacao.sql`)
- [x] Etapa 10: denúncia, bloqueio e painel do moderador (rode `banco/10-moderacao.sql`)
- [x] Etapa 11: avisos dentro do app (rode `banco/11-avisos.sql`)
- [x] Etapa 12: modo sem internet mínimo (mostra o último que carregou; nada é enviado sem sinal)
- [x] Avisos com o app fechado (crie a função `enviar-push` e rode `banco/13-push.sql`)
- [x] Visual novo (tudo pelas variáveis do `estilo.css`)
- [x] Outro lugar (zona rural) e valor "a combinar" (rode `banco/15-lugar-proprio.sql`)
- [x] Usar minha localização em "Saindo de" (rode `banco/16-localizacao.sql`)
- [x] Alerta de viagem: "Me avise quando tiver viagem" no mural (rode `banco/17-alerta.sql`)
- [x] Conversa dentro do app depois da reserva aceita (rode `banco/18-chat.sql`); tela "💬 Conversas" na tela inicial
- [x] Paradas na ordem do caminho e um motorista por pedido (rode `banco/31-paradas-e-ofertas.sql`)
- [x] O passageiro diz onde embarca e onde desce (rode `banco/32-trecho-da-reserva.sql` antes do merge)
- [x] Proteção de contas (rode `banco/33-antes-copia.sql` e depois `banco/33-protecao-de-contas.sql`)
- [x] Dados que cada pessoa vê e fotos com login (veja a seção com esse nome)
- [x] Uma publicação por envio, confirmação com o total e avisos completos (rode `banco/39-publicar-e-aceitar.sql` antes do merge)
- [x] Voltar passo a passo, retomar a ação depois de entrar e recusa explicada (rode `banco/40-aviso-de-recusa.sql`; o app funciona antes dele, com o aviso antigo)
- [x] Última mensagem e total de não lidas na hora, na lista e no menu (rode `banco/41-mensagens-nao-lidas.sql` antes do merge)
- [x] Limite de 40 mensagens em 5 minutos com contagem, rascunhos e volta da viagem direto ao ponto da conversa (rode `banco/42-limite-de-mensagens.sql` antes do merge)
- [x] Privacidade revista e limpeza de 12 meses (rode `banco/35-previa.sql` e depois `banco/35-limpeza-12-meses.sql`; fica desligada até você decidir)
