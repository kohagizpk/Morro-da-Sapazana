# 1.1e.2 · Roteiro do áudio seletivo no Linux

Esta etapa mede, no diagnóstico de desenvolvimento, o som de **um aplicativo escolhido** do jeito que ele iria para a Live, sem o som do próprio Sapazana. É só um medidor local: não há chamada, rede nem transmissão. Um medidor não comprova a Live entre duas pessoas; isso fica para a 1.1e.4.

A seção **Áudio da Live (PipeWire)** fica no fim da tela **Diagnóstico de mídia**, só no Linux em `npm run dev:desktop`. O ZIP de produção não tem a seção, os comandos nem o código.

## Como funciona, em palavras simples

- O app pede ao PipeWire a lista de fluxos de reprodução (cada programa que está tocando som). Microfones, saídas de som, a mistura dos fones e o próprio Sapazana não entram na lista.
- Você escolhe um aplicativo e confirma. O app abre uma captura **sem ligação automática** e liga nela só as saídas daquele aplicativo. O som continua chegando normalmente aos seus fones.
- A tela recebe só o nível do som (um número). O som em si não sai do processo do Rust, não toca nos fones, não é gravado nem enviado. Nomes e identificadores não são registrados.
- A cada meio segundo, o app confere se a fonte ainda é a mesma e se nada mais foi ligado à captura. Se a fonte sumir, mudar de dono ou ficar duvidosa, a medição para e avisa. Ela nunca troca sozinha para outro aplicativo nem para a mistura dos fones.
- A janela escolhida no seletor de tela **não** define este som. São escolhas separadas.

## Antes de começar

1. Use fones.
2. Feche chamadas e programas de conversa (Discord, navegador com chamada aberta).
3. Escolha um aplicativo com som **não privado**: um player de música com uma faixa sua, ou um vídeo público num navegador com **uma única aba tocando**. Navegadores costumam juntar todas as abas num único fluxo de som. Se outra aba tocar, ela entra junto.

## Passo a passo no Wayland

Na pasta do projeto:

```bash
npm run dev:desktop
```

Abra **Diagnóstico de mídia** e role até **Áudio da Live (PipeWire)**.

1. **Lista vazia.** Sem nada tocando, clique em **Listar aplicativos com som**. Deve aparecer “Nenhum aplicativo tocando som agora”, ou só programas que você reconhece.
2. **Lista com o aplicativo.** Dê play no aplicativo escolhido e clique em **Listar de novo**. O nome dele deve aparecer. O Morro da Sapazana não pode aparecer.
3. **O Sapazana fica fora.** Clique em **Tocar som de teste**. Leia o aviso e clique em **Tocar**: um bipe baixo toca por 2 segundos. Enquanto ele toca, clique em **Listar de novo**. O Sapazana continua fora da lista.
4. **Cancelar.** Marque o aplicativo, clique em **Medir este aplicativo** e depois em **Cancelar**. Nada deve começar: sem ponto vermelho e sem medidor.
5. **Medir.** Marque de novo, clique em **Medir este aplicativo** e em **Medir agora**. Deve aparecer o ponto vermelho com “Medindo o som de …” e o medidor deve acompanhar a música. Você continua ouvindo o aplicativo normalmente, uma vez só.
6. **Voz recebida fora da Live.** Com a medição ativa, pause o aplicativo e espere o medidor mostrar **silêncio**. Clique em **Tocar som de teste** e em **Tocar**. Você ouve o bipe nos fones, mas o medidor deve continuar em **silêncio**.
7. **Pausa com o fluxo ativo.** Ainda pausado, espere 10 segundos. Se o medidor continuar em **silêncio** sem aviso, o aplicativo manteve o fluxo aberto na pausa. Anote. Alguns programas fecham o fluxo depois de um tempo pausado; nesse caso aparece o aviso do passo 8.
8. **Fechar a fonte.** Dê play de novo e confira o medidor. Depois feche o aplicativo por completo. Deve aparecer “O aplicativo fechou o som. A medição parou e nada foi trocado.”, sem ponto vermelho. O app não pode escolher outro aplicativo sozinho.
9. **Trocar a saída.** Se você tiver outra saída de som (caixas, HDMI, outro fone), abra o aplicativo de novo, comece a medir e troque a saída dele no mixer do sistema (por exemplo, `pavucontrol`). O medidor deve continuar acompanhando a música. Se só houver uma saída, anote “não testado”.
10. **Voltar e fechar.** Comece a medir e clique em **Voltar**: o ponto vermelho some. Comece de novo e feche a janela do Sapazana. No terminal, pressione Ctrl+C.
11. **Nada sobrou.** Ainda no terminal, rode:

```bash
pw-link -l | grep -c sapazana-diagnostico-live
```

A resposta esperada é `0`. Seu volume, sua saída padrão e as ligações dos outros programas devem continuar como estavam.

## Resultados (parciais)

Marque **ok**, **falhou (o que apareceu)** ou **não testado**. Não envie capturas com nomes de músicas ou dados pessoais.

| Linha | Linux Wayland | Linux X11 |
|---|---|---|
| Sistema, versão do PipeWire (`pipewire --version`) | Artix Linux, Wayland (wlroots), PipeWire 1.6.12 | |
| Lista vazia | ok | |
| Lista com o aplicativo, sem o Sapazana | ok (Spotify) | |
| Som de teste fora da lista | ok | |
| Cancelar não mede | ok | |
| Medidor acompanha o aplicativo, som normal nos fones | ok | |
| Bipe de teste não mexe no medidor | ok | |
| Pausa: fluxo continua (silêncio) ou fecha (aviso) | ok; não foi anotado qual dos dois casos ocorreu | |
| Fechar o aplicativo para a medição | ok | |
| Troca de saída mantém a medição | não testado | |
| Voltar e fechar limpam a captura | ok (`pw-link` respondeu 0) | |

## O que foi simulado e o que foi medido

**Medido em PipeWire isolado** (teste Rust `captura_seletiva_no_pipewire_isolado`, PipeWire 1.6.12 e WirePlumber 0.5.19 numa pasta temporária, com todos os monitores de dispositivos desligados e sem acesso à sessão da criadora). Dois aplicativos de teste tocaram 440 Hz (“jogo”) e 880 Hz (“voz recebida”), amplitude 0,300 cada, em fones virtuais. O caminho é o mesmo do app: lista, captura sem ligação automática, ligação só das portas escolhidas e conferência.

| Situação | 440 Hz | 880 Hz | Tolerância |
|---|---|---|---|
| Saída local (fones virtuais) | 0,300 | 0,300 | ± 0,03 |
| Captura do “jogo”, com os dois tocando | 0,300 | 0,000 | 440 ± 0,03; 880 < 0,005 |
| “Jogo” em silêncio com fluxo aberto, “voz” tocando | RMS 0,00000, pico 0,00000 | | RMS e pico < 0,001 |
| Depois de mover o “jogo” para outra saída | 0,300 | 0,000 | igual à captura |

No mesmo teste:

- a “voz” fez o papel do Sapazana e não apareceu na lista;
- fechar o “jogo” parou a medição com “fonte-sumiu”;
- um novo “jogo” com o mesmo nome não foi capturado, e a identidade antiga foi recusada;
- parar removeu a captura e manteve as ligações dos outros fluxos e a saída padrão.

O teste passou em 6 repetições seguidas. Para rodar:

```bash
cd apps/desktop/src-tauri && cargo test isolado -- --nocapture
```

**Simulado sem PipeWire:** lista e recusas (microfone, saída, gravador, processo desconhecido, mistura do sistema, fluxo sem portas), pid verificado do cliente nos fluxos nativos, pares de canais, conferência (fonte sumiu, id reaproveitado, outro dono, outra coisa ligada, ligação desfeita) e a interface (confirmação, cancelar, fonte perdida, voltar durante a medição, início atrasado e som de teste com aviso).

**Testado pela criadora em 16/12/2026:** Artix Linux com Wayland, `npm run dev:desktop`, fones e Spotify como fonte. Todos os passos deram o resultado esperado, exceto a troca de saída, que não foi testada. O bipe de teste do Sapazana não entrou na lista nem mexeu no medidor. Na mesma sessão, a linha “Escolher saída de som (setSinkId)” seguiu “Ausente na WebView”, como na 1.1e.1.

**Ainda não testado:** a troca de saída com dispositivos reais, o X11, a Live entre dois PCs (1.1e.4) e o Windows (1.1e.3).

## Limites conhecidos

- **Quem é o Sapazana.** O app reconhece os próprios fluxos pelo processo e pelos subprocessos dele, incluindo o processo da WebView. Fluxos que passam pelo Pulse informam o próprio número de processo, e um programa poderia mentir. Fluxos sem processo conhecido, ou de programas em sandbox, aparecem recusados.
- **Navegadores juntam abas.** Um navegador costuma ter um único fluxo para todas as abas. Se uma chamada estiver aberta em outra aba do mesmo navegador, ela entraria na medição. O diagnóstico não consegue separar isso.
- **Canais.** Fontes mono vão para os dois lados. De fontes com mais de dois canais, só esquerda e direita são medidas.
- **Meio segundo.** A conferência roda a cada 0,5 s. Se a fonte mudar, até meio segundo do som novo pode entrar no medidor antes de parar. Só o nível é afetado, nada é enviado.
- **Ferramentas do PipeWire.** O app usa `pw-dump`, `pw-cat` e `pw-link`, que vêm com o PipeWire, com argumentos fixos e sem shell. Nenhuma biblioteca nova foi baixada: o `serde_json` já vinha com o Tauri.

## Revisão da medição local

O teste isolado repetiu os resultados da tabela, inclusive após a troca de saída virtual. Se a consulta do medidor falhar, o app agora pede ao Rust para encerrar a captura. Se o encerramento não for confirmado, o diagnóstico orienta fechar o app e conferir as ligações. Os testes automatizados simulam os dois casos.

A aprovação desta rodada cobre o medidor local. A conferência periódica não basta para autorizar o envio de áudio em uma chamada. Antes de integrar o transporte, testar a perda e a substituição da fonte durante o envio com sinais sintéticos. Nenhum trecho da fonte indevida pode chegar ao receptor.

## X11 (Prompt 13A)

Esta máquina não tem Xorg nem sessão X11 (`/usr/share/xsessions` não existe). O teste não mexeu na sessão Wayland da criadora e não instalou nada no sistema.

### Como foi feito

- **Xvfb.** Veio do pacote oficial `xorg-server-xvfb 21.1.26-1` do repositório `world` da Artix, baixado com autorização da criadora. A assinatura foi conferida com `pacman-key --verify` (“Good signature”, Artix Buildbot), e o binário foi extraído numa pasta temporária. Display privado `:93`, sem TCP.
- **Ambiente privado.** O teste usou um D-Bus próprio (`dbus-run-session`) e um `XDG_RUNTIME_DIR` e uma pasta pessoal temporários. Rodaram ali PipeWire, WirePlumber e `pipewire-pulse` privados, com os monitores de dispositivos desligados. Também rodou o portal do sistema (`/usr/lib/xdg-desktop-portal`), conectado a esse barramento privado. Sem `WAYLAND_DISPLAY`, com `GDK_BACKEND=x11` e `XDG_SESSION_TYPE=x11`.
- **Fontes.** Só fontes sintéticas: uma bola animada (`videotestsrc pattern=ball` numa janela X11) e um tom de 440 Hz (“Jogo sintetico”). Nenhum seletor foi aceito, e nenhum consentimento foi simulado.
- **App.** Binário de desenvolvimento do Tauri com o Vite em `127.0.0.1:1420`. Os cliques e as fotos do display foram feitos com `xdotool` e `import` no display virtual.
- Ao final, todos os processos foram encerrados e as pastas temporárias, apagadas.

### Resultados por tipo de teste

| Tipo | O que foi verificado | Resultado |
|---|---|---|
| Automatizado com fontes simuladas | Teste Rust `captura_seletiva_no_pipewire_isolado` e testes da interface (`audioLive.test.ts`) | ok. Não depende da sessão gráfica e **não prova vídeo**. |
| X11 virtual (Xvfb), janela | O app abre, o atalho e a tela do diagnóstico aparecem | ok |
| X11 virtual, APIs | Contexto seguro, WebRTC, lista de dispositivos, microfone, câmera e tela | presentes; `setSinkId` ausente, como no Wayland |
| X11 virtual, portal | Interfaces do portal no barramento privado | só o backend GTK subiu; **`org.freedesktop.portal.ScreenCast` ausente** |
| X11 virtual, tela | Testar tela → Permitir uma vez → Abrir seletor do sistema | “Nenhum dispositivo compatível encontrado”; App: nenhum pedido chegou ao tratador. O WebKit registrou: *No such interface “org.freedesktop.portal.ScreenCast”* |
| X11 virtual, áudio da Live | Listar, escolher, confirmar e medir o tom sintético | só “Jogo sintetico” listado; medidor em −13 dB (RMS esperado 0,212 ≈ −13,5 dB); a captura recebeu só as portas do tom |
| X11 virtual, bipe | Som de teste durante a medição | o fluxo do bipe saiu do processo da WebView, filho do app, ficou fora da lista e não foi ligado à captura; medidor seguiu em −13 dB |
| X11 virtual, fonte fechada | Encerrar o tom durante a medição | “O aplicativo fechou o som…”; `pw-link` sem ligações da captura (0) |
| XWayland | — | não testado |
| Xorg real | — | não testado (sem sessão nesta máquina) |

### Causa observada para a tela

No Xvfb, a WebView tentou acessar o portal ScreenCast no barramento privado. Esse barramento oferecia apenas o backend GTK, sem a interface pedida. A confirmação no app preparou a autorização temporária. O pedido de tela da WebView não chegou ao tratador Rust e nenhum vídeo foi capturado. O resultado vale para esse ambiente virtual.

O app **não** troca para captura irrestrita quando o portal falta.

### Menor alternativa para avaliar

1. **Primeiro, sem código novo:** repetir o roteiro abaixo em um computador com uma sessão X11 real. Verifique o portal na própria sessão, sem presumir suporte pelo nome do ambiente gráfico.

```bash
gdbus introspect --session --dest org.freedesktop.portal.Desktop --object-path /org/freedesktop/portal/desktop --xml | grep -F 'interface name="org.freedesktop.portal.ScreenCast"'
```

Se aparecer a linha da interface, prossiga com o teste de vídeo. Se o comando concluir sem linha nem erro, a interface não foi anunciada. Se o D-Bus retornar erro, registre o erro como resultado inconclusivo. A presença da interface sozinha não comprova captura.

2. **Só se o passo 1 falhar nas sessões X11 que importam:** avaliar captura nativa de uma janela escolhida no próprio app, em Rust. Essa captura precisaria de seletor próprio, indicador e confirmação, sem gravar a tela inteira por padrão. É decisão da Chefe e não foi implementada.

O áudio seletivo não depende do portal: a lista e a medição funcionaram iguais no X11 virtual.

### Roteiro para um X11 real (outra máquina)

Use um computador que já tenha sessão X11. Antes de entrar, escolha a sessão X11 na tela de login. Depois:

1. Rode `echo "$XDG_SESSION_TYPE"`. A resposta deve ser `x11`.
2. Rode o comando de verificação do portal acima e anote o resultado.
3. Na pasta do projeto, rode `npm run dev:desktop` e faça os passos 1 a 13 do [roteiro da 1.1e.1](TESTE_1_1E_1.md). Na tela, escolha uma janela vazia.
4. Faça os passos 1 a 11 deste roteiro com fones e um aplicativo com som não privado.
5. Preencha a coluna **Linux X11** da tabela de resultados.

**XWayland (opcional, na sessão Wayland atual).** Rodar `GDK_BACKEND=x11 npm run dev:desktop` usa o XWayland, não um X11 real. A janela fica em X11, mas o portal continua sendo o do Wayland. Se fizer, anote separadamente.
