# Morro da Sapazana — Arquitetura do Projeto

## 1. Visão Geral
**Morro da Sapazana** é um aplicativo de comunicação open-source para servidores, canais, DMs, voz, câmera e Live. O MVP exige compartilhar a tela com som sem devolver a voz de quem assiste. Acesso remoto e jogos por controle remoto estão fora do escopo ativo.

Este documento descreve a arquitetura planejada. O [roadmap](../ROADMAP.md) registra o progresso e as [pendências](PENDENCIAS.md) guardam resultados de testes e riscos. A [decisão de hospedagem e Web](decisions/001-hospedagem-e-web.md) explica as escolhas e quando revê-las.

### Perfil e identidade

A foto de perfil, o banner, a bio, o nome de exibição e o @ são editáveis. O nome de exibição pode se repetir e aceita acentos. O @ é público, único e corresponde ao username atual, exibido com o prefixo @. Mudá-lo altera o nome usado no próximo login. Manter o UUID interno imutável para sessões, vínculos, mensagens e permissões. Contas existentes começam com o nome atual, bio vazia e imagens padrão.

Só o titular autenticado edita o perfil. Verificar conflitos de @, tamanho e formato real das imagens no servidor. Gerar versões otimizadas sem metadados pessoais. Exibir uma prévia antes de salvar e permitir remover as imagens. Nunca expor dados de autenticação no perfil público.

### Conversas privadas entre amigos

A API usa GET e POST em `/friends/:channelId/messages`. O identificador da amizade aceita funciona como canal privado. Cada leitura e escrita verifica a participação na dupla. A tabela `direct_messages` mantém o histórico separado dos canais de comunidade. A exclusão do vínculo apaga a conversa inteira. Validação, paginação, reenvio seguro e retenção de 30 dias seguem as regras dos canais.

O WebSocket envia `direct.changed` com o identificador da conversa apenas às sessões da dupla. A conversa aberta consulta a API após o aviso e após reconectar. O marcador interno `dm` do desktop fica fora das URLs e das inscrições de canais. A instalação pode ler o banco. Não há criptografia de ponta a ponta.

### Convidar pelo servidor e receber por DM (planejado para 1.4.7)

No servidor aberto, **Convites → Convidar amigo** mostra de imediato a lista de amigos com foto ou inicial, nome de exibição e @. Cada linha oferece **Convidar**. É possível escolher alguém sem digitar nada. O servidor já vem escolhido e permanece aberto após o envio. Mostrar **Enviado** e impedir duplicatas enquanto o convite estiver ativo. Identificar quem já participa e excluir contatos bloqueados do seletor. Manter a opção de gerar um código compartilhável no mesmo painel.

A barra de pesquisa é opcional. A cada letra digitada ou apagada, filtrar localmente a lista por qualquer trecho do nome de exibição ou do nome de usuário, ignorando maiúsculas e minúsculas. Aceitar o símbolo @ inicial como opcional. Por exemplo, digitar `bi` encontra tanto `Bia` quanto `@robin`, sem precisar apertar Enter. Limpar a busca restaura a lista completa. A busca se limita aos amigos e não faz uma requisição por letra.

Como atalho, **Convidar para servidor** na DM já seleciona o amigo e permite escolher a comunidade. Os dois caminhos usam a mesma operação e respeitam a permissão de gerar convites, hoje restrita ao dono.

O destinatário recebe na DM um cartão com o nome da comunidade e **Entrar no servidor**. Só ele pode aceitar. Abrir a DM não adiciona ninguém. Após o aceite, o servidor aparece na faixa lateral e o cartão oferece **Abrir servidor**.

Guardar na mensagem uma referência ao convite vinculado ao UUID do destinatário. O código reutilizável dos convites comuns fica fora do histórico, das notificações e dos eventos WebSocket. A API confirma a identidade pela sessão e verifica amizade, bloqueios e permissão no envio e no aceite. Validar a vigência de 24 horas, a revogação e o destinatário na mesma transação que registra a entrada como membro. Cliques repetidos não duplicam o vínculo. Um terceiro não pode usar a referência copiada.

Atualizar o cartão nas duas janelas e ao reconectar. Mostrar quando o convite expirou, foi revogado ou a pessoa já participa. Expirar ou revogar o convite não remove membros.

### Voz e dispositivos

Nas configurações de voz e na própria call, separar entrada (microfone) e saída (fones ou caixas). Incluir a opção Padrão do sistema para ambas. Guardar as escolhas por máquina. Ao perder um dispositivo, avisar e oferecer a troca sem encerrar a call. Não abrir outro microfone automaticamente nem desfazer o mute.

Processar o microfone localmente antes do envio. Os níveis iniciais de supressão são Desligada, Baixa, Média e Alta. Verificar que a intensidade realmente varia, preservar a fala e evitar filtragem dupla. Não aplicar o filtro ao áudio da live. Testar seleção de saída e processamento nas duas WebViews. Se necessário, avaliar processamento ou roteamento nativo em Rust. Informar limitações em vez de exibir controles sem efeito.

### Ouvir e assistir juntos na call

A ação **Juntos** recebe um link e oferece aos participantes um convite para acompanhar a reprodução. Também pode ser acionada a partir de um link reconhecido no chat. Cada pessoa decide se quer entrar e ajusta o volume da mídia independentemente das vozes. Sair da atividade mantém a conversa.

Para conteúdo compatível, cada PC reproduz a mídia diretamente no player oficial. O servidor de sinalização distribui apenas eventos da sessão aos participantes autorizados, incluindo serviço, identificador do conteúdo, estado, posição, horário e sequência da atualização. Quem iniciou controla reprodução, pausa e avanço. Quem entra depois recebe o estado atual e pode sincronizar novamente. Encerrar a sessão quando o anfitrião sair. Não retransmitir a mídia pelo servidor nem pelo canal de voz.

- **YouTube** — usar a [IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) com vídeo visível e controles oficiais. Preservar anúncios e respeitar as [políticas de reprodução](https://developers.google.com/youtube/terms/developer-policies).
- **SoundCloud** — usar a [Widget API](https://developers.soundcloud.com/docs/api/html5-widget) para faixas com reprodução incorporada disponível.
- **Spotify (experimental)** — links comuns abrem no serviço. Para reprodução conjunta, compartilhar um convite de [Jam](https://support.spotify.com/br-pt/article/jam/) criado no Spotify. Participar remotamente requer Premium. Manter a Jam no Spotify, separada dos demais players, conforme a [política da plataforma](https://developer.spotify.com/policy).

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

### Clientes e API

O Desktop e a Web usam a mesma conta e os mesmos contratos. O servidor Fastify gerencia contas, perfis, servidores, canais, mensagens, presença e sinalização das chamadas. Em produção, usar HTTPS para a API e WSS para eventos. Manter desenvolvimento local em loopback.

O cliente Web abre WSS diretamente com o servidor da Square Cloud ou da instalação própria. O proxy HTTP de autenticação da Web não participa dessa conexão. Autenticar o WebSocket na primeira mensagem, com prazo de espera limitado. Até confirmar a sessão, recusar os demais eventos e não enviar dados privados. Validar origem, formato, tamanho e autorização por ação. Não incluir tokens na URL ou nos registros. Ao reconectar, recuperar mensagens perdidas sem duplicação.

Usar Argon2id, testar concorrência e limitar tentativas por IP e por conta sem facilitar o bloqueio de terceiros. A sessão inicial dura 15 minutos em memória. Para sessões longas, prever rotação e revogação conforme a [decisão 001](decisions/001-hospedagem-e-web.md).

### Privacidade

O chat inicial não terá criptografia de ponta a ponta. O servidor poderá ler as mensagens. Explicar isso antes do uso. Definir retenção de histórico, registros e cópias de segurança, exclusão de conta e atendimento a solicitações de titulares. Explicar que conexões diretas podem revelar o IP entre participantes.

### Mídia e custo

Voz, câmera e Live usam WebRTC com SRTP. Antes da primeira conexão, avisar sobre a exposição de IP entre participantes. Com autorização, preferir conexão direta. No modo “Somente retransmissão”, usar exclusivamente TURN desde a negociação, inclusive ao reconectar. Se a retransmissão estiver indisponível, avisar e não iniciar conexão direta. O serviço de retransmissão ainda recebe o IP do cliente. Usar STUN para descobrir rotas e TURN quando necessário, com credenciais temporárias emitidas pelo servidor. Medir tráfego retransmitido e custo antes de ampliar os grupos.

Testar inicialmente até cinco pessoas em voz, quatro com câmera e uma Live simultânea por sala. São hipóteses para os testes. Em conexão direta, cada espectador adicional pode exigir outra cópia do vídeo no upload de quem transmite. Comparar com um servidor de encaminhamento de mídia (SFU) se as medições justificarem.

---

## 3. Stack Tecnológica

### Frontend & App Desktop (`apps/desktop`)
- **[Identidade visual v3 aprovada](visual-v3/README.md)** — escultura de gato formada por fileiras de garrafas PET transparentes na cabeça, no corpo, nas patas e na cauda, com olhos turquesa e roxo como destaque da interface. Somente temas claro e escuro.
- **Tauri 2 + Rust** em `apps/desktop/src-tauri` desde a 0.3. A janela usa a [WebView do sistema](https://v2.tauri.app/reference/webview-versions/) (WebKitGTK no Linux e WebView2 no Windows). Isso evita distribuir um navegador completo com cada versão do aplicativo.
- **Desempenho** — priorizar pacotes pequenos e baixo consumo de memória. Medir RAM e CPU em repouso e em chamada com a versão de produção, incluindo os processos da WebView. O tamanho do pacote por si só não demonstra o consumo em execução.
- **Mídia** — na 1.1e, validar em protótipo a separação do áudio da Live, WebRTC, codecs, permissões de microfone e câmera e captura de tela separadamente em cada sistema. Se uma WebView não oferecer o suporte necessário, avaliar uma implementação nativa em Rust para o recurso afetado. Manter o servidor leve e preferir conexão direta, conforme a seção 2.
- **React + TypeScript + Vite** (interface moderna e fácil de manter com IAs).
- **Tailwind CSS** (estilização rápida e consistente).

### Servidor de Sinalização & Chat (`apps/server`)
- **Node.js + TypeScript** (mesma linguagem do frontend para facilitar manutenção).
- **Fastify** (API REST leve) + **WebSocket** (`ws` ou `socket.io`) para tempo real e sinalização WebRTC.
- **SQLite** com Drizzle e `node:sqlite`, uma instância, chaves estrangeiras ativas, migrações versionadas e restauração testada.

### Integrações nativas de mídia

Se a WebView não permitir isolar a fonte, avaliar um módulo de áudio nativo no Desktop. A captura não depende da implementação de controle remoto.

---

## 4. Estrutura de Pastas (Monorepo)

```text
morro-da-sapazana/
├── README.md                # Como rodar, testar e publicar
├── ROADMAP.md               # Plano de fases e checklist de tarefas
├── PRIVACIDADE.md           # Aviso de privacidade (o site aponta para ele)
├── docs/
│   ├── ARCHITECTURE.md      # Este arquivo (visão técnica geral)
│   ├── RULES.md             # Regras obrigatórias para todas as IAs
│   ├── PENDENCIAS.md        # Riscos e pendências conhecidas
│   ├── decisions/           # Decisões de arquitetura
│   ├── visual-v3/           # Identidade visual aprovada
│   └── testes/              # Roteiros de teste por tarefa (histórico das fases)
├── apps/
│   ├── server/              # API leve (Node.js + TS + Fastify + WebSocket + SQLite)
│   ├── desktop/             # Interface (React + TS + Tailwind); inclui src-tauri, o app Tauri antigo
│   └── web/                 # Site de apresentação e download (Vercel); recebe a interface em /app/
├── electron/                # App Linux e Windows: abre a versão web no Chromium
├── packages/
│   └── shared/              # Tipos e validações comuns entre server e interface
└── scripts/                 # Publicação e manutenção (Square Cloud, backups, chaves)
```

Extrair componentes para `packages/ui` e lógica de sessão, rede e chamadas para `packages/client` quando houver consumidores compartilhados. Isolar chamadas do Tauri em adaptadores do Desktop. Não criar pacotes vazios ou `apps/native-helper` por antecipação.

---

## 5. Divisão do Time de IAs
- **ChatGPT Plus ("A Chefe"):** Arquitetura, quebra de tarefas do `ROADMAP.md`, escrita de prompts detalhados para implementação e revisão crítica.
- **Claude Pro ("O Programador"):** Escrita e refatoração de código, testes e correção de bugs.
- **Google Pro / Gemini ("O Pesquisador"):** Pesquisa de bibliotecas/APIs (especialmente Wayland, PipeWire, WebRTC, Rust), leitura de repositórios inteiros de referência e revisão global do projeto.
