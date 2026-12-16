# Morro da Sapazana — Arquitetura do Projeto

## 1. Visão Geral
**Morro da Sapazana** é um aplicativo desktop **open-source** que combina:
- **Comunicação (estilo Discord):** servidores, canais de texto, DMs, calls de voz, câmera, chat dentro da call e compartilhamento de tela.
- **Acesso Remoto de Baixa Latência (estilo Parsec):** controle remoto focado em **jogos** (60+ FPS, baixa latência, mouse relativo, teclado e controle/gamepad virtual) e **suporte técnico** para ajudar amigos.

### Perfil e identidade

A foto de perfil, o banner, a bio, o nome de exibição e o @ são editáveis. O nome de exibição pode se repetir e aceita acentos. O @ é público, único e corresponde ao username atual, exibido com o prefixo @. Mudá-lo altera o nome usado no próximo login. Manter o UUID interno imutável para sessões, vínculos, mensagens e permissões. Contas existentes começam com o nome atual, bio vazia e imagens padrão.

Só o titular autenticado edita o perfil. Validar nomes duplicados, tamanho e formato real das imagens no servidor. Gerar versões otimizadas sem metadados pessoais. Exibir uma prévia antes de salvar e permitir remover as imagens. Nunca expor dados de autenticação no perfil público.

### Voz e dispositivos

Nas configurações de voz e na própria call, separar entrada (microfone) e saída (fones ou caixas). Incluir a opção Padrão do sistema para ambas. Guardar as escolhas por máquina. Ao perder um dispositivo, avisar e oferecer a troca sem encerrar a call. Não abrir outro microfone automaticamente nem desfazer o mute.

Processar o microfone localmente antes do envio. Os níveis iniciais de supressão são Desligada, Baixa, Média e Alta. Verificar que a intensidade realmente varia, preservar a fala e evitar filtragem dupla. Não aplicar o filtro ao áudio da live. Testar seleção de saída e processamento nas duas WebViews. Se necessário, avaliar processamento ou roteamento nativo em Rust. Informar limitações em vez de exibir controles sem efeito.

### Acesso remoto dentro da call

A barra da chamada reúne **Live** e **Acesso remoto** lado a lado. A barra lateral continua dedicada a servidores, canais e mensagens. A live permite assistir à tela. Para conceder controle, o dono do PC escolhe um participante da call e confirma o acesso naquela sessão. Sem live, apenas o participante autorizado recebe a tela. Com live, os demais continuam como espectadores.

Encerrar o acesso mantém a conversa e qualquer live independente. A saída ou desconexão de uma das duas pessoas revoga a autorização. Reconectar exige novo consentimento.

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
   - **Voz, câmera, compartilhamento de tela e comandos de controle remoto (mouse/teclado/gamepad)** trafegam **diretamente de PC para PC (P2P)** via WebRTC (SRTP + DataChannel UDP não-ordenado para input de jogos).
   - **STUN** gratuito para descobrir IPs públicos.
   - **TURN** opcional apenas como fallback quando o roteador/CGNAT bloquear conexão direta (ex.: Cloudflare Calls TURN ou `coturn`).

---

## 3. Stack Tecnológica

### Frontend & App Desktop (`apps/desktop`)
- **[Identidade visual v3 aprovada](docs/visual-v3/README.md)** — escultura de gato formada por fileiras de garrafas PET transparentes na cabeça, no corpo, nas patas e na cauda, com olhos turquesa e roxo como destaque da interface. Somente temas claro e escuro.
- **Tauri 2 + Rust** em `apps/desktop/src-tauri` desde a 0.3. A janela usa a [WebView do sistema](https://v2.tauri.app/reference/webview-versions/) (WebKitGTK no Linux e WebView2 no Windows). Isso evita distribuir um navegador completo com cada versão do aplicativo.
- **Desempenho** — priorizar pacotes pequenos e baixo consumo de memória. Medir RAM e CPU em repouso e em chamada com a versão de produção, incluindo os processos da WebView. O tamanho do pacote por si só não demonstra o consumo em execução.
- **Mídia** — na Fase 2, validar WebRTC, codecs, permissões de microfone e câmera e captura de tela separadamente em cada sistema. Se uma WebView não oferecer o suporte necessário, avaliar uma implementação nativa em Rust para o recurso afetado. Manter o servidor leve e a comunicação P2P.
- **React + TypeScript + Vite** (interface moderna e fácil de manter com IAs).
- **Tailwind CSS** (estilização rápida e consistente).

### Servidor de Sinalização & Chat (`apps/server`)
- **Node.js + TypeScript** (mesma linguagem do frontend para facilitar manutenção).
- **Fastify** (API REST leve) + **WebSocket** (`ws` ou `socket.io`) para tempo real e sinalização WebRTC.
- **SQLite** (via Prisma ou Drizzle) no MVP → migração fácil para **PostgreSQL** no futuro.

### Módulo Nativo de Jogos & Controle Remoto (`apps/native-helper` — Fases 3 e 4)
- **Rust** (executável auxiliar leve controlado pelo app desktop via IPC local).
- Responsabilidades futuras:
  - **Injeção de Input (Teclado/Mouse/Mouse Relativo):**
    - Windows: Win32 `SendInput`.
    - Linux: `xdg-desktop-portal` (RemoteDesktop) + `libei` no Wayland; `XTest` / `uinput` como fallback.
  - **Controle Virtual (Gamepad):**
    - Windows: `ViGEmBus`.
    - Linux: `uinput` (emulação de controle Xbox/evdev).
  - **Captura de Tela/Áudio Ultra-Rápida (Fase 4):**
    - Windows: DXGI Desktop Duplication + WASAPI loopback.
    - Linux: PipeWire (vídeo + áudio por aplicativo) + aceleração por hardware (VA-API / NVENC / Vulkan Video).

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
│   ├── desktop/             # App Desktop (Tauri 2 + Rust + React + TS + Tailwind)
│   └── native-helper/       # (Fase 3+) Helper nativo em Rust (Windows + Linux)
└── packages/
    └── shared/              # Tipos TypeScript compartilhados entre server e desktop
```

---

## 5. Divisão do Time de IAs
- **ChatGPT Plus ("A Chefe"):** Arquitetura, quebra de tarefas do `ROADMAP.md`, escrita de prompts detalhados para implementação e revisão crítica.
- **Claude Pro ("O Programador"):** Escrita e refatoração de código, testes e correção de bugs.
- **Google Pro / Gemini ("O Pesquisador"):** Pesquisa de bibliotecas/APIs (especialmente Wayland, PipeWire, WebRTC, Rust), leitura de repositórios inteiros de referência e revisão global do projeto.
