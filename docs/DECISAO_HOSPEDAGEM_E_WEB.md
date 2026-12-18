# Decisão de Arquitetura — Versão Web (Vercel) + Servidor (Square Cloud)

> **Para o ChatGPT ("A Chefe"):** leia esta decisão da criadora e use-a para atualizar `ARCHITECTURE.md`, `ROADMAP.md` e `docs/PENDENCIAS.md` (sem pular as etapas atuais da Fase 1).

---

## 1. O que eu quero fazer (Objetivo)

Quero que o **Morro da Sapazana** funcione no mesmo modelo do Discord:

1. **Site oficial + Versão Web no navegador (na Vercel — plano Hobby gratuito):**
   - Uma página inicial para apresentar o projeto e oferecer o **download do app** para Linux e Windows.
   - E a **própria versão Web do Morro da Sapazana**, acessível direto no navegador sem precisar instalar nada — reaproveitando a mesma interface React + TypeScript + Vite que já estamos construindo.
2. **App Desktop instalável (Tauri 2 + futuro helper nativo em Rust):**
   - Para quem quer instalar no Linux ou Windows e usar os recursos nativos completos (especialmente **ser o Host do controle remoto** e o modo jogos de baixa latência).

---

## 2. Hospedagem e Infraestrutura Definidas (Melhor Custo-Benefício no Brasil)

Em vez de usar Railway/Render/Fly.io, quero adotar esta pilha de produção:

| Camada | Serviço escolhido | Papel | Custo previsto |
| :--- | :--- | :--- | :--- |
| **Site + Versão Web** | **Vercel (Hobby)** | Página de download + app Web no navegador (deploy automático via GitHub) | **R$ 0/mês** |
| **Servidor (`apps/server`)** | **Square Cloud (Hobby — 1 GB RAM)** | API REST, login/perfis, servidores, chat em tempo real (WebSocket) e sinalização WebRTC, 24h no ar com SQLite persistente | **R$ 12,49/mês** |
| **Rede P2P / CGNAT (Fase 2)** | **Cloudflare STUN + Realtime TURN** | STUN gratuito + fallback TURN para redes restritas/CGNAT (até 1 TB/mês grátis) | **R$ 0/mês** |
| **Imagens de perfil/banner (`1.1d`)** | **Cloudflare R2** | Armazenamento de avatares e banners otimizados (até 10 GB grátis, sem taxa de tráfego) | **R$ 0/mês** |
| **Domínio próprio (opcional, futuro)** | **Registro.br (`.com.br`)** | Endereço bonito apontando para a Vercel (a API pode continuar usando `*.squareweb.app` por baixo dos panos) | **R$ 40/ano** (opcional) |

---

## 3. O que funciona na Versão Web vs. no App Desktop

### Funciona direto no Navegador (Vercel)
- Cadastro, login e edição de perfil.
- Servidores, canais de texto e DMs em tempo real.
- Calls de voz, câmera, chat da call e **Live (compartilhar tela)** via WebRTC do navegador.
- **Ouvir e assistir juntos** (YouTube, SoundCloud, Spotify Jam).
- **Participar como convidado no Controle Remoto (Fase 3/4):** assistir à tela do amigo e enviar mouse (inclusive *Pointer Lock*), teclado e controle/gamepad (*Web Gamepad API*) direto do navegador, sem instalar nada.

### Exclusivo do App Desktop baixado (Tauri 2 + Helper Rust)
- **Ser o Host do Controle Remoto** (permitir que um amigo controle o próprio PC para suporte ou jogos — navegadores bloqueiam controle do sistema por segurança).
- Recursos nativos de jogos da Fase 4: captura de vídeo por hardware (60+ FPS), controle virtual no host (`ViGEmBus` / `uinput`), áudio por app sem eco e atalho de pânico global.

---

## 4. Pontos Técnicos para Já Prever na Arquitetura

1. **Interface compatível com Web e Tauri ao mesmo tempo:**
   - Isolar qualquer chamada nativa do Tauri (como `setTitle` — item `03` de `PENDENCIAS.md`) para que o mesmo frontend abra limpo tanto no Tauri quanto em navegadores comuns, sem banners de erro.
   - Avaliar a melhor estrutura no monorepo para compartilhar a interface entre a versão Desktop (Tauri) e a versão Web (Vercel), sem duplicar código.
2. **Preparo do `apps/server` para a Square Cloud (etapa 1.5):**
   - Ler `HOST` (`0.0.0.0`), `PORT` (porta `80` ou `process.env.PORT` fornecida pela plataforma) e `JWT_SECRET` por variáveis de ambiente (item `14` de `PENDENCIAS.md`).
   - Configurar `trustProxy` corretamente atrás do proxy da Square Cloud/Cloudflare para o rate-limit não bloquear todos os usuários juntos (item `15` de `PENDENCIAS.md`).
   - Liberar no `CORS` (`apps/server/src/cors.ts`) as origens exatas da versão Web na Vercel (além das origens do Tauri), via variável de ambiente.
   - Preparar o `squarecloud.app` funcionando com o monorepo (`apps/server`) e validar na 1.5 se a versão do Node.js da Square Cloud suporta `node:sqlite` nativo (além de prever backup simples do arquivo SQLite).
3. **Autenticação e Sessão para Web + Desktop (item `16` de `PENDENCIAS.md`):**
   - Quando planejarmos sessões longas (Refresh Token antes da Fase 2), garantir que o desenho funcione com segurança tanto no app Desktop quanto no navegador (ex.: cofre nativo no Desktop vs. estratégia segura compatível com navegador na Web).

---

## 5. O que eu preciso de você agora (Chefe)

1. Confirme se essa arquitetura (**Vercel Hobby para Site + App Web** + **Square Cloud Hobby para `apps/server`** + **Cloudflare STUN/TURN/R2**) faz sentido com tudo o que já construímos e aponte qualquer risco extra que eu não tenha visto.
2. Proponha as atualizações necessárias em `ARCHITECTURE.md`, `ROADMAP.md` e `docs/PENDENCIAS.md` para incluir a **Versão Web na Vercel** e a **hospedagem na Square Cloud na etapa 1.5**.
3. Diga qual deve ser a nossa **próxima micro-tarefa exata** (respeitando a regra de uma coisa por vez e mantendo o foco em fechar a `1.1c.6` / pendências prioritárias primeiro).
