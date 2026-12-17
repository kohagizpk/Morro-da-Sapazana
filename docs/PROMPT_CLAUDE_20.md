# Prompt 20 · 1.2.2 · Meus servidores no desktop

Após publicar a 1.2.1, leia RULES.md, ARCHITECTURE.md, ROADMAP.md, docs/TESTE_1_2_1.md, docs/visual-v3/README.md e veja docs/visual-v3/chat-v3.png. Confira o Git e preserve alterações alheias, inclusive docs/DECISAO_HOSPEDAGEM_E_WEB.md. Faça só a 1.2.2. Limite as alterações ao desktop, testes e roteiro. Sem dependências novas, alterações de API, banco, permissões, CSP, Rust ou mídia.

## Interface

- Decisão da criadora após o teste. Mostre servidores somente como bolinhas na faixa esquerda de 74 px. Use nome acessível e dica com posição para homônimos. Preserve o marcador roxo, o botão + e a seleção por ID.
- A coluna de 206 px exibe o nome do servidor ativo, as seções de texto e voz e o perfil no rodapé. Abra o primeiro servidor por padrão. Até a integração, deixe as seções vazias. Em largura pequena, mova as seções para a visão geral. Mantenha conta, saída, temas e teclado acessíveis.
- Lista vazia confirmada pelo servidor deve mostrar “Você ainda não participa de nenhum servidor” e “Criar servidor”. Distinguir carregamento, erro com nova tentativa e lista vazia. Na seleção, mostre o nome real, data de criação e condição de dono ou membro. Nada de conversas, usuários, canais, presença ou ações fictícias. Convites ficam para 1.2.3 e 1.2.4.
- Formulário com rótulo, contador Unicode e validação compartilhada de nome. Enter confirma, Escape cancela antes do envio, foco volta ao acionador ao cancelar. Impeça envio duplo. Em sucesso, selecione o servidor criado. Trate nomes repetidos como comunidades distintas, inclusive para teclado e leitor de tela. Use ID para seleção e uma forma de distinguir homônimos, como posição na lista.

## Integração

- Reutilize o cliente, a sessão em memória e os tipos de @sapazana/shared. Consulte GET /servers e envie somente { name } por POST /servers. Valide respostas em execução. Mantenha a ordem da API por createdAt e id. Nunca use nome como chave. Sem polling. Uma resposta antiga da listagem não pode apagar uma criação confirmada.
- Preserve expiração, saída offline e troca de conta. Cancele requisições pendentes, ignore respostas antigas e limpe a lista, a seleção e o rascunho ao sair. Token privado no gerenciador. Somente o tema persiste no cliente. Trate 401 como fim da sessão. Uma falha ao carregar servidores deve manter disponíveis Minha conta e Sair.
- Um POST sem resposta pode ter criado o servidor. Avise sobre a incerteza e ofereça atualizar a lista antes de tentar criar de novo. Nunca repita o POST automaticamente nem deduza sucesso apenas pelo nome.

## Verificação

- Testes automatizados com dados fictícios e integração com o servidor isolado e banco temporário. Não abra o banco pessoal. Confira duas contas, isolamento, homônimos, nome com emoji, limites 64/65, nome invisível, clique duplo, resposta atrasada, rede interrompida, reabertura, sessão vencida, perfil e saída. Teste ambos os temas, Tab, Enter, Escape, nomes longos e janela estreita. Compare com a referência e entregue capturas sem dados pessoais.
- Rode npm run typecheck, npm run test:desktop, npm run test:server, npm run build e git diff --check. Prepare docs/TESTE_1_2_2.md com comandos copiáveis, banco temporário, resultados e limpeza. Diferencie Chromium, Tauri Linux e Windows. Não pare processos de terceiros.
- Relate arquivos, decisões, testes e limitações. Pare para revisão sem marcar roadmap, commit ou push da 1.2.2.
