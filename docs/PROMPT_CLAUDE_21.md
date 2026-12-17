# Prompt 21 · 1.2.3 · Convites para servidores pela API

Após publicar a 1.2.2, leia RULES.md, ARCHITECTURE.md, ROADMAP.md, docs/PENDENCIAS.md e docs/TESTE_1_2_1.md. Confira git status -sb e git log -3 --oneline. Preserve alterações alheias e docs/DECISAO_HOSPEDAGEM_E_WEB.md. Execute apenas a 1.2.3 no servidor. Sem desktop, canais, chat, cargos adicionais, mídia, hospedagem ou dependências novas.

## Regras iniciais

Só o dono gera, consulta os dados administrativos e revoga convites do próprio servidor. Cada código dura 24 horas e pode ser usado por vários amigos autenticados. Revogar ou expirar impede novas entradas e preserva os membros. A adesão nunca concede propriedade. O UUID identifica a conta mesmo depois de uma troca de @.

## Contrato para o desktop da 1.2.4

- POST /servers/:serverId/invites gera um código. Responda 201 com { invite: { id, code, createdAt, expiresAt } }. Datas ISO UTC do servidor. O código só aparece na criação.
- GET /servers/:serverId/invites lista convites ativos do dono em ordem estável. Responda 200 com { invites: [{ id, createdAt, expiresAt }] }. Permita revogar pelo ID mesmo depois de fechar o aplicativo.
- POST /servers/:serverId/invites/:inviteId/revoke revoga apenas o convite indicado naquele servidor. Responda 204 sem corpo. Não altere os demais convites.
- POST /invites/accept recebe somente { code }. Se válido, retorne 200 com { server } no mesmo formato de GET /servers. Se a conta já participa, devolva o mesmo resultado sem duplicar o vínculo. Preserve isOwner do dono. Código desconhecido, vencido ou revogado recebe a mesma resposta 404 sem detalhes da comunidade.
- Autentique todas as rotas com o Bearer atual, confira a conta no banco e use semCache. Sessão inválida recebe 401. Nas rotas administrativas use 404 para recurso inexistente ou sem acesso. Valide os IDs e recuse corpo inválido ou campos extras com 400. Nunca aceite do cliente identidade, permissões ou validade. Mantenha limite de corpo e tratamento genérico de falhas internas.

## Persistência e proteção

- Reutilize Drizzle, SQLite, servidores e server_members. Faça migração incremental sem alterar as anteriores. Use UUID administrativo distinto do código, chave estrangeira com limpeza ao excluir o servidor e índices para consulta. Gere o código com randomBytes(24) do Node em base64url. Grave somente o SHA-256 do código, com unicidade. Nunca inclua código ou hash na URL, nos logs, em mensagens de erro ou na lista. Não registre o Bearer.
- Verifique validade e grave a adesão atomicamente. Considere vencido no instante expiresAt. Evite a janela entre verificar o convite e inserir o membro. Respeite o adaptador SQLite existente e a chave composta. Não confunda falha de banco com adesão repetida. Limite geração e tentativas de entrada por conta com o mecanismo já usado pelo projeto. Documente limites e teste 429 e Retry-After. Preserve CORS restrito e o comportamento das rotas existentes.

## Como verificar

Use Fastify inject, contas fictícias, banco temporário e relógio controlado. Não abra nem copie o banco pessoal. Teste migração, login, lista vazia, criação, persistência, revogação seletiva, dois servidores com donos diferentes, tentativa de revogação cruzada, recusas de membro e de terceiro, entrada de dois amigos pelo mesmo código, repetição e concorrência. Confira GET /servers antes e depois, UUID e propriedade após trocar o @, vencimento exato, sessão inválida, entrada após revogar, preservação dos membros, limites por conta e ausência de código em claro no banco. Não imprima códigos ou tokens no relatório.

Rode npm run typecheck, npm run test:server, npm run test:desktop, npm run build e git diff --check. Se algum teste falhar, registre o nome e a causa antes de repetir. Documente em docs/TESTE_1_2_3.md um roteiro copiável sem porta pública ou banco pessoal, com resultados esperados e limpeza da pasta criada pelo próprio teste.

Entregue em português o contrato final, os arquivos, testes e limitações. Pare para revisão sem marcar o roadmap, sem commit nem push da 1.2.3. Não inicie a 1.2.4.
