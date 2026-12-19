# 1.3.4b · Conversa em tempo real no desktop

Só o desktop, os testes e os documentos. O servidor, o banco, o protocolo da [1.3.4a](TESTE_1_3_4A.md), o Rust, as dependências e o lockfile não mudaram.

## O que mudou

- **A conversa aberta se atualiza sozinha.** Quando alguém envia uma mensagem no canal aberto, o desktop recebe o aviso do `/ws` e lê a página recente pelo mesmo `GET` de antes. O aviso só traz os ids. Texto, ordem e permissões continuam vindo do HTTP. Não existe leitura periódica (polling).
- **Uma conexão por sessão**, em `ws://127.0.0.1:3000/ws`, aberta depois que o servidor confirma a sessão.
  - O `{ type: "auth", token }` sai do gerenciador da sessão, que é o único que guarda o token. O cliente do tempo real ([tempoReal.ts](../../apps/desktop/src/tempoReal.ts)) nunca vê nem guarda o token.
  - Nada vai para a URL, cookies, armazenamento, registros ou estado do React.
  - A conexão não renova o prazo de 15 minutos. Sair, expirar ou trocar de conta fecha a conexão e ignora o que chegar depois.
- **Ordem:** inscrever no canal, esperar `subscribe.ok` e só então ler o histórico. Assim nenhuma mensagem cai no vão entre a leitura e a inscrição.
  - Se o `/ws` falhar ou não responder em 5 s, a conversa carrega pelo HTTP do mesmo jeito.
  - Trocar de canal troca a inscrição; sair da conversa manda `unsubscribe`.
  - Um comando por vez, e trocas rápidas viram uma só, para o último canal clicado. No máximo 20 comandos a cada 11 s (o servidor aceita 20 em 10 s).
- **Leituras:**
  - avisos em sequência viram uma leitura só (150 ms);
  - um aviso durante qualquer leitura, inclusive **Carregar anteriores**, agenda uma nova quando ela termina;
  - nunca há dois `GET` da mesma conversa ao mesmo tempo;
  - leitura automática que falha (inclusive 429) não se repete sozinha;
  - o aviso da própria mensagem pode chegar antes da resposta do POST: ela aparece uma vez só, sem leitura extra.
- **Rolagem:**
  - quem está perto do fim acompanha as novas;
  - quem está lendo acima fica exatamente onde estava e vê o botão **Novas mensagens**, que leva ao fim;
  - se chegarem mais mensagens do que cabem numa página, o trecho em leitura fica e o botão vira **Ver mensagens novas**, que troca a janela pela página mais recente;
  - rascunho, foco, seleção e tema não mudam.
- **Perda de acesso:** `subscribe.error` ou `subscription.ended` do canal aberto têm o mesmo efeito do 404: a conversa é limpa, a lista de canais é relida e leituras antigas não trazem nada de volta.
- **Falhas de sessão:** fechamento `4001` ou `4003` leva ao login com o aviso de sessão recusada.
- **Falhas de conexão:** queda de rede, `1001`, `4002`, `4008`, `4029`, `4030` ou dado inesperado mostram um aviso discreto acima da conversa com o botão **Reconectar**. A sessão continua, o **Atualizar** e o envio pelo POST também. Cada clique em Reconectar faz uma tentativa só. A reconexão automática fica para a 1.3.5.
- **CSP:** em `tauri.conf.json`, `connect-src` ganhou só `ws://127.0.0.1:3000`. As demais restrições e permissões estão iguais.

## Testar no mesmo PC: app (Ana) e navegador (Bia)

Abra dois terminais na pasta raiz do projeto, onde fica `ROADMAP.md`. Se o servidor habitual estiver ligado, encerre-o com Ctrl+C no terminal dele. Feche o app, se estiver aberto.

### Terminal 1: API de teste

```bash
node --conditions=sapazana-fonte docs/testes/servidor-teste-1-3-3b.mjs
```

Espere **API de teste pronta.** Se aparecer "Porta 3000 ocupada", **pare aqui**: nada foi criado, e não use uma API que você não sabe qual é.

É o mesmo script da [1.3.3b](TESTE_1_3_3B.md), que atende este teste sem mudanças. Ele usa um banco temporário com dados fictícios:

- **Ana** (`ana_teste`) é dona do **Morro dos Sapos 🐸**, com os canais `geral`, `historico` (65 mensagens) e `testes-de-texto`, e da **Jogatina**;
- **Bia** (`bia_teste`) é membro do Morro;
- **Caio** (`caio_teste`) não está em nenhum servidor.

A senha das três contas é `Senha ficticia 123`.

### Terminal 2: app

```bash
npm run dev:desktop
```

Entre como `ana_teste` na janela do app.

### Navegador: outra conta

No navegador, abra exatamente:

```text
http://127.0.0.1:1420
```

Use `127.0.0.1`, não `localhost`: a API só aceita essa origem de desenvolvimento. Entre como `bia_teste`. O navegador é outra sessão, independente do app.

### Roteiro

1. **Atualização:** Ana e Bia abrem **Morro dos Sapos 🐸 → geral**. Ana envia `Oi, Bia! 🐸`. Em menos de um segundo a mensagem aparece para a Bia, **sem clicar em Atualizar**, e uma vez só nas duas telas.
2. **Rascunho:** no navegador, Bia digita `rascunho da Bia` sem enviar e seleciona uma palavra. Ana envia outra mensagem. A da Ana aparece; o texto da Bia, a seleção e o cursor continuam iguais.
3. **Leitura acima:** as duas abrem **historico**. Bia rola um pouco para cima e guarda qual mensagem está no topo. Ana envia `nova no histórico`. Na tela da Bia nada se mexe: a mesma mensagem continua no topo e aparece o botão **Novas mensagens** no pé da lista. Clicar nele leva ao fim e o botão some.
4. **No fim:** com a Bia no fim do **historico**, Ana envia mais uma. A tela da Bia rola sozinha até ela.
5. **Troca de canal:** Bia vai para **testes-de-texto**. Ana envia em **historico**. Nada muda na tela da Bia. Ao voltar para **historico**, a mensagem está lá.
6. **Outra janela da mesma conta:** abra outra aba em `http://127.0.0.1:1420`, entre como `ana_teste` e abra **historico**. O que a Ana enviar pelo app aparece nas duas.
7. **Sem acesso:** numa aba, entre como `caio_teste`. Ele não vê o Morro nem as conversas.
8. **Temas e janela estreita:** troque o tema e diminua a janela até a coluna de canais sumir (ou 320 px). Repita o passo 4: a conversa acompanha sem rolagem lateral nem rolagem da página.
9. **Saída:** Bia clica em sair no pé da faixa. Ana envia outra mensagem. Nada acontece no navegador, que está no login.
10. **Pausa:** no terminal 1, aperte **Ctrl+C** e espere **Banco de teste apagado.** No app e no navegador aparece, acima da conversa, *O servidor encerrou a atualização automática. Use Atualizar para ver mensagens novas.* e o botão **Reconectar**. A sessão continua aberta e as mensagens continuam na tela. Clique em **Reconectar**: com a API desligada, o aviso muda para *Sem conexão para atualizar sozinho.* e nada se repete sozinho.

### Encerrar e conferir a limpeza

1. Feche o app; no terminal 2 use Ctrl+C se precisar. Feche as abas do navegador.
2. Se a API de teste ainda estiver ligada, use Ctrl+C no terminal 1 e espere **Banco de teste apagado.**
3. Confira que as portas ficaram livres (não deve aparecer nada):

```bash
ss -ltn | grep -E ":3000 |:1420 "
```

4. Confira que nenhuma pasta temporária do teste ficou (deve aparecer `0`):

```bash
ls /tmp | grep -c sapazana-conversa
```

## Testes automáticos

Só os do tempo real no desktop (esperado `tests 16`, `pass 16`, `fail 0`):

```bash
node --conditions=sapazana-fonte --test apps/desktop/test/tempoReal.test.ts apps/desktop/test/tempoReal-integracao.test.ts
```

Todos do desktop (esperado `tests 360`, `pass 360`, `fail 0`):

```bash
npm run test:desktop
```

Todos do servidor, sem mudanças (esperado `tests 331`, `pass 331`, `fail 0`):

```bash
npm run test:server
```

A limpeza é automática. A integração abre o servidor de verdade numa porta sorteada (nunca a 3000), com banco numa pasta `sapazana-teste-…` apagada no fim.

## O que os testes cobrem

- **Simulados**, com socket falso e relógio controlado ([tempoReal.test.ts](../../apps/desktop/test/tempoReal.test.ts), 16 testes):
  - contrato dos eventos: campos exatos, UUIDs, tamanho, binário, tipo desconhecido;
  - ordem auth → subscribe → GET; abrir duas vezes (StrictMode) e reconfirmar a sessão não duplicam;
  - o token não aparece em nenhum estado lido pela interface;
  - trocas rápidas e A-B-A com um comando por vez; aviso antigo ignorado; `unsubscribe.ok`;
  - 30 trocas sem passar de 20 comandos na janela;
  - voltar ao canal já confirmado durante o limite de comandos inicia o GET imediatamente, sem esperar uma confirmação que nunca viria;
  - nenhuma leitura em 10 minutos sem eventos (sem polling);
  - rajada e avisos duplicados em uma leitura; aviso durante GET e durante **Carregar anteriores**, nunca dois GET ao mesmo tempo;
  - aviso da própria mensagem antes do POST, sem cópia e sem leitura extra;
  - rajada maior que a página com o trecho preservado e a lacuna marcada;
  - 429 no GET automático sem repetição;
  - `subscription.ended` e `subscribe.error` limpando a conversa, sem leitura antiga restaurar e sem nova tentativa;
  - 4001 e 4003 levando ao login; 1001, 4002, 4008, 4029, 4030 e rede pausando, sem reconexão automática, com HTTP funcionando;
  - socket que não abre e inscrição sem resposta com prazo;
  - quadro inválido; Reconectar com nova inscrição e sincronização;
  - expiração, saída e troca de conta fechando tudo, ignorando o socket antigo e sem temporizadores sobrando.
- **Integração** com a API real ([tempoReal-integracao.test.ts](../../apps/desktop/test/tempoReal-integracao.test.ts)):
  - Ana, Bia, uma segunda janela da Ana e Caio sem acesso;
  - uma cópia em cada janela;
  - troca para outro canal sem receber do anterior;
  - nenhuma leitura sem eventos;
  - saída fechando a conexão.

## Onde foi verificado

| Onde | Resultado |
|---|---|
| Simulado e integração no Node | 360/360 no desktop e 331/331 no servidor |
| Chromium, `127.0.0.1:1420`, Ana e Bia em abas diferentes, API de teste da 1.3.3b | Passos 1 a 4, 8 (tema claro e 320 px) e 10 conferidos. Seleção 0–8 e foco mantidos. A posição na leitura acima ficou com deslocamento de 0 px. |
| Tauri Linux | A criadora confirmou em 17/12/2026 que o chat funcionou normalmente no teste manual com o aplicativo e o navegador. Os demais cenários do roteiro não foram confirmados individualmente. |
| Windows (WebView2) | **Não testado.** |

## Limites

- Sem reconexão automática e sem testes longos (fica para a 1.3.5). Depois de uma pausa, só **Reconectar** ou **Atualizar**.
- O que chega enquanto a conexão está pausada só aparece ao **Atualizar** ou ao **Reconectar**.
- **Ver mensagens novas** troca o trecho em leitura pela página mais recente, como o **Atualizar** da 1.3.3b numa lacuna.
- Uma inscrição por conexão: só o canal aberto recebe avisos. Não há contador de não lidas em outros canais.
- O aviso de pausa não diferencia cada código de fechamento para a pessoa; os motivos estão agrupados em rede, servidor, limite, dado inesperado e prazo.
