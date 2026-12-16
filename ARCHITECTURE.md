# Morro da Sapazana — Arquitetura do Projeto

## 1. Visão Geral
**Morro da Sapazana** é um aplicativo de comunicação open-source para servidores, canais, DMs, voz, câmera e Live. O MVP exige compartilhar a tela com som sem devolver a voz de quem assiste. Acesso remoto e jogos por controle remoto estão fora do escopo ativo.

### Perfil e identidade

A foto de perfil, o banner, a bio, o nome de exibição e o @ são editáveis. O nome de exibição pode se repetir e aceita acentos. O @ é público, único e corresponde ao username atual, exibido com o prefixo @. Mudá-lo altera o nome usado no próximo login. Manter o UUID interno imutável para sessões, vínculos, mensagens e permissões. Contas existentes começam com o nome atual, bio vazia e imagens padrão.

Só o titular autenticado edita o perfil. Validar nomes duplicados, tamanho e formato real das imagens no servidor. Gerar versões otimizadas sem metadados pessoais. Exibir uma prévia antes de salvar e permitir remover as imagens. Nunca expor dados de autenticação no perfil público.

### Voz e dispositivos

Nas configurações de voz e na própria call, separar entrada (microfone) e saída (fones ou caixas). Incluir a opção Padrão do sistema para ambas. Guardar as escolhas por máquina. Ao perder um dispositivo, avisar e oferecer a troca sem encerrar a call. Não abrir outro microfone automaticamente nem desfazer o mute.

Processar o microfone localmente antes do envio. Os níveis iniciais de supressão são Desligada, Baixa, Média e Alta. Verificar que a intensidade realmente varia, preservar a fala e evitar filtragem dupla. Não aplicar o filtro ao áudio da live. Testar seleção de saída e processamento nas duas WebViews. Se necessário, avaliar processamento ou roteamento nativo em Rust. Informar limitações em vez de exibir controles sem efeito.

### Ouvir e assistir juntos na call

A ação **Juntos** recebe um link e oferece aos participantes um convite para acompanhar a reprodução. Também pode ser acionada a partir de um link reconhecido no chat. Cada pessoa decide se quer entrar e ajusta o volume da mídia independentemente das vozes. Sair da atividade mantém a conversa.

Para conteúdo compatível, cada PC reproduz a mídia diretamente no player oficial. O servidor de sinalização distribui apenas eventos da sessão aos participantes autorizados, incluindo serviço, identificador do conteúdo, estado, posição, horário e sequência da atualização. Quem iniciou controla reprodução, pausa e avanço. Quem entra depois recebe o estado atual e pode sincronizar novamente. Encerrar a sessão quando o anfitrião sair. Não retransmitir a mídia pelo servidor nem pelo canal de voz.

- **YouTube** — usar a [IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) com vídeo visível e controles oficiais. Preservar anúncios e respeitar as [políticas de reprodução](https://developers.google.com/youtube/terms/developer-policies).
- **SoundCloud** — usar a [Widget API](https://developers.soundcloud.com/docs/api/html5-widget) para faixas com reprodução incorporada disponível.
- **Spotify** — links comuns abrem no serviço. Para reprodução conjunta, compartilhar um convite de [Jam](https://support.spotify.com/br-pt/article/jam/) criado no Spotify. Participar remotamente requer Premium. Manter a Jam no Spotify, separada dos demais players, conforme a [política da plataforma](https://developer.spotify.com/policy).

Antes da implementação, rever as regras dos serviços e testar as duas WebViews. Aceitar apenas URLs HTTPS de domínios e formatos reconhecidos. Construir o player a partir de identificadores validados, sem carregar HTML fornecido por usuários ou conceder permissões nativas a conteúdo externo. Carregar o player apenas após adesão. Quando a incorporação falhar, explicar o motivo disponível e oferecer abrir no serviço original sem indicar sincronização ativa.

### Live com som sem retorno da chamada

Quem transmite ouve o jogo e os amigos. Quem assiste ouve o jogo pela Live e os amigos pela chamada, sem receber a própria voz de volta pela Live. Isso vale também ao compartilhar a tela inteira e em grupos.

- Separar a escolha da tela ou janela da escolha do aplicativo que fornece o som. Exibir a fonte de áudio antes de iniciar. Capturar apenas o som autorizado, sem gravar a mistura final dos fones. Se o aplicativo agrupar várias janelas ou abas, informar o alcance da captura e recusar fontes que misturem a chamada.
- Manter o microfone do transmissor na trilha de voz da call. A trilha de áudio da Live acompanha o vídeo e exclui todos os sons do Sapazana, inclusive as vozes recebidas. Não reproduzir a própria transmissão localmente. Silenciar o microfone mantém o som do jogo. Ajustar o volume da Live não altera o volume das vozes.
- Se perder a fonte ou a separação, interromper o áudio da Live e avisar. Nunca trocar automaticamente para a saída geral. Oferecer nova seleção ou continuar só com vídeo por escolha explícita. Esse modo de contingência não satisfaz o requisito do MVP.
- Tratar à parte o eco acústico de caixas de som captado pelo microfone. Cancelamento acústico e supressão de ruído não substituem a separação das fontes.
- Linux: testar captura seletiva dos fluxos de reprodução no PipeWire, mantendo a saída local. No Wayland, selecionar vídeo pelo portal ScreenCast. A Live independe do portal RemoteDesktop.
- Windows: avaliar [captura por processo via WASAPI](https://learn.microsoft.com/en-us/samples/microsoft/windows-classic-samples/applicationloopbackaudio-sample/), incluindo os subprocessos necessários. A amostra exige build 20348 ou posterior. Investigar alternativa para Windows 10 anterior e validar cada versão antes de anunciar suporte.
- Web: verificar se o navegador oferece [captura da aba com áudio](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia) e se a chamada fica isolada. Não prometer som do sistema em todos os navegadores.

**Sistemas Operacionais Alvo:**
- **Linux** (X11 e Wayland — GNOME/Mutter, KDE/KWin, wlroots/Hyprland/Sway; GPUs NVIDIA, AMD e Intel)
- **Windows** (10 e 11)
- *(macOS fora de escopo)*

**Princípio:** Construído do zero (não é fork de nenhum projeto), reaproveitando bibliotecas, drivers e protocolos open-source maduros.

---

## 2. Arquitetura de Rede (Híbrida: Servidor Leve + Mídia P2P)

1. **Servidor Web Leve (`apps/server`):**
   - Responsável por: autenticação/perfis, lista de servidores/canais, histórico de mensagens de texto/DMs, status online e **sinalização WebRTC** (apresentar dois PCs para eles se conectarem).
   - Leve o suficiente para rodar em hospedagem web barata/gratuita (Fly.io, Railway, Render ou VPS simples) e também suportar **self-hosting**.
2. **Conexão Direta P2P (WebRTC):**
   - **Voz, câmera e Live** usam WebRTC com mídia protegida por SRTP. Manter voz e áudio da Live em trilhas distintas.
   - **STUN** gratuito para descobrir IPs públicos.
   - **TURN** opcional apenas como fallback quando o roteador/CGNAT bloquear conexão direta (ex.: Cloudflare Calls TURN ou `coturn`).

---

## 3. Stack Tecnológica

### Frontend & App Desktop (`apps/desktop`)
- **[Identidade visual v3 aprovada](docs/visual-v3/README.md)** — escultura de gato formada por fileiras de garrafas PET transparentes na cabeça, no corpo, nas patas e na cauda, com olhos turquesa e roxo como destaque da interface. Somente temas claro e escuro.
- **Tauri 2 + Rust** em `apps/desktop/src-tauri` desde a 0.3. A janela usa a [WebView do sistema](https://v2.tauri.app/reference/webview-versions/) (WebKitGTK no Linux e WebView2 no Windows). Isso evita distribuir um navegador completo com cada versão do aplicativo.
- **Desempenho** — priorizar pacotes pequenos e baixo consumo de memória. Medir RAM e CPU em repouso e em chamada com a versão de produção, incluindo os processos da WebView. O tamanho do pacote por si só não demonstra o consumo em execução.
- **Mídia** — antes da 1.5, validar em protótipo a separação do áudio da Live, WebRTC, codecs, permissões de microfone e câmera e captura de tela separadamente em cada sistema. Se uma WebView não oferecer o suporte necessário, avaliar uma implementação nativa em Rust para o recurso afetado. Manter o servidor leve e a comunicação P2P.
- **React + TypeScript + Vite** (interface moderna e fácil de manter com IAs).
- **Tailwind CSS** (estilização rápida e consistente).

### Servidor de Sinalização & Chat (`apps/server`)
- **Node.js + TypeScript** (mesma linguagem do frontend para facilitar manutenção).
- **Fastify** (API REST leve) + **WebSocket** (`ws` ou `socket.io`) para tempo real e sinalização WebRTC.
- **SQLite** (via Prisma ou Drizzle) no MVP → migração fácil para **PostgreSQL** no futuro.

### Integrações nativas de mídia

Se a WebView não permitir isolar a fonte, avaliar um módulo de áudio nativo no Desktop. A captura não depende da implementação de controle remoto.

---

## 4. Estrutura de Pastas (Monorepo)

```text
morro-da-sapazana/
├── ARCHITECTURE.md          # Este arquivo (visão técnica geral)
├── ROADMAP.md               # Plano de fases e checklist de tarefas
├── RULES.md                 # Regras obrigatórias para todas as IAs
├── docs/                    # Prompts, decisões técnicas e guias
├── apps/
│   ├── server/              # Servidor leve (Node.js + TS + WebSocket + SQLite)
│   └── desktop/             # App Desktop (Tauri 2 + Rust + React + TS + Tailwind)
└── packages/
    └── shared/              # Tipos TypeScript compartilhados entre server e desktop
```

---

## 5. Divisão do Time de IAs
- **ChatGPT Plus ("A Chefe"):** Arquitetura, quebra de tarefas do `ROADMAP.md`, escrita de prompts detalhados para implementação e revisão crítica.
- **Claude Pro ("O Programador"):** Escrita e refatoração de código, testes e correção de bugs.
- **Google Pro / Gemini ("O Pesquisador"):** Pesquisa de bibliotecas/APIs (especialmente Wayland, PipeWire, WebRTC, Rust), leitura de repositórios inteiros de referência e revisão global do projeto.
