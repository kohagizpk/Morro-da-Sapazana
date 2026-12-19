# 1.3.4a · Avisos de mensagens por WebSocket no servidor

Só o servidor, o pacote compartilhado, os testes e os documentos. O desktop ainda não se conecta (isso é a 1.3.4b). A interface não mudou.

## O que mudou

- **Endpoint único `/ws`** na mesma porta e no mesmo endereço da API (`127.0.0.1:3000`). Usa `@fastify/websocket` 11.3.8 com `ws` 8, a linha oficial para Fastify 5. As dependências ficaram só no workspace do servidor (`@types/ws` em desenvolvimento), com o lockfile da raiz. Nenhum script de instalação foi aprovado.
- **O aviso é só um sinal.** Depois de um `POST .../messages` que grava uma mensagem nova (`201`), cada conexão inscrita naquele canal recebe:

  ```json
  { "type": "message.created", "serverId": "…", "channelId": "…", "messageId": "…" }
  ```

  Não vão texto, autor nem token. O conteúdo, a ordem e as permissões continuam vindo do `GET .../messages`. A outra janela da própria autora também é avisada.
- **Sem aviso** no reenvio idempotente (`200`), no conflito (`409`), em qualquer `4xx` ou quando nada é gravado. Uma falha ao avisar nunca transforma o `201` em erro. Sem ninguém conectado, o POST funciona como antes.
- **Não existe envio de chat pelo socket.** Mandar mensagem continua sendo só pelo POST.

## Contrato (em `packages/shared`)

Constantes: `WS_CAMINHO`, `WS_QUADRO_MAXIMO_BYTES` (2.048), `WS_PRAZO_AUTENTICACAO_MS` (5.000), `WS_INTERVALO_PING_MS` (25.000), `WS_FECHAMENTO`. Tipos: `ComandoWs` e `EventoWs`. O leitor `lerComandoWs` exige o formato exato.

### Entrada na conexão (antes do upgrade)

| Situação | Resultado |
|---|---|
| `Origin` igual a `http://127.0.0.1:1420`, `tauri://localhost` ou `http://tauri.localhost` | conexão aberta |
| `Origin` ausente, `null` ou qualquer outra (inclusive `localhost:1420`) | recusada com `403` |
| `/ws` com qualquer coisa depois de `?` | recusada com `400` |
| Pedido de subprotocolo | recusado com `400` |
| 200 conexões já abertas no servidor | recusada com `503` |
| `GET /ws` comum, sem upgrade | `404` (ou a recusa acima); nunca abre nada |

Nada de token em cookie, URL ou subprotocolo.

### Comandos do cliente (texto JSON, no máximo 2.048 bytes)

| Comando | Resposta |
|---|---|
| `{ "type": "auth", "token": "<JWT>" }` | `{ "type": "auth.ok" }` |
| `{ "type": "subscribe", "serverId": "<UUID>", "channelId": "<UUID>" }` | `{ "type": "subscribe.ok", serverId, channelId }` ou `{ "type": "subscribe.error", serverId, channelId, "error": "not-found" }` |
| `{ "type": "unsubscribe" }` | `{ "type": "unsubscribe.ok" }` |

- O `auth` vem uma vez só, nos primeiros 5 s. Antes dele, qualquer outro comando fecha a conexão. Nenhum dado privado sai antes do `auth.ok`.
- A verificação do token é a mesma do HTTP (assinatura, emissor, destinatário, 15 minutos), e a conta precisa existir. Depois disso, o servidor guarda só o id da conta e o fim do prazo. O token é descartado.
- **A conexão não renova o prazo.** Quando os 15 minutos do token acabam, ela fecha com `4003`, mesmo sem tráfego. O app entra de novo e reconecta.
- Uma inscrição por conexão. Trocar tira a anterior na hora, mesmo que a nova falhe. Os comandos de cada conexão são tratados em ordem: em A → B → A a última vale.
- `not-found` é igual para canal inexistente, de outro servidor ou sem acesso: não revela o que existe.
- Antes de cada entrega o acesso é conferido de novo no SQLite. Quem perdeu o vínculo recebe `{ "type": "subscription.ended", serverId, channelId }` no lugar do aviso, e a inscrição some. A conta apagada fecha com `4003`. Isso também é conferido a cada ping.

### Códigos de fechamento

| Código | Quando |
|---|---|
| `1001` | Servidor encerrando (Ctrl+C, SIGTERM, `app.close()`) |
| `1003` | Quadro binário |
| `1008` | Comando fora do formato, antes do `auth`, ou `auth` repetido |
| `1009` | Quadro maior que 2.048 bytes |
| `4001` | Token inválido, vencido ou de conta inexistente |
| `4002` | Nenhum `auth` em 5 s |
| `4003` | Prazo do token acabou ou conta apagada com a conexão aberta |
| `4008` | Fila de envio acima de 64 KiB (cliente lento) |
| `4029` | Mais de 20 comandos em 10 s |
| `4030` | Mais de 5 conexões autenticadas da mesma conta |
| `1006` (sem quadro) | Sem resposta ao ping, erro de banco ou falha de entrega: o servidor corta |

### Limites e limpeza

- Ping a cada 25 s. Sem pong até o ping seguinte, a conexão é cortada. O prazo de 25 s fica abaixo do `connectionTimeout` do HTTP (60 s).
- Erros depois do upgrade aparecem no terminal só como `Erro na conexão de tempo real (<tipo>).`. Nunca aparecem texto, token, consulta ou nome de tabela.
- No fechamento, erro, expiração, SIGINT, SIGTERM e `app.close()`, a conexão sai das listas e os temporizadores são cancelados. `app.close()` fecha todos os sockets com `1001` antes de fechar o banco.

### Limitações

- **Um único processo.** As inscrições ficam na memória. Com duas instâncias, quem está em uma não recebe o aviso da outra. Isso está em [PENDENCIAS.md](../PENDENCIAS.md).
- **Sem entrega garantida.** O que acontece enquanto a conexão está caída não é reenviado. Ao voltar, o app relê o histórico.
- Os limites e o contador de comandos ficam na memória e reiniciam com o processo.

## Demonstração Ana, Bia e Caio

Na pasta raiz do projeto, onde fica `ROADMAP.md`:

```bash
npm run build -w @sapazana/shared
```

```bash
node --conditions=sapazana-fonte docs/testes/demo-1-3-4a.mjs
```

Ela abre um servidor em `127.0.0.1` numa porta sorteada (nunca a 3000) e cria um banco temporário com contas fictícias. Não usa o banco pessoal. No fim apaga tudo. Para encurtar a espera, só aqui o ping vale 0,5 s e a fila 1 KiB. O cliente lento e a falha de entrega são simulados no socket do servidor.

### Resultado esperado

Em cerca de 5 s, 30 linhas começando com `OK`, em blocos:

- **Origem e autenticação:** `localhost:1420` e `/ws?token=…` são recusados. Um comando antes do `auth` fecha com 1008.
- **Ana envia, Bia recebe:** Bia e a outra janela da Ana recebem o aviso com os três ids. Caio recebe `not-found`. Bia lê `Oi, Bia! 🐸` pelo GET. O reenvio (200) não gera aviso.
- **Dois canais:** depois de trocar para `#avisos`, Bia só recebe de lá. Depois de cancelar, nada chega.
- **Vínculo removido:** Bia recebe `subscription.ended`.
- **Erro de banco:** só aquela conexão cai, o terminal mostra só o tipo do erro e o POST segue.
- **Cliente lento e falha de entrega:** o POST responde 201, o cliente normal recebe, o lento fecha com 4008 e o quebrado é cortado.
- **Ping sem pong:** a conexão muda cai e a outra continua.
- **Prazo do token:** uma conexão parada fecha com 4003 em cerca de 2 s.
- **Encerramento:** `app.close()` fecha tudo com 1001. Um servidor em processo separado recebe SIGTERM, o socket recebe 1001 e o processo sai com 0.

A última linha deve ser **Banco de teste apagado.** Se aparecer `FALHOU`, pare e me envie a saída.

## Testes automáticos

Só os do tempo real (esperado `tests 13`, `pass 13`, `fail 0`, em cerca de 7 s):

```bash
node --conditions=sapazana-fonte --test apps/server/test/tempoReal.test.ts
```

Todos os do servidor (esperado `tests 331`, `pass 331`, `fail 0`):

```bash
npm run test:server
```

Cada teste abre um servidor real em `127.0.0.1`, porta 0 (o sistema sorteia; o teste confere que não é a 3000) e uma pasta `sapazana-teste-…` apagada no fim, mesmo com falha.

## O que os testes cobrem

- As três origens aceitas. Recusadas: ausente, `null`, `localhost:1420`, sufixo falso (`127.0.0.1:1420.exemplo.invalid`), `https://tauri.localhost`, `?token=`, `?` vazio e subprotocolo.
- Autenticação: ausente (4002), inválida, vencida, de conta apagada (4001), repetida, comando antes do `auth`, campo extra, JSON quebrado, tipo desconhecido (1008), quadro grande (1009), binário (1003). Nenhum token aparece no motivo nem no terminal.
- Limites: 20 comandos (4029), conexões por conta (4030) e total (recusa no upgrade).
- Ana, Bia, Caio e a outra janela da Ana. Conteúdo conferido pelo GET. Sem aviso em 200, 409, 400 e 404.
- Dois canais, A → B → A sem esperar, inscrição que falha tirando a anterior, cancelamento, UUID inválido depois do `auth` e conexão fechada no meio da consulta.
- Dois comandos na mesma leitura do socket (inscrever e cancelar, ou inscrever e trocar para canal inválido). As confirmações seguem a ordem dos comandos e nenhuma inscrição sobra.
- Remoção do vínculo em canal silencioso. O próximo batimento detecta a perda de acesso e envia uma única vez `subscription.ended`.
- Vínculo removido (`subscription.ended`) e conta apagada com a conexão aberta (4003).
- Prazo do token fechando uma conexão ociosa, sem renovar.
- Erro de banco, cliente lento, falha de entrega, ping sem pong e `app.close()` com sockets abertos.

## Para a 1.3.4b (desktop)

1. Conectar em `ws://127.0.0.1:3000/ws` (o WebView manda o `Origin` sozinho). Mandar `auth` logo ao abrir e esperar `auth.ok`.
2. Ao abrir um canal: **inscrever primeiro** (`subscribe` → `subscribe.ok`) e **só depois** ler o histórico pelo GET. Assim nenhuma mensagem fica no vão entre a leitura e a inscrição.
3. Se chegar `message.created` enquanto o GET está em andamento, marcar que há novidade e **ler de novo** quando ele terminar.
4. Juntar avisos que chegam quase juntos numa só leitura das mensagens recentes, sem um GET por aviso. Ignorar ids que já estão na tela.
5. `subscription.ended` ou `4003`: tratar como perda de acesso ou fim da sessão, igual aos 404 e 401 do HTTP.
6. Ao reconectar, inscrever de novo e reler o histórico, porque o que chegou enquanto estava fora não é reenviado. **Sem polling.**

## Verificações da implementação

Ver o relatório da entrega: `npm run typecheck`, `npm run test:server`, `npm run test:desktop`, `npm run build`, `npm audit --omit=dev`, Biome nos arquivos novos e `git diff --check`.

## Decisões

- O prazo do token vem do próprio JWT (`exp`), com o relógio real, igual à verificação HTTP. Os testes usam prazos curtos e tokens emitidos no passado em vez de um relógio falso, para provar a mesma verificação que roda de verdade.
- Um único temporizador de batimento serve todas as conexões (ping, conta e vínculo com o canal). Cada conexão tem só o seu temporizador de prazo.
- `not-found` na inscrição, sem distinguir existente de inexistente, segue o 404 uniforme do HTTP.
