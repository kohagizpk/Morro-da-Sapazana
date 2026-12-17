# Prompt 27 · 1.3.3a · Primeiras mensagens na API

Use este prompt somente depois de a Chefe liberar a etapa. Confira git status -sb, git log -3 --oneline e a publicação da 1.3.2 com as correções de privacidade. Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, PRIVACIDADE.md, docs/PENDENCIAS.md e docs/TESTE_PRIVACIDADE.md. Preserve documentos locais e alterações de outras pessoas. Esta é a primeira parte da 1.3.3. Trabalhe só na API, no shared, nos testes e nos documentos correspondentes.

## Objetivo verificável

Em banco temporário, Ana envia uma mensagem em um canal, Bia consegue ler como membro e Caio recebe 404. A mensagem continua acessível após reiniciar a API e autenticar novamente. Sem WebSocket, interface de chat, anexos, reações, edição, DMs ou outras fases.

## Decisões para o protótipo local

- Antes de gravar mensagens, atualize PRIVACIDADE.md com a finalidade e a visibilidade. No piloto fictício, membros atuais, inclusive recém-chegados, podem ler todo o histórico retido do canal. O servidor consegue ler o texto. Não há criptografia de ponta a ponta. Na futura interface, avisar antes da entrada na comunidade e do envio. Ainda não liberar para dados reais.
- Proponho histórico local de 30 dias corridos desde a criação, com relógio injetável. Filtre os vencidos nas leituras e remova na partida e diariamente, liberando o temporizador no fechamento. A exclusão da conta deve apagar as mensagens da própria conta. A exclusão de servidor ou canal elimina seu histórico. Preserve o bloqueio de exclusão de donos com outros membros. A cópia atual da interface inclui conta, perfil e servidores. Documente a extensão para mensagens próprias como pendência antes de abrir a terceiros.
- Crie migração Drizzle nova, preservando migrações e bancos antigos. Relacione canal e autor por chaves estrangeiras. Use UUIDs públicos e uma sequência de inserção estável para ordenar e paginar mesmo quando várias mensagens chegam no mesmo milissegundo. Indexe por canal e ordem. Nunca dependa de um nome de usuário como identidade.
- POST /servers/:serverId/channels/:channelId/messages aceita somente { text, clientMessageId }. O cliente fornece UUID aleatório para impedir duplicação. Para a mesma conta, canal e clientMessageId, devolver a mensagem já gravada se o texto for igual. Se mudar, devolver 409. Garanta a unicidade no banco. Primeira escrita 201, repetição idêntica 200. Não aceite autor, horário ou permissões do cliente.
- GET no mesmo caminho traz as 30 mensagens mais recentes por padrão, limite de 1 a 50, em ordem de leitura da mais antiga à mais recente. Use cursor exclusivo para buscar as anteriores, sem OFFSET. Valide o cursor no contexto autorizado e documente como indicar o fim. Nunca retorne dados de outro canal.
- Contratos e validação em packages/shared. Texto simples de 1 a 2.000 pontos de código, preservando quebras de linha, espaços e emojis. Rejeite texto só de espaços, Unicode inválido e controles indevidos. Ajuste o limite de bytes para JSON válido com escapes. Resposta com identificador da mensagem, canal, data UTC, texto e identificação pública atual do autor. Nunca serialize a linha completa de usuário ou dados de sessão.
- Use as proteções existentes. Sessão inválida ou conta apagada recebe 401. Não membro, canal ausente e canal de outro servidor recebem o mesmo 404. Confira vínculo, canal e servidor na mesma operação de escrita. Aplique autorização também às leituras e às repetições. Não registre conteúdo, token ou corpo em logs. Limite inicial de 30 envios por minuto por conta com 429 e Retry-After, sem mudar os limites existentes.

## Verificação

Use app.inject, dados fictícios e banco temporário sem abrir porta nem consultar dados pessoais. Cubra migração, persistência, autorização entre canais e servidores, perda de vínculo, troca de @, exclusão, expiração de sessão, retenção, limites, empates de data, páginas sem lacunas ou repetição durante novas inserções, envio idempotente concorrente e falhas de banco. Teste as respostas de erro e o encerramento limpo.

Crie docs/TESTE_1_3_3A.md com comandos copiáveis na raiz e demonstração Ana/Bia/Caio. Rode npm run typecheck, npm run test:server, npm run test:desktop, npm run build e git diff --check. Verifique o Biome nos novos arquivos. Relate resultados, decisões e limites. Pare sem commit, push, marcação da 1.3.3 ou início da interface.
