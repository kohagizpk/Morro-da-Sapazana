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

O MVP deve permitir conversar com amigos e compartilhar a tela com áudio sem retorno da chamada. A [decisão 001](docs/decisions/001-hospedagem-e-web.md) orienta a publicação. Os códigos de tarefa são identificadores. Seguir a ordem abaixo.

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
- [x] **1.1c.7** Centralizar as validações comuns em `packages/shared` e preservar o contrato das duas aplicações. [Critérios da pendência 07](docs/PENDENCIAS.md#entrada-e-conta).
- [ ] **1.1e** Provar a viabilidade da Live. A 4b libera o perfil. Retomar os testes físicos pendentes e a 4c antes de integrar a Live na Fase 2. [Testes de mídia](docs/PENDENCIAS.md#mídia-e-reprodução-em-grupo).
  - [x] **1.1e.1** Criar diagnóstico de mídia exclusivo de desenvolvimento no Tauri. Separar API presente, recurso testado e resultado. Capturar somente após ação explícita. [Resultados e limites do diagnóstico](docs/TESTE_1_1E_1.md).
  - [ ] **1.1e.2** Isolar som de aplicativo e voz recebida no Linux. Testar PipeWire, portal no Wayland e captura no X11. [Áudio local validado no Wayland e Xvfb. Vídeo em Xorg real pendente](docs/TESTE_1_1E_2.md).
  - [x] **1.1e.3** Repetir no Windows, registrando versão, fonte e suporte à captura por processo. [Medidor validado no Windows 10 21H2, build 19044](docs/TESTE_1_1E_3.md).
  - [ ] **1.1e.4** Validar entre dois PCs nos dois sentidos, incluindo microfone, troca de saída e perda da fonte. Registrar a decisão sobre os componentes nativos necessários.
    - [x] **1.1e.4a** [Live local testada nos dois sistemas](docs/TESTE_1_1E_4.md). Correção 17d verificada em ambiente isolado e retestada no Artix Wayland.
    - [x] **1.1e.4b** [Dois clientes Linux em rede virtual isolada no mesmo PC](docs/TESTE_1_1E_4B.md). Preservar a validação Linux e Windows nos dois sentidos em máquinas distintas como pendência separada (17c).
    - [ ] **1.1e.4c** Registrar as medições e escolher os componentes nativos necessários.
- [x] **1.1d** Perfil básico com imagem padrão.
  - [x] **1.1d.1** Persistir nome de exibição, @ único e bio. Preservar o UUID interno e testar conflitos e login com o novo @.
  - [x] **1.1d.2** [Editar perfil, salvar, cancelar e reabrir a conta](docs/TESTE_1_1D_2.md). Validação no Windows pendente.
- [x] **1.2** Criar e entrar em servidores por convite.
  - [x] **1.2.1** [Criar e listar servidores da conta pela API](docs/TESTE_1_2_1.md). Registrar o criador como dono e membro.
  - [x] **1.2.2** [Mostrar e criar servidores no desktop](docs/TESTE_1_2_2.md). Interface aprovada com bolinhas e coluna de canais.
  - [x] **1.2.3** [Gerar, listar, revogar e aceitar convites pela API](docs/TESTE_1_2_3.md).
  - [x] **1.2.4** [Convidar e entrar pelo desktop](docs/TESTE_1_2_4.md). Fluxo aprovado no Linux.
- [x] **1.2.5** [Manutenção da API local e instruções para rodar o projeto](docs/TESTE_1_2_5.md). Padronizar 404, definir prazos HTTP, enviar nosniff, tratar o encerramento e documentar a versão do Node.
- [x] **1.2.6** [Automatizar](docs/TESTE_1_2_6.md) verificações no Linux e Windows com GitHub Actions. Introduzir Biome, rustfmt e Clippy sem reformatação em massa.
- [x] **1.3** Implementar canais de texto e histórico com WebSocket autenticado. Testar permissões e reconexão.
  - [x] **1.3.1** [Criar e listar canais de texto pela API](docs/TESTE_1_3_1.md), com acesso por servidor.
  - [x] **1.3.2** [Mostrar os canais](docs/TESTE_1_3_2.md) na coluna ao lado das bolinhas e permitir que o dono crie canais no desktop.
  - [x] **1.3.3** Enviar mensagens e consultar o histórico paginado por canal.
    - [x] **1.3.3a** [Gravar e consultar mensagens na API](docs/TESTE_1_3_3A.md).
    - [x] **1.3.3b** [Enviar mensagens e navegar pelo histórico no desktop](docs/TESTE_1_3_3B.md).
  - [x] **1.3.4** Entregar mensagens em tempo real por WebSocket autenticado.
    - [x] **1.3.4a** [Autenticar conexões no servidor e notificar os inscritos no canal após gravar uma mensagem](docs/TESTE_1_3_4A.md).
    - [x] **1.3.4b** [Conectar o desktop e atualizar a conversa aberta automaticamente, preservando a leitura e o rascunho](docs/TESTE_1_3_4B.md).
  - [x] **1.3.5** [Testar reconexão, recuperação de mensagens, permissões e isolamento entre canais e contas](docs/TESTE_1_3_5.md).
- [x] **1.4** Mensagens diretas, amigos e presença.
  - [x] **1.4.1** [Criar a API de solicitações de amizade e listar amizades aceitas](docs/TESTE_1_4_1.md).
  - [x] **1.4.2** [Mostrar amigos e sincronizar solicitações automaticamente no desktop](docs/TESTE_1_4_2.md).
  - [x] **1.4.3** [Enviar e consultar mensagens privadas entre amigos](docs/TESTE_1_4_3.md).
  - [x] **1.4.4** [Atualizar conversas privadas em tempo real](docs/TESTE_1_4_3.md).
  - [x] **1.4.5** [Implementar os estados online, ausente, não perturbe e offline](docs/TESTE_1_4_5.md).
  - [x] **1.4.6** [Bloquear pessoas e remover amigos](docs/TESTE_1_4_6.md).
  - [x] **1.4.7** Convidar pelo servidor, escolhendo um amigo para receber o convite por DM.
    - [x] **1.4.7a** [Vincular o convite ao servidor e ao destinatário](docs/TESTE_1_4_7A.md). Validar amizade, bloqueios, permissão, participação, prazo e revogação. Testar duplicatas, aceite simultâneo e tentativa por terceiros.
    - [x] **1.4.7b** Em [Convites → Convidar amigo](docs/TESTE_1_4_7B.md), mostrar a lista de amigos com “Convidar” em cada linha, sem exigir digitação. A busca opcional filtra localmente por trechos do nome ou @ a cada letra digitada ou apagada. Limpar a busca restaura a lista. Manter a opção de gerar um código.
    - [x] **1.4.7c** [Entregar o cartão “Entrar no servidor” na DM](docs/TESTE_1_4_7C.md) e sincronizar o aceite e a barra de servidores. Oferecer também o atalho “Convidar para servidor” na conversa.
- [x] **1.4.8** [Atualização automática em toda a interface](docs/TESTE_1_4_8.md), sem botões de atualizar. Mantém “Tentar de novo” só quando há falha.
  - [x] **1.4.8a** Remover os botões “Atualizar” da conversa e dos canais.
  - [x] **1.4.8b** Lista de convites sem botão fixo; “Tentar de novo” só em caso de falha.
  - [x] **1.4.8c** O servidor avisa por WebSocket quando servidores, canais e convites mudam (só a quem pode ler a lista, sem conteúdo). O desktop relê a lista afetada e, ao reconectar, relê tudo o que estiver aberto.
- [ ] **1.5** Publicar o servidor e validar uma conversa entre dois PCs pela internet.
  - [x] **1.5-prep** Endereço da API por `VITE_API_URL` (só https) e origens da versão Web por `SAPAZANA_ORIGENS` (CORS e WebSocket, só https exato). Pendente: a CSP do Tauri (`connect-src`) precisa do endereço real da Square Cloud no build publicado.
  - [x] **1.5a** [Testar Node.js, Argon2id, migrações, SQLite, persistência e WSS na Square Cloud com dados fictícios](docs/TESTE_1_5A.md).
  - [ ] **1.5b** Testar backup e restauração, autenticação do WebSocket na primeira mensagem, proxy da hospedagem, limites e consumo. [Verificações de publicação](docs/PENDENCIAS.md#publicação-e-sessões-longas).
    - [x] **1.5b.1** [Chave fixa dos tokens, IP real atrás do proxy, backup diário conferido e restauração](docs/TESTE_1_5B.md), testados localmente.
    - [x] **1.5b.2** Na Square Cloud: `SAPAZANA_JWT`, `SAPAZANA_PROXIES`, carga e restauração de um backup real feitos ([resultado](docs/TESTE_1_5B.md)).
  - [ ] **1.5c** Revisar privacidade e exclusão de conta, publicar com autorização e testar entre duas redes.
    - [x] Servidor aberto ao público na Square Cloud (`SAPAZANA_ABERTO`), CSP do Tauri liberada ([notas](docs/TESTE_1_5B.md)).
    - [x] Privacidade e exclusão de conta revisadas ([notas](docs/PRIVACIDADE_1_5C.md)); cadastro livre mantido.
    - [x] App de desktop (release, `VITE_API_URL` do piloto) testado pela Julia em 2026-12-18: duas contas em duas janelas, convite, mensagens em tempo real e amizade funcionando contra o servidor da Square. Rust consertado com rustup.
    - [ ] Repetir com duas redes de verdade (outro computador ou celular). As duas janelas do teste estavam na mesma máquina e rede.
- [ ] **1.6** Adicionar fotos e banners após o chat.
  - [ ] **1.6a** Validar, otimizar e remover metadados no servidor. Testar envio, substituição e exclusão no armazenamento compatível com S3.
    - [x] **1.6a.1** `apps/server/src/imagens.ts` (sharp): só JPEG, PNG e WebP pelos primeiros bytes; até 5 MB e 40 MP; recusa animadas e arquivos corrompidos; gira pelo EXIF, recorta para 512x512 (foto) ou 1500x500 (banner) e grava WebP sem nenhum metadado. Ainda sem rotas nem armazenamento.
    - [x] **1.6a.2** Feito e publicado em 2026-12-18 (envio real conferido no piloto): sem R2 (cobrança); as fotos ficam no SQLite do servidor (tabela `user_images`, migração 0011), só a versão refeita em WebP. `PUT` e `DELETE /auth/me/avatar|banner` (bytes JPEG, PNG ou WebP, até 5 MB, 20 por 15 min por conta, uma imagem por vez no servidor) e `GET /users/:id/avatar|banner` público com ETag e cache de 5 min. A sharp carrega só no primeiro envio: se não instalar na Square, só o envio responde 503. A Square só reinstala dependências se `/node_modules` não existir: ao adicionar uma dependência, renomear a pasta antes de reiniciar.
  - [x] **1.6b** Prévia e recorte, salvar ou cancelar (feito em 2026-12-18, falta publicar): tela de conta com foto e banner (arrastar, zoom, setas), Remover, e a foto aparece em mensagens, amigos e na lateral. Conferido no navegador com a API local.
  - [x] **1.6c** Ícone do servidor. Servidor feito em 2026-12-18 (falta publicar): tabela `server_images` (migração 0012), `PUT`/`DELETE /servers/:serverId/icon` só do dono (outros recebem 404), `GET` público com ETag, 512x512. Tela feita (lateral e detalhes do servidor, só o dono altera) e conferida no navegador. Corrigido o CORS, que bloqueava PUT e DELETE no navegador.
- [ ] **1.7** Publicar site e aplicativo Web em um projeto Vercel.
  - [ ] **1.7a.0** Feito em 2026-12-18: `npm run build:web -w @sapazana/desktop` gera a mesma interface em `apps/web/public/app` (fora do git), sem código do Tauri; `apps/web/vercel.json` com CSP por caminho, nosniff, no-referrer, COOP/CORP, HSTS, sem iframe e Permissions-Policy fechada; `scripts/servir-web-local.mjs` imita a Vercel em 127.0.0.1:1420. Testado pela Julia contra o piloto: login, comunidade e mensagens em tempo real. Publicado em 2026-12-18 em https://morro-da-sapazana.vercel.app (Hobby grátis; `npx vercel deploy --prod --cwd apps/web` depois do build:web), com `SAPAZANA_ORIGENS=https://morro-da-sapazana.vercel.app` no piloto; CSP, cabeçalhos, CORS e WebSocket conferidos no site publicado. A página inicial leva a `/app/`. Atualizar a página sai da conta (token só na memória) até a 1.8.
  - [ ] **1.7a** Reaproveitar interface e cliente. Testar login Web com cookies de terceiros bloqueados, perfil, chat por WSS direto com a API, interoperabilidade com o Desktop e acesso direto a rotas internas.
  - [ ] **1.7b** Publicar página inicial e links para pacotes de cliente verificados no GitHub Releases. Aceitar empacotamento manual nessa etapa. Identificar plataforma, versão, formato e assinatura. Não distribuir o ZIP de testes com servidor local como cliente oficial.
- [x] **1.8** Implementar renovação e revogação de sessões. Feito e publicado em 2026-12-18 no piloto e na Vercel; a Julia confirmou login, F5 e reabrir o navegador no site publicado: tabela `user_sessions` (migração 0010, só o SHA-256 do código), `POST /auth/renovar` com rotação e detecção de código copiado, `POST /auth/sair`, 90 dias sem uso, 20 logins por conta, `auth.renew` no WebSocket sem reconectar e `no-store` em toda resposta da API. O app renova 1 min antes do fim; na Web o código fica no localStorage (pedido da Julia: continuar logado após F5 e fechar o navegador), com Web Locks entre abas. CSRF não se aplica: a API não usa cookies. Testado no navegador contra servidor local: login, F5, nova aba, duas abas e saída. O token de acesso já emitido vale até o fim dos 15 min depois de sair. Validar o fluxo Web na mesma origem, proteção contra CSRF, ausência de cache privado indevido e reconexão após 15 minutos no Desktop e na Web.

---

## Fase 2 — Calls P2P, Câmera, Chat da Call e Tela (Mini-Discord Completo)

Antes da 2.1, validar sessões longas e revisar os resultados da prova de mídia. Na 2.7b, conferir a incorporação do YouTube no aplicativo compilado.

Em cada tarefa de mídia, testar o recurso no WebKitGTK (Linux Wayland e X11) e no WebView2 (Windows). Na 2.5, validar o seletor do portal e a captura via PipeWire no Wayland.
- [ ] **2.1** Canais de Voz: entrar/sair da call com sinalização via `apps/server` e áudio WebRTC (Opus), preferindo conexão direta. Motor e servidor feitos em 2026-12-18 (falta publicar e a tela): a chamada fica em qualquer canal de texto; malha de até 8 pessoas; quem entra oferece, quem estava responde; descrição completa sem candidatos picados (`calls.get`, `call.join`, `call.leave`, `call.signal`; eventos `calls.state`, `call.joined`, `call.error`, `call.left`). STUN da Cloudflare, sem TURN. Chamada real no navegador conferida (dois tons, mudo e saída). Tela feita (lista de pessoas por canal, Entrar, Silenciar, Sair, barra em qualquer tela, som sempre ligado). Falta: teste entre duas redes e no app Tauri do Linux.
  - [ ] **2.1a** Antes da primeira conexão, avisar que participantes podem descobrir o IP uns dos outros. Se a pessoa não aceitar, não iniciar conexão direta.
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
- [ ] **2.6** Testar retransmissão TURN em redes restritas, credenciais temporárias, cotas e alertas de consumo.
  - [ ] **2.6a** Oferecer “Somente retransmissão” antes da conexão. Testar voz, câmera, Live e reconexão. Se o TURN falhar ou atingir a cota, avisar e encerrar a tentativa sem trocar para conexão direta.
- [ ] **2.7** **Ouvir e assistir juntos** dentro da call por link, com adesão individual.
  - [ ] **2.7a** Adicionar a ação “Juntos” ao lado de Live. Identificar links de YouTube, SoundCloud e Spotify, confirmar o conteúdo e convidar a sala. Colar no chat não deve iniciar reprodução.
  - [ ] **2.7b** Validar o player oficial do YouTube nas duas WebViews e sincronizar vídeo, pausa e posição entre dois PCs. Exibir o vídeo completo com controles.
  - [ ] **2.7c** Validar o widget oficial do SoundCloud e sincronizar faixas compatíveis. Permitir volume individual sem alterar a reprodução dos demais.
  - [ ] **2.7d** Spotify experimental. Reconhecer links de músicas e playlists do Spotify e abrir no serviço. Para ouvir juntos, permitir compartilhar um convite oficial de Jam e explicar o requisito Premium remoto.
  - [ ] **2.7e** Testar no Linux e Windows entrada tardia, reconexão, saída do anfitrião, anúncios, bloqueio de reprodução automática e conteúdo indisponível. Permitir sair da atividade sem sair da call.


---

## Fora do MVP

Acesso remoto e modo jogos ficam adiados por tempo indeterminado. A Live não depende de controle de mouse, teclado, gamepad ou de um auxiliar de acesso remoto. O requisito de áudio antes previsto em 4.3 passou para 2.5.

## Distribuição e otimizações independentes

- [ ] **4.4** **Captura de Vídeo por Hardware (60+ FPS / baixa latência):** pipeline nativo com DXGI/NVENC no Windows e PipeWire + VA-API/NVENC no Linux, com ajuste de bitrate e resolução.
- [ ] **4.5** Automatizar empacotamento e geração de instaladores (`.exe` / NSIS no Windows; `.AppImage` / `.deb` / Flatpak no Linux) via GitHub Actions.
