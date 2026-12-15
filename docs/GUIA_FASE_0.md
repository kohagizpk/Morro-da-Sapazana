# Morro da Sapazana · Roteiro da Fase 0

Use este guia no Artix Linux. Abra a pasta que contém os três documentos-mestre no gerenciador de arquivos, clique com o botão direito em um espaço vazio e escolha **Abrir terminal aqui**. Essa pasta é a **raiz**. Repita em cada novo terminal Linux. Rode os blocos um por vez. Se um comando falhar, pare e guarde o resultado.

## Preparação

```bash
ls ARCHITECTURE.md ROADMAP.md RULES.md
git --version
node -p "process.version + ' ' + process.release.lts"
npm --version
curl --version | head -n 1
gh --version | head -n 1
claude --version
echo "$XDG_SESSION_TYPE"
gh auth status
```

Espere os três arquivos, as versões das ferramentas, a sessão gráfica e a confirmação de login. Se o login estiver válido, pule a autenticação do passo 1 da 0.1. Não compartilhe a saída de autenticação. O Git guarda o histórico, Node e npm rodam o projeto e curl testa o servidor. Nunca execute npm, Cargo ou Claude com sudo.

### Antes da 0.3 · Preparar o Tauri 2 no Artix

O Tauri usa Rust para a janela nativa e WebKitGTK para exibir a interface. Os comandos abaixo podem ser executados na raiz do projeto.

```bash
rustc -V
cargo -V
pkg-config --modversion webkit2gtk-4.1
pacman -T base-devel curl wget file openssl gtk3 webkit2gtk-4.1 appmenu-gtk-module libappindicator-gtk3 librsvg xdotool
```

Os três primeiros comandos mostram versões. O último lista apenas os pacotes ausentes. Na verificação inicial faltavam dois itens da [lista do Tauri para distribuições com pacman](https://v2.tauri.app/start/prerequisites/). Se aparecerem apenas esses dois ou um deles, use o bloco abaixo. O comando também atualiza o sistema inteiro. Confira a lista antes de confirmar. A senha fica invisível ao digitar.

```bash
sudo pacman -Syu --needed appmenu-gtk-module xdotool
```

Repita o bloco de verificação. Espere que pacman -T não imprima nada. Se faltar outro pacote, traga a saída para revisão. O Rust do Artix já inclui Cargo. Não é preciso instalar rustup por cima. A primeira compilação baixa bibliotecas e pode demorar vários minutos. Mantenha a internet conectada.

## 0.1 · Conectar a pasta ao GitHub

Se a pasta já está ligada ao GitHub, confira com `git status -sb` e `git remote -v` e pule a criação. Se aparecer “not a git repository”, isso significa que a pasta ainda está sem histórico Git.

1. [Entre no GitHub pelo terminal](https://cli.github.com/manual/gh_auth_login). Escolha o login pelo navegador e a conta que vai ser dona do projeto. Use o código somente no site do GitHub. Se aparecer uma pergunta sobre autenticar o Git, confirme.

```bash
gh auth login --hostname github.com --git-protocol https --web
```

2. Configure o [acesso do Git](https://cli.github.com/manual/gh_auth_setup-git) e verifique a conta.

```bash
gh auth setup-git --hostname github.com
gh api user --jq .login
git config user.name
git config user.email
```

Confira o usuário, o nome e o e-mail. O nome e o e-mail dos commits podem ficar públicos. Se quiser ocultar o e-mail, copie o endereço noreply em [GitHub → Emails](https://github.com/settings/emails) e configure-o antes do primeiro commit.

3. Para um projeto novo, abra [Criar repositório](https://github.com/new) na mesma conta pessoal. Use o nome **morro-da-sapazana**, escolha a visibilidade e a licença que deseja para o projeto. O roadmap sugere MIT ou GPLv3. Deixe README e .gitignore desmarcados. Crie o repositório. Confira se a página mostra apenas LICENSE e se o ramo se chama main. Se já houver código no GitHub, a conta for uma organização ou o ramo tiver outro nome, não execute o bloco de criação abaixo. Traga o estado encontrado para ajustar a conexão sem sobrescrever arquivos.

4. Com o repositório novo contendo apenas a licença, rode na raiz local uma única vez.

```bash
conta=$(gh api user --jq .login) &&
git init -b main &&
git remote add origin "https://github.com/$conta/morro-da-sapazana.git" &&
git pull --ff-only origin main &&
git remote -v
```

Confira se o endereço aponta para o seu projeto. Se decidiu trocar o e-mail, execute agora o comando abaixo e cole o endereço noreply quando solicitado. Se já está correto, pule este bloco.

```bash
read -r -p "E-mail noreply do GitHub: " email_git && git config user.email "$email_git"
```

5. Leia os arquivos antes de publicá-los. O bloco abaixo inclui os três documentos e a pasta docs, que contém os prompts. Confira se concorda em compartilhá-los. Para manter os prompts locais, retire `docs/` do primeiro comando. Nesse caso, a linha `?? docs/` poderá aparecer nas verificações.

```bash
git add ARCHITECTURE.md ROADMAP.md RULES.md docs/
git diff --cached --name-only
```

Se a lista está correta, salve uma versão local (commit) e envie ao GitHub (push).

```bash
git commit -m "docs: registrar arquitetura, regras e plano do projeto" &&
git push -u origin main &&
git status -sb
```

Confira no GitHub se os documentos e a licença aparecem. Espere `main...origin/main` sem indicação de atraso ou de commits pendentes. Só agora comece a 0.2.

## Enviar o Prompt #1

Na raiz, abra o Claude Code. Se pedir login, use a conta da sua assinatura Claude Pro.

```bash
claude
```

Cole esta mensagem no Claude Code.

> Leia integralmente docs/PROMPT_CLAUDE_01.md e siga suas instruções. Comece pela 0.2 e pare para meu teste.

Se preferir o chat do Claude Pro, anexe os três documentos-mestre, cole todo o conteúdo de [PROMPT_CLAUDE_01.md](PROMPT_CLAUDE_01.md) e avise que está no chat. Para copiar o texto no Wayland, use este comando em outro terminal na raiz e cole com Ctrl+V no navegador.

```bash
wl-copy < docs/PROMPT_CLAUDE_01.md
```

O chat só vê os arquivos enviados. Se ele entregar comandos, execute-os na raiz antes de testar. No Claude Code, abra um segundo terminal na raiz para os testes abaixo.

## 0.2 · Conferir a estrutura

```bash
npm ci &&
npm pkg get name --workspaces &&
git status --short
```

O [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/) reinstala as dependências usando o package-lock.json da raiz. Procure os três nomes **@sapazana/desktop**, **@sapazana/server** e **@sapazana/shared**. Nenhuma janela deve abrir nesta etapa. Confira o que será salvo.

```bash
git add .gitignore package.json package-lock.json apps/desktop apps/server packages/shared
git diff --cached --name-only
```

Espere .gitignore, package.json, package-lock.json e um package.json por pacote. Se aparecerem node_modules, dist, arquivos .env ou arquivos pessoais, pare antes do commit. Se estiver certo, rode o bloco.

```bash
git commit -m "chore: criar monorepo com tres pacotes (0.2)" &&
git push &&
git status -sb
```

Após o envio, diga ao Claude **“Testei a 0.2, fiz commit e enviei ao GitHub. Faça somente a 0.3 e pare.”**

## 0.3 · Testar a janela no Linux

```bash
echo "$XDG_SESSION_TYPE"
npm ci &&
npm run typecheck &&
npm run build &&
npm run dev:desktop
```

Espere uma única janela vazia com o título final **Morro da Sapazana**. Se o sistema ocultar a barra de título, confira em Alt+Tab. Uma janela presa em “Carregando…” falhou. Feche pelo X ou Alt+F4. O terminal deve voltar a aceitar comandos. Verifique o resultado imediatamente no mesmo terminal.

```bash
echo $?
```

Espere **0**. Abra outra vez com `npm run dev:desktop` e feche. Anote a sessão testada. Se a tela de login oferecer X11 e Wayland, salve seu trabalho, encerre a sessão, selecione a outra e repita o teste. Se só houver uma opção, registre a outra como pendente. Não é necessário instalar outro ambiente gráfico para conferir a sessão atual.

### Levar a mesma versão ao Windows antes do commit

Na raiz do Linux, separe os arquivos e confira a lista. Este passo ainda não faz commit.

```bash
git add package.json package-lock.json apps/desktop .gitignore
git diff --cached --name-only
git status --short
```

Confira se todos os fontes e configurações da etapa estão na lista, incluindo apps/desktop/src-tauri/Cargo.lock, sem node_modules, target, dist, out, .env ou arquivos pessoais. O ZIP conterá o que o Git já acompanha e o que acabou de ser separado. Gere uma cópia nova e copie-a para um pendrive ou partição acessível pelo Windows.

```bash
git archive --format=zip --output="$HOME/sapazana-03.zip" "$(git write-tree)" &&
ls -lh "$HOME/sapazana-03.zip"
```

Se o Claude corrigir algum arquivo, repita o teste e recrie o ZIP. O arquivo anterior com esse nome será substituído. Antes de reiniciar, salve o trabalho e saia do Claude Code com `/exit`.

### Testar no Windows 10 ou 11

1. Reinicie no Windows. Instale o [Node.js 26 LTS para Windows](https://nodejs.org/en/download) pelo instalador .msi se ainda não estiver instalado. Mantenha o npm selecionado.
2. Siga os [pré-requisitos do Tauri para Windows](https://v2.tauri.app/start/prerequisites/). Instale o [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/), selecione **Desenvolvimento para desktop com C++** e mantenha o MSVC e o Windows SDK selecionados. Instale o [WebView2 Runtime Evergreen](https://developer.microsoft.com/microsoft-edge/webview2/) se estiver ausente. Execute o [rustup-init.exe](https://rustup.rs/) com as opções padrão para Rust estável MSVC. Reinicie se solicitado.
3. Clique com o botão direito no ZIP e escolha **Extrair tudo** para uma pasta nova. Abra a pasta que contém package.json, digite **cmd** na barra de endereço do Explorador e pressione Enter. Isso abre o Prompt de Comando na pasta certa.
4. Execute os comandos abaixo no **cmd**. Não copie node_modules ou target do Linux. Confira se rustc mostra um host terminado em windows-msvc.

```bat
node -v
npm -v
rustc -vV
cargo -V
npm ci && npm run typecheck && npm run build && npm run dev:desktop
```

Espere Node v26, a versão do npm e a mesma janela vazia com o título final **Morro da Sapazana**. Feche pelo X. Imediatamente depois, rode no mesmo cmd.

```bat
echo %ERRORLEVEL%
```

Espere **0**. Repita `npm run dev:desktop` e feche. Se falhar, guarde a saída e volte ao Linux para corrigir com o Claude. Não aprove a 0.3 só com o resultado do Linux.

### Salvar a 0.3 no Linux

Volte à pasta original no Linux. Se os testes passaram e os arquivos continuam iguais aos testados, execute.

```bash
git diff --cached --name-only
git diff --name-only
```

A primeira lista deve ser a selecionada para o ZIP. A segunda deve estar vazia. Se estiver correto, salve e envie.

```bash
git commit -m "feat: abrir janela Tauri 2 com React no Linux e Windows (0.3)" &&
git push &&
git status -sb
```

Reabra o Claude Code na raiz com `claude --continue`. Se abrir uma conversa nova, mande reler docs/PROMPT_CLAUDE_01.md. Diga **“Testei a 0.3 no Linux e no Windows, fiz commit e enviei ao GitHub. Faça somente a 0.4 e pare.”** Informe também qual sessão Linux você testou.

## 0.4 · Testar o servidor no Linux

No **terminal 1**, na raiz, rode o bloco e deixe o terminal aberto.

```bash
npm ci &&
npm run typecheck &&
npm run build &&
npm run dev:server
```

Espere aparecer o endereço local com a porta 3000. É normal o terminal ficar ocupado. No **terminal 2**, também na raiz, rode o teste.

```bash
curl --max-time 5 -i http://127.0.0.1:3000/health
```

Procure **HTTP/1.1 200 OK**, **content-type: application/json** (pode incluir charset) e o corpo **{"status":"ok"}**. Abra também [a rota local](http://127.0.0.1:3000/health) no navegador. A resposta deve trazer o mesmo valor.

Ainda no terminal 2, rode `npm run dev:desktop`. Confira o título e feche a janela. Repita o curl. Ele deve continuar respondendo. No terminal 1, pressione **Ctrl+C** e espere o terminal voltar. Repita o curl no terminal 2. Agora é esperado que a conexão falhe. Reinicie com `npm run dev:server` no terminal 1, repita o curl no terminal 2 e confira o 200 novamente. Encerre com **Ctrl+C** no terminal 1.

Se passou, confira os arquivos na raiz.

```bash
git add package.json package-lock.json apps/server .gitignore
git diff --cached --name-only
git status --short
```

Se apenas os arquivos esperados foram separados, salve a entrega.

```bash
git commit -m "feat: responder GET /health com Fastify (0.4)" &&
git push &&
git status -sb &&
git log -3 --oneline
```

## O que trazer para a revisão

Envie os três nomes dos pacotes, o resultado do typecheck e do build, os títulos e códigos de saída no Linux e Windows, a sessão Linux usada, a resposta do curl, o resultado do reinício, o resumo do Claude e a saída de git status -sb e git log -3 --oneline. Se algo falhar, basta trazer a etapa, o sistema, o comando e o erro completo. Oculte senhas, códigos de login, chaves e tokens. Não avance para a Fase 1.
