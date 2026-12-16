# Prompt 12 · Diagnóstico local de mídia no Tauri (1.1e.1)

Leia RULES.md, ARCHITECTURE.md, ROADMAP.md e a pendência 17 de docs/PENDENCIAS.md. Confira git status -sb. Comece apenas após o commit da 1.1c.7. Preserve docs/DECISAO_HOSPEDAGEM_E_WEB.md fora do Git. Não altere arquivos alheios à tarefa.

## Objetivo

Implemente só a 1.1e.1 em apps/desktop. Precisamos descobrir o que a WebView realmente permite testar antes de escolher componentes nativos. A Live final deve transmitir o aplicativo sem devolver ao espectador a voz que chegou pela chamada. Este diagnóstico sozinho não prova esse isolamento.

- Crie um acesso discreto “Diagnóstico de mídia” na entrada, sem login nem servidor, apenas em desenvolvimento dentro do Tauri. Use import.meta.env.DEV e detecção do Tauri. Isole o módulo para que o código e o atalho desapareçam da compilação de produção. Preserve a entrada, os dois temas e o teclado.
- Separe em cada linha a presença da API, se houve tentativa e o resultado observado. Mostre contexto seguro, WebRTC (RTCPeerConnection), microfone, câmera, compartilhamento de tela, enumeração de dispositivos e seleção de saída (setSinkId). Marque recursos apenas detectados como não testados. Ausência na WebView não prova ausência no sistema.
- Ao abrir, inspecione somente a presença das APIs. Anote manualmente sistema e Wayland ou X11 no roteiro. Não adivinhe pelo navegador. Não peça permissões, enumere dispositivos ou inicie mídia automaticamente.
- Ações separadas para listar dispositivos (apenas contagens), testar microfone com medidor local sem retorno nos fones, câmera com prévia muda e tela com prévia muda. Para a tela solicite apenas vídeo por enquanto. Informe que o áudio isolado fica para 1.1e.2 e 1.1e.3. Nunca use a mistura dos fones. Para WebRTC e saída, só detectar e explicar o que ainda falta testar.
- Uma captura por vez, após clique explícito. Mostre indicador de captura e botão Parar. Diferencie trilha aberta de sinal observado, silêncio de erro e ausência de API de recusa ou cancelamento. Se não puder distinguir a causa, diga isso. Não trate um pedido de permissão como sucesso.
- Ao parar, voltar, fechar, perder a fonte ou falhar, libere todas as trilhas, prévias, medidores, contexto de áudio, eventos e timers. Se a permissão chegar depois de sair, pare a trilha imediatamente. Evite duplicações no StrictMode. Não retome captura sozinho.
- Não grave, envie, persista ou registre mídia, nomes de janelas, identificadores ou rótulos de dispositivos. Não abra conexões externas. Não altere servidor, banco, sessão, permissões gerais, CSP ou dependências. Se faltar suporte nativo, registre o limite. Não implemente chamadas, captura nativa, perfil ou acesso remoto.

## Verificação e entrega

1. Adicione testes com recursos simulados para ausência de API, sucesso, recusa, interrupção, limpeza e resultado atrasado. Não acione dispositivos físicos nem aceite permissões pela criadora.
2. Rode npm run typecheck, npm run test:desktop, npm run test:server, npm run build e git diff --check. Confirme que o acesso e o módulo não estão nos artefatos de produção. Use só bancos temporários e ambientes isolados.
3. Crie docs/TESTE_1_1E_1.md em português simples com comandos na raiz, como abrir, negar, permitir, parar, voltar e conferir indicadores. Use uma janela sem dados privados. Inclua tabela de resultados para Wayland, X11 e Windows. O ZIP comum de produção não serve para testar esta tela.
4. Relate arquivos, resultados, limitações e testes manuais pendentes. Diferencie simulação de teste real. Não marque o roadmap ou a pendência 17. Sem commit ou push desta tarefa. Pare antes da 1.1e.2.
