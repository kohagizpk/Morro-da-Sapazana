# 1.2.2 · Conferir Meus servidores no desktop

Use depois de o Claude entregar a 1.2.2. Depois do login, o aplicativo abre **Meus servidores**: à esquerda, a faixa com os ícones das comunidades e o botão **+**; ao lado, a coluna de canais de texto e voz com **Minha conta** no rodapé; à direita, o servidor escolhido. O primeiro servidor abre automaticamente. As seções de canais ficam vazias até a integração. Convites ficam para a 1.2.3 e a 1.2.4.

Os testes usam um banco temporário, apagado no fim. O banco pessoal em `apps/server/data` não é aberto.

Abra um terminal na pasta que contém ROADMAP.md. Se usar fish, digite `bash` antes dos blocos abaixo.

## 1. Testes automáticos

```bash
npm ci && npm run typecheck && npm run test:desktop && npm run test:server
```

Espere `ℹ fail 0` nas duas suítes. Os testes novos aparecem como “servidores: ordem, cor e homônimos”, “servidores: nome na tela”, “api: GET e POST /servers”, “gerenciador: lista e criação de servidores” e “servidores: desktop com servidor isolado”. Este último abre o servidor de verdade numa porta sorteada (nunca a 3000) com banco temporário.

## 2. Teste no aplicativo, com banco temporário

O aplicativo sempre fala com `127.0.0.1:3000`. Para não usar o banco pessoal, o bloco abaixo sobe a mesma API na porta 3000 com um banco temporário e duas contas fictícias: `ana_teste` (com 17 servidores, incluindo dois chamados “Morro dos Sapos 🐸”) e `bia_teste` (sem servidores). A senha das duas é `Senha ficticia 123`.

Antes, feche o servidor de sempre, se ele estiver aberto (Ctrl+C no terminal dele). Se a porta 3000 estiver ocupada, o bloco avisa e para.

**Terminal 1** — copie o bloco inteiro, inclusive a última linha `NODE`:

```bash
node --conditions=sapazana-fonte --input-type=module <<'NODE'
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { construirApp } from "./apps/server/src/app.ts";
const pasta = mkdtempSync(join(tmpdir(), "sapazana-1-2-2-"));
const app = await construirApp({ caminhoBanco: join(pasta, "teste.sqlite") });
const SENHA = "Senha ficticia 123";
const pedir = async (method, url, token, payload) =>
  (await app.inject({ method, url, headers: token ? { authorization: "Bearer " + token } : {}, payload })).json();
for (const username of ["ana_teste", "bia_teste"]) await pedir("POST", "/auth/register", null, { username, password: SENHA });
const { accessToken } = await pedir("POST", "/auth/login", null, { username: "ana_teste", password: SENHA });
for (const name of ["Morro dos Sapos 🐸", "Jogatina", "Morro dos Sapos 🐸"]) await pedir("POST", "/servers", accessToken, { name });
for (let i = 1; i <= 14; i++) await pedir("POST", "/servers", accessToken, { name: "Comunidade " + i });
const fechar = async () => { await app.close(); rmSync(pasta, { recursive: true, force: true }); console.log("Banco de teste apagado."); process.exit(0); };
process.on("SIGINT", fechar);
process.on("SIGTERM", fechar);
console.log("Pasta temporária desta execução:", pasta);
try { await app.listen({ host: "127.0.0.1", port: 3000 }); } catch { console.log("A porta 3000 está ocupada. Feche o outro servidor e tente de novo."); await fechar(); }
console.log("API de teste pronta. Deixe este terminal aberto e use Ctrl+C para apagar o banco no fim.");
NODE
```

**Terminal 2:**

```bash
npm run dev:desktop
```

Na janela do Morro da Sapazana:

1. Entre como `ana_teste`. A faixa mostra 17 bolinhas. Passe o mouse nas duas de “Morro dos Sapos 🐸” e confira “1 de 2” e “2 de 2”. Role a faixa até o fim.
2. Clique em outra bolinha. Confira o marcador roxo, o nome do servidor no topo da coluna de canais e as seções de texto e voz. A visão geral mostra o nome, a data e “Você é o dono”.
3. Clique no **+**. Digite 65 letras e aperte Enter: aparece “O nome deve ter de 1 a 64 caracteres.” e nada é enviado. Aperte Escape: o formulário fecha, a seleção anterior volta e o foco fica no **+**.
4. Clique no **+**, digite um nome com emoji e aperte Enter (ou dê clique duplo em **Criar**). Só **um** servidor novo aparece, já selecionado.
5. Clique no seu nome de exibição (botão **Minha conta** no rodapé da coluna): o perfil aparece, com **Editar perfil** e **Sair da conta**. Troque entre **Escuro** e **Claro** no topo.
6. Estreite a janela: os canais passam para a visão geral, e a faixa passa a mostrar **Minha conta** (letra A) e **Sair**.
7. Use Tab para percorrer a faixa e Enter para escolher um servidor; o item focado ganha um contorno roxo.
8. Saia pelo ícone de saída no pé da faixa e entre como `bia_teste`: aparece “Você ainda não participa de nenhum servidor” e o botão **Criar servidor**. Nada da Ana aparece.

No fim, feche a janela, aperte Ctrl+C no terminal 2 e depois no terminal 1. A última linha do terminal 1 deve ser “Banco de teste apagado.”.

Se o terminal fechar sem confirmar a limpeza, confira a pasta temporária indicada no início do teste. Só remova a pasta desta execução depois de confirmar que o servidor foi encerrado.

### Rede interrompida (opcional)

Com a Ana logada, aperte Ctrl+C no terminal 1, clique no **+** e tente criar. Aparece “Não foi possível confirmar se o servidor foi criado. Atualize a lista antes de tentar de novo.”, o botão **Criar** dá lugar a **Atualizar lista** e nada é reenviado sozinho. Clique em **Atualizar lista**: sem o servidor, aparece “Não foi possível atualizar a lista. Confira a conexão e tente de novo.” e o botão **Criar** continua bloqueado. Minha conta e Sair continuam disponíveis. Para encerrar, feche a janela e aperte Ctrl+C no terminal 2.

## Resultado da revisão

- **Testes automáticos:** desktop com 292 testes (20 novos), servidor com 252, typecheck (TypeScript e Rust), `npm run build` e `git diff --check` sem erros.
- **Falha intermitente no servidor:** numa das execuções, a suíte do servidor teve 1 falha. Em oito execuções seguintes, todas passaram. A 1.2.2 não altera arquivos do servidor. Não consegui identificar o teste; vale observar nas próximas execuções.
- **Chromium (navegador embutido, Vite + API temporária em 1024 × 720):** lista, homônimos, rolagem, seleção, criação com 64 caracteres, recusa de 65, Escape com retorno do foco, clique duplo criando um só servidor, foco no título após criar, Minha conta, temas claro e escuro, janela de 600 px, Tab e Enter, saída e lista vazia da segunda conta. Com a API desligada no meio da sessão, a criação ficou incerta, nada foi reenviado e **Criar** continuou bloqueado após a atualização falhar. O bloco da seção 2 foi executado exatamente como está escrito. Capturas com dados fictícios em [teste-1-2-2](teste-1-2-2/).
- **Coberto só por testes automáticos:** resposta antiga da lista que não apaga a criação, 401 encerrando a sessão, sessão vencida e saída durante um envio.
- **Tauri Linux e Windows:** não testados nesta revisão. Repetir a seção 2 no Tauri do Linux (WebKitGTK) e no Windows (WebView2).
- **Fora desta etapa:** convites, canais, mensagens, membros, presença e exclusão de servidores.

### Revisão da Chefe

- Após as correções, 293 testes do desktop e 252 do servidor passaram. A suíte do desktop encerrou sozinha. A limpeza dos gerenciadores já existia.
- Chromium com respostas simuladas na compilação local, sem acesso à API pessoal. Botão + desativado antes da confirmação, nome de exibição no rodapé, 64 caracteres com espaços externos aceitos pelo contador e 65 recusados com ícone de erro.
- Após perder a resposta de criação, entre em Minha conta, volte ao +, escolha outro servidor e abra o + novamente. Repita após Cancelar. O aviso deve reaparecer em todos os casos. Falha ao atualizar mantém o bloqueio. A atualização bem-sucedida remove o aviso e libera o campo. A automação confirmou apenas um POST durante todo o cenário.
- As capturas 1 a 7 são históricas. As capturas [lateral de canais](teste-1-2-2/8-canais.png) e [janela estreita](teste-1-2-2/9-canais-estreita.png) mostram a revisão no Chromium com dados fictícios. Repetir a validação no Tauri Linux e Windows.

### Aprovação visual da criadora

A criadora aprovou a faixa de bolinhas e a coluna reservada aos canais de texto e voz. A aprovação se refere ao layout. O roteiro completo nas duas plataformas continua pendente.
