# Prompt 26 · 1.3.2 · Canais de texto no desktop

Você é o Programador. Execute somente a 1.3.2. Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, README.md, docs/PENDENCIAS.md e docs/TESTE_1_3_1.md. Confira git status -sb e git log -3 --oneline. A 1.3.1 passou no Ubuntu e Windows no commit 9a961f4. Preserve este prompt, a proposta local docs/DECISAO_HOSPEDAGEM_E_WEB.md e o trabalho alheio.

## Experiência

- Examine TelaServidores.tsx e index.css. Hoje Canais aparece na coluna lateral e nos detalhes para janela estreita. Mantenha uma só lista visível e acessível por vez, com estado único e uma única busca por abertura do servidor. Em janela estreita, garanta um caminho claro para voltar à lista após selecionar um canal.
- Preserve a faixa só com as bolinhas dos servidores, os temas claro e escuro, o destaque roxo, Minha conta, Sair e Convites. Na coluna ao lado, mostre os canais de texto reais sob o nome do servidor. Preserve a seção de voz vazia. Não duplique a lista de servidores.
- Ao abrir um servidor, mantenha os detalhes e o acesso aos convites. Mostre carregamento, lista vazia, erro com Tentar novamente ou lista na ordem da API. Ofereça atualização manual para membros verem canais recém-criados, sem consultas periódicas.
- Cada canal é um botão com ícone de hash decorativo, nome legível, foco visível e estado selecionado acessível. Selecione pelo UUID. Ao selecionar, mostre o nome do canal na área principal e permita voltar aos detalhes. Sem mensagens fictícias, campo de envio, WebSocket ou chamada. Trate textos longos e emojis sem quebrar a largura.
- Só o dono vê o botão + ao lado de Canais de texto, com nome acessível Criar canal de texto. Diferencie do + de servidor. Formulário com rótulo, contador por pontos de código, erro junto ao campo, Enter para enviar, Escape para cancelar antes do envio e retorno de foco. Use a validação de @sapazana/shared e preserve a grafia. Não acrescente # ao valor enviado. Em sucesso mostre o canal uma vez, visível e selecionado.

## Dados e falhas

- Reutilize api.ts, sessao.ts e os padrões de servidores e convites. GET e POST /servers/:serverId/channels conforme a 1.3.1. Valide UUIDs antes de montar a URL, status, formato e serverId de cada canal recebido. Não aceite IDs repetidos ou canais de outro servidor. Mantenha o token no gerenciador. Sem armazenamento de canais, credenciais ou rascunhos em disco.
- Impeça envio duplo e não repita POST automaticamente. Em 409 preserve o nome para correção. Em 401 aplique o fluxo de sessão existente. Em 404 retire os dados sem acesso e permita atualizar servidores. Trate falhas de rede e demais erros no padrão atual. Se o resultado da criação for incerto, exija atualização bem-sucedida da lista antes de liberar novo envio.
- Ao trocar de servidor, sair, expirar ou trocar de conta, limpe os dados correspondentes e ignore respostas antigas, inclusive na sequência A, B, A. Uma leitura antiga não pode apagar uma criação confirmada. Trocar tema preserva seleção e formulário. Não altere servidor, banco, permissões, CSP, Rust, dependências nem workflow.

## Verificação

- Acrescente testes de API, estado e integração isolada. Cubra dono, membro via convite, dois servidores, lista vazia, criação, conflito, limites Unicode, resposta inválida, atraso, clique duplo, falha de atualização após criação incerta, sessão recusada e troca de conta. Confira que membro lista o canal após atualizar e não vê ação de criar.
- Use contas fictícias, banco temporário e API isolada. Nunca abra o banco pessoal ou encerre processos alheios. Confira os dois temas, teclado, 320 px e 1024 × 720, lista longa, retorno aos detalhes, convites e perfil. Separe o que foi testado no navegador, Tauri e Windows. Nenhum segredo nas capturas.
- Crie docs/TESTE_1_3_2.md com comandos copiáveis na raiz, preparação isolada, resultado esperado e limpeza. Rode npm run typecheck, npm run test:server, npm run test:desktop, npm run build e git diff --check. Confira o Biome nos arquivos tocados sem reformatação geral.
- Entregue relatório com arquivos, resultados e limitações. Pare para teste da criadora e revisão da Chefe sem marcar o roadmap, sem commit, sem push e sem iniciar a 1.3.3.
