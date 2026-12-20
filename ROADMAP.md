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
    - [x] **1.1c.6** Testar o fluxo completo no Linux e no Windows. [Resultados e cobertura](docs/testes/TESTE_1_1C_6.md).
- [x] **1.1c.7** Centralizar as validações comuns em `packages/shared` e preservar o contrato das duas aplicações. [Critérios da pendência 07](docs/PENDENCIAS.md#entrada-e-conta).
- [ ] **1.1e** Provar a viabilidade da Live. A 4b libera o perfil. Retomar os testes físicos pendentes e a 4c antes de integrar a Live na Fase 2. [Testes de mídia](docs/PENDENCIAS.md#mídia-e-reprodução-em-grupo).
  - [x] **1.1e.1** Criar diagnóstico de mídia exclusivo de desenvolvimento no Tauri. Separar API presente, recurso testado e resultado. Capturar somente após ação explícita. [Resultados e limites do diagnóstico](docs/testes/TESTE_1_1E_1.md).
  - [ ] **1.1e.2** Isolar som de aplicativo e voz recebida no Linux. Testar PipeWire, portal no Wayland e captura no X11. [Áudio local validado no Wayland e Xvfb. Vídeo em Xorg real pendente](docs/testes/TESTE_1_1E_2.md).
  - [x] **1.1e.3** Repetir no Windows, registrando versão, fonte e suporte à captura por processo. [Medidor validado no Windows 10 21H2, build 19044](docs/testes/TESTE_1_1E_3.md).
  - [ ] **1.1e.4** Validar entre dois PCs nos dois sentidos, incluindo microfone, troca de saída e perda da fonte. Registrar a decisão sobre os componentes nativos necessários.
    - [x] **1.1e.4a** [Live local testada nos dois sistemas](docs/testes/TESTE_1_1E_4.md). Correção 17d verificada em ambiente isolado e retestada no Artix Wayland.
    - [x] **1.1e.4b** [Dois clientes Linux em rede virtual isolada no mesmo PC](docs/testes/TESTE_1_1E_4B.md). Preservar a validação Linux e Windows nos dois sentidos em máquinas distintas como pendência separada (17c).
    - [ ] **1.1e.4c** Registrar as medições e escolher os componentes nativos necessários.
- [x] **1.1d** Perfil básico com imagem padrão.
  - [x] **1.1d.1** Persistir nome de exibição, @ único e bio. Preservar o UUID interno e testar conflitos e login com o novo @.
  - [x] **1.1d.2** [Editar perfil, salvar, cancelar e reabrir a conta](docs/testes/TESTE_1_1D_2.md). Validação no Windows pendente.
- [x] **1.2** Criar e entrar em servidores por convite.
  - [x] **1.2.1** [Criar e listar servidores da conta pela API](docs/testes/TESTE_1_2_1.md). Registrar o criador como dono e membro.
  - [x] **1.2.2** [Mostrar e criar servidores no desktop](docs/testes/TESTE_1_2_2.md). Interface aprovada com bolinhas e coluna de canais.
  - [x] **1.2.3** [Gerar, listar, revogar e aceitar convites pela API](docs/testes/TESTE_1_2_3.md).
  - [x] **1.2.4** [Convidar e entrar pelo desktop](docs/testes/TESTE_1_2_4.md). Fluxo aprovado no Linux.
- [x] **1.2.5** [Manutenção da API local e instruções para rodar o projeto](docs/testes/TESTE_1_2_5.md). Padronizar 404, definir prazos HTTP, enviar nosniff, tratar o encerramento e documentar a versão do Node.
- [x] **1.2.6** [Automatizar](docs/testes/TESTE_1_2_6.md) verificações no Linux e Windows com GitHub Actions. Introduzir Biome, rustfmt e Clippy sem reformatação em massa.
- [x] **1.3** Implementar canais de texto e histórico com WebSocket autenticado. Testar permissões e reconexão.
  - [x] **1.3.1** [Criar e listar canais de texto pela API](docs/testes/TESTE_1_3_1.md), com acesso por servidor.
  - [x] **1.3.2** [Mostrar os canais](docs/testes/TESTE_1_3_2.md) na coluna ao lado das bolinhas e permitir que o dono crie canais no desktop.
  - [x] **1.3.3** Enviar mensagens e consultar o histórico paginado por canal.
    - [x] **1.3.3a** [Gravar e consultar mensagens na API](docs/testes/TESTE_1_3_3A.md).
    - [x] **1.3.3b** [Enviar mensagens e navegar pelo histórico no desktop](docs/testes/TESTE_1_3_3B.md).
  - [x] **1.3.4** Entregar mensagens em tempo real por WebSocket autenticado.
    - [x] **1.3.4a** [Autenticar conexões no servidor e notificar os inscritos no canal após gravar uma mensagem](docs/testes/TESTE_1_3_4A.md).
    - [x] **1.3.4b** [Conectar o desktop e atualizar a conversa aberta automaticamente, preservando a leitura e o rascunho](docs/testes/TESTE_1_3_4B.md).
  - [x] **1.3.5** [Testar reconexão, recuperação de mensagens, permissões e isolamento entre canais e contas](docs/testes/TESTE_1_3_5.md).
- [x] **1.4** Mensagens diretas, amigos e presença.
  - [x] **1.4.1** [Criar a API de solicitações de amizade e listar amizades aceitas](docs/testes/TESTE_1_4_1.md).
  - [x] **1.4.2** [Mostrar amigos e sincronizar solicitações automaticamente no desktop](docs/testes/TESTE_1_4_2.md).
  - [x] **1.4.3** [Enviar e consultar mensagens privadas entre amigos](docs/testes/TESTE_1_4_3.md).
  - [x] **1.4.4** [Atualizar conversas privadas em tempo real](docs/testes/TESTE_1_4_3.md).
  - [x] **1.4.5** [Implementar os estados online, ausente, não perturbe e offline](docs/testes/TESTE_1_4_5.md).
  - [x] **1.4.6** [Bloquear pessoas e remover amigos](docs/testes/TESTE_1_4_6.md).
  - [x] **1.4.7** Convidar pelo servidor, escolhendo um amigo para receber o convite por DM.
    - [x] **1.4.7a** [Vincular o convite ao servidor e ao destinatário](docs/testes/TESTE_1_4_7A.md). Validar amizade, bloqueios, permissão, participação, prazo e revogação. Testar duplicatas, aceite simultâneo e tentativa por terceiros.
    - [x] **1.4.7b** Em [Convites → Convidar amigo](docs/testes/TESTE_1_4_7B.md), mostrar a lista de amigos com “Convidar” em cada linha, sem exigir digitação. A busca opcional filtra localmente por trechos do nome ou @ a cada letra digitada ou apagada. Limpar a busca restaura a lista. Manter a opção de gerar um código.
    - [x] **1.4.7c** [Entregar o cartão “Entrar no servidor” na DM](docs/testes/TESTE_1_4_7C.md) e sincronizar o aceite e a barra de servidores. Oferecer também o atalho “Convidar para servidor” na conversa.
- [x] **1.4.8** [Atualização automática em toda a interface](docs/testes/TESTE_1_4_8.md), sem botões de atualizar. Mantém “Tentar de novo” só quando há falha.
  - [x] **1.4.8a** Remover os botões “Atualizar” da conversa e dos canais.
  - [x] **1.4.8b** Lista de convites sem botão fixo; “Tentar de novo” só em caso de falha.
  - [x] **1.4.8c** O servidor avisa por WebSocket quando servidores, canais e convites mudam (só a quem pode ler a lista, sem conteúdo). O desktop relê a lista afetada e, ao reconectar, relê tudo o que estiver aberto.
- [x] **1.5** Publicar o servidor e validar uma conversa entre dois PCs pela internet.
  - [x] **1.5-prep** Endereço da API por `VITE_API_URL` (só https) e origens da versão Web por `SAPAZANA_ORIGENS` (CORS e WebSocket, só https exato). Pendente: a CSP do Tauri (`connect-src`) precisa do endereço real da Square Cloud no build publicado.
  - [x] **1.5a** [Testar Node.js, Argon2id, migrações, SQLite, persistência e WSS na Square Cloud com dados fictícios](docs/testes/TESTE_1_5A.md).
  - [ ] **1.5b** Testar backup e restauração, autenticação do WebSocket na primeira mensagem, proxy da hospedagem, limites e consumo. [Verificações de publicação](docs/PENDENCIAS.md#publicação-e-sessões-longas).
    - [x] **1.5b.1** [Chave fixa dos tokens, IP real atrás do proxy, backup diário conferido e restauração](docs/testes/TESTE_1_5B.md), testados localmente.
    - [x] **1.5b.2** Na Square Cloud: `SAPAZANA_JWT`, `SAPAZANA_PROXIES`, carga e restauração de um backup real feitos ([resultado](docs/testes/TESTE_1_5B.md)).
  - [x] **1.5c** Revisar privacidade e exclusão de conta, publicar com autorização e testar entre duas redes.
    - [x] Servidor aberto ao público na Square Cloud (`SAPAZANA_ABERTO`), CSP do Tauri liberada ([notas](docs/testes/TESTE_1_5B.md)).
    - [x] Privacidade e exclusão de conta revisadas ([notas](docs/PRIVACIDADE_1_5C.md)); cadastro livre mantido.
    - [x] App de desktop (release, `VITE_API_URL` do piloto) testado pela Julia em 2026-12-18: duas contas em duas janelas, convite, mensagens em tempo real e amizade funcionando contra o servidor da Square. Rust consertado com rustup.
    - [x] Duas redes de verdade: confirmado pela Julia em 2026-12-18.
- [x] **1.6** Adicionar fotos e banners após o chat.
  - [x] **1.6a** Validar, otimizar e remover metadados no servidor. Testar envio, substituição e exclusão no armazenamento compatível com S3.
    - [x] **1.6a.1** `apps/server/src/imagens.ts` (sharp): só JPEG, PNG e WebP pelos primeiros bytes; até 5 MB e 40 MP; recusa animadas e arquivos corrompidos; gira pelo EXIF, recorta para 512x512 (foto) ou 1500x500 (banner) e grava WebP sem nenhum metadado. Ainda sem rotas nem armazenamento.
    - [x] **1.6a.2** Feito e publicado em 2026-12-18 (envio real conferido no piloto): sem R2 (cobrança); as fotos ficam no SQLite do servidor (tabela `user_images`, migração 0011), só a versão refeita em WebP. `PUT` e `DELETE /auth/me/avatar|banner` (bytes JPEG, PNG ou WebP, até 5 MB, 20 por 15 min por conta, uma imagem por vez no servidor) e `GET /users/:id/avatar|banner` público com ETag e cache de 5 min. A sharp carrega só no primeiro envio: se não instalar na Square, só o envio responde 503. A Square só reinstala dependências se `/node_modules` não existir: ao adicionar uma dependência, renomear a pasta antes de reiniciar.
  - [x] **1.6b** Prévia e recorte, salvar ou cancelar (feito em 2026-12-18, falta publicar): tela de conta com foto e banner (arrastar, zoom, setas), Remover, e a foto aparece em mensagens, amigos e na lateral. Conferido no navegador com a API local.
  - [x] **1.6c** Ícone do servidor. Servidor feito em 2026-12-18 (falta publicar): tabela `server_images` (migração 0012), `PUT`/`DELETE /servers/:serverId/icon` só do dono (outros recebem 404), `GET` público com ETag, 512x512. Tela feita (lateral e detalhes do servidor, só o dono altera) e conferida no navegador. Corrigido o CORS, que bloqueava PUT e DELETE no navegador.
- [ ] **1.7** Publicar site e aplicativo Web em um projeto Vercel.
  - [ ] **1.7a.0** Feito em 2026-12-18: `npm run build:web -w @sapazana/desktop` gera a mesma interface em `apps/web/public/app` (fora do git), sem código do Tauri; `apps/web/vercel.json` com CSP por caminho, nosniff, no-referrer, COOP/CORP, HSTS, sem iframe e Permissions-Policy fechada; `scripts/servir-web-local.mjs` imita a Vercel em 127.0.0.1:1420. Testado pela Julia contra o piloto: login, comunidade e mensagens em tempo real. Publicado em 2026-12-18 em https://morro-da-sapazana.vercel.app (Hobby grátis; `npx vercel deploy --prod --cwd apps/web` depois do build:web), com `SAPAZANA_ORIGENS=https://morro-da-sapazana.vercel.app` no piloto; CSP, cabeçalhos, CORS e WebSocket conferidos no site publicado. A página inicial leva a `/app/`. Atualizar a página sai da conta (token só na memória) até a 1.8.
  - [x] **1.7a** Reaproveitar interface e cliente. Cookies de terceiros não afetam o login Web: a API não usa cookies (o código de renovação fica no localStorage da própria origem). Login, perfil e chat por WSS direto com a API e a interoperabilidade com o Desktop foram testados pela Julia contra o piloto (duas janelas, convite, mensagens, amizade). Rotas internas como `/app/servidores/abc` respondem 404: o app é uma tela só, sem rotas próprias.
  - [ ] **1.7b** Feito no código em 2026-12-18: a página inicial (`apps/web/public/index.html`) ganhou a seção "Baixar o app" com Windows (.exe) e Linux (AppImage e .deb) apontando para `github.com/kohagizpk/Morro-da-Sapazana/releases/latest`, e o texto do site cita chamadas, câmera e Live. Falta publicar: disparar o workflow `app-instaladores.yml` (cria o Release com os instaladores assinados e o `latest.json`) e fazer o deploy do site na Vercel. Sem Release, o link cai na lista vazia do GitHub.
- [x] **1.8** Implementar renovação e revogação de sessões. Feito e publicado em 2026-12-18 no piloto e na Vercel; a Julia confirmou login, F5 e reabrir o navegador no site publicado: tabela `user_sessions` (migração 0010, só o SHA-256 do código), `POST /auth/renovar` com rotação e detecção de código copiado, `POST /auth/sair`, 90 dias sem uso, 20 logins por conta, `auth.renew` no WebSocket sem reconectar e `no-store` em toda resposta da API. O app renova 1 min antes do fim; na Web o código fica no localStorage (pedido da Julia: continuar logado após F5 e fechar o navegador), com Web Locks entre abas. CSRF não se aplica: a API não usa cookies. Testado no navegador contra servidor local: login, F5, nova aba, duas abas e saída. O token de acesso já emitido vale até o fim dos 15 min depois de sair. Validar o fluxo Web na mesma origem, proteção contra CSRF, ausência de cache privado indevido e reconexão após 15 minutos no Desktop e na Web.

---

## Fase 2 — Calls P2P, Câmera, Chat da Call e Tela (Mini-Discord Completo)

Antes da 2.1, validar sessões longas e revisar os resultados da prova de mídia. Na 2.7b, conferir a incorporação do YouTube no aplicativo compilado.

Em cada tarefa de mídia, testar o recurso no WebKitGTK (Linux Wayland e X11) e no WebView2 (Windows). Na 2.5, validar o seletor do portal e a captura via PipeWire no Wayland.
- [!] **Achado em 2026-12-18 (Linux):** o AppImage 0.1.6 sai do Ubuntu 24.04 da Actions, e o WebKitGTK de lá é compilado sem WebRTC (`RTCPeerConnection` não existe). Nesse app não há chamada, câmera nem Live; o app compilado contra o WebKit do Arch (2.54.5) tem tudo, e a captura de tela e a conexão WebRTC funcionaram nele. O app agora avisa (`sem-webrtc`) em vez de falhar calado. Falta decidir o instalador do Linux: gerar o AppImage num container Arch (mantém a atualização automática) ou entregar só o binário.
- [x] **2.1** Canais de Voz (dado como pronto pela Julia em 2026-12-18): entrar/sair da call com sinalização via `apps/server` e áudio WebRTC (Opus), preferindo conexão direta. Motor e servidor feitos em 2026-12-18 (falta publicar e a tela): a chamada fica em qualquer canal de texto; malha de até 8 pessoas; quem entra oferece, quem estava responde; descrição completa sem candidatos picados (`calls.get`, `call.join`, `call.leave`, `call.signal`; eventos `calls.state`, `call.joined`, `call.error`, `call.left`). STUN da Cloudflare, sem TURN. Chamada real no navegador conferida (dois tons, mudo e saída). Tela feita (lista de pessoas por canal, Entrar, Silenciar, Sair, barra em qualquer tela, som sempre ligado). Falta: teste entre duas redes e no app Tauri do Linux.
  - [x] **2.1a** ~~Aviso de IP antes da conexão direta.~~ Dispensado pela Julia em 2026-12-18. A 2.6a (somente retransmissão) continua valendo.
- [x] **2.2** Controles essenciais de call: mutar microfone, ensurdecer áudio, indicar quem está falando e configurar áudio. Feito em 2026-12-18 (falta o teste com aparelhos reais).
  - [x] **2.2a** Silenciar, Ensurdecer (fecha o microfone e muta todo o som; sair do mudo também volta a ouvir) e a borda de quem fala (já existia). Testado no motor (testes automatizados) e no Chromium.
  - [x] **2.2b** Botão "Áudio" na barra da chamada: escolher microfone e saída de som antes e durante a chamada, "Padrão do sistema", medidor de entrada e "Testar saída". A troca de microfone usa `replaceTrack`, sem derrubar ninguém. Onde o navegador não tem `setSinkId` (ainda não confirmado no WebKitGTK do app Linux), o painel avisa que vale a saída padrão do sistema.
  - [x] **2.2c** Níveis Desligada, Baixa (filtro do navegador), Média e Alta no painel "Áudio", feitos em 2026-12-18. Média e Alta somam um corte de graves (80 Hz e 120 Hz) e um portão que silencia entre as falas (AudioWorklet próprio, sem RNNoise nem dependência nova). Medido no Chromium: um som a -53 dB sai em silêncio no nível Alta, e a voz a -13 dB passa igual. A escolha antiga (liga/desliga) é convertida. Falta ajustar os limiares com microfones reais (voz, ventilador, teclado) e medir CPU no WebKitGTK e no WebView2.
  - [x] **2.2d** Microfone, saída e redução de ruído ficam salvos no localStorage deste computador; se o microfone some no meio da chamada, o app volta para o padrão do sistema. Testado com aparelhos falsos; falta testar com fones reais no Linux e no Windows (plugar, desplugar, reconectar).
- [x] **2.3** **Chat da Call** (painel lateral de texto integrado à chamada). Feito em 2026-12-18: botão "Chat" na barra da chamada, com contador de mensagens novas. As mensagens vão só para quem está na mesma chamada, com as mesmas regras de texto dos canais, e somem ao sair: o servidor não guarda nem registra nada (comandos `call.chat.enable` e `call.chat`, evento `call.chat`). Versões antigas do app não recebem o chat, para não caírem por evento desconhecido. Testado no servidor (isolamento entre chamadas) e no Chromium. **Antes de publicar o app, publicar o servidor**: o servidor atual fecha a conexão de quem manda `call.chat.enable`.
- [x] **2.4** **Câmera** na call (ligar/desligar webcam P2P). Feito em 2026-12-18: botão "Câmera" na barra, quadro "Sua câmera" e as câmeras dos outros no palco da chamada; câmera e Live entram na conexão existente por renegociação (sem derrubar a voz), quem entra depois já recebe tudo, e o vídeo é limitado a VP8 para a descrição de conexão caber no limite do servidor (10 mil caracteres). Testado no Chromium contra um peer WebRTC cru (ligar, desligar e ligar em simultâneo). Falta testar no WebKitGTK e no WebView2.
- [ ] **2.5** Live com vídeo e áudio sem retorno da chamada. Obrigatória no MVP. Parte feita em 2026-12-18 (a captura do navegador); falta o isolamento do som.
  - [x] **2.5a** Menu "Live" com Tela inteira ou Só uma janela, cada uma com ou sem som (site e app, mesma interface), quadro "Sua Live" (sem som local, para não ecoar) e "Parar Live"; o botão de parar do próprio sistema também encerra. O seletor do sistema ainda deixa a pessoa trocar o que mostrar. O som chega no fluxo da Live, separado da voz. Testado no Chromium com captura falsa; o seletor real, a captura de janela e o som no WebKitGTK e no WebView2 estão por testar.
  - [ ] **2.5b** Transmitir som da fonte separado das vozes. Manter volume independente e sincronização com o vídeo. Código feito em 2026-12-18, falta testar no app compilado. No app Linux, "com som" pergunta de qual aplicativo vem o som e o captura pelo PipeWire, sem o próprio Sapazana (as vozes nunca entram). No navegador, a captura pede `restrictOwnAudio`, que tira o som da própria página; o aviso de eco só aparece onde isso não existe. No app do Windows isso não bastou (relato de 2026-12-18: as pessoas se ouviam), então ele agora também pergunta de qual aplicativo vem o som e usa a captura por processo do WASAPI (`INCLUDE_TARGET_PROCESS_TREE`), a mesma do diagnóstico 1.1e.3. Falta testar no Windows real: o código compila no Linux, mas o alvo Windows não foi compilado aqui. O som da Live segue no fluxo da Live, com volume próprio para quem assiste.
  - [ ] **2.5c** Testar Linux → Windows e Windows → Linux com dois e três participantes. Verificar fala simultânea, mute, troca de fones, fechamento da fonte e reconexão. Nenhum participante deve ouvir a própria voz pela Live.
  - [ ] **2.5d** Verificar separadamente quais navegadores permitem compartilhar com áudio isolado e indicar limitações.
- [ ] **2.6** Testar retransmissão TURN em redes restritas, credenciais temporárias, cotas e alertas de consumo. Credenciais temporárias e retransmissão validadas com coturn local e Chromium. Faltam o provedor, as cotas, os alertas e o teste entre redes restritas reais. Ver [configuração](docs/OPERACAO-0.3.3.md).
  - [ ] **2.6a** Oferecer “Somente retransmissão” antes da conexão. Testar voz, câmera, Live e reconexão. Se o TURN falhar ou atingir a cota, avisar e encerrar a tentativa sem trocar para conexão direta.
- [ ] **2.7** **Ouvir e assistir juntos** dentro da call por link, com adesão individual. Feito em 2026-12-18 no site e no app (falta testar nos apps compilados): botão "Juntos" na barra da chamada, comando `call.together` (o servidor guarda só na memória a atividade de cada chamada e manda a quem entra depois, com a posição já andada). Players oficiais em iframe comandados por postMessage, sem scripts de fora; a CSP libera só `youtube-nocookie.com` e `w.soundcloud.com`. Links abrem fora pelo plugin oficial `opener` do Tauri, liberado só para YouTube, SoundCloud e Spotify.
  - [x] **2.7a** Adicionar a ação “Juntos” ao lado de Live. Identificar links de YouTube, SoundCloud e Spotify, confirmar o conteúdo e convidar a sala. Colar no chat não deve iniciar reprodução. Feito: reconhece youtube.com/watch, youtu.be, shorts, embed, music.youtube.com, faixas e playlists do SoundCloud e links do Spotify; mostra o que é antes de convidar. O chat nunca lê links.
  - [ ] **2.7b** Validar o player oficial do YouTube nas duas WebViews e sincronizar vídeo, pausa e posição entre dois PCs. Exibir o vídeo completo com controles. Sincronia feita e testada no Chromium com duas contas: pausar no próprio player avisa a sala, quem entra depois cai no ponto certo, e um avanço de outra pessoa faz o player pular e tocar. Atraso acima de 2 s é corrigido. Se o YouTube recusar o vídeo (erros 150/153, comuns no app Linux por não ter `Referer` http), aparece o aviso e o botão "Abrir no YouTube". Falta testar no WebKitGTK e no WebView2 (ver pendência 18).
  - [x] **2.7c** Validar o widget oficial do SoundCloud e sincronizar faixas compatíveis. Permitir volume individual sem alterar a reprodução dos demais. Feito e testado no Chromium; o volume (YouTube e SoundCloud) é só de quem mexe. Falta o teste nas WebViews (2.7e).
  - [x] **2.7d** Spotify experimental. Reconhecer links de músicas e playlists do Spotify e abrir no serviço. Para ouvir juntos, permitir compartilhar um convite oficial de Jam e explicar o requisito Premium remoto. Feito: reconhece o link, explica a Jam e abre no Spotify.
  - [ ] **2.7e** Testar no Linux e Windows entrada tardia, reconexão, saída do anfitrião, anúncios, bloqueio de reprodução automática e conteúdo indisponível. Permitir sair da atividade sem sair da call. Já existem "Sair da atividade" (só para a pessoa) e "Encerrar para todos"; a atividade segue se quem começou sair, e some quando a chamada esvazia.


---

## Fora do MVP

Acesso remoto e modo jogos ficam adiados por tempo indeterminado. A Live não depende de controle de mouse, teclado, gamepad ou de um auxiliar de acesso remoto. O requisito de áudio antes previsto em 4.3 passou para 2.5.

## Distribuição e otimizações independentes

- [ ] **4.4** **Captura de Vídeo por Hardware (60+ FPS / baixa latência):** pipeline nativo com DXGI/NVENC no Windows e PipeWire + VA-API/NVENC no Linux, com ajuste de bitrate e resolução.
- [ ] **4.5** Automatizar empacotamento e geração de instaladores (`.exe` / NSIS no Windows; `.AppImage` / `.deb` / Flatpak no Linux) via GitHub Actions.
