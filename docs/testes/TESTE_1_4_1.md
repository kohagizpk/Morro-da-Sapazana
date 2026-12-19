# 1.4.1 · Solicitações de amizade na API

Só a API, o pacote compartilhado, os testes e os documentos. Ainda não há tela de amigos, mensagens privadas, presença, bloqueio nem remoção de amigos. Nada mudou no desktop nem no WebSocket.

## Contrato para a 1.4.2

Todas as rotas exigem `Authorization: Bearer <token>`. A conta que age é sempre a do token. As respostas levam `Cache-Control: no-store`.

| Rota | Quem | Corpo | Sucesso |
|---|---|---|---|
| `POST /friends/requests` | qualquer conta | somente `{ "username": "bia_teste" }` | `201 { request }` |
| `GET /friends/requests` | qualquer conta | — | `200 { incoming, outgoing }` |
| `GET /friends` | qualquer conta | — | `200 { friends }` |
| `POST /friends/requests/:id/accept` | só o destinatário | ausente ou `{}` | `204` |
| `POST /friends/requests/:id/decline` | só o destinatário | ausente ou `{}` | `204` (apaga o pedido) |
| `POST /friends/requests/:id/cancel` | só o remetente | ausente ou `{}` | `204` (apaga o pedido) |

- **@ de destino:** o @ exato, sem o símbolo `@`, com a mesma regra e normalização do login (espaços externos saem, maiúsculas viram minúsculas, só ASCII: o `K` do símbolo Kelvin é recusado). Não há busca parcial, lista de contas nem @ na URL.
- **Pedido:** `{ id, createdAt, user: { id, username, displayName } }`. `user` é sempre **a outra pessoa**, com o @ e o nome atuais. Nunca vão bio, senha, hash, token ou dados de terceiros.
- **Listas pendentes:** `incoming` (recebidos) e `outgoing` (enviados), cada uma em ordem de `createdAt` e, no empate, de `id`.
- **Amizade:** `{ id, since, user }`. `id` é o mesmo do pedido aceito e `since` é a data do aceite. Em ordem de @.
- **Aceite:** só depois de aceitar as duas contas aparecem em `GET /friends` uma da outra. Um pedido inverso nunca é aceito sozinho. Não é preciso ter servidor em comum.

### Erros

| Situação | Resposta |
|---|---|
| Sem sessão, sessão adulterada, vencida ou de conta apagada (conferido antes do corpo) | `401` |
| Corpo inválido, campos extras, `@` no nome, formato do @, pedido para si, id que não é UUID em minúsculas | `400` |
| Pedido ausente, já aceito, recusado, cancelado ou de outra pessoa | o mesmo `404`, `{"erro":"Solicitação não encontrada."}` |
| @ inexistente | `404`, `{"erro":"Conta não encontrada."}` |
| Pedido repetido, pedido inverso pendente ou amizade já existente | `409` |
| Mais de 100 pedidos pendentes enviados pela conta | `403` |
| Corpo maior que 4 KiB | `413` |
| Corpo que não é JSON | `415` |
| Mais de 20 envios por hora pela mesma conta, inclusive para @ inexistente ou inválido | `429` com `Retry-After` |
| Falha interna | `500`, nunca `409` |

## Banco

- Nova tabela `friendships` (migração `0006_amizades`), gerada com `npm run db:generate -w @sapazana/server -- --name amizades`. As migrações 0000 a 0005 não mudaram.
- O drizzle-kit 0.31 escreveu errado o índice por expressão no SQL (cortou `min(a, b)` nas vírgulas). O snapshot saiu certo; só essa linha do `.sql` foi corrigida à mão, para `(min(requester_id, addressee_id),max(requester_id, addressee_id))`.
- Cada par de contas tem no máximo uma linha, em qualquer direção (índice único pelo menor e maior id). `requester_id` guarda quem pediu. O banco recusa o mesmo id nos dois lados, estado diferente de `pending`/`accepted` e data de aceite incoerente com o estado.
- As duas contas são chaves estrangeiras com `ON DELETE CASCADE`: apagar qualquer uma apaga o vínculo. A identidade é o UUID, nunca o @: um @ trocado ou reaproveitado não leva pedidos nem amizades.
- Cada aceite, recusa ou cancelamento é um único comando condicional. Numa corrida aceitar/cancelar só um vence; o outro recebe 404.

## Testes automáticos

Na pasta raiz do projeto, onde fica `ROADMAP.md`. Só os de amizade (esperado `tests 14`, `pass 14`, `fail 0`):

```bash
node --conditions=sapazana-fonte --test apps/server/test/amizades.test.ts
```

Todos os do servidor (esperado `tests 345`, `pass 345`, `fail 0`):

```bash
npm run test:server
```

Todos os do desktop (esperado `tests 373`, `pass 373`, `fail 0`):

```bash
npm run test:desktop
```

Tipos e compilação (esperado: termina sem `error`):

```bash
npm run typecheck
```

```bash
npm run build
```

Não abrem porta e não usam o banco pessoal. Cada teste cria uma pasta temporária `sapazana-teste-…` e a apaga no fim.

## O que os testes cobrem

- Migração sobre um banco da 0005 com conta e servidor: aplica a 0006, preserva os dados, listas vazias, reabre sem reaplicar e mantém o pedido.
- Ana, Bia e Caio: pedido, listas dos dois lados, Caio sem ver nem alterar, ações de quem não pode (404 igual), aceite, amizade aceita imutável nas três rotas, 409 nos dois sentidos depois do aceite. Respostas comparadas campo a campo.
- Amizade sem servidor em comum. Ordem por data e desempate por id; amigos por @.
- Troca de @ e nome refletida nas listas; @ antigo dá 404; conta nova com o @ antigo começa vazia e não herda nada.
- Exclusão de conta pelo remetente e pelo destinatário, apagando amizades e pendências dos dois lados.
- Banco direto: vínculo consigo, par repetido nas duas direções, conta inexistente e estados inválidos são recusados.
- Duplicata e pedido inverso (409, sem aceite automático). Recusa e cancelamento seguidos de novo pedido, inclusive no sentido contrário.
- Corridas: aceitar contra cancelar em cinco rodadas, pedidos cruzados simultâneos e três aceites simultâneos.
- @ inexistente, para si (inclusive com maiúsculas e espaços), `@`, Kelvin, acento, tamanho, tipos, campos extras, JSON quebrado, texto puro (415), corpo grande (413), UUID inválido ou em maiúsculas, corpo nas ações (inclusive JSON `null`, que deve dar 400 e preservar o pedido), rotas inexistentes.
- 401 com sessão ausente, adulterada, vencida, de conta apagada e esquema errado, em todas as rotas, sem mudar nada.
- Limite de tentativas: @ inexistente e inválido contam, 429 com `Retry-After`, leitura não conta, outra conta segue livre.
- Teto de 100 pendentes enviados: 403, conflito antes do teto, recebidos não contam, cancelar libera vaga.
- Falha de banco: 500 (nunca 409) sem @, tabela ou token na resposta e no terminal.

## Verificações da implementação

- `npm run typecheck`, `npm run test:server` (345/345), `npm run test:desktop` (373/373), `npm run build` e `git diff --check` passaram no Artix Linux. Nada foi testado no Windows.
- O Biome não aponta nada nos arquivos modificados de código.

## Limites e decisões

- O 404 de @ inexistente permite descobrir, por tentativa, se um @ está cadastrado. O limite de 20 por hora por conta só reduz o ritmo: com muitas contas dá para ir mais rápido. Rever abuso antes da publicação ([PENDENCIAS.md](../PENDENCIAS.md)).
- O contador de tentativas fica na memória e reinicia com o processo.
- O teto de pendentes usa `403`, como os tetos de servidores e canais.
- A cópia em JSON de **Minha conta** ainda não inclui amizades nem solicitações. Registrado em [PENDENCIAS.md](../PENDENCIAS.md).
- Remover amigo e bloquear ficam para a 1.4.6.
