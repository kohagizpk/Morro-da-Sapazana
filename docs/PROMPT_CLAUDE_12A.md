# Complemento ao Prompt 12 · Permissões no Linux durante a 1.1e.1

A Chefe autoriza uma exceção pontual ao Prompt 12. Leia RULES.md, ARCHITECTURE.md, ROADMAP.md, docs/PROMPT_CLAUDE_12.md e o roteiro atual. Confira git status -sb. Preserve o diagnóstico e os demais arquivos em andamento. Não toque em docs/DECISAO_HOSPEDAGEM_E_WEB.md.

## Decisão e limites

Implemente no Tauri uma resposta aos pedidos de mídia do diagnóstico somente no Linux em desenvolvimento. O main.rs ainda não registra tratador. Confira a API de tauri 2.13.1 e wry 0.58.2 no Cargo.lock e nas fontes locais. Prefira Builder::on_permission_request. O evento pode ser síncrono e fornecer só a WebView e o tipo. Não bloqueie a thread GTK esperando JavaScript ou outra chamada à WebView.

- Compile o tratador e qualquer comando auxiliar apenas no Linux em desenvolvimento. Exclua builds empacotados inclusive debug com custom-protocol. Confira as condições reais do Tauri. Não mude Windows, CSP, capacidades gerais, dependências, servidor ou versões.
- Use somente a janela main, com origem de desenvolvimento exatamente http://127.0.0.1:1420. Confira a origem do invocador usando dados confiáveis do Tauri. Não aceite uma URL declarada pelo frontend. Impeça que iframes, navegação ou outra janela aproveitem a autorização. Se não conseguir delimitar com segurança, mantenha a recusa e explique o limite.
- O botão de teste abre uma confirmação clara para um único recurso. Ofereça “Cancelar” e “Permitir uma vez”. Negar, fechar ou voltar não deve iniciar captura. Sem autorização permanente, genérica ou ao entrar na tela. Preserve o seletor de fonte do sistema. Mantenha getDisplayMedia ligado ao gesto do usuário, sem perder a ativação por esperar IPC. Se necessário prefira uma confirmação nativa por pedido.
- Conceda somente o recurso solicitado e confirmado naquela tentativa (Microphone, Camera ou DisplayCapture, só vídeo para tela). Não permita pedidos combinados, desconhecidos ou inesperados. Não use Allow incondicional. Confira a classificação de tela do wry nesta versão. Se ambígua, registre a limitação. Não contorne recusas do sistema.
- Se usar estado temporário, vincule-o à tentativa, janela e tipo. Consuma uma única vez e invalide ao cancelar, expirar, navegar, sair, falhar ou concluir, inclusive quando a WebView reutilizar uma decisão sem disparar o callback. Evite concorrência e permissões residuais. Preserve a parada de trilhas tardias e a limpeza do Prompt 12.
- Diferencie no diagnóstico se o pedido chegou ao Rust, a decisão tomada e o resultado da captura, sem registrar conteúdo, identificadores, URLs privadas ou nomes. Não atribua a causa exclusivamente ao tratador sem evidência. Se falhar antes do callback, investigue e relate sem ampliar permissões.

## Entrega

Adicione testes simulados da política, incluindo recusa, tipo incorreto, janela/origem inválida, cancelamento e repetição. Rode testes Rust pertinentes, npm run typecheck, npm run test:desktop, npm run test:server, npm run build e git diff --check. Verifique a exclusão na produção. Não acione dispositivos reais da criadora. Use somente simulações e ambientes isolados.

Atualize docs/TESTE_1_1E_1.md para distinguir a confirmação do app do seletor do sistema. Oriente testar recusa e depois aceite do microfone, parar, câmera e tela em janela vazia. Preserve resultados anteriores como histórico e deixe novos testes reais pendentes. Relate o que mudou e os limites. Sem commit, push, marcação do roadmap ou início da 1.1e.2.
