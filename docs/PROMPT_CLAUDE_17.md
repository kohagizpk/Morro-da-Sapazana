# Prompt 17 · 1.1d.1 · Perfil de texto no servidor

Após publicar a 4b, leia RULES.md, ARCHITECTURE.md, ROADMAP.md e docs/PENDENCIAS.md. Confira o Git e preserve alterações alheias, inclusive docs/DECISAO_HOSPEDAGEM_E_WEB.md. Execute só a 1.1d.1. Sem alterações no desktop, mídia, imagens, hospedagem ou dependências novas.

## Contrato

- Use o UUID imutável da sessão como identidade. O @ público é o próprio username do login. O cliente enviará o nome sem @. Reutilize packages/shared e a mesma validação do cadastro, com trim e validação ASCII antes de converter para minúsculas.
- Crie migração incremental Drizzle. Para contas existentes e novas, inicialize displayName com o username canônico e bio com texto vazio. Depois disso, mudar o username sozinho preserva o nome de exibição. Mantenha UUID, data, hash e unicidade. Não reescreva migrações publicadas.
- Preserve os contratos de cadastro, login e GET /auth/me. Crie GET e PATCH /auth/me/profile, com resposta 200 { profile: { username, displayName, bio } }. Reutilize a autenticação Bearer, sem cache. Consulte e atualize somente a conta da sessão. Nunca aceite um ID no corpo. Sem dados sensíveis em respostas ou logs.
- PATCH parcial, pelo menos um campo permitido. Rejeite chaves extras, tipos incorretos, null e listas sem coerção ou remoção silenciosa. Nome de exibição de 1 a 64 pontos de código após trim, uma linha, aceita acentos, emoji e repetições. Bio de 0 a 500 pontos de código, aceita quebras de linha e pode ser apagada com texto vazio. Texto simples, sem interpretar HTML. Rejeite Unicode malformado e controles indevidos. Centralize os limites compartilhados.
- Atualização atômica. Preserve UNIQUE no banco mesmo em concorrência. Use 409 para @ ocupado, 400 para campos inválidos, 401 para sessão inválida ou conta ausente. Não transforme erros internos em conflito. Ajuste CORS para PATCH mantendo as origens e demais restrições. Preserve a sessão por UUID e o prazo original.

## Evidências

- Use Fastify inject, dados fictícios e bancos temporários. Nunca abra o banco pessoal. Teste migração de conta antiga, cadastro novo, persistência após reabrir o banco, atualização parcial, limites Unicode, bio vazia, conflitos inclusive por caixa e concorrência, ausência de alteração parcial, tentativa de editar outra conta, sessão inválida e preflight.
- Confirme que a sessão existente vê o novo @, que o login antigo falha logo após a troca e o novo funciona com a mesma senha e UUID. Verifique compatibilidade com o desktop atual.
- Rode npm run typecheck, npm run test:server, npm run test:desktop, npm run build e git diff --check. Documente como repetir sem banco pessoal em docs/TESTE_1_1D_1.md. Relate arquivos, comandos, resultados e limites em português. Pare para revisão sem marcar o roadmap, sem commit ou push e sem começar a 1.1d.2.
