# Prompt 25 · 1.3.1 · Canais de texto na API

Você é o Programador. Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, README.md e docs/PENDENCIAS.md. Confira git status -sb e git log -3 --oneline. Preserve as mudanças da Chefe no roteiro da 1.2.6 e no roadmap, este prompt e a proposta local docs/DECISAO_HOSPEDAGEM_E_WEB.md. Não faça commit nem push.

## Uma tarefa

Implemente só a 1.3.1 em apps/server e packages/shared. Reutilize os padrões de servidores e convites, a autenticação e os erros atuais. Mantenha intactos os contratos existentes. Sem interface, voz, mensagens, WebSocket, cargos, edição ou exclusão de canais. Sem dependências novas.

## Contrato

- GET /servers/:serverId/channels devolve 200 com { channels: [...] } para donos e membros. Servidores novos e antigos começam com uma lista vazia. Não crie canal automático nesta etapa.
- POST /servers/:serverId/channels aceita somente { name } do dono e devolve 201 com { channel }. Cada canal contém somente id, serverId, name e createdAt. Use UUID gerado no servidor e data ISO como nos servidores. Defina tipos e validação compartilhados.
- Nome de 1 a 64 pontos de código após trim, em uma linha, com acentos e emojis. Reaproveite as restrições Unicode do nome de servidor. Preserve a grafia. Não acrescente # ao nome. Nome idêntico após limpeza no mesmo servidor dá 409. Diferencie maiúsculas de minúsculas nesta etapa. Permita o mesmo nome em servidores distintos.
- Verifique a conta pela sessão. Sessão ausente, vencida, inválida ou conta apagada dá 401. UUID malformado ou corpo inválido dá 400. Respeite o limite de corpo e o formato de erro existentes. Para servidor inexistente, não membro ou membro tentando criar, responda com o mesmo 404 sem expor dados. Verifique permissão antes de revelar duplicidade. Não aceite IDs ou permissões pelo corpo.
- Use uma migração Drizzle nova, sem alterar as antigas. Garanta vínculo com o servidor por chave estrangeira e unicidade por servidor e nome no SQLite. Garanta permissão e escrita de forma atômica. Só o conflito esperado vira 409. Erros internos continuam 500. Liste por createdAt e depois id, ambos crescentes. Evite consultar canais de outros servidores.

## Provas e entrega

Use app.inject, banco temporário e dados fictícios. Não abra porta nem consulte o banco pessoal. Teste migração de banco anterior com contas, servidores, vínculos e convites preservados. Cubra dono, membro por convite, terceiro e dois servidores. Confira respostas, isolamento, limites de nome, Unicode inválido, chaves extras, autenticação, falha de banco, empate de horários, persistência após reabrir e duas criações concorrentes do mesmo nome com um único sucesso. Não dependa da ordem de UUIDs aleatórios.

Crie docs/TESTE_1_3_1.md com comandos para a raiz, resultados esperados e limpeza automática. Rode npm run typecheck, npm run test:server, npm run test:desktop, npm run build e git diff --check. Confira se os arquivos novos introduzem avisos do Biome. Não reformate código alheio. Informe resultados, arquivos e limitações. Pare para revisão sem marcar a 1.3.1 nem começar a 1.3.2.
