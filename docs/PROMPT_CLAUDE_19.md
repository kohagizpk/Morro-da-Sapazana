# Prompt 19 · 1.2.1 · Criar e listar servidores

Depois de publicar a 1.1d.2, leia RULES.md, ARCHITECTURE.md, ROADMAP.md e docs/PENDENCIAS.md. Confira o Git e preserve o trabalho alheio, inclusive docs/DECISAO_HOSPEDAGEM_E_WEB.md. Execute só a 1.2.1 no backend. Aqui, servidor é o espaço de uma comunidade dentro do Sapazana.

## Contrato

- POST /servers recebe somente { name }. Responda 201 com { server: { id, name, createdAt, isOwner } }. GET /servers devolve 200 com { servers: [...] } no mesmo formato, apenas comunidades das quais a conta participa, em ordem estável por criação e ID. Lista vazia para quem ainda não participa. Não exponha outros usuários, convites nem dados privados.
- Reutilize autenticação Bearer e semCache. Derive o usuário do UUID da sessão. Responda 401 para sessão inválida, expirada ou sem conta correspondente. Nunca aceite dono, membros ou permissões enviados pelo cliente.
- Nomes podem se repetir. Aceite de 1 a 64 pontos de código após trim, em uma linha, com acentos e emojis. Reaproveite as regras de texto do perfil quando compatíveis. Rejeite nomes vazios ou só invisíveis, controles indevidos, Unicode inválido, campos extras e tipos incorretos com 400. Não altere contratos anteriores. Limite o corpo e reutilize o tratamento de erros.

## Persistência e testes

- Use SQLite e Drizzle com migração incremental. Crie servidores e vínculos de membros, com UUIDs de conta, chaves estrangeiras e par servidor/usuário único. Gere UUID do servidor e data UTC no backend. Mantenha uma fonte de verdade para a propriedade. Crie comunidade e vínculo do dono em uma única transação. Não implemente exclusão, cargos extras, convites, canais, chat, mídia, desktop ou hospedagem.
- Use Fastify inject, dados fictícios e bancos temporários. Teste migração de contas existentes, criação, lista vazia, isolamento entre contas, membro sem propriedade com vínculo preparado em teste, unicidade do vínculo, falha na criação do vínculo com reversão da transação, nomes e limites, autenticação, ordem estável, persistência após reabrir e manutenção da propriedade ao trocar o @.
- Rode npm run typecheck, npm run test:server, npm run test:desktop, npm run build e git diff --check. Crie docs/TESTE_1_2_1.md com teste simples e isolado. Não acesse o banco pessoal. Entregue relatório em português com arquivos, resultados e limites. Pare sem marcar o roadmap, sem commit ou push e sem iniciar a 1.2.2.
