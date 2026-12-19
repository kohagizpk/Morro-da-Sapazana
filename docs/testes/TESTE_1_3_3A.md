# 1.3.3a · Primeiras mensagens na API

Só a API, o pacote compartilhado, os testes e os documentos. Ainda não há tela de chat, WebSocket, anexos, reações, edição nem mensagens diretas.

## O que mudou

- **Enviar:** `POST /servers/:serverId/channels/:channelId/messages` com somente `{ "text": "...", "clientMessageId": "<UUID>" }`.
  - O cliente gera um UUID aleatório (em minúsculas) para cada mensagem. Se a resposta se perder e o app enviar de novo com o mesmo UUID e o mesmo texto, o servidor devolve a mensagem já gravada (`200`) em vez de gravar outra. Com o mesmo UUID e outro texto: `409`. A primeira gravação responde `201`.
  - Autor, data e permissões vêm sempre do servidor, nunca do corpo.
- **Ler:** `GET` no mesmo caminho devolve `{ "messages": [...], "nextCursor": ... }`.
  - As 30 mensagens mais recentes por padrão. `?limit=` de 1 a 50.
  - A lista vem em ordem de leitura: da mais antiga para a mais recente.
  - Para buscar as anteriores, use `?before=<nextCursor>`. `nextCursor` é o id da mensagem mais antiga da página. Quando vem `null`, não há mais nada antes: é o fim do histórico.
  - O cursor só vale se for uma mensagem ainda guardada **deste** canal. Fora disso: `400`, e o app deve pedir a página mais recente de novo.
- **Cada mensagem:** `{ id, channelId, createdAt, text, author: { id, username, displayName } }`. O autor mostra o @ e o nome **atuais**. Nunca vão hash, senha, token ou outros dados da conta.
- **Texto:** de 1 a 2.000 pontos de código (um emoji vale 1), guardado exatamente como veio, com espaços, quebras de linha, tabulação e emojis. São recusados: texto só de espaços ou invisíveis, Unicode quebrado, outros caracteres de controle e marcas de direção. O corpo aceita até 32 KiB, o bastante para 2.000 emojis escritos com escapes no JSON.
- **Respostas de erro:**

  | Situação | Resposta |
  |---|---|
  | Sem sessão, sessão inválida, vencida ou de conta apagada | `401` |
  | Identificador malformado, corpo ou consulta inválidos, cursor de fora | `400` |
  | Servidor ou canal inexistente, canal de outro servidor, conta que não participa (ou deixou de participar) | o mesmo `404`, `{"erro":"Canal não encontrado."}` |
  | Mesmo `clientMessageId` com outro texto ou registro vencido ainda no banco | `409` |
  | Corpo grande demais | `413` |
  | Corpo que não é JSON | `415` |
  | Mais de 30 envios por minuto pela mesma conta | `429` com `Retry-After` |
  | Falha interna | `500`, sem texto nem detalhes |

- **Banco:** nova tabela `channel_messages` (migração `0005_mensagens`). As migrações antigas não mudaram.
  - O canal e o autor são chaves estrangeiras. A identidade é o UUID da conta, nunca o @.
  - Uma sequência de inserção (`seq`, que nunca repete) dá a ordem e a paginação, mesmo com várias mensagens no mesmo milissegundo. Ela não aparece na API.
  - Há um índice por canal e sequência, e um índice único por conta, canal e `clientMessageId`.
- **Retenção local:** 30 dias corridos desde o envio. A mensagem vencida some das leituras na hora e é apagada ao iniciar a API e a cada 24 horas.
- **Exclusão:** excluir a conta apaga as mensagens dela em todos os servidores. Apagar canal ou servidor apaga o histórico dele. A dona com outros membros continua impedida de excluir a conta.
- **Privacidade:** o [aviso](../../PRIVACIDADE.md) foi atualizado antes da gravação. Membros atuais, inclusive quem acabou de entrar, leem todo o histórico guardado. Quem administra o servidor consegue ler o texto. Não há criptografia de ponta a ponta. Só use com dados fictícios.

## Demonstração Ana, Bia e Caio

Na pasta raiz do projeto, onde fica `ROADMAP.md`:

```bash
npm run build -w @sapazana/shared
```

```bash
node --conditions=sapazana-fonte docs/testes/demo-1-3-3a.mjs
```

Não abre porta e não usa o banco pessoal. Cria um banco temporário com contas fictícias e apaga tudo no fim.

### Resultado esperado

Seis linhas começando com `OK`:

- Ana envia (201) e reenvia a mesma mensagem sem duplicar (200).
- Bia lê como membro (200, 1 mensagem).
- Caio recebe 404.
- Depois de reiniciar a API, o token antigo da Bia dá 401. Ela entra de novo e continua lendo a mensagem.

A última linha deve ser **Banco de teste apagado.** Se aparecer `FALHOU`, pare e me envie a saída.

## Testes automáticos

Só os de mensagens (esperado `tests 12`, `pass 12`, `fail 0`):

```bash
node --conditions=sapazana-fonte --test apps/server/test/mensagens.test.ts
```

Todos os do servidor (esperado `tests 318`, `pass 318`, `fail 0`):

```bash
npm run test:server
```

### Limpeza

É automática. Cada teste usa uma pasta temporária `sapazana-teste-…`, apagada no fim. Nenhuma porta é aberta.

## O que os testes cobrem

- Ana, Bia e Caio, e persistência depois de reiniciar com outra chave de token.
- Banco da 1.3.1 com dados: a migração nova aplica e preserva tudo.
- Autorização:
  - canal de outro servidor nos dois sentidos, servidor e canal inexistentes, cursor de outro canal;
  - perda de vínculo, na leitura, no envio e na repetição.
- 401 para sessão ausente, adulterada, vencida e de conta apagada, conferida antes do corpo.
- Limites de texto:
  - aceitos: 2.000 emojis, emoji composto, `\r\n` e tabulação, HTML como texto;
  - recusados: vazio, só espaços, só quebras, só invisíveis, 2.001, nulo, bidi, separador Unicode, Unicode quebrado.
- Corpo: 2.000 emojis escapados cabem, mais que 32 KiB dá 413. Campos extras (autor, data), tipos errados, UUID em maiúsculas, JSON quebrado, texto puro (415).
- Consulta: `limit` 0, 51, `abc`, `05`, repetido, `offset`, cursor inválido ou desconhecido.
- Paginação: 70 mensagens no mesmo milissegundo e 30 por padrão. Páginas de 25 lidas enquanto chegam mensagens novas, sem lacunas nem repetições. Teto de 50 e fim com `null`.
- Idempotência: seis envios simultâneos iguais (um 201 e cinco 200, uma só linha). Texto diferente dá 409. Outra conta e outro canal podem usar o mesmo UUID.
- Troca de @ e nome refletida nas mensagens antigas. Um @ antigo reaproveitado não herda nada.
- Exclusão: conta da membro, dona bloqueada, conta dona sem membros, canal.
- Retenção com relógio controlado: vencida no instante exato, repetição vencida dá 409, removida do arquivo ao reiniciar.
- Limite de 30 envios por minuto com `Retry-After`, por conta, sem contar leituras.
- Falha de banco: 500 sem texto, nome de tabela ou token na resposta e no terminal. Encerramento limpo e reabertura do arquivo.

## Verificações da implementação

- `npm run typecheck`, `npm run test:server` (318/318), `npm run test:desktop` (321/321), `npm run build` e `git diff --check` passaram no Artix Linux.
- O Biome não aponta nada nos três arquivos novos, que foram os únicos formatados por ele. Os arquivos existentes não foram reformatados.

## Decisões

- O cursor é o id público de uma mensagem, e não o número de sequência. Assim a API não revela quantas mensagens existem nos outros canais. Por isso, um cursor apagado ou vencido dá 400, e o app volta à página mais recente.
- O id do autor (UUID da conta) sai na mensagem. Ele permite reconhecer as próprias mensagens e agrupar por autor sem depender do @, que pode mudar.
- Enquanto existir o registro, repetir o identificador com outro texto ou após o vencimento dá 409. Depois da limpeza, a API já não reconhece o identificador e pode aceitar um novo envio. O desktop deve limitar a repetição manual à sessão atual, sem fila persistente.
- O limite de envio conta todas as tentativas, inclusive repetições, e não muda os outros limites.

## Limites

- Ainda não há rota para apagar mensagem ou canal. A cascata foi testada direto no banco.
- A cópia em JSON de **Minha conta** ainda não inclui as mensagens. Isso ficou registrado em [PENDENCIAS.md](../PENDENCIAS.md) como requisito antes de abrir a terceiros, junto com os avisos na interface.
- A retenção apaga só do banco ativo. Backups e cópias externas não são alcançados.
- O contador de envios fica na memória e reinicia com o processo.
- A demonstração com banco temporário passou no Linux. A execução no Windows fica para o CI após a publicação.
