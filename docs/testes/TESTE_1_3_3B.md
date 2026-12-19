# 1.3.3b · Conversa por canal no desktop

Ainda não há entrega em tempo real: a mensagem de outra pessoa aparece quando você clica em **Atualizar**. Também não há WebSocket, mensagens diretas, anexos, edição nem reações.

## O que mudou

- Ao escolher um canal, a área principal mostra a conversa: histórico rolável, caixa de texto fixa embaixo, contador e **Enviar**. No topo continuam a origem do canal, **Atualizar** e **Voltar aos detalhes**.
- Cada mensagem mostra a inicial, o nome de exibição, o @ e a hora. Passe o mouse na hora para ver a data completa (o leitor de tela lê a data completa). As suas mensagens têm fundo roxo claro e a etiqueta **você**, reconhecidas pelo identificador da conta, não pelo @.
- O texto aparece exatamente como foi escrito: quebras de linha, espaços, emojis e até coisas parecidas com HTML (`<b>`) ou Markdown (`**`), sem negrito, links ou imagens. Palavras compridas quebram sem rolagem para o lado.
- **Enter** envia, **Shift+Enter** quebra a linha. Enquanto você compõe um acento ou caractere pelo teclado (IME), o Enter não envia. O contador conta emoji como 1, até 2.000.
- Abrir o canal traz as 30 mensagens mais recentes e começa no fim. **Carregar anteriores** busca as 30 de antes sem mudar o lugar da tela. Sem mais nada antes, aparece "Início do histórico guardado."
- Se a resposta de um envio se perder, a mensagem fica num quadro tracejado com **Tentar novamente** (não cria cópia) e **Descartar**. Nada é reenviado sozinho.
- Muitos envios em pouco tempo (mais de 30 por minuto) bloqueiam o botão com uma contagem regressiva, em qualquer canal da mesma conta.
- Aviso de privacidade embaixo da caixa de envio e na tela **Entrar com convite**: quem participa lê os últimos 30 dias, inclusive quem entrar depois, e quem administra o servidor pode ler as mensagens (sem criptografia de ponta a ponta). Também em **Privacidade**.
- O desktop não grava o histórico em disco. O servidor de teste mantém a conversa no banco temporário até o encerramento. Sair da conta, expirar a sessão ou trocar de conta apaga histórico, rascunho e envios pendentes da memória.

## Testar com três contas no mesmo PC

Abra dois terminais na pasta raiz do projeto, onde fica `ROADMAP.md`. Se o servidor habitual estiver ligado, encerre-o antes com Ctrl+C no terminal dele. Feche também o app, se estiver aberto.

### Terminal 1

```bash
node --conditions=sapazana-fonte docs/testes/servidor-teste-1-3-3b.mjs
```

Espere **API de teste pronta.** Se aparecer "Porta 3000 ocupada", pare aqui: nada foi criado. O script usa um banco temporário com dados fictícios e nunca abre o banco pessoal:

- `ana_teste`: dona de **Morro dos Sapos 🐸** (canais `geral`, `historico` e `testes-de-texto`) e de **Jogatina**;
- `bia_teste`: membro do Morro, pelo convite;
- `caio_teste`: sem servidores;
- `geral` começa vazio; `historico` tem 65 mensagens alternadas entre Ana e Bia; `testes-de-texto` tem quebras de linha, texto parecido com HTML, uma palavra muito comprida e emojis.

Para semear as 65 mensagens, o script usa um limite de envio maior só durante a preparação, sem porta aberta. Depois reabre o mesmo banco com o limite normal (30 por minuto) e só então abre a porta 3000.

### Terminal 2

```bash
npm run dev:desktop
```

A senha das três contas é `Senha ficticia 123`. Use uma conta por vez.

1. Entre como `ana_teste`. No Morro, clique em **geral**: aparece "Nenhuma mensagem nos últimos 30 dias. Escreva a primeira." e o aviso de privacidade embaixo da caixa.
2. Escreva `Oi, Bia!`, aperte **Shift+Enter**, escreva `tudo bem? 🐸` e aperte **Enter**. A mensagem aparece uma vez, em duas linhas, com **você** e a hora. A caixa fica vazia e o cursor continua nela.
3. Clique em **historico**. A tela começa no fim (mensagem 65). Role até o topo e clique em **Carregar anteriores** duas vezes: a mensagem que estava no topo continua no mesmo lugar e, no fim, aparece "Início do histórico guardado." com as 65 mensagens, em ordem, sem repetição.
4. Clique em **testes-de-texto**: as quebras e os quatro espaços aparecem, `<b>` aparece como texto, a palavra comprida quebra sem barra de rolagem lateral e os emojis aparecem inteiros.
5. Digite algo sem enviar e troque o tema (Escuro/Claro). O texto continua na caixa. Clique em **Atualizar**: o texto também continua.
6. Saia pelo ícone no pé da faixa. Entre como `bia_teste`, abra **geral**: aparece a mensagem da Ana, sem a etiqueta **você**. Responda `Tudo ótimo, Ana 👋`.
7. Saia, entre como `ana_teste` e abra **geral**: a resposta da Bia já aparece. Com a conta aberta, o que outra pessoa escrever só aparece depois de **Atualizar**.
8. Saia e entre como `caio_teste`: nenhum servidor, nenhuma conversa. Clique no ícone de convite (**Entrar com convite**) e leia o aviso sobre o histórico de 30 dias e a falta de criptografia de ponta a ponta. Feche sem entrar.
9. Diminua a janela até a coluna de canais sumir (ou use 320 px de largura). Entre como `ana_teste`, abra um canal pelos detalhes do servidor: a conversa ocupa a área toda, sem rolagem lateral, e **Voltar aos detalhes** devolve a lista.
10. Teclado: com Tab, chegue em **Atualizar**, **Voltar aos detalhes**, **Carregar anteriores**, na caixa de texto e em **Enviar**. Todos mostram o contorno de foco.
11. Feche o app. No terminal 2 use Ctrl+C se necessário. No terminal 1 use Ctrl+C e espere **Banco de teste apagado.**

### Resultado esperado

Tudo como descrito acima. Ao reabrir o app, só o tema permanece: conversas, rascunhos e envios pendentes não são guardados.

## Testes automáticos

Na raiz do projeto:

```bash
npm run test:desktop
```

Resultado esperado: `tests 343`, `pass 343` e `fail 0`. Os novos estão em `apps/desktop/test/conversa.test.ts` (20) e `apps/desktop/test/conversa-integracao.test.ts` (2).

```bash
npm run test:server
```

Resultado esperado: `tests 318`, `pass 318`, `fail 0` (a API não mudou).

### Limpeza

É automática. O teste de integração abre o servidor de verdade numa porta sorteada (nunca a 3000), com um banco numa pasta temporária `sapazana-teste-…` apagada no fim.

## O que os testes cobrem

- **Cliente da API:** URL só com UUIDs (recusa antes do fetch, inclusive o cursor), `?before=` só com cursor, corpo exatamente `{ text, clientMessageId }`, token só no cabeçalho. A página inteira é recusada com mensagem de outro canal, ID repetido, cursor diferente da mais antiga, texto vazio, com controle ou com 2.001 emojis, data impossível ou autor fora do formato. Campos extras são descartados. No POST, 201 e 200 aceitos só com o mesmo texto e o mesmo canal; 400, 401, 404, 409, 413, 429 com `Retry-After` e 500.
- **Estado da conversa** (servidor simulado):
  - 65 mensagens com o mesmo horário em três páginas, na ordem recebida, sem repetição, e uma leitura só com abertura dupla (StrictMode) e clique duplo;
  - histórico vazio, atualização que se encaixa na janela e lacuna que recomeça a janela pela página mais recente;
  - cursor vencido: aviso, janela preservada e **Recarregar recentes**;
  - troca A, B, A com respostas fora de ordem: só a última vale, as antigas são canceladas;
  - 2.000 e 2.001 emojis, emoji composto, texto parecido com HTML e só espaços;
  - rede caindo depois da gravação: texto e ID guardados, mantidos ao trocar de canal, e **Tentar novamente** sem duplicar;
  - 409 na repetição só permite descartar; resposta com autor de outra conta não é aceita;
  - clique duplo envia uma vez; recusa (400) não cria pendência;
  - 429 bloqueia a conta em todos os canais, não bloqueia outra conta e volta ao vencer o prazo;
  - leitura antiga não apaga a mensagem confirmada; mensagem de outra pessoa enviada entre a leitura e o POST aparece na ordem real;
  - 404 na leitura ou no envio limpa a conversa e relê os canais; 401 encerra a sessão;
  - saída durante leitura e envio: respostas atrasadas não chegam à conta seguinte; destruir e recriar o gerenciador (StrictMode) recomeça do zero.
- **Integração com o servidor real:** Ana escreve, Bia lê e responde, Ana vê só depois de atualizar; Caio, outro servidor e canal de outro servidor recebem 404; 65 mensagens reais em três páginas; resposta perdida depois da gravação e repetição sem cópia; 2.000 e 2.001 emojis; saída apaga a conversa.

## Verificações da implementação

- `npm run typecheck`, `npm run test:server` (318/318), `npm run test:desktop` (343/343, eram 321), `npm run build` e `git diff --check` passaram no Artix Linux.
- O Biome não aponta nada nos cinco arquivos novos, os únicos formatados por ele. Nos arquivos alterados continuam só o aviso e a informação que já existiam.
- **Navegador (Chromium do app Claude, interface do `vite` em `http://127.0.0.1:1420` e a API de teste acima):** abertura no fim do `historico`, **Carregar anteriores** duas vezes com a primeira linha visível no lugar (diferença de 1 px) e fim do histórico com as 65; textos especiais; Enter e Shift+Enter; caixa limpa e rolagem até o fim depois do envio; rascunho mantido ao trocar o tema; temas claro e escuro; 1024 × 768 e 320 × 700 sem rolagem lateral nem da página.
- **Tauri Linux:** não validado por mim. **Windows:** não validado; o CI roda os testes automáticos.
- O script de teste foi conferido: Ctrl+C apaga a pasta temporária, e com a porta ocupada ele para sem criar nada.

## Decisões

- O estado da conversa fica em `apps/desktop/src/conversa.ts`, criado e usado pelo gerenciador da sessão. Ele não vê o token: cada leitura e envio passa pelo gerenciador, que confere sessão, prazo, troca de conta e 401.
- A mensagem confirmada aparece num trecho "Enviadas agora" até a releitura automática da página mais recente, feita uma vez logo depois do envio. Assim a posição vem sempre do servidor e nada de outra pessoa fica de fora.
- Com um envio sem confirmação no canal, outro envio fica bloqueado até **Tentar novamente** ou **Descartar**. Isso evita duas mensagens incertas no mesmo canal.
- O anúncio para leitores de tela ("Mensagem enviada.", "Conversa atualizada.") fica invisível na tela: um texto visível ali empurrava o histórico.
- `@sapazana/shared` ganhou `tamanhoDaMensagem` (a mesma contagem por pontos de código que o servidor usa). O `tsconfig.json` do desktop passou a aceitar importação com `.ts`, necessária para o Node testar `sessao.ts`, que agora importa `conversa.ts`.

## Validação no Linux

A criadora confirmou o roteiro no Tauri no Linux. A revisão também verificou no Chromium a troca de mensagens entre Ana e Bia, as 65 mensagens em três páginas, o texto literal e a conta sem servidores. Um teste de regressão cobre o descarte de mensagens antigas quando uma atualização devolve o histórico completo.

## Limites

- Sem tempo real: outra pessoa só aparece com **Atualizar** ou depois do seu próprio envio (1.3.4).
- O bloqueio por 429 é só um aviso na tela; quem decide é o servidor. Sem `Retry-After`, o app só pede para tentar mais tarde.
- A cópia em JSON de **Minha conta** ainda não inclui as mensagens (pendência registrada).
- Não testei IME real (teclado chinês ou japonês); a proteção usa `isComposing` e o código 229 do navegador.
- A conversa ainda não foi testada manualmente no Windows.
