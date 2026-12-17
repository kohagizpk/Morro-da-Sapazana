# Prompt 23 · 1.2.5 · Manutenção da API local e primeiros passos

Você é o Programador do Morro da Sapazana. A criadora usa Artix Linux e Windows em dual boot e precisa de comandos simples em português. A Chefe já publicou a 1.2.4 no commit 8c1ad7a. Confira git status -sb e git log -3 --oneline. Leia RULES.md, ARCHITECTURE.md, ROADMAP.md e a seção de publicação de docs/PENDENCIAS.md. Preserve todas as mudanças alheias, inclusive este prompt, o roadmap e a proposta local docs/DECISAO_HOSPEDAGEM_E_WEB.md.

Execute somente a 1.2.5. Entregue uma API local previsível e instruções reproduzíveis para um novo colaborador. Sem alterar o desktop, as migrações, a política de senha, a autenticação ou o modelo de dados. Sem novas dependências, hospedagem, CI, formatadores, canais ou WebSocket.

## API

1. Reproduza primeiro os casos relevantes com testes no servidor. Em apps/server/src/app.ts use setNotFoundHandler para devolver 404 com somente {"erro":"Rota não encontrada."} em rotas desconhecidas. Nunca ecoe a URL, a query ou o corpo. Preserve as respostas próprias das rotas existentes, incluindo 404 de convites.
2. Aplique X-Content-Type-Options: nosniff às respostas da aplicação com um hook do Fastify, inclusive erros e 404. Verifique a ordem com o CORS e os preflights. Não altere a lista de origens nem os cabeçalhos de cache existentes.
3. Configure requestTimeout e connectionTimeout finitos no Fastify. Confira os tipos e o comportamento da versão instalada. Escolha valores em milissegundos adequados à API JSON local, explique a diferença e confira a interação com headersTimeout e keepAliveTimeout. Teste usando o servidor efetivo. Não reduza globalmente os tempos a poucos milissegundos para testar. Registre que proxy e conexões persistentes serão reavaliados nas etapas correspondentes.
4. Em apps/server/src/server.ts unifique a limpeza ao receber SIGINT, SIGTERM ou falhar ao escutar. Uma segunda solicitação não deve fechar o banco duas vezes. Trate rejeição de app.close(), preserve saída de erro quando necessário e evite revelar segredos. Não instale um tratador global que ignore erros e continue executando em estado incerto. Preserve 127.0.0.1, porta 3000 e o aviso de porta ocupada.

## Primeiros passos

- Crie README.md na raiz, em português, com finalidade, estágio atual, recursos disponíveis, requisitos para Linux e Windows, instalação na raiz, comandos de desenvolvimento em dois terminais, /health, testes, compilação e encerramento. Confira os comandos nos scripts reais e a licença em LICENSE. Diferencie execução local com banco persistente do teste isolado em docs/TESTE_1_2_4.md. Não inclua dados pessoais, caminhos absolutos ou promessas de compatibilidade ainda não testada.
- Configure .nvmrc com 26.15.0 e engines.node na raiz com a faixa conservadora >=26.15.0 <27. Explique que essa é a linha adotada e testada pelo projeto. Não afirme que versões anteriores necessariamente falham. Sincronize apenas os metadados necessários do package-lock.json. Não atualize dependências nem libere scripts de instalação bloqueados.

## Critérios para revisão

- Use Fastify inject, dados fictícios e bancos temporários. Para testes de processo, use cópia isolada e portas livres ou rede privada. Nunca abra o banco pessoal, interrompa processos alheios ou envie pedidos a uma porta sem confirmar a instância. Teste 404 genérico e de convite, nosniff em sucesso e erro, preflight, prazos, encerramento normal, sinal repetido, falha simulada de fechamento e porta ocupada. Explique os limites de sinais no Windows.
- Rode npm run typecheck, npm run test:server, npm run test:desktop, npm run build e git diff --check. Confira a instalação com npm ci numa cópia temporária limpa se possível. Registre o nome de qualquer teste que falhar antes de repetir.
- Escreva docs/TESTE_1_2_5.md com um teste rápido copiável, resultado esperado, limitações e limpeza restrita aos arquivos dessa execução. Informe arquivos alterados, decisões e resultados em português. Sem marcar o roadmap, commit ou push. Aguarde a revisão da Chefe.
