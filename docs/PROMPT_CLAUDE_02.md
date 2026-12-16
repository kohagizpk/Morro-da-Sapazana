Você é o Programador do Morro da Sapazana. Leia RULES.md, ARCHITECTURE.md e ROADMAP.md e examine git status, os scripts da raiz e apps/server. A Fase 0 está pronta. Faça exclusivamente a 1.1a, cadastro pela API local. Pare após essa entrega, mesmo que todos os testes passem. Fale em português simples. Preserve alterações existentes, documentos e licença. Não faça commit ou push.

## Escopo

- Mantenha Node 26, npm workspaces, TypeScript estrito, Fastify e o único package-lock.json da raiz. Concentre as mudanças em apps/server, nos scripts da raiz e no .gitignore. Não altere o desktop. Não implemente login, tokens, perfis públicos, listagem de usuários, chat, CORS ou deploy.
- Preserve GET /health, o endereço 127.0.0.1:3000, o tratamento da porta ocupada e o encerramento por Ctrl+C. Separe a construção do Fastify da abertura da porta para poder testar com app.inject(). Feche o banco ao fechar o app. Verifique os imports tanto com node src/server.ts quanto com node dist/server.js.
- Use SQLite com Drizzle ORM e o driver node:sqlite do Node 26. Crie a tabela users com id gerado no servidor, username único, passwordHash e createdAt em UTC. Gere e versione a migração inicial e seus metadados. Aplique migrações pendentes ao iniciar, de forma repetível, sem apagar dados. Não use sincronização destrutiva do esquema.
- Use apps/server/data/sapazana.sqlite em desenvolvimento. Resolva caminhos a partir do módulo, de modo que dev e dist usem o mesmo banco em Linux e Windows. Crie o diretório se necessário. Ignore no Git o diretório de dados e arquivos SQLite auxiliares. Nunca inclua dados locais em commits. Testes usam bancos temporários separados.

## Contrato de POST /auth/register

- Aceite apenas JSON com username e password. Valide tipos, limite o corpo e rejeite propriedades extras. Para o identificador de login, remova espaços externos, aceite 3 a 32 letras ASCII, dígitos e sublinhado, e grave em minúsculas. Preserve a senha exatamente como recebida, inclusive espaços e Unicode. Aceite de 15 a 128 caracteres, sem truncar. Essa é a política inicial do projeto.
- Faça hash assíncrono Argon2id com biblioteca mantida, salt aleatório exclusivo por senha e parâmetros gravados no hash. Use pelo menos 19 MiB de memória, 2 iterações e paralelismo 1. Não crie sua própria criptografia. Não registre nem devolva senha, hash, corpo da requisição ou erros internos. Limite tentativas por IP antes do cálculo do hash, com HTTP 429 ao ultrapassar o limite.
- Retorne 201 com apenas {"user":{"id":"...","username":"teste_01","createdAt":"..."}}. Para dados inválidos use 400 e uma explicação simples. Para nomes duplicados, inclusive requisições concorrentes e variações de caixa, use 409 com mensagem genérica de cadastro indisponível. Use restrição UNIQUE no banco e trate o conflito específico. Outros erros internos devem retornar 500 sem detalhes sensíveis.

## Critérios para encerrar a entrega

1. Crie npm run test:server na raiz com testes automatizados usando node:test e Fastify inject. Use dados fictícios. Garanta isolamento entre testes e remova apenas os próprios arquivos temporários.
2. Cubra /health, sucesso e formato exato da resposta, duplicidade inclusive simultânea, entradas inválidas, limites de tamanho, espaços da senha, bloqueio 429 e ausência de segredos nas respostas. Verifique diretamente no banco temporário que o hash confere com a senha certa, rejeita outra e usa salts diferentes para contas com a mesma senha.
3. Feche e reabra a aplicação no mesmo banco temporário. Confirme que a conta persiste e que reaplicar migrações não perde dados. Teste também a abertura pelo JS compilado. Confirme que nenhuma base local aparece no git status.
4. Execute da raiz npm ci, npm run typecheck, npm run build e npm run test:server. Corrija erros da 1.1a. Confira que o servidor inicia e encerra sem deixar processos. Não encerre programas de terceiros. Relate resultados, limitações e arquivos alterados. Dê comandos para teste manual no Linux, com pasta e resultado esperado, e lembre de revisar antes do commit.
5. PARE. Não inicie a 1.1b. Aguarde a revisão da Chefe e a confirmação de teste e commit.

Referências para implementação

- [SQLite com Drizzle e node:sqlite](https://orm.drizzle.team/docs/get-started-sqlite)
- [Armazenamento de senhas segundo a OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [Autenticação segundo a OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
