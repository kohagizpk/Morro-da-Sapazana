# 1.4.2 · Amigos com atualização automática

A criadora confirmou o fluxo inicial e pediu que as listas se atualizem sozinhas. Esse pedido substitui a atualização manual prevista no Prompt 33. Esta etapa agora inclui a API, o contrato de eventos e o desktop.

## Teste em um PC

Na raiz do projeto, inicie o servidor fictício em um terminal.

```bash
node --conditions=sapazana-fonte docs/testes/servidor-teste-1-3-3b.mjs --quedas
```

Espere “API de teste pronta”. Se a porta estiver ocupada, pare aqui. Em outro terminal na mesma pasta, abra o app.

```bash
npm run dev:desktop
```

1. Entre como `ana_teste` no app e `bia_teste` em http://127.0.0.1:1420. A senha fictícia é `Senha ficticia 123`.
2. Abra **Amigos** nas duas janelas. Na Bia, deixe **Recebidas** aberta. Na Ana, clique em **Adicionar amigo**, digite `@bia_teste` e envie. O pedido deve aparecer na Bia sem tocar na tela dela.
3. Abra **Enviadas** na Ana e recuse pela Bia. O pedido some dos dois lados. Repita, agora cancelando pela Ana.
4. Envie novamente e aceite pela Bia. A contagem de **Todos** muda nas duas janelas. Confira a lista em ambas. Nenhum pedido pendente deve sobrar.
5. Opcionalmente, antes de um envio, use `cair 2` no primeiro terminal se a conexão 2 for a da Bia. Use o número indicado no login dela. O pedido deve aparecer após a reconexão.
6. Feche as janelas e encerre o servidor com Ctrl+C. Confira “Banco de teste apagado”.

## Como funciona

O servidor envia apenas `{"type":"friends.changed"}` pelo WebSocket autenticado às contas afetadas. O evento independe do canal aberto. O desktop usa os GET autenticados para carregar as listas ao abrir Amigos, após uma mudança e ao reconectar. Agrupa avisos em 100 ms e repete a leitura se uma mudança chegar durante a consulta. Fora da tela de amigos a próxima abertura traz os dados atuais. Sem consultas periódicas. Uma falha de leitura permite tentar novamente. Nenhum envio é repetido automaticamente.

## Verificação

- A criadora confirmou no Linux que as listas funcionaram normalmente após a troca da atualização manual pela automática.
- 395 testes do desktop e 345 do servidor no Linux. Typecheck, build e git diff --check passaram.
- Integração com banco temporário e WebSocket real. Envio, cancelamento, recusa, aceite, duas janelas da mesma conta, queda durante o pedido e ausência de avisos para uma terceira conta.
- Chromium em duas sessões isoladas. Fluxo completo, janela de 320 px, mudança de nome e exclusão da conta fictícia refletidas na outra janela.
- Tauri compilado em Wayland virtual com WebKitWebDriver. Recebimento, recusa, cancelamento pela outra conta, recuperação após queda e aceite.
- Windows ainda sem teste manual. Para validar o novo evento use servidor e cliente da mesma versão.
