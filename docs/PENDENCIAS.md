# Correções e riscos do Morro da Sapazana

Revisão da versão local 1.1c.5. A [validação da 1.1c.6](TESTE_1_1C_6.md) foi concluída no Linux e no Windows. Resolver uma caixa por vez e registrar o teste antes de marcá-la.

## Entrada e conta

- [x] **01 · Consultas ao alternar janelas.** A sessão ativa espera 30 segundos desde a última confirmação antes de consultar de novo ao receber foco. O prazo local é verificado sempre. Testes de relógio controlado e Tauri no Linux com o servidor desligado confirmaram a diferença antes e depois do intervalo. [Roteiro atualizado](TESTE_1_1C_5.md).
- [x] **02 · Desmontagem.** O aplicativo cancela a consulta e o temporizador e elimina a sessão sem emitir aviso de saída. Teste automatizado com limpeza repetida, resposta atrasada e remontagem do gerenciador.
- [x] **03 · Título da janela.** HTML e Tauri já abrem com “Morro da Sapazana”. Removidos o comando, a permissão e o aviso de erro. Conferido no navegador e no Tauri Linux.
- [x] **04 · Indicador de verificação.** Os dois ícones receberam animação. Conferido no Chromium com resposta atrasada e com movimento reduzido, que mantém o indicador estático.
- [x] **05 · Bloqueio por tentativas (429).** Com prazo válido, o botão mostra a contagem e bloqueia o envio. O aviso persiste durante a edição. Sem prazo válido, há orientação sem inventar duração. Teste no Chromium com resposta simulada, Enter, edição, troca de tela e desbloqueio.
- [x] **06 · Validação do desktop.** Testes unitários para limites de nome e senha, K, @, espaços, emoji, Unicode inválido e diferenças entre login e cadastro.
- [x] **07 · Compartilhar regras e tipos antes do perfil.** Centralizar UUID, limites de senha de cadastro e regras comuns de nome em `packages/shared`. Distinguir entrada com maiúsculas do nome canônico da API. Validar ASCII antes da conversão. Manter validação no servidor e testar o pacote Windows.
- [x] **08 · Recuos do relógio.** Margem de 5 segundos apenas para a emissão (iat). Testes com relógio controlado aceitaram 1 e 5 segundos e recusaram 6. A duração assinada continua em 900 segundos e a validação de expiração e início de validade não mudou.
- [ ] **09 · Conferir foco no WebKitGTK de distribuições LTS.** Já substituímos os três seletores :has() por :focus-within e data-erro. O teste no Chromium confirmou o destaque do campo com erro e do botão de mostrar senha. Falta validar especificamente no WebKitGTK antigo, nos dois temas.
- [ ] **10 · Medir o ganho do WebP transparente.** Comparar o PNG de 2.061.463 bytes com WebP no app. Manter o original em `docs/visual-v3`. Conferir transparência, bordas, detalhes do gato e abertura nos dois sistemas. Medir tamanho e memória separadamente. Os dois PNGs atuais têm o mesmo identificador de conteúdo no Git.

- [ ] **Perfil no desktop** — repetir a [validação do perfil](TESTE_1_1D_2.md) no Windows, incluindo reabertura, teclado e edição em duas sessões.

- [ ] **Servidores e convites no Windows.** Repetir os roteiros de [servidores](TESTE_1_2_2.md) e [convites](TESTE_1_2_4.md) no WebView2. Conferir teclado, cópia, temas, falha de rede e isolamento entre contas.

## Antes dos servidores

- [x] **11 · Integridade das relações.** O Node 26.15.0 já ativava as chaves estrangeiras. A configuração agora é explícita antes das migrações. Duas conexões com banco temporário rejeitaram vínculos órfãos e respeitaram ON DELETE CASCADE.
- [x] **12 · Compilação do servidor.** O build limpa apenas apps/server/dist antes de compilar e os testes usam o mesmo comando. Um arquivo JS obsoleto de teste foi removido e a execução do servidor compilado foi validada.
- [x] **13 · Ordem do perfil.** O perfil em texto vem após a prova de mídia. Fotos, banner e recorte passam para a 1.6, depois do chat e da publicação do servidor. O perfil em texto foi implementado.

## Publicação e sessões longas

- [x] **Limites iniciais e privacidade local.** [Escopo, decisões e verificações](TESTE_PRIVACIDADE.md). Limites por conta para perfil, servidores, canais e exclusão. Tetos transacionais de comunidades próprias, canais e membros. Consulta de canais restrita ao vínculo.
- [ ] **Antes do piloto.** Medir e ajustar limites e paginação, definir capacidade de convites, validar credenciais e proteção contra tentativas distribuídas. Completar transferência de propriedade com aceite do sucessor, saída, remoção e banimento de membros. Validar restauração sem reintroduzir exclusões.
- [x] **Antes do histórico de mensagens.** Na 1.3.3a: membros atuais leem todo o histórico retido, retenção local de 30 dias, exclusão da conta apaga as próprias mensagens e apagar canal ou servidor apaga o histórico. Aviso atualizado antes de gravar. [Teste](TESTE_1_3_3A.md).
- [ ] **Mensagens antes de abrir a terceiros.** Incluir as mensagens próprias na cópia em JSON de Minha conta. Os avisos na interface (entrada com convite, caixa de envio e Privacidade) entraram na [1.3.3b](TESTE_1_3_3B.md). Rever a retenção de 30 dias, o limite de 30 envios por minuto e criar rotas para apagar canal e mensagem. Na 1.3.4 testar ping/pong, expiração, remoção e reconexão com os prazos reais do proxy.
- [ ] **Manutenção.** Separar o estado de canais, servidores e convites do gerenciador de sessão após estabilizar a 1.3.2. Avaliar nomes visualmente confundíveis e migração antes de mudar a comparação exata. Medir cache de CI, avaliar atualizações automáticas e resolver alertas de estilo sem alterações em massa.
- [ ] **Ferramentas de desenvolvimento.** Na revisão da 1.2.1, o npm apontou quatro alertas moderados na árvore de desenvolvimento (drizzle-kit, @esbuild-kit e esbuild). Reavaliar atualizações compatíveis e testar migrações antes de publicar. A auditoria sem dependências de desenvolvimento retornou zero alertas.

- [ ] **14 · Configurar ambientes na 1.5.** Revisar `HOST`, `PORT` e `JWT_SECRET` no servidor e `VITE_API_URL` no desktop. Manter o segredo só no servidor. Preservar o padrão local. Conferir URL de produção, CORS e `connect-src` da CSP no aplicativo compilado.
- [ ] **15 · Testar limites atrás do proxy da hospedagem.** Identificar como o provedor encaminha o IP e definir `trustProxy` conforme a infraestrutura. Testar com dois IPs distintos que o bloqueio de um não afeta o outro e que cabeçalhos não confiáveis não mudam a identidade do cliente.
- [ ] **16 · Planejar renovação antes das chamadas.** Testar sessão acima de 15 minutos, reconexão, revogação e saída. Avaliar renovação silenciosa com rotação e, se houver persistência aprovada, cofre nativo no Linux e Windows. Manter a sessão atual apenas em memória até essa decisão.

- [ ] **19 · Ambiente de hospedagem.** Confirmar versão efetiva do Node e testar os recursos usados de `node:sqlite`, Argon2id, migrações, WebSocket e reinício com atualização. Verificar a porta e o endereço exigidos pelo provedor sem mudar o padrão local.
- [ ] **20 · Backup.** Confirmar disco compatível com WAL. Restaurar uma cópia consistente fora da instância e conferir contas e histórico fictícios. Avaliar Litestream com R2 se o provedor permitir processo adicional. Não copiar somente o arquivo principal de um banco ativo.
- [ ] **21 · Autenticação e carga.** Testar WSS sem token na URL, autenticação inicial com prazo e autorização por evento. Medir logins simultâneos com Argon2id, fila limitada e limites por IP e conta. Conferir que não há credenciais nos registros.
- [ ] **22 · Privacidade.** Antes de abrir ao público, revisar LGPD, termos, política de privacidade, retenção e exclusão de conta. Informar que mensagens não têm criptografia de ponta a ponta e verificar o que ocorre com dados em backups.
- [ ] **23 · Web.** Na 1.7a, testar login com cookies de terceiros bloqueados e WSS direto com o servidor. Na 1.8, testar renovação, revogação, CSRF e cache. Conferir que somente origens autorizadas acessam a API e que prévias não usam dados reais. Separar chaves privadas de URLs públicas.
- [ ] **24 · Distribuição.** Planejar formatos Linux e Windows antes da 1.7. Distinguir assinatura do executável, assinatura das atualizações do Tauri e integridade de downloads. Testar cada pacote anunciado em uma máquina sem o ambiente de desenvolvimento. Na 1.7b, conferir que o cliente usa a API publicada sem exigir um servidor local. A 4.5 automatiza a geração.

## Mídia e reprodução em grupo

- [ ] **17 · Provar áudio e captura na 1.1e.** A [prova virtual](TESTE_1_1E_4B.md) permite seguir para o perfil. Antes de integrar a Live na Fase 2, priorizar a Live com som sem retorno da chamada. Depois testar câmera, troca de saída e permissões em cada WebView.
  - **Diagnóstico no Artix Wayland.** Microfone com sinal, prévia da câmera e captura de tela repetida confirmados. [Resultados e casos pendentes](TESTE_1_1E_1.md). Falta comprovar a separação do áudio.
  - **Experimento inicial no Linux.** Em um PipeWire isolado, dois tons simularam jogo (440 Hz) e voz recebida (880 Hz). Os fones virtuais receberam os dois tons e a saída da Live recebeu só o de 440 Hz. O teste não usou dispositivos reais, Tauri ou rede.
  - **WebRTC local no Artix com WebKitGTK 2.54.5.** Em rede isolada, `max-bundle` com vídeo em elemento separado exibiu quadros sintéticos e permitiu ida e volta de dados em três tentativas. A configuração padrão com mídia e dados juntos não abriu o canal no teste. O seletor `setSinkId` estava ausente. Repetir o experimento com áudio audível e dois PCs antes de escolher a configuração definitiva. A presença de uma API não confirma que ela funciona com dispositivos reais.
  - **Medição local no Wayland.** A criadora confirmou o isolamento do Spotify em relação ao bipe. Troca de saída verificada apenas com saídas virtuais. Antes de transmitir áudio, impedir que mudanças de fonte enviem áudio de terceiros entre as verificações periódicas. O medidor atual não comprova essa garantia. [Resultados e limites](TESTE_1_1E_2.md).
  - **X11.** No Xvfb, o medidor excluiu o bipe e liberou as ligações. Faltou ScreenCast no portal privado. Repetir em Xorg real quando disponível. Manter o vídeo X11 como não confirmado e prosseguir com a prova independente no Windows.
  - **Medição local no Windows.** No Windows 10 21H2 (build 19044), a captura por processo mediu o Spotify sem o bipe do Sapazana, parou ao fechar a fonte e incluiu juntas as abas de um navegador. O build é anterior ao 20348 indicado pela Microsoft; conferir o suporte em cada máquina. Troca de saída não informada. [Resultados](TESTE_1_1E_3.md).
  - [ ] **17e · Continuidade do áudio.** No reteste Linux houve seis esvaziamentos da fila em 2.069 blocos. Na [4b](TESTE_1_1E_4B.md), a fila do transmissor ficou sem dados por 29 a 51 ms no total em cerca de 18 s por rodada. Na 4c, avaliar o impacto na latência antes de mudar a fila. Comparar cópia e transferência do buffer para o AudioWorklet. Verificar se o buffer pode ser destacado sem afetar outros consumidores. A causa das faltas continua em aberto. Investigar também a demora para encerrar após retomar o monitor (450 ms contra 50 ms anteriormente, sem liberação indevida observada).
  - [x] **17d · Antes da prova em rede.** Correção 15A aprovada nos testes isolados e no reteste manual Linux. Impedir a liberação de blocos quando o monitor do PipeWire atrasa ou deixa de responder. Reproduzir o caso de [aviso atrasado](TESTE_1_1E_4.md#revisão-antes-da-rede) e verificar o descarte antes da entrega.
  - [ ] **17a** No Linux, compartilhar um aplicativo com áudio e reproduzir simultaneamente a voz recebida pelo Sapazana nos mesmos fones. Com o microfone do transmissor mudo, quem assiste deve ouvir o aplicativo e nunca a própria voz. Repetir com microfone aberto e fones, verificando que a voz do transmissor chega uma única vez.
  - [ ] **17b** Repetir no Windows, registrando versão, método de captura e limitações. Verificar fontes com subprocessos.
  - [ ] **17c** O teste virtual com dois clientes no mesmo PC não encerra este item. Validar entre dois computadores, nos dois sentidos. Com o aplicativo em silêncio e a chamada ativa, confirmar silêncio na trilha da Live. Fechar o aplicativo ou trocar a saída não pode fazer a Live capturar a chamada. Testar tela inteira e janela, Linux Wayland e X11.

- [ ] **18 · Validar o YouTube na 2.7b.** Testar o player oficial em Linux e Windows compilados com vídeo incorporável e vídeo restrito. Registrar origem efetiva, `Referer`, CSP e eventuais erros 150/153 separadamente. Avaliar requisitos oficiais de identificação e permissões mínimas antes de alterar a CSP ou considerar servidor HTTP local. Prever mensagem e abertura externa quando a incorporação for indisponível.

- [ ] **25 · Grupos e custo.** Medir upload, CPU, latência e consumo de saída em cenários diretos e via TURN. Avaliar cotas por usuário, alertas de orçamento e limites para novas credenciais. Verificar a medição disponível no provedor antes de depender dela. Testar uma Live por sala com até cinco pessoas em voz ou quatro com câmera.
- [ ] **26 · Privacidade nas calls.** Na 2.1a, recusar a conexão direta deve impedir a negociação P2P. Na 2.6a, verificar que o modo somente TURN não anuncia candidatos diretos nem recorre a eles na falha do serviço, na troca de rede ou no esgotamento da cota.
