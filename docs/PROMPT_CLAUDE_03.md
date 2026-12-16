Você é o Programador do Morro da Sapazana. Leia RULES.md, ARCHITECTURE.md, ROADMAP.md e docs/TESTE_1_1B.md. Confira git status, os scripts da raiz e a implementação e os testes de apps/server. A 1.1a já foi publicada no commit b5ce727. Faça somente a 1.1b. Preserve documentos, alterações existentes e dados locais. Explique tudo em português simples. Não faça commit ou push.

## Objetivo

Permitir que uma conta já cadastrada faça login e consulte os próprios dados com um token temporário. A interface Tauri continua vazia até a 1.1c. Não implemente refresh token, cookies, logout, CORS, servidor público, chat ou novas telas. Não altere a tabela users nem exija novo cadastro. Preserve Node 26, npm workspaces, Fastify 5, SQLite, Drizzle estável com sqlite-proxy, Argon2id e TypeScript estrito.

## Contrato da API local

1. POST /auth/login recebe apenas JSON com username e password. Reutilize as regras de cadastro para tipos, campos extras, limite de 4 KiB, nome sem espaços externos e em minúsculas e senha preservada, incluindo espaços e Unicode. Mantenha 400 para formato inválido, 413 para excesso de tamanho e 415 para formato não aceito.
2. Consulte a conta pelo nome usando Drizzle com parâmetros. Verifique o hash usando argon2.verify. Para nome inexistente, faça também uma verificação com um hash fictício válido, gerado uma vez na inicialização com os mesmos parâmetros. Nunca autentique esse caso. Para usuário ausente ou senha incorreta, responda sempre 401 com {"erro":"Usuário ou senha inválidos."}. Falhas internas devem retornar 500 genérico sem vazar dados.
3. Limite o login por IP a 10 tentativas em 15 minutos antes do hash, independente do contador de cadastro. Use @fastify/rate-limit já instalado, devolva 429 com Retry-After e uma mensagem adequada ao login. O tratador atual menciona cadastro. Preserve a proteção e os testes da 1.1a. O limite em memória vale só para esta etapa local.
4. Sucesso no login retorna 200 com exatamente {"accessToken":"...","tokenType":"Bearer","expiresIn":900,"user":{"id":"...","username":"...","createdAt":"..."}}. expiresIn está em segundos. Use schemas explícitos de resposta. Inclua Cache-Control: no-store nas respostas de autenticação com dados pessoais ou token.
5. GET /auth/me exige Authorization: Bearer <token>. Verifique o token antes de consultar o usuário pelo id de sub. Retorne 200 com apenas {"user":{"id":"...","username":"...","createdAt":"..."}} lendo dados atuais do banco. Retorne 401 com {"erro":"Sessão inválida ou expirada."} e WWW-Authenticate: Bearer para autorização ausente, inválida, expirada ou conta inexistente. Não aceite token na URL nem devolva o token nessa rota. Não converta erros do banco em 401.

## Sessão e sigilo

- Instale @fastify/jwt estável compatível com Fastify 5 apenas no workspace do servidor. Use a biblioteca para assinar e verificar. Fixe HS256 em ambos os lados. Exija assinatura válida, sub com o UUID da conta, iss igual a sapazana-server, aud igual a sapazana-desktop, iat e exp válidos com duração de 900 segundos. Rejeite claims ausentes, valores futuros indevidos e tokens vencidos. Não inclua dados pessoais ou senha no JWT.
- Nesta etapa estritamente local, gere com node:crypto uma chave aleatória de 32 bytes por instância do servidor ao iniciar. Mantenha-a só na memória. Não gere uma por requisição. Reiniciar invalida os tokens e preserva contas. Permita injetar chave isolada nos testes. Não exija arquivo .env, segredo manual, chave fixa ou serviço externo. Registre no relatório que a estratégia de chaves e os limites devem ser revistos antes da 1.5.
- Nunca imprima senha, hash, token, chave, cabeçalhos de autorização ou corpos de requisição nos logs, relatórios ou erros. Não envie credenciais a terceiros. Não use npm audit fix --force nem habilite scripts globais de instalação.

## Testes e entrega

- Acrescente testes ao npm run test:server usando node:test, app.inject e bancos temporários isolados. Preserve os testes anteriores. Cubra cadastro seguido de login e /me, normalização do nome, senha com espaços e Unicode, campos extras e erros de formato, credenciais erradas com respostas indistinguíveis, limites independentes, campos exatos e ausência de segredos inesperados.
- Verifique expiração sem esperar 15 minutos, com relógio controlado ou tokens de teste já expirados. Teste ausência de token, assinatura inválida, algoritmo fora da lista, emissor ou destinatário incorreto, claims obrigatórias ausentes e conta inexistente. Valide que a instância seguinte no mesmo banco rejeita o token antigo e permite novo login. Não crie rotas de teste.
- Rode da raiz npm ci, npm run typecheck, npm run build, npm run test:server e npm audit --omit=dev. Verifique também o servidor compilado e o /health. Teste o roteiro de docs/TESTE_1_1B.md em ambiente isolado. Não modifique o banco da criadora para testar. Encerre somente processos que você iniciou.
- Relate resultados, arquivos alterados, avisos e limitações. Informe como testar manualmente, com comandos e pasta. Não marque o roadmap. Pare para revisão da Chefe antes do commit. Não comece a 1.1c.

Referências para implementação

- [Plugin JWT do Fastify](https://github.com/fastify/fastify-jwt)
- [Boas práticas de JWT, RFC 8725](https://www.rfc-editor.org/rfc/rfc8725.html)
- [Autenticação, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
