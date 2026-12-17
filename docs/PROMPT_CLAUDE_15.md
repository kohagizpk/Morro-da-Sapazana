# Prompt 15 · 1.1e.4a — Trilha da Live por WebRTC em um só computador

Escrito pelo Programador, no papel de Chefe, com a autorização da criadora (16/12/2026). Leia RULES.md, ARCHITECTURE.md (Live com som sem retorno), a pendência 17 e os roteiros 1.1e.2 e 1.1e.3. Preserve docs/DECISAO_HOSPEDAGEM_E_WEB.md fora dos commits.

## Divisão da 1.1e.4

- **1.1e.4a** (esta rodada): num só computador, levar o som do aplicativo escolhido do Rust para a WebView e enviá-lo por WebRTC entre duas conexões locais. A voz segue em trilha separada. Provar que nenhum som indevido sai antes do envio.
- **1.1e.4b**: entre dois PCs na mesma rede, nos dois sentidos (Linux ↔ Windows), com sinalização mínima de desenvolvimento. Depende de um segundo computador.
- **1.1e.4c**: registrar a decisão sobre componentes nativos (ponte de áudio pela WebView ou WebRTC nativo em Rust), com as medições da 4a e da 4b.

## Única entrega desta rodada

1. **Ponte de áudio.** O Rust entrega à WebView o áudio da captura escolhida (PipeWire no Linux, WASAPI por processo no Windows) em blocos de 10 a 20 ms, por canal binário do Tauri. A WebView transforma os blocos numa `MediaStreamTrack` (AudioWorklet e `MediaStreamAudioDestinationNode`). Nada é gravado. A trilha não toca localmente. Medir atraso, blocos perdidos e uso de CPU.
2. **Portão da fonte.** Pendência aberta na revisão da 1.1e.2: nenhum bloco sai do Rust sem identidade confirmada para aquele trecho. No Linux, a conferência a cada 500 ms não basta: bloquear a entrega a cada mudança do grafo do PipeWire até nova conferência e descartar o que não passar. No Windows, conferir o processo a cada pacote. Ao perder a fonte, entregar silêncio, parar e avisar. Nunca trocar de fonte sozinho.
3. **Prova local.** Duas `RTCPeerConnection` na mesma WebView (transmissor e receptor), só com candidatos do próprio computador (tipo host), trocados dentro da página, sem STUN nem TURN. Navegadores não oferecem candidatos de loopback; o tráfego para o próprio endereço não sai da máquina. Use apenas sons sintéticos: tom de 440 Hz no "jogo", e o bipe de 880 Hz pelo Sapazana fazendo o papel da voz recebida. O receptor mostra o nível da trilha da Live e confirma o 440 Hz sem o 880 Hz. A voz (microfone) vai numa trilha separada, com medidor próprio.
4. **Limites.** Só no diagnóstico (Linux em desenvolvimento e ZIP de teste do Windows, feature desligada por padrão). Não altere servidor, CSP, permissões gerais nem produção. Não implemente sinalização em rede, contas, salas ou vídeo.

## Verificação

- Use só fontes sintéticas. Estenda o teste PipeWire isolado para passar pela ponte e pelo portão.
- Inclua: troca de fonte no meio do envio, fonte fechada, silêncio, parar, cancelar, recarregar e respostas tardias. Nenhum trecho de fonte indevida pode chegar ao receptor.
- Rode os testes do desktop, do servidor e do Rust, o typecheck, o build e o `git diff --check`. Confira a ausência na produção para Linux e Windows.
- Gere um novo ZIP de teste para o Windows.
- Crie docs/TESTE_1_1E_4.md com o roteiro da criadora no Linux e no Windows.
- Não marque a 1.1e.4 nem a pendência 17.
