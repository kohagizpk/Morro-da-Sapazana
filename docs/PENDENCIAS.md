# Correções e riscos do Morro da Sapazana

Revisão da versão local 1.1c.5. A [validação da 1.1c.6](TESTE_1_1C_6.md) foi concluída no Linux e no Windows. Resolver uma caixa por vez e registrar o teste antes de marcá-la.

## Entrada e conta

- [x] **01 · Consultas ao alternar janelas.** A sessão ativa espera 30 segundos desde a última confirmação antes de consultar de novo ao receber foco. O prazo local é verificado sempre. Testes de relógio controlado e Tauri no Linux com o servidor desligado confirmaram a diferença antes e depois do intervalo. [Roteiro atualizado](TESTE_1_1C_5.md).
- [x] **02 · Desmontagem.** O aplicativo cancela a consulta e o temporizador e elimina a sessão sem emitir aviso de saída. Teste automatizado com limpeza repetida, resposta atrasada e remontagem do gerenciador.
- [x] **03 · Título da janela.** HTML e Tauri já abrem com “Morro da Sapazana”. Removidos o comando, a permissão e o aviso de erro. Conferido no navegador e no Tauri Linux.
- [x] **04 · Indicador de verificação.** Os dois ícones receberam animação. Conferido no Chromium com resposta atrasada e com movimento reduzido, que mantém o indicador estático.
- [x] **05 · Bloqueio por tentativas (429).** Com prazo válido, o botão mostra a contagem e bloqueia o envio. O aviso persiste durante a edição. Sem prazo válido, há orientação sem inventar duração. Teste no Chromium com resposta simulada, Enter, edição, troca de tela e desbloqueio.
- [x] **06 · Validação do desktop.** Testes unitários para limites de nome e senha, K, @, espaços, emoji, Unicode inválido e diferenças entre login e cadastro.
- [ ] **07 · Compartilhar regras e tipos antes do perfil.** Centralizar UUID, limites de senha de cadastro e regras comuns de nome em `packages/shared`. Distinguir entrada com maiúsculas do nome canônico da API. Validar ASCII antes da conversão. Manter validação no servidor e testar o pacote Windows.
- [x] **08 · Recuos do relógio.** Margem de 5 segundos apenas para a emissão (iat). Testes com relógio controlado aceitaram 1 e 5 segundos e recusaram 6. A duração assinada continua em 900 segundos e a validação de expiração e início de validade não mudou.
- [ ] **09 · Conferir foco no WebKitGTK de distribuições LTS.** Já substituímos os três seletores :has() por :focus-within e data-erro. O teste no Chromium confirmou o destaque do campo com erro e do botão de mostrar senha. Falta validar especificamente no WebKitGTK antigo, nos dois temas.
- [ ] **10 · Medir o ganho do WebP transparente.** Comparar o PNG de 2.061.463 bytes com WebP no app. Manter o original em `docs/visual-v3`. Conferir transparência, bordas, detalhes do gato e abertura nos dois sistemas. Medir tamanho e memória separadamente. Os dois PNGs atuais têm o mesmo identificador de conteúdo no Git.

## Antes dos servidores

- [x] **11 · Integridade das relações.** O Node 26.15.0 já ativava as chaves estrangeiras. A configuração agora é explícita antes das migrações. Duas conexões com banco temporário rejeitaram vínculos órfãos e respeitaram ON DELETE CASCADE.
- [x] **12 · Compilação do servidor.** O build limpa apenas apps/server/dist antes de compilar e os testes usam o mesmo comando. Um arquivo JS obsoleto de teste foi removido e a execução do servidor compilado foi validada.
- [ ] **13 · Rever a ordem do editor de perfil.** Antes da 1.1d.2, decidir com a criadora se vale antecipar 1.2 e 1.3 para conversar mais cedo. A alternativa mantém nome, @ e bio primeiro e adia foto, banner e recorte. A ordem atual continua valendo até a decisão.

## Publicação e sessões longas

- [ ] **14 · Configurar ambientes na 1.5.** Revisar `HOST`, `PORT` e `JWT_SECRET` no servidor e `VITE_API_URL` no desktop. Manter o segredo só no servidor. Preservar o padrão local. Conferir URL de produção, CORS e `connect-src` da CSP no aplicativo compilado.
- [ ] **15 · Testar limites atrás do proxy da hospedagem.** Identificar como o provedor encaminha o IP e definir `trustProxy` conforme a infraestrutura. Testar com dois IPs distintos que o bloqueio de um não afeta o outro e que cabeçalhos não confiáveis não mudam a identidade do cliente.
- [ ] **16 · Planejar renovação antes das chamadas.** Testar sessão acima de 15 minutos, reconexão, revogação e saída. Avaliar renovação silenciosa com rotação e, se houver persistência aprovada, cofre nativo no Linux e Windows. Manter a sessão atual apenas em memória até essa decisão.

## Mídia e reprodução em grupo

- [ ] **17 · Provar áudio e captura antes da 1.5.** Priorizar a Live com som sem retorno da chamada. Depois testar câmera, troca de saída e permissões em cada WebView.
  - **Experimento inicial no Linux.** Em um PipeWire isolado, dois tons simularam jogo (440 Hz) e voz recebida (880 Hz). Os fones virtuais receberam os dois tons e a saída da Live recebeu só o de 440 Hz. O teste não usou dispositivos reais, Tauri ou rede.
  - [ ] **17a** No Linux, compartilhar um aplicativo com áudio e reproduzir simultaneamente a voz recebida pelo Sapazana nos mesmos fones. Com o microfone do transmissor mudo, quem assiste deve ouvir o aplicativo e nunca a própria voz. Repetir com microfone aberto e fones, verificando que a voz do transmissor chega uma única vez.
  - [ ] **17b** Repetir no Windows, registrando versão, método de captura e limitações. Verificar fontes com subprocessos.
  - [ ] **17c** Validar entre dois computadores, nos dois sentidos. Com o aplicativo em silêncio e a chamada ativa, confirmar silêncio na trilha da Live. Fechar o aplicativo ou trocar a saída não pode fazer a Live capturar a chamada. Testar tela inteira e janela, Linux Wayland e X11.

- [ ] **18 · Validar o YouTube na 2.7b.** Testar o player oficial em Linux e Windows compilados com vídeo incorporável e vídeo restrito. Registrar origem efetiva, `Referer`, CSP e eventuais erros 150/153 separadamente. Avaliar requisitos oficiais de identificação e permissões mínimas antes de alterar a CSP ou considerar servidor HTTP local. Prever mensagem e abertura externa quando a incorporação for indisponível.
