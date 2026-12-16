# Prompt 11 — 1.1c.7 · Validações compartilhadas

Claude, implemente somente a 1.1c.7 do ROADMAP.md, correspondente à pendência 07. O objetivo é remover regras duplicadas sem mudar o que a pessoa vê ou o que a API aceita e devolve.

## Antes de editar

Leia RULES.md, ARCHITECTURE.md, ROADMAP.md e docs/PENDENCIAS.md. Confira git status -sb -uall e git log -3 --oneline. A base esperada é 3e9f2d7. A Chefe já ajustou os três últimos documentos e criou este prompt e docs/TESTE_1_1C_7.md. Preserve essas mudanças. Deixe docs/DECISAO_HOSPEDAGEM_E_WEB.md intacto e fora do Git. É histórico, não uma tarefa.

Compare apps/desktop/src/validacao.ts, api.ts e componentes/FormularioCredenciais.tsx com apps/server/src/auth/credenciais.ts, cadastro.ts, login.ts e token.ts. Confira os testes, os manifests dos workspaces, os tsconfig e como as aplicações são executadas. Registre os resultados dos testes antes da mudança.

## Implementação

1. Use o workspace existente @sapazana/shared em packages/shared. Exporte uma API pequena de regras puras e tipos de dados comuns aos dois lados. Declare a dependência local nas duas aplicações e mantenha um único package-lock.json na raiz. Não traga React, Tauri, Node, Fastify, SQLite, Argon2 ou configuração de ambiente para o módulo compartilhado.
2. Centralize o formato de UUID atual sem apertar a regra, o nome de entrada ASCII de 3 a 32 letras, números ou sublinhado, o nome canônico em minúsculas recebido da API e os limites da senha de cadastro. Compartilhe tipos como credenciais quando os formatos forem realmente iguais. Preserve as interfaces consumidas pelo restante do projeto.
3. Remova só espaços externos do nome. Valide o ASCII antes de converter no servidor. O desktop mantém a caixa digitada no envio. Recuse Kai. Não aceite @ como parte do login. Preserve o caminho de hash fictício e o 401 genérico quando o formato do nome for inválido no login.
4. Cadastro conta 15 a 128 pontos de código Unicode, sem cortar, normalizar ou aparar a senha. Preserve a rejeição de Unicode malformado no servidor e no cadastro do desktop. O formulário de login exige apenas senha preenchida. Mantenha validação de corpo e segurança no servidor e validação das respostas no desktop. Preserve mensagens, estados HTTP, JWT, CORS, CSP, banco, migrações, visual e permissões.
5. Garanta que Vite, os testes TypeScript com Node, o servidor em desenvolvimento e o JavaScript compilado resolvam o mesmo pacote. Prefira uma solução ESM simples, compatível com os comandos atuais, sem dependências externas novas. Evite caminhos que só funcionam na máquina da criadora. Se houver compilação do shared, organize sua execução automática antes dos consumidores, inclusive após instalação limpa.
6. Documente como levar o módulo compartilhado com o servidor portátil. Não dependa de links de workspace apontando para fora da pasta distribuída. Não gere um novo ZIP público nesta tarefa.

## Verificação

- Acrescente regressões que comparem as regras nos dois consumidores com resultados esperados explícitos. Cubra limites 2/3/32/33, Kai, " KAI ", @, acento, hífen, UUID inválido, nome canônico inválido, senhas 14/15/128/129 com emoji, espaços, sequência Unicode quebrada e login com senha curta. Não remova cobertura anterior.
- Use uma cópia temporária limpa feita com fontes versionáveis e os novos arquivos necessários. Nunca leia, copie ou altere o banco pessoal, nem contate serviços que já estejam na porta 3000. Use bancos temporários e Fastify inject. Não pare processos de terceiros.
- Na cópia limpa, rode npm ci, npm run typecheck, npm run test:desktop, npm run test:server e npm run build. Teste também a resolução a partir de uma pasta isolada com o servidor compilado e apenas os arquivos e dependências de produção. Verifique cadastro, login e /auth/me com dados fictícios. Se houver ambiente Windows, valide o pacote isolado lá. Indique testes de Wine separadamente. Se não houver, registre a pendência sem afirmar compatibilidade.
- Rode git diff --check no projeto. Confira os arquivos novos e o lockfile. Relate os arquivos alterados, decisões, comandos, totais antes e depois, falhas, testes pulados e o que ficou para a criadora. Use linguagem simples e não exponha tokens ou senhas.

Não marque o roadmap ou a pendência 07, não faça commit nem push e não inicie o laboratório de mídia, perfil, hospedagem ou qualquer tarefa futura. Pare para revisão da Chefe.
