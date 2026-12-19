# 1.3.5 · Reconexão e recuperação de mensagens

Mudaram o desktop, os testes, o auxiliar de teste local e este roteiro. O servidor, o banco, o protocolo do `/ws`, o Rust, a CSP, as permissões, as dependências e o lockfile não mudaram.

## O que mudou

- **A conexão em tempo real volta sozinha.** Se a rede cair, se a conexão não responder no prazo (5 s) ou se o servidor fechar com `1001` (saindo) ou `4002` (autenticação demorou), o app tenta de novo depois de **1, 2, 4, 8 e 16 segundos**, com variação de até 10% para várias janelas não voltarem no mesmo instante. Só existe **uma** conexão e **uma** espera agendada por sessão.
- **Depois da 5ª tentativa**, o app para e mostra o botão **Reconectar**, como na 1.3.4b. Cada clique é uma tentativa.
- **Clicar em Reconectar durante a espera** cancela a espera e tenta na hora. Clique duplo não abre duas conexões.
- **O contador só recomeça** quando a conexão fica **30 s** autenticada e com o canal aberto confirmado. Conexão que abre e cai logo não zera nada.
- **Sem tentativa automática** em dado inesperado, erro de protocolo (`1002`, `1003`, `1007`, `1008`, `1009`) e limites (`4008`, `4029`, `4030`). Nesses casos fica só o **Reconectar**.
- **4001 ou 4003** (token recusado, prazo vencido ou conta apagada) levam ao login, como antes. O prazo de 15 minutos nunca é renovado pela reconexão.
- **Ao voltar**, o app inscreve só o canal aberto **agora**. Se a pessoa trocou de canal durante a queda, ele inscreve o novo. Depois do `subscribe.ok`, faz **um GET** da página recente, mesmo sem aviso. As mensagens aparecem uma vez, na ordem do servidor, sem clicar em Atualizar.
- **Durante a queda**, o HTTP continua: abrir canais, Atualizar e Enviar funcionam. Não há leitura periódica e o POST nunca se repete sozinho.
- **Mais de 30 mensagens durante a queda:** o trecho em leitura fica onde está e aparece **Ver mensagens novas**. O botão leva à página mais recente e **Carregar anteriores** recupera o resto, sem buracos nem cópias.
- **Perdeu o acesso durante a queda** (`subscribe.error` ou 404): a conversa é limpa e nada volta.
- **Rascunho, foco, seleção, tema e posição de leitura** não mudam com a queda nem com a volta.
- **Aviso na tela**, acima da conversa:
  - tentando sozinho: *Atualização automática fora do ar. Tentando reconectar sozinho…*, com o ícone girando (parado se o sistema pede menos movimento) e o botão **Reconectar**;
  - depois das tentativas ou num limite: o aviso da 1.3.4b com **Reconectar**.
  - O aviso é anunciado a leitores de tela e quebra linha em janela estreita.

### Arquivos

- [tempoReal.ts](../../apps/desktop/src/tempoReal.ts): reconexão, esperas e estado `reconectando`.
- [sessao.ts](../../apps/desktop/src/sessao.ts): repassa a aleatoriedade (só os testes informam) e mantém o token e o `auth` dentro do gerenciador.
- [conversa.ts](../../apps/desktop/src/conversa.ts): uma recusa repetida do mesmo canal, já sem acesso, não relê a lista de canais outra vez.
- [Conversa.tsx](../../apps/desktop/src/componentes/Conversa.tsx): aviso de reconexão.
- Testes: [tempoReal.test.ts](../../apps/desktop/test/tempoReal.test.ts) e [tempoReal-integracao.test.ts](../../apps/desktop/test/tempoReal-integracao.test.ts).

## 1. Testes simulados

Na pasta raiz do projeto, onde fica `ROADMAP.md`:

```bash
node --conditions=sapazana-fonte --test apps/desktop/test/tempoReal.test.ts
```

Esperado: `tests 27`, `pass 27`, `fail 0`. Não usa rede. O relógio e a aleatoriedade são falsos e controlados pelo teste. Cobrem:

- esperas de 1, 2, 4, 8 e 16 s e variação de no máximo 10%;
- falhas repetidas: cinco tentativas, uma por vez, e depois só o botão;
- reconexão instável: abrir ou autenticar sem confirmar o canal não zera o contador; a espera pela confirmação da troca de canal interrompe a contagem de 30 s de estabilidade;
- clique durante a espera, clique duplo, foco, retomada depois de "dormir" e abrir duas vezes (StrictMode) sem tentativas extras;
- Bia volta e vê uma vez, na ordem, o que Ana mandou durante a queda, com uma leitura só;
- troca de canal durante a queda, inclusive A-B-A: só o último é inscrito e sincronizado;
- lacuna de 75 mensagens: trecho preservado e todas as 85 recuperadas por páginas;
- perda de acesso por `subscribe.error` e por 404 depois de `subscribe.ok`; resposta antiga não restaura nada;
- eventos e fechamento atrasados da conexão antiga ignorados;
- sair, expirar, trocar de conta e 4001 durante a reconexão, sem temporizadores sobrando;
- `1001`, `4002` e rede religam; `4008`, `4029`, `4030`, `1002`, `1003`, `1007`, `1008` e `1009` não.

## 2. Integração com a API real

```bash
node --conditions=sapazana-fonte --test apps/desktop/test/tempoReal-integracao.test.ts
```

Esperado: `tests 3`, `pass 3`, `fail 0`, em cerca de 10 s. O servidor de verdade sobe em `127.0.0.1`, numa porta sorteada (nunca a 3000), com banco numa pasta temporária `sapazana-teste-…` apagada no fim. Nada de rota de teste: o teste fecha a conexão do lado da Bia, como faria uma queda de rede, e mexe só no banco temporário.

- **Queda só da Bia:** Ana envia três mensagens durante a queda. A Bia volta sozinha, com a mesma sessão e o mesmo token, e vê as quatro mensagens uma vez, na ordem. A conexão da Ana não cai. Caio continua sem ver nada.
- **Remoção do vínculo** durante a queda: a reconexão recebe `subscribe.error`, a conversa é limpa e a sessão continua.
- **Conta apagada** durante a queda: a reconexão é recusada e a Bia vai para o login.
- **Reinício com outra chave** (teste separado): o servidor fecha com `1001`, sobe de novo na mesma porta com outra chave, a reconexão é recusada e o login é pedido.

## 3. Tudo de uma vez

```bash
npm run typecheck
```

```bash
npm run test:desktop
```

Esperado: `tests 373`, `pass 373`, `fail 0` (eram 360).

```bash
npm run test:server
```

Esperado: `tests 331`, `pass 331`, `fail 0` (sem mudanças).

```bash
npm run build
```

## 4. Chromium no mesmo PC: app (Ana) e navegador (Bia)

Abra dois terminais na pasta raiz do projeto. Se o servidor habitual estiver ligado, encerre-o com Ctrl+C no terminal dele. Feche o app, se estiver aberto.

**Terminal 1, API de teste** (a mesma da 1.3.3b, com dados fictícios):

```bash
node --conditions=sapazana-fonte docs/testes/servidor-teste-1-3-3b.mjs --quedas
```

Espere **API de teste pronta.** Se aparecer "Porta 3000 ocupada", **pare aqui** e não use uma API que você não sabe qual é.

**Terminal 2, app:**

```bash
npm run dev:desktop
```

Entre como `ana_teste` no app. No Chromium, abra exatamente `http://127.0.0.1:1420` e entre como `bia_teste`. A senha das contas é `Senha ficticia 123`.

### Como derrubar só a conexão da Bia

**Método B · terminal de teste (recomendado)**

Entre primeiro com Ana e aguarde a conversa abrir. Entre depois com Bia. O terminal 1 numera as conexões pela ordem em que chegam. Se ele mostrou “Conexão 2 aberta” ao entrar com Bia, digite no próprio terminal 1 e aperte Enter.

```text
cair 2
```

Use o número mostrado quando a Bia entrou. Cada reconexão recebe um número novo. O comando só fecha aquele WebSocket do teste. A API continua funcionando. A primeira tentativa ocorre em cerca de um segundo. Para enviar durante essa pausa, deixe a mensagem da Ana digitada antes de executar o comando. O teste de integração da seção 2 também verifica esse cenário automaticamente.

**Método A · opcional para uma queda longa no Chromium**

Na aba da Bia, aperte F12, abra Network (Rede) e troque No throttling por Offline. Se o WebSocket não cair, use também o comando do terminal acima. Para voltar, selecione No throttling. A duração das tentativas depende de quanto o navegador demora para recusar cada conexão.

### Roteiro

1. **Volta sem Atualizar:** Ana e Bia abrem **Morro dos Sapos 🐸 → geral**. Bia digita `rascunho da Bia`, sem enviar, e seleciona a palavra `Bia`.
2. Derrube a conexão da Bia. Na aba dela aparece *Atualização automática fora do ar. Tentando reconectar sozinho…*. Na tela da Ana, nada muda.
3. Ana envia `durante 1` e `durante 2 🐸`.
4. Volte a conexão da Bia (método A: **No throttling**; método B: ela volta sozinha). Na próxima tentativa marcada (em até uns 10 s), o aviso some e as duas mensagens aparecem **uma vez, na ordem**, sem clicar em Atualizar.
5. **Rascunho e foco:** o texto `rascunho da Bia` continua no campo. Na aba **Console** do DevTools da Bia, rode:

   ```js
   [document.activeElement.id, document.activeElement.selectionStart, document.activeElement.selectionEnd]
   ```

   Esperado: `['campo-mensagem', 12, 15]`, ou seja, o foco e a seleção não mudaram.
6. **Posição de leitura:** as duas abrem **historico**. Bia rola um pouco para cima e guarda qual mensagem está no topo. Derrube a conexão da Bia, Ana envia `nova no histórico` e a conexão volta. A mesma mensagem continua no topo da Bia e aparece **Novas mensagens** no pé da lista.
7. **Troca de canal na queda (método A):** com a Bia em **Offline**, ela abre **testes-de-texto**. Como o navegador está sem rede, aparece *Não foi possível carregar as mensagens.* Ana envia ali `canal novo`. Volte para **No throttling** em até 10 s: a conversa de **testes-de-texto** carrega sozinha, com `canal novo`, sem clicar em nada.
8. **Fim das tentativas:** com o método A, deixe a Bia em **Offline** por 40 s. O aviso muda para *Sem conexão para atualizar sozinho. Use Atualizar para ver mensagens novas.* com **Reconectar**. Volte para **No throttling** e clique em **Reconectar**: o aviso some.
9. **Clique durante a espera:** derrube a conexão (método A) e volte logo. Clique em **Reconectar** enquanto o aviso de tentativa aparece: a conexão volta na hora.
10. **Temas e janela estreita:** troque o tema e diminua a janela até 320 px. Repita o passo 2: o aviso quebra linha, continua legível nos dois temas e não cria rolagem lateral.
11. **Sair durante a queda:** derrube a conexão, clique em sair no pé da faixa e espere 30 s. Nada acontece no navegador, que está no login.

Mais de 30 mensagens durante a queda, remoção do vínculo e conta apagada **não entram** no roteiro manual: o servidor limita 30 envios por minuto e não há tela para remover membros. Esses casos estão nos testes simulados e de integração.

### Queda do socket ou reinício do servidor?

| | Queda do socket da Bia | Reinício do servidor |
|---|---|---|
| Quem vê o aviso | Só a Bia | Todo mundo ao mesmo tempo |
| Terminal 1 | Continua em **API de teste pronta.** | Mostra **Banco de teste apagado.** |
| Depois | Bia volta sozinha, na mesma sessão | Todos vão para o login |

Para ver o reinício: no terminal 1, aperte **Ctrl+C** e espere **Banco de teste apagado.** O aviso de tentativa aparece no app e no navegador. Rode o comando do terminal 1 de novo. Na próxima tentativa, os dois vão para o login, porque o servidor novo usa outra chave e outro banco: o token antigo não vale mais. Entre de novo para continuar.

### Encerrar e conferir a limpeza

1. Feche o app; no terminal 2 use Ctrl+C se precisar. Feche a aba da Bia.
2. No terminal 1, use Ctrl+C e espere **Banco de teste apagado.**
3. Confira que as portas ficaram livres (não deve aparecer nada):

```bash
ss -ltn | grep -E ":3000 |:1420 "
```

4. Confira a remoção somente da pasta indicada no terminal 1. Outras pessoas ou outros testes podem ter pastas com nomes parecidos.

## 5. Tauri Linux

Para testar a reconexão do aplicativo, entre primeiro com Ana no navegador e depois com Bia no app. Use o método B com o número da Bia. Confira a recuperação das mensagens e do rascunho. Os passos que exigem o modo Offline são específicos do navegador.

## 6. Windows

Use os mesmos comandos na raiz do projeto com Ana no app e Bia no Edge ou Chrome. Use o método B para uma queda curta ou o método A para uma queda longa. Windows ainda aguarda validação.

## Onde foi verificado

| Onde | Resultado |
|---|---|
| Simulados e integração no Node | 373/373 no desktop e 331/331 no servidor. Typecheck e build sem erros. |
| Chromium | Duas sessões isoladas em rede de teste no Linux. Duas mensagens enviadas durante a queda chegaram uma vez e em ordem. Rascunho, seleção, foco e posição da leitura preservados. Reconexão manual e tema claro em 320 px sem rolagem lateral. |
| Tauri Linux | Aplicativo compilado em tela Wayland virtual com WebKitWebDriver e origem tauri://localhost. Bia no app, Ana pela API local. Reconexão automática e manual, mensagens na ordem, rascunho, seleção e foco confirmados. |
| Teste manual da criadora no Linux | Em 17/12/2026, o aviso de reconexão apareceu apenas na conversa afetada. Após a reconexão, a mensagem chegou. |
| Windows (WebView2) | **Não testado.** |

## Limites

- Depois da 5ª tentativa, só **Reconectar** ou **Atualizar**. Não há nova rodada automática ao voltar a rede ou o foco.
- A reconexão não sabe se a rede voltou: tenta no horário marcado. No Offline do DevTools, as cinco tentativas acabam em cerca de 31 s.
- **Ver mensagens novas** troca o trecho em leitura pela página mais recente; o resto vem por **Carregar anteriores**. Não há leitura para frente a partir do trecho antigo, porque a API só pagina para trás.
- O aviso não mostra contagem regressiva nem o número da tentativa.
- Reinício do servidor de teste sempre pede login de novo, porque a chave e o banco mudam.
- Uma inscrição por conexão: só o canal aberto recebe avisos.
