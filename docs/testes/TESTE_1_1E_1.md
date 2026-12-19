# 1.1e.1 · Roteiro do diagnóstico de mídia

Esta tela mostra o que a janela do aplicativo (a WebView) oferece para microfone, câmera e tela. Ela não prova que a Live vai separar o som do jogo da voz da chamada. Isso fica para a 1.1e.2 (Linux) e a 1.1e.3 (Windows).

A tela só existe no modo de desenvolvimento, dentro do Tauri. **O ZIP comum de produção não serve para este teste:** nele, o atalho, a tela e o tratador de permissões não existem. Também não aparece abrindo o endereço do Vite num navegador comum.

Não precisa do servidor nem de conta. Nada é gravado, enviado ou guardado. A tela não mostra nomes de dispositivos nem de janelas.

## Duas perguntas diferentes

Cada teste de captura passa por até duas perguntas. Não confunda as duas:

1. **A confirmação do app.** Aparece dentro da tela do diagnóstico, com os botões **Cancelar** e **Permitir uma vez**. Ela vale só para aquele recurso e só para aquela tentativa. Cancelar aqui não pede nada ao sistema.
2. **A pergunta ou o seletor do sistema.** Só aparece depois de **Permitir uma vez**. Na tela, é o seletor do sistema para escolher o que compartilhar; ele continua sendo do sistema. No microfone e na câmera, o Linux pode não mostrar nada além da confirmação do app.

Na coluna “Resultado”, uma linha menor começa com **App:** e diz se o pedido chegou ao tratador do app e o que ele decidiu. Ela não mostra nomes nem endereços.

## Antes de começar

1. Feche aplicativos com dados privados abertos (e-mail, banco, conversas). Para o teste de tela, deixe aberta uma janela vazia, por exemplo um editor de texto sem nada escrito.
2. Use fones. O teste do microfone não toca o som nos fones; se você ouvir a própria voz, pare e anote.
3. Anote o sistema. No Linux, abra um terminal e rode:

```bash
echo "$XDG_SESSION_TYPE"
```

A resposta é `wayland` ou `x11`. Anote também o nome e a versão da distribuição. A tela do diagnóstico não tenta adivinhar isso.

## Linux

Feche qualquer janela do Morro da Sapazana que tenha ficado aberta. Na pasta do projeto, rode:

```bash
npm run dev:desktop
```

Espere a janela abrir. Na entrada, abaixo de “Criar conta”, aparece o link discreto **Diagnóstico de mídia** com o selo “desenvolvimento”.

1. **Abrir.** Clique em **Diagnóstico de mídia**. Nenhuma pergunta deve aparecer. A coluna “Tentativa” deve mostrar “Não testado” em todas as linhas.
2. **Listar dispositivos.** Clique em **Listar (só contagens)**. Devem aparecer só números. Repita no fim do roteiro e compare.
3. **Recusar no app.** Clique em **Testar microfone**. Aparece a confirmação do app. Clique em **Cancelar**. O resultado deve dizer “Cancelado no app. Nada foi pedido à WebView.” O indicador de microfone do sistema não deve acender.
4. **Permitir o microfone.** Clique de novo em **Testar microfone** e depois em **Permitir uma vez**. Se o sistema perguntar algo, anote o que apareceu e permita. Deve aparecer o ponto vermelho com “Capturando o microfone agora” e o medidor. Fale: o resultado deve chegar a “som observado”. Confira a linha **App:**: deve dizer “microfone: permitido”.
5. **Parar.** Clique em **Parar**. O ponto vermelho e o medidor somem. O indicador de microfone do sistema deve apagar em poucos segundos.
6. **Silêncio.** Repita o passo 4 e fique 5 segundos em silêncio, num lugar quieto. O resultado deve dizer que nenhum som foi observado, sem chamar isso de erro. Pare.
7. **Câmera.** Clique em **Testar câmera** e em **Permitir uma vez**. Confira a prévia sem som. Clique em **Parar** e confira que a luz da câmera apagou.
8. **Tela.** Clique em **Testar tela** e em **Permitir uma vez**. O app pede um segundo clique: **Abrir seletor do sistema**. Clique nele em até 25 segundos. No seletor do sistema, escolha a janela vazia. Confira a prévia sem som. Depois pare pelo botão do próprio sistema, se houver. O resultado deve dizer “Interrompida: a fonte foi encerrada fora do app”.
9. **Cancelar o seletor do sistema.** Repita a tela e, no seletor do sistema, cancele. Anote o resultado e a linha **App:**.
10. **Deixar a autorização vencer.** Clique em **Testar tela**, depois em **Permitir uma vez**, e não clique em mais nada por 25 segundos. O resultado deve dizer que a autorização venceu e que nada foi pedido.
11. **Voltar durante a captura.** Inicie a câmera e clique em **Voltar**. A luz da câmera deve apagar. O nome que estava digitado na entrada deve continuar lá, e o foco volta para o link do diagnóstico.
12. **Teclado.** Use só Tab, Enter, Espaço e Esc. Esc cancela a confirmação. Troque entre os temas Escuro e Claro e confira se tudo continua legível.
13. Feche a janela e pressione Ctrl+C no terminal.

Se uma linha **App:** disser “nenhum pedido chegou ao tratador”, anote, feche o aplicativo e abra de novo antes de continuar. A WebView pode reaproveitar uma decisão anterior sem consultar o app.

Para comparar X11 e Wayland no mesmo computador, saia da sessão e escolha a outra na tela de login antes de repetir. Rodar com `GDK_BACKEND=x11` dentro de uma sessão Wayland usa o XWayland, que não é a mesma coisa que uma sessão X11. Se fizer assim, anote separadamente.

## Windows x64

O ZIP de teste não traz esta tela. O tratador de permissões existe só no Linux: no Windows, depois de **Permitir uma vez**, a pergunta é da própria WebView2, e a linha **App:** diz que não há tratador nativo nesta plataforma.

Para testar, é preciso um Windows com Node.js, Rust e WebView2 instalados, a pasta do projeto e `npm ci` já executado. Depois:

```bash
npm run dev:desktop
```

Repita os passos 1 a 13 do Linux. Se esse ambiente não estiver disponível, registre “não testado” e aguarde a orientação da Chefe.

## Resultados com o tratador (parciais)

Marque em cada célula o resultado observado: **ok**, **recusado**, **sem dispositivo**, **ausente na WebView**, **falhou (nome do erro)** ou **não testado**. Anote também a linha **App:** quando ela ajudar. Não envie capturas de tela com dados pessoais.

| Linha | Linux Wayland | Linux X11 | Windows x64 |
|---|---|---|---|
| Sistema e versão | | | |
| Contexto seguro | | | |
| WebRTC (só presença) | | | |
| Lista de dispositivos (contagens antes e depois) | | | |
| Microfone: cancelar no app | | | |
| Microfone: permitir uma vez e som observado | OK, medidor reage à fala | | |
| Microfone: silêncio sem erro | | | |
| Câmera: prévia e luz apagada ao parar | Prévia confirmada com npm run dev:desktop. Luz ao parar não conferida separadamente. | | |
| Tela: seletor do sistema e prévia (só vídeo) | OK com npm run dev:desktop. Duas capturas seguidas com Parar entre elas. | | |
| Tela: parar pelo sistema (interrompida) | | | |
| Tela: cancelar o seletor do sistema | | | |
| Tela: autorização vencida | | | |
| Saída de som (só presença) | | | |
| Voltar durante a captura | | | |
| Teclado e dois temas | | | |

## Tratador de permissões no Linux (Prompt 12A)

O que mudou para destravar os testes:

- **Onde existe.** Só no Linux em `npm run dev:desktop`. Qualquer compilação empacotada, inclusive `tauri build --debug`, não contém o tratador nem os comandos dele. No Windows nada mudou.
- **O que libera.** Só o recurso confirmado em **Permitir uma vez**, uma única vez, por até 30 segundos. Qualquer pedido de mídia consome a autorização, mesmo quando é recusado. Pedidos combinados (microfone e câmera juntos), de outro tipo ou sem confirmação são recusados.
- **De onde aceita.** Só da janela principal e da origem de desenvolvimento `http://127.0.0.1:1420`. A origem vem do carregamento da página visto pelo próprio Tauri, não do que a página declara. Recarregar ou navegar invalida a autorização.
- **O que registra.** Só o tipo do pedido e a decisão, para a linha **App:**. Nenhum conteúdo, nome, identificador ou endereço.
- **Cancelar, voltar ou fechar** encerram a autorização na hora. Uma captura que chegue depois disso é parada imediatamente.

Limites conhecidos:

- **Tela por exclusão.** No wry 0.58.2, a tela é reconhecida por exclusão: um pedido de mídia que não é de áudio nem de vídeo. A versão do WebKitGTK que o identificaria diretamente não está ligada nesta compilação. Como só a tela confirmada naquela tentativa é liberada, o risco fica restrito a essa janela de tempo.
- **Quadros internos.** O pedido que chega ao Rust não diz de qual quadro da página ele veio. O app não usa quadros internos (iframes), e a autorização é única e curta. Mesmo assim, o tratador não consegue distinguir um quadro interno da página principal.
- **Decisões guardadas pela WebView.** A WebView pode reaproveitar uma decisão sem consultar o tratador. A linha **App:** mostra quando nenhum pedido chegou.
- **Seletor no Wayland.** A tela depende do portal do sistema. Num compositor wlroots, o seletor só aparece se houver um portal compatível instalado. Se não aparecer, anote; o app não tenta contornar.
- **Tela em dois cliques.** A WebView exige que o seletor seja aberto no próprio clique. Por isso, **Permitir uma vez** registra a autorização e **Abrir seletor do sistema** abre o seletor, sem nenhuma espera entre o clique e o pedido.

## Histórico · primeiro resultado real, antes do tratador

Em 16 de dezembro de 2026, a criadora abriu o diagnóstico com `npm run dev:desktop`, ainda sem o tratador.

- **Sistema.** Artix Linux (rolling), sessão `wayland`, compositor baseado em wlroots, WebKitGTK 2.54.5, Tauri 2.13.1 e wry 0.58.2.
- **Presença.** Contexto seguro, WebRTC, lista de dispositivos, microfone, câmera e tela estão presentes. A escolha de saída de som (`setSinkId`) está ausente na WebView.
- **Lista antes de qualquer permissão.** 1 entrada de som, 0 saída de som e 1 câmera.
- **Microfone, câmera e tela.** Os três voltaram como “Recusado ou cancelado”, sem nenhuma janela de permissão.

**Causa: o aplicativo, não a criadora nem o sistema.** O wry só responde a pedidos de permissão quando o aplicativo registra um tratador (`on_permission_request` no Tauri). Na época, o Morro da Sapazana não registrava nenhum. Sem resposta, o WebKitGTK recusa o pedido sozinho, sem mostrar janela de permissão. A criadora confirmou que nenhuma janela de permissão apareceu. A Chefe autorizou o tratador no Prompt 12A.

## O que foi verificado sem dispositivos reais

- 44 testes automáticos do diagnóstico com microfone, câmera, tela e tratador simulados: ausência de API, confirmação do app, cancelar antes, durante e depois da autorização, recusa do tratador, comando inexistente (Windows), autorização vencida, seletor da tela só no clique, pedido único por clique, repetição, resposta atrasada, limpeza ao parar e ao voltar e dados do tratador sem texto livre.
- 12 testes Rust da política: recusa sem autorização, tipo incorreto, pedido combinado, janela e origem inválidas, prazo, cancelamento, repetição, troca de autorização, navegação e limite de registros.
- A compilação de produção não contém o código, os textos, os estilos, o tratador nem os comandos do diagnóstico. Um binário de desenvolvimento compilado à parte contém os comandos, o que confirma que a separação funciona.
- Antes do tratador, no Chromium do ambiente de desenvolvimento: abrir a tela não chamou nenhuma função de mídia, e voltar manteve o nome digitado.

Esses testes não substituem o roteiro acima, que usa a WebView real com permissões reais.

### Reteste de tela no Artix Wayland

A captura da criadora mostra o pedido de tela permitido pelo tratador Rust, erro de vídeo 4 e encerramento pelo app. A permissão do app não confirma que chegaram quadros. Na simulação do desktop, a falha libera a trilha e permite outro pedido.

Com o plugin temporário do PipeWire 1.6.12, duas execuções isoladas de vídeo sintético passaram cinco quadros cada pelo GStreamer (videotestsrc, pipewiresink, conexão manual com pw-link, pipewiresrc, videoconvert e fakesink). Esse teste não utilizou o portal, o WebKitGTK ou uma tela real. A causa do erro de reprodução segue em investigação.

A criadora confirmou que o seletor reabriu na segunda tentativa e o erro 4 se repetiu. O filtro retornou `FONTE_PIPEWIRE`, `FLUXO_INTERROMPIDO`, `FORMATO`, `ERRO_WEBKIT` e `ERRO_GSTREAMER`. O código FORMATO reúne vários avisos e não identifica onde a negociação falhou. Em sessões isoladas com fonte sintética 1920 × 1080, o receptor registrou BGRx, BGRA e RGBx em três testes. Ao solicitar BGR10A2_LE na fonte, o receptor registrou I420. Não há confirmação do formato usado pela tela real.

### Teste do caminho gráfico da tela

No teste seguinte, o filtro indicou oferta, recebimento e configuração de DMA_DRM em DMA-BUF, AR24 e taxa variável. Em seguida apareceram ERRO_GL, FLUXO_INTERROMPIDO, FORMATO, FALHA_EM_WEBKIT, ERRO_WEBKIT e ERRO_GSTREAMER. O filtro agrupa avisos e erros. Não identifica sozinho a causa nem confirma que algum quadro foi apresentado.

Experimento local fora do repositório, apenas para diagnóstico. Uma cópia do plugin GStreamer do PipeWire 1.6.12 restringe a negociação de vídeo bruto à memória do sistema e exclui DMA-BUF dos tipos de buffer de vídeo bruto. Em ambiente isolado, cinco quadros sintéticos passaram em cada teste com BGRA e BGRx. Um terceiro teste com DMA_DRM AR24 e BGRx entre as opções descartou DMA-BUF e passou cinco quadros BGRx. Resultado com o portal real na seção seguinte. Não há mudança de dependências ou decisão de distribuição.


### Reteste com o plugin do sistema no Artix Wayland

A tentativa experimental restrita à RAM abriu a trilha, mas não apresentou quadros em cinco segundos. A criadora relatou sucesso com o script de diagnóstico do Claude, sem argumentos. Esse modo remove as variáveis GST_PLUGIN_PATH_1_0 e GST_REGISTRY_1_0, verifica pipewiresrc, ativa mensagens de diagnóstico e inicia o desktop sem solicitar a desativação do renderizador DMA-BUF.

O GStreamer encontra agora gst-plugin-pipewire 1.6.12 em /usr/lib/gstreamer-1.0. A biblioteca instalada e a cópia oficial temporária têm o mesmo SHA-256. O teste não isolou a causa. Não tornar flags gráficas ou o plugin experimental requisitos do projeto.

### Confirmação pelo comando padrão

Em 16/12/2026, a criadora confirmou no Artix Linux com Wayland que a prévia da câmera e duas capturas de tela consecutivas, com Parar entre elas, funcionaram com `npm run dev:desktop` em terminal novo. Nenhum script auxiliar foi necessário. Para conferir o plugin nesta distribuição, use `gst-inspect-1.0 pipewiresrc`.

O diagnóstico de desenvolvimento foi validado nesse ambiente. A confirmação cobre a prévia local. Permanecem pendentes os casos sem resultado na tabela, X11, Windows e a prova de áudio da Live sem retorno.
