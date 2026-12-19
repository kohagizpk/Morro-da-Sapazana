# 1.1e.4b · Dois clientes em rede virtual no mesmo computador

A criadora tem um computador só, com dual boot. Por isso esta etapa prova a ida e volta entre **dois clientes independentes** dentro do Linux, cada um na própria rede virtual. A prova com Linux e Windows em máquinas diferentes continua aberta na pendência 17c.

## Como funciona, em palavras simples

- O teste cria duas redes virtuais, A e B, sem sudo, usando namespaces de usuário do Linux.
  - Elas se ligam só uma à outra, por um cabo virtual (veth): A usa 10.77.0.1 e B usa 10.77.0.2.
  - Nenhuma das duas repassa pacotes. Nada chega à rede da casa nem à internet.
  - O teste confere `ip_forward = 0` nas duas antes de começar.
- Cada cliente tem:
  - o próprio PipeWire privado, com fones virtuais e pipewire-pulse;
  - um "jogo" sintético (um tom);
  - um Chromium sem tela dentro da própria rede, com o perfil numa pasta temporária;
  - a captura do Sapazana (`Medicao`) com o portão da 15A.
- **Caminho de mídia:** é o mesmo da 4a. O Rust captura o jogo, o portão libera, os blocos viram a trilha da Live na página (`ponteLive`) e seguem por WebRTC. A voz é um tom sintético, numa trilha separada.
- **Do lado de quem recebe:**
  - a voz recebida **toca** nos fones virtuais, junto com o jogo daquela máquina;
  - a Live recebida só é medida e não toca.
- **Sinalização mínima:** o próprio teste copia a oferta de um Chromium para o outro e traz a resposta de volta. Não há servidor de sinalização, STUN nem TURN. As descrições são completas, sem trickle.

| Tom | Frequência |
| --- | --- |
| Jogo de A | 440 Hz |
| Voz de A | 550 Hz |
| Jogo de B | 660 Hz |
| Voz de B | 880 Hz |

### O que é real e o que é simulado

| Parte | Neste teste |
| --- | --- |
| Captura do jogo, portão da 15A, formato dos blocos | real (o mesmo código do app) |
| Trilha da Live na página (AudioWorklet), WebRTC, Opus, ICE | real, no Chromium (mesmo motor da WebView2) |
| Rede entre os dois clientes | real no Linux, mas virtual (veth), sem perdas nem atraso de rede |
| Canal Rust → página | **simulado:** protocolo de depuração do Chromium por pipe, no lugar do canal do Tauri |
| Janela do Sapazana, WebKitGTK, confirmação do usuário | fora do teste; a "nova autorização" é uma medição e um canal novos |
| Voz | tom sintético, não o microfone |
| Fones | saídas virtuais do PipeWire privado |

## Como repetir

Precisa do Chromium, do PipeWire (com pipewire-pulse) e do `iproute2` instalados. Não usa sudo, não abre portas no computador e não toca na sessão de áudio pessoal.

```bash
cd apps/desktop/src-tauri
```

```bash
cargo test rede -- --ignored --nocapture --test-threads=1
```

O teste leva cerca de 55 segundos. A página do cliente fica em `apps/desktop/src/diagnostico/rede/`. O teste compila essa página numa pasta temporária, que não entra no app. O teste fica em `src/diagnostico_audio/testes/isolado/rede.rs`.

## Resultados (16 de dezembro de 2026, 4 rodadas iguais)

Isolamento, medido no sinal recebido (amplitude de cada tom; o tom enviado é −10 dB):

| Caso | Resultado |
| --- | --- |
| A transmite: Live recebida por B | jogo de A −10 dB; voz de A, jogo de B e voz de B abaixo de −74 dB |
| Voz de A, na trilha separada, recebida por B | −10 dB; jogo de A abaixo de −74 dB |
| Voz de B recebida por A | −10 dB |
| Fones virtuais de A | jogo de A e voz de B, ambos a −10 dB (a voz recebida toca junto com o jogo e não entra na Live) |
| Fones virtuais de B | voz de A −10 dB; a Live não toca |
| Jogo de A mudo, chamada ativa | Live em B em silêncio digital, com 53 blocos por segundo ainda chegando; voz de A segue em B; a voz de B segue nos fones de A |
| Saída do jogo de A trocada para outros fones virtuais | a Live segue só com o jogo de A |
| Jogo de A fechado | para com "fonte-sumiu"; nenhum bloco depois; a Live em B fica em silêncio e não passa a outra fonte |
| Papéis invertidos (B transmite) | os mesmos resultados, com os tons trocados |
| Enlace virtual derrubado | A percebeu em 6 a 8 s (estado "disconnected"), sem pacotes novos; ao voltar o enlace, reconectou em 0,1 s, com a Live certa (voz de A na Live entre −66 e −72 dB logo após a volta) |
| Parada e nova autorização | a medição e o canal antigos não entregam mais nada; a nova transmissão volta com o isolamento certo |
| Par de candidatos | sempre `10.77.0.x host` dos dois lados |
| Depois do teste | nenhum processo, pasta, ligação de captura, monitor do portão ou soquete UDP; durante e depois do envio, nenhum soquete dos processos do teste na rede do computador |

Com o jogo mudo, a Live ficou em silêncio digital mesmo com a voz tocando nos mesmos fones. Com o jogo ativo, medir energia na frequência da voz não identifica por si só a origem do sinal. Repetir o teste de silêncio logo após a reconexão na validação física.

Atrasos, por estágio. Cada um foi medido à parte; **não some** as medianas.

| Estágio | A → B | B → A | Como |
| --- | --- | --- | --- |
| Captura (pw-cat) | não medido | não medido | o grafo privado rodava com quantum de 512 amostras (10,7 ms) |
| Portão (Rust) | mediana 88 a 92 ms, p95 149 ms, máx. 150 a 172 ms | igual | da chegada do bloco no Rust até a entrega |
| Rust até a página (inclui o portão) | 78 a 92 ms | 85 a 94 ms | média móvel na página |
| Fila da trilha na página | 76 a 98 ms | 76 a 81 ms | média de 1 s no AudioWorklet (60 ms são a folga inicial) |
| Transporte (buffer do WebRTC no receptor) | 31 a 42 ms | 38 a 43 ms | `jitterBufferDelay` |
| Rede virtual | RTT de até 1 ms; jitter 2 a 3 ms | igual | estatísticas do WebRTC |
| **Ponta a ponta** (chegada no Rust → início do som no receptor) | 240 a 281 ms, mediana 256 a 270 ms | 247 a 297 ms, mediana 259 a 286 ms | 10 inícios de som por rodada, medidos direto |

A ponta a ponta não inclui a captura (antes do Rust) nem a saída de som de quem assiste. A detecção do início tem resolução de cerca de 20 ms (um bloco).

Faltas de dados (17e), em cerca de 18 s de envio por rodada:

| Onde | Resultado |
| --- | --- |
| Fila da trilha de quem transmite | 3 a 9 faltas, somando 29 a 51 ms; a maior teve 8 a 28 ms; nenhum descarte |
| Receptor (ocultação do WebRTC) | 0 ou 1 ocultação, de 10 a 14 ms; nenhuma em silêncio |
| Blocos e pacotes | nenhum bloco perdido entre o Rust e a página; nenhum pacote RTP perdido |

O silêncio da fonte se distingue da falta de dados:
- **silêncio da fonte:** os blocos seguem chegando, e a fila não registra falta;
- **falta de dados:** a fila fica sem blocos. A página agora mostra a duração das faltas, também na prova local da 4a.

Uso de CPU durante o envio (4 s, compilação de teste sem otimização):

| Processo | CPU |
| --- | --- |
| Chromium A (transmite, recebe a voz) | 15 a 16% de um núcleo |
| Chromium B (recebe a Live e a voz, transmite a voz) | 11 a 13% de um núcleo |
| pw-cat da captura | 0,0 a 0,2% |
| Processo do teste em Rust (portão, ponte simulada em base64 e controle dos dois clientes) | 51 a 56% de um núcleo |

O número do Rust **não** representa o app: ele junta o controle do teste, a codificação base64 de cada bloco e uma compilação sem otimização. Os números do Chromium incluem a ponte simulada e os medidores do teste.

## Observação sobre o teste isolado da 15A

Ao rodar tudo de novo, o teste `ponte_com_portao_no_pipewire_isolado` falhou às vezes. Não era falha do portão:
- A conferência completa (a cada 100 ms) às vezes vê a ligação relâmpago antes do monitor congelado e para a captura. Esse caminho é seguro e não entrega nenhum bloco.
- O teste supunha que só o monitor perceberia a ligação. Agora ele aceita os dois detectores e repete até o monitor congelado ser o único a vê-la. Isso aconteceu na 1ª a 4ª tentativa.
- Nas rodadas de hoje, o monitor retomado parou a medição em cerca de 450 ms, contra 50 ms na 15A. Em todas, nenhum bloco saiu. A causa da diferença não foi investigada. O computador estava mais carregado (carga média de 4 a 5).
- O PipeWire privado dos testes agora carrega o módulo `profiler`, como a configuração padrão do PipeWire. Ele é usado para ler o quantum com `pw-top`.

A primeira versão do teste comparava todas as portas do computador antes e depois. Numa repetição, ela acusou portas UDP nos endereços reais da casa, abertas por outro programa durante o teste. Agora o teste só considera soquetes dos próprios processos.

## Limites

- A rede virtual não tem perdas, atraso nem limite de banda. A perda e o atraso numa rede real continuam desconhecidos (17c).
- O canal Rust → página é simulado. O canal do Tauri e a WebKitGTK ficaram de fora. No Windows, a WebView2 é Chromium, mas o Windows não foi testado aqui (17b).
- O Chromium roda com `--no-sandbox` dentro do namespace, porque lá ele é root mapeado. Ele só abre a página local do teste e não tem rota para fora. O DNS também fica desligado.
- O atraso da captura e a saída de som de quem assiste não foram medidos. A ponta a ponta começa na chegada ao Rust e termina na detecção no receptor.
- O maior peso no atraso é do próprio app: o portão (mediana 88 ms) e a fila da trilha (cerca de 78 ms). Esses números entram na decisão da 1.1e.4c.
- Tudo é tom sintético. Microfone real, fones reais, tela e vídeo ficaram de fora. 17a, 17b, 17c, 1.1e.4 e 1.1e continuam abertas.
