# Morro da Sapazana — Roadmap

> **Regra de ouro:** Concluir e testar **uma micro-tarefa por vez** no PC (e fazer commit no GitHub) antes de passar para a próxima.

---

## Fase 0 — Fundação do Projeto
- [x] **0.1** Criar repositório no GitHub com licença GPLv3 e configurar Git local.
- [x] **0.2** Criar estrutura inicial do monorepo (`apps/server`, `apps/desktop`, `packages/shared`) com `npm workspaces`.
- [x] **0.3** Garantir que `apps/desktop` abre uma janela vazia do Tauri 2 com React carregado no **Linux** e no **Windows** (dual-boot) sem erros.
- [x] **0.4** Garantir que `apps/server` sobe localmente e responde em uma rota de teste (`/health`).

---

## Fase 1 — Chat e Servidores (Mini-Discord de Texto)

Antes do perfil, concluir a [pendência 07 sobre validações compartilhadas](docs/PENDENCIAS.md#entrada-e-conta). Revisar a integridade do banco antes da 1.2 e a configuração de produção na 1.5.

- [x] **1.1** Cadastro e login simples (usuário + senha com hash seguro + token JWT).
  - [x] **1.1a** Cadastrar usuário na API local e persistir no SQLite com senha protegida.
  - [x] **1.1b** Fazer login, emitir JWT com prazo de validade e validar a sessão na API.
  - [x] **1.1c** Integrar cadastro, login e saída no Tauri e testar no Linux e no Windows.
    - [x] **1.1c.1** Aplicar a [identidade v3 aprovada](docs/visual-v3/README.md) à janela Tauri, com mascote, tipografia local, layout e seletor de tema.
    - [x] **1.1c.2** Montar o formulário de login com navegação por teclado e opção de mostrar a senha.
    - [x] **1.1c.3** Montar o formulário de cadastro e a troca entre as duas telas.
    - [x] **1.1c.4** Conectar os formulários à API e tratar carregamento, falhas e limites de tentativas.
    - [x] **1.1c.5** Validar a sessão, tratar expiração e permitir sair da conta.
    - [x] **1.1c.6** Testar o fluxo completo no Linux e no Windows. [Resultados e cobertura](docs/TESTE_1_1C_6.md).
- [ ] **1.1d** Personalizar o perfil antes dos servidores.
  - [ ] **1.1d.1** Persistir e editar nome de exibição, @ único e bio. Preservar o ID interno e testar mudança do @, conflitos e login com o novo nome.
  - [ ] **1.1d.2** Adicionar envio, substituição e remoção de foto de perfil e banner, com limites e validação no servidor.
  - [ ] **1.1d.3** Criar editor com prévia, recorte, salvar e cancelar. Mostrar o perfil a outros usuários e testar persistência após novo login.
- [ ] **1.2** Criar e entrar em **Servidores** (via código de convite simples).
- [ ] **1.3** Criar **Canais de Texto** dentro de um servidor e trocar mensagens em tempo real (WebSocket) com histórico salvo no banco.
- [ ] **1.4** **Mensagens Diretas (DMs)** entre dois usuários + lista de amigos/usuários online.
- [ ] **Prova de mídia antes da 1.5** — [validar a Live sem retorno](docs/PENDENCIAS.md#mídia-e-reprodução-em-grupo) antes de publicar o servidor. Começar pela separação de áudio no Linux e repetir no Windows.
- [ ] **1.5** Publicar `apps/server` em um serviço web gratuito/barato (ex.: Fly.io, Render ou Railway) e testar conversa entre dois PCs pela internet.

---

## Fase 2 — Calls P2P, Câmera, Chat da Call e Tela (Mini-Discord Completo)

Antes da 2.1, validar sessões longas e revisar os resultados da prova de mídia. Na 2.7b, conferir a incorporação do YouTube no aplicativo compilado.

Em cada tarefa de mídia, testar o recurso no WebKitGTK (Linux Wayland e X11) e no WebView2 (Windows). Na 2.5, validar o seletor do portal e a captura via PipeWire no Wayland.
- [ ] **2.1** Canais de Voz: entrar/sair da call com sinalização via `apps/server` e áudio **100% P2P via WebRTC** (Opus).
- [ ] **2.2** Controles essenciais de call: mutar microfone, ensurdecer áudio, indicar quem está falando e configurar áudio.
  - [ ] **2.2a** Implementar mute, silenciar a saída e indicador de fala.
  - [ ] **2.2b** Selecionar microfone e saída (fone ou alto-falante) separadamente, antes e durante a call. Incluir padrão do sistema, medidor de entrada e teste de saída.
  - [ ] **2.2c** Aplicar supressão de ruído ao microfone em níveis Desligada, Baixa, Média e Alta. Comparar voz, ventilador e teclado em cada nível e medir CPU e latência.
  - [ ] **2.2d** Lembrar preferências locais e testar troca, desconexão e reconexão de dispositivos no Linux e Windows sem derrubar a call ou desfazer o mute.
- [ ] **2.3** **Chat da Call** (painel lateral de texto integrado à chamada).
- [ ] **2.4** **Câmera** na call (ligar/desligar webcam P2P).
- [ ] **2.5** Live com vídeo e áudio sem retorno da chamada. Obrigatória no MVP.
  - [ ] **2.5a** Selecionar tela ou janela e fonte de áudio. Preservar a reprodução local.
  - [ ] **2.5b** Transmitir som da fonte separado das vozes. Manter volume independente e sincronização com o vídeo.
  - [ ] **2.5c** Testar Linux → Windows e Windows → Linux com dois e três participantes. Verificar fala simultânea, mute, troca de fones, fechamento da fonte e reconexão. Nenhum participante deve ouvir a própria voz pela Live.
  - [ ] **2.5d** Verificar separadamente quais navegadores permitem compartilhar com áudio isolado e indicar limitações.
- [ ] **2.6** Configurar fallback **TURN** (ex.: Cloudflare TURN) para garantir conexão mesmo atrás de CGNAT/roteadores restritos.
- [ ] **2.7** **Ouvir e assistir juntos** dentro da call por link, com adesão individual.
  - [ ] **2.7a** Adicionar a ação “Juntos” ao lado de Live. Identificar links de YouTube, SoundCloud e Spotify, confirmar o conteúdo e convidar a sala. Colar no chat não deve iniciar reprodução.
  - [ ] **2.7b** Validar o player oficial do YouTube nas duas WebViews e sincronizar vídeo, pausa e posição entre dois PCs. Exibir o vídeo completo com controles.
  - [ ] **2.7c** Validar o widget oficial do SoundCloud e sincronizar faixas compatíveis. Permitir volume individual sem alterar a reprodução dos demais.
  - [ ] **2.7d** Reconhecer links de músicas e playlists do Spotify e abrir no serviço. Para ouvir juntos, permitir compartilhar um convite oficial de Jam e explicar o requisito Premium remoto.
  - [ ] **2.7e** Testar no Linux e Windows entrada tardia, reconexão, saída do anfitrião, anúncios, bloqueio de reprodução automática e conteúdo indisponível. Permitir sair da atividade sem sair da call.


---

## Fora do MVP

Acesso remoto e modo jogos ficam adiados por tempo indeterminado. A Live não depende de controle de mouse, teclado, gamepad ou de um auxiliar de acesso remoto. O requisito de áudio antes previsto em 4.3 passou para 2.5.

## Distribuição e otimizações independentes

- [ ] **4.4** **Captura de Vídeo por Hardware (60+ FPS / baixa latência):** pipeline nativo com DXGI/NVENC no Windows e PipeWire + VA-API/NVENC no Linux, com ajuste de bitrate e resolução.
- [ ] **4.5** Empacotamento e instaladores open-source (`.exe` / NSIS no Windows; `.AppImage` / `.deb` / Flatpak no Linux) via GitHub Actions.
