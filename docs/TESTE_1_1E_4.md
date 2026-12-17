# 1.1e.4a · Trilha da Live por WebRTC em um só computador

Até a 1.1e.3, o Sapazana só **media** o som do aplicativo escolhido. Agora ele **envia** esse som por uma trilha WebRTC, como faria numa Live. Quem recebe é um receptor na mesma tela. Não há servidor, nada sai do computador e nada toca nos fones: o receptor só mostra o nível do que chegou.

## Como funciona, em palavras simples

- O Rust captura o som do aplicativo escolhido e o entrega à tela em blocos de 20 ms.
- **Portão (Linux).** O Rust retém cada bloco até uma barreira em ordem o cobrir (correção 15A):
  - um monitor (`pw-cli --monitor`) liga antes da captura existir e lê cada ligação criada no PipeWire, na ordem, mesmo as já desfeitas;
  - a cada 100 ms, uma conferência completa (`pw-dump`) entra no PipeWire como um cliente novo, que serve de marcador;
  - um bloco só sai quando uma conferência começada depois dele passou **e** o monitor já leu o marcador dela. Como o PipeWire entrega os eventos em ordem, isso prova que toda ligação anterior ao bloco foi examinada.
  Não há espera por tempo. Se o monitor atrasar, os blocos esperam. Quando a fila acumula 100 blocos sem cobertura (cerca de 2 s de áudio contínuo), o próximo bloco interrompe o envio com aviso. Uma ligação indevida para a medição e descarta os blocos retidos. O atraso observado nas rodadas ficou entre 42 e 154 ms.
- **Windows.** O próprio Windows separa o som do programa. O Sapazana confere a cada pacote se o programa ainda está aberto.
- Na tela, os blocos viram uma trilha de áudio, que segue por WebRTC até o receptor. O microfone, se você quiser, vai numa **trilha separada**, com medidor próprio.
- O transmissor e o receptor só usam endereços do próprio computador (sem STUN e sem TURN).
- Se a fonte fechar, a trilha fica em silêncio, a medição para e avisa. Ela nunca troca de fonte sozinha.

## O que já foi provado sem você

| Teste | Onde | Resultado |
| --- | --- | --- |
| Só o "jogo" (440 Hz) chega à ponte; a "voz" (880 Hz) fica fora | PipeWire isolado, Rust | 440 Hz = 0,300; 880 Hz < 0,005 |
| Blocos em ordem, sem perdas | PipeWire isolado | 64 blocos em 1,5 s, sequência contínua |
| Atraso do portão (antes da 15A) | PipeWire isolado | 170 a 171 ms |
| Ligação relâmpago da "voz" na captura (60 ms), antes da 15A | PipeWire isolado, 3 vezes | medição parou em 66 a 68 ms; nenhum bloco com som entregue |
| Fonte fechada durante o envio | PipeWire isolado | para com "fonte-sumiu"; nada é entregue depois; captura e monitor fecham |
| Trilha da Live por WebRTC | Chromium (mesmo motor da WebView2), Rust simulado | nível recebido igual ao enviado; silêncio quando a fonte cala ou para |
| Separação das trilhas | Chromium | Live: 440 Hz a −38 dB, 880 Hz a −117 dB. Voz: o contrário |
| Atraso do WebRTC | Chromium | buffer de 37 a 45 ms, nenhum pacote perdido |
| Tela completa, Parar e erros | Chromium, Rust simulado, porta 3000 bloqueada | fluxo completo; Parar encerra tudo; nenhum erro no console |

A criadora confirmou o funcionamento geral da Live local em Linux e Windows. Os dados quantitativos que faltam estão indicados na tabela.

## Antes de começar

- Use fones.
- No Windows, leve no pendrive o arquivo `Morro-da-Sapazana-1.1e.4a-teste-live-Windows-x64.zip`. No Linux, ele está em `/home/julia/Downloads`.
- Use um aplicativo com som que não seja privado, como o Spotify com uma música qualquer. Não use chamadas nem áudio pessoal.
- Não desligue proteções do Windows. Se aparecer um aviso de segurança, anote e pare.

## Passo a passo (igual no Linux e no Windows)

No Linux, abra pelo terminal com `npm run dev:desktop`. No Windows, extraia o ZIP para uma pasta nova e abra o `.exe`.

1. Na entrada, clique em **Diagnóstico de mídia** e desça até **Áudio da Live**.
2. Toque uma música. Clique em **Listar aplicativos com som**, escolha o aplicativo e clique em **Medir este aplicativo**.
3. Clique em **Medir e enviar pela Live local**.
   - Esperado: o medidor da trilha da Live se mexe com a música, como antes.
4. Deixe desmarcada a opção do microfone e clique em **Ligar a Live local**.
   - Esperado: aparece "Recebido na trilha da Live", que se mexe com a música.
   - A música continua normal nos fones. Nada toca em dobro.
5. **Números.** Anote a linha de números embaixo do medidor:
   - blocos recebidos e perdidos;
   - atraso até a tela;
   - faltas;
   - buffer do WebRTC;
   - pacotes perdidos.
6. **Bipe fora da Live.** Pause a música. Toque o **som de teste**.
   - Esperado: você ouve o bipe, e "Recebido na trilha da Live" continua em "silêncio".
7. **Microfone separado.**
   1. Clique em **Desligar a Live local**.
   2. Marque **Incluir o microfone na trilha de voz** e ligue de novo. No Linux, a permissão é liberada para um único pedido.
   3. Com a música pausada, fale.
   - Esperado: só "Recebido na trilha de voz" se mexe. A trilha da Live continua em "silêncio".
   - Dê play: a trilha da Live se mexe com a música.
8. **Fonte fechada.** Feche o aplicativo durante o envio.
   - Esperado: o aviso "O aplicativo fechou o som…" e a Live local some.
9. **Parar e Voltar.**
   1. Meça e envie de novo. Clique em **Parar**: tudo para.
   2. Repita e clique em **Voltar** durante o envio. Volte ao diagnóstico: nada continua.
10. **Uso do processador.** Durante o envio, olhe o uso de CPU do Sapazana:
    - no Windows, no Gerenciador de Tarefas;
    - no Linux, no monitor do sistema.
    - Anote o valor aproximado.

## Resultados

| Passo | Esperado | Linux | Windows |
| --- | --- | --- | --- |
| 3. Medir e enviar | medidor se mexe | ok | ok (relato geral) |
| 4. Live local | recebido acompanha a música | ok | ok (relato geral) |
| 5. Números | anotar | reteste 15A abaixo | não anotados |
| 6. Bipe | Live em silêncio | ok | ok (relato geral) |
| 7. Microfone | só a trilha de voz se mexe | ok | ok (relato geral) |
| 8. Fonte fechada | para e avisa | ok | ok (relato geral) |
| 9. Parar e Voltar | nada continua | ok | ok (relato geral) |
| 10. CPU | anotar | cerca de 6,7% no total (veja abaixo) | não anotada |

## Confirmação no Windows e no Linux

A criadora confirmou que testou a versão 1.1e.4a nos dois sistemas e que funcionou. Os resultados são um relato geral, sem medições individuais no Windows. O teste liga duas conexões no mesmo PC. A prova entre máquinas continua pendente.

## Revisão antes da rede

Passaram 217 testes do desktop e 35 de Rust. No PipeWire isolado, a ligação indevida de 60 ms foi detectada em 66 ms sem entregar blocos durante o incidente.

Em simulação separada com a implementação de Portao, o monitor iniciou em 0 ms. Uma ligação indevida hipotética durou de 10 a 70 ms. Um bloco de teste chegou em 40 ms. O retrato de 100 ms já estava limpo. Em 200 ms, liberar retornou um bloco antes de o alerta simulado ser processado em 250 ms. O teste usou um marcador sintético, sem áudio pessoal nem transmissão. Isso demonstra uma lacuna na garantia de isolamento quando o monitor atrasa. Não foi observado vazamento em uma chamada real.

## Correção 15A · Monitor atrasado (pendência 17d)

**Antes.** O teste `monitor_atrasado_nao_libera_bloco_da_ligacao_transitoria` repetiu o cenário acima com o portão antigo e falhou: liberou o bloco de 40 ms.

**O que se descobriu no PipeWire isolado.** O monitor (`pw-dump --monitor`) foi congelado durante uma ligação relâmpago. Ao voltar, ele mostrou a ligação só como `{"id": 41, "info": null}`, sem origem nem destino. O `pw-mon` perde a ligação do mesmo jeito. O motivo: os dois só imprimem um objeto depois de pedir os detalhes ao PipeWire, e um objeto removido antes disso some. O `pw-cli --monitor` imprime as propriedades do próprio aviso de criação. Ao voltar, ele mostrou a ligação (origem e destino) e, depois dela, o cliente marcador, na ordem certa. Ele entrega cada linha em cerca de 4 ms, mesmo por pipe. Não foi preciso nenhuma dependência nova.

**Depois.** Testes de unidade (tempo simulado):

| Caso | Resultado |
| --- | --- |
| Cenário da Chefe (ligação 10–70 ms, bloco 40 ms, retrato limpo 100 ms, liberação 200 ms, evento 250 ms) | nenhum bloco sai; o evento tardio fecha o portão |
| Grafo estável | os blocos saem em ordem, cada um só depois do marcador seguinte |
| Cliente de outro programa | não cobre nada |
| Monitor congelado com retratos limpos | nada sai; com 2 s de fila, o envio para |
| Eventos inválidos (id ilegível, ligação sem destino, ligação antes dos ids) | recusa e para |
| Fonte ou captura removida | para com o aviso certo |
| Nova autorização depois de uma falha | o portão novo funciona; o fechado não reabre |
| Parar durante a entrega de uma fila com 5 blocos | só o bloco em envio sai; a trava não fica presa durante o envio |

PipeWire isolado, com tons sintéticos (440 Hz "jogo", 880 Hz "voz"), 3 rodadas iguais:

| Caso | Resultado |
| --- | --- |
| Grafo estável por 3 s | 147 a 149 blocos, sequência contínua, só 440 Hz |
| Atraso do portão | mínimo 42 ms, mediana 85 ms, máximo 128 ms |
| Monitor congelado por 560 ms com ligação relâmpago da voz (60 ms), jogo mudo | nenhum bloco chegado depois do congelamento saiu; ao retomar, parou em 50 ms com "ligacao-estranha"; tudo o que saiu era silêncio |
| Monitor congelado por muito tempo | para com "monitor-atrasado", sem entregar nada novo |
| Monitor encerrado | para com "monitor-sumiu" |
| Nova autorização depois das falhas | volta a enviar contínuo, só 440 Hz |
| Fonte fechada | para com "fonte-sumiu"; captura e monitor fecham |

Limites:
- A barreira depende do `pipewire.sec.pid` que o PipeWire mostra para cada cliente. Se o marcador não aparecer, o envio só espera e depois para; ele nunca libera sem cobertura.
- Os blocos já cobertos antes de um congelamento ainda podem sair. O maior atraso observado não é um limite garantido. Eles foram examinados antes de a ligação existir.
- O monitor precisa do `pw-cli`, que acompanha o PipeWire.
- Correção repetida pela criadora no Artix Wayland.

### Revisão independente da 15A

Passaram 217 testes do desktop e 38 de Rust, além de typecheck e git diff --check. Na sessão privada do PipeWire, saíram 149 blocos em 3 segundos de grafo estável. Atraso mínimo de 42 ms, mediana de 85 ms e máximo de 154 ms. Durante o congelamento de 560 ms, nenhum bloco chegado depois do congelamento foi entregue. Após a retomada, a medição parou em 50 ms.

**Reteste manual da 15A no Artix Wayland.** Repita os passos 1 a 9 deste roteiro no Linux. No passo 5, anote os números após cerca de 15 segundos. Não congele processos na sessão pessoal. O objetivo é conferir funcionamento normal, isolamento e limpeza. O congelamento é exclusivo do teste automático isolado.

### Resultado do reteste manual da 15A

A criadora confirmou que a música acionou os dois medidores, o bipe ficou fora da Live, a fala entrou só na voz e fechar o Spotify interrompeu o envio. No momento da captura de tela, o Spotify estava pausado para o bipe. Os dois medidores da Live indicaram silêncio, conforme esperado.

A ponte recebeu 2.069 blocos, sem lacunas na sequência ou descartes. A média móvel do atraso entre Rust e WebView era 125 ms. A fila de reprodução esvaziou seis vezes. A duração dessas interrupções e o efeito audível não foram medidos. O atraso total até outro PC permanece desconhecido.

O buffer do WebRTC estava indisponível. O contador de perdas RTP exibiu 0, mas a versão testada também usava 0 na ausência de dados. Após o reteste, o diagnóstico passou a mostrar “—” nessa situação. O ZIP anterior não inclui esse ajuste.

## Resultado no Linux real antes da 15A

Em 16 de dezembro de 2026, a criadora testou no Artix (Wayland, WebKitGTK), com `npm run dev:desktop`, e relatou que tudo funcionou. É um relato geral, sem detalhes por passo. A linha de números do passo 5 não foi anotada.

Uso durante o envio, medido pela criadora num monitor de processos:

| Processo | CPU | Memória |
| --- | --- | --- |
| `sapazana-desktop` (Rust, compilação de desenvolvimento, sem otimização) | 3,9% | 307 MB |
| `WebKitWebProcess` (a tela, com WebRTC e medidores) | 2,7% | 485 MB |
| `WebKitNetworkProcess` | 0,1% | 74 MB |
| `pw-cat` (captura) | 0,0% | 9,7 MB |

O monitor não entrou no filtro da medição. Essa medição é de antes da correção 15A. A compilação de desenvolvimento não é otimizada; uma versão final deve gastar menos no Rust.

## Limites desta etapa

- Tudo acontece num computador só. A ida e volta entre dois PCs é a 1.1e.4b.
- No Linux, o portão usa as ferramentas de linha de comando do PipeWire. Depois da 15A, elas acrescentaram de 42 a 154 ms de atraso nos testes e abrem um processo a cada 100 ms. Esses números entram na decisão sobre componentes nativos, na 1.1e.4c.
- No Linux, o vídeo em X11 real continua pendente (1.1e.2).
- O diagnóstico continua fora das versões normais. Só existe em `npm run dev:desktop` no Linux e no ZIP de teste do Windows.
