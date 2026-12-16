Você é o Programador do Morro da Sapazana. Trabalhe somente na tarefa 1.1c.1. A criadora aprovou o protótipo v3. Leia RULES.md, ARCHITECTURE.md, ROADMAP.md e docs/visual-v3/README.md. Abra as imagens entrada-v3.png e entrada-clara-v3.png da mesma pasta antes de editar. Confira git status e preserve as alterações da Chefe, os documentos e os arquivos da criadora.

## Objetivo desta entrega

Transformar a janela vazia do Tauri na base visual da entrada. A 1.1c.2 trará os campos de login. Nesta etapa entregue a arte, o texto de boas-vindas, a estrutura reutilizável para o formulário e o seletor de temas funcionando.

1. Trabalhe em apps/desktop com React, TypeScript estrito e o CSS/Tailwind existente. Preserve a troca de título do Tauri após a montagem do React e o aviso em caso de erro. Mantenha CSP, permissões e scripts. Não inicie o servidor para exibir esta tela.
2. Reproduza a composição aprovada. À esquerda, título tipográfico em duas linhas, fundo de papel, retícula e o gato de docs/visual-v3/gato-pet-v3.png. Copie o mascote para os assets do desktop, preservando transparência e proporção. Não redesenhe nem recolora. Não empacote as imagens de referência no app. À direita, seletor no topo e bloco central com “De volta ao Morro” e “Entre para conversar com a sua galera.”. Prepare uma área de conteúdo reutilizável para o formulário futuro. Não mostre botões inativos ou conteúdo fictício.
3. Use DM Sans e Barlow Condensed 900 itálico locais, de preferência via Fontsource. Carregue apenas os estilos necessários e preserve as licenças. Use ícones de lua e sol com rótulos de texto. Instale dependências somente no workspace do desktop e preserve o lockfile único da raiz. Sem CDN, bibliotecas pesadas de UI ou animação.
4. Use variáveis CSS para as cores. Ofereça apenas Escuro e Claro, iniciando no escuro na primeira execução. Salve somente a preferência de tema localmente. Trate valor inválido ou armazenamento indisponível sem travar. Botões reais com aria-pressed, foco visível, Tab, Espaço e Enter. Respeite prefers-reduced-motion. Sem animação contínua.
5. Verifique 1024 × 720 e 1280 × 800, e redimensione a janela. Em largura pequena, adapte o painel de arte para preservar a leitura e o seletor. Evite cortes e rolagem horizontal.
6. Não implemente formulários, autenticação, perfil, servidores, chamadas ou áudio. Não modifique a API, o banco ou os testes do servidor. Não copie o botão de explorar a demonstração. Não altere o roadmap, não faça commit nem push.
7. Da raiz, rode npm run typecheck, npm run build e npm run dev:desktop quando houver sessão gráfica. Teste alternância, persistência após fechar e reabrir, teclado e redimensionamento conforme docs/TESTE_1_1C_1.md. Feche apenas os processos que iniciou. Informe os arquivos alterados e o que testou, separando o que ficou pendente. Não afirme que testou Windows se não o fez.

Fale em português simples. Ao terminar, pare para revisão da Chefe. Não inicie a 1.1c.2.
