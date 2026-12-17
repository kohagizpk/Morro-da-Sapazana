# 1.3.1 · Canais de texto na API

## O que mudou

- `GET /servers/:serverId/channels`: o dono e os membros recebem `200` com `{ "channels": [...] }`. Servidores novos e antigos começam sem canais; nenhum canal é criado automaticamente.
- `POST /servers/:serverId/channels` com `{ "name": "..." }`: só o dono cria. Responde `201` com `{ "channel": { id, serverId, name, createdAt } }`.
- Nome: de 1 a 64 pontos de código depois de tirar os espaços das pontas, numa linha só, com acentos e emojis. São as mesmas regras do nome de servidor. A grafia é preservada e nenhum `#` é acrescentado.
- Nome igual no mesmo servidor dá `409`. Maiúsculas contam: `geral` e `Geral` são canais diferentes. O mesmo nome pode existir em servidores diferentes.
- Respostas de erro:

  | Situação | Resposta |
  |---|---|
  | Sem sessão, sessão inválida, vencida ou de conta apagada | `401` |
  | Identificador malformado ou corpo inválido | `400` |
  | Corpo grande demais | `413` |
  | Corpo que não é JSON | `415` |
  | Servidor inexistente, conta que não é membro ou membro tentando criar | o mesmo `404`, `{"erro":"Servidor não encontrado."}` |
  | Falha interna | `500` |

  A permissão é conferida antes da duplicidade: quem não é dono nunca recebe `409`.
- Nova tabela `server_channels` (migração `0004_canais`). Ela tem chave estrangeira para o servidor e nome único por servidor. As migrações antigas não mudaram.
- A lista sai por `createdAt` crescente e, no empate, por `id` crescente.

## Teste rápido

Na pasta raiz do projeto:

```bash
npm run build -w @sapazana/shared
```

```bash
node --test apps/server/test/canais.test.ts
```

### Resultado esperado

No final aparece `tests 14`, `pass 14` e `fail 0`.

Para rodar todos os testes do servidor, que incluem os de canais:

```bash
npm run test:server
```

Resultado esperado: `tests 300`, `pass 300` e `fail 0`.

### Limpeza

É automática. Cada teste cria um banco numa pasta temporária do sistema (`sapazana-teste-…`) e apaga só essa pasta ao terminar. O banco local `apps/server/data/sapazana.sqlite` não é aberto, nenhuma porta é aberta e as contas são fictícias.

## O que os testes cobrem

- Banco da 1.2.4 com contas, servidor, vínculos e convite: depois da migração tudo continua igual, a tabela nova existe e o servidor antigo lista zero canais para a dona e para a amiga.
- Os canais e o nome único continuam valendo depois de fechar e reabrir o banco.
- Dono cria e lista. O membro que entrou por convite lista, mas não cria. Terceiro e servidor inexistente recebem o mesmo `404`.
- Dois servidores: cada um vê só os próprios canais, e o mesmo nome é aceito nos dois.
- Nomes:
  - aceitos: com espaços nas pontas, acentos, emojis compostos, `#` digitado, HTML como texto, 64 pontos de código;
  - recusados: vazio, só espaços, 65 pontos de código, quebra de linha, tabulação, controle, bidi, só invisíveis e Unicode quebrado.
- Corpo: chaves extras (`serverId`, `id`, `ownerId`), tipos errados, lista, `null`, JSON quebrado, corpo ausente, texto puro (`415`) e corpo grande (`413`).
- UUID malformado em `GET` e `POST`. As cinco variações de sessão inválida, e o token é conferido antes do corpo.
- Falha simulada do banco na escrita: `500`, sem `409` e sem expor detalhes. Tabela fora do lugar na leitura: `500`, em vez de uma lista vazia.
- Ordem com horários empatados e ids fixos, sem depender de UUIDs aleatórios.
- Duas criações simultâneas do mesmo nome: exatamente um `201` e um `409`.

## Verificações da implementação

- `npm run typecheck`, `npm run test:server` (300/300), `npm run test:desktop` (305/305), `npm run build` e `git diff --check` passaram no Artix Linux.
- O Biome não aponta nada nos arquivos novos. Só os dois arquivos novos foram formatados com o Biome. Nenhum código existente foi reformatado.

## Limites

- Não há limite de criações de canal por conta nem de canais por servidor. Isso fica para a revisão de limites antes da 1.5, junto com a pendência dos servidores.
- As duas criações "simultâneas" passam pelo mesmo processo Node e são atendidas uma de cada vez. O que garante um único canal com o mesmo nome é o índice único do SQLite, e a proteção vale também entre processos.
- Não há interface no desktop, mensagens, edição nem exclusão de canais (etapas seguintes da 1.3).
- Não houve teste manual nem execução no Windows. O CI vai rodar os mesmos testes depois da publicação.
