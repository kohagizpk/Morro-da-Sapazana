# 1.4.3 e 1.4.4 · Mensagens privadas em tempo real

Use só contas fictícias. O roteiro local apaga os dados temporários ao encerrar. A instalação consegue ler o texto no banco. Não há criptografia de ponta a ponta.

## Duas pessoas no mesmo computador

Na raiz do projeto, use dois terminais. No primeiro rode

```bash
node --conditions=sapazana-fonte docs/testes/servidor-teste-1-3-3b.mjs --quedas
```

Espere “API de teste pronta”. Se a porta estiver ocupada, interrompa o teste. No segundo rode

```bash
npm run dev:desktop
```

1. No aplicativo entre como `ana_teste`. No navegador abra <http://127.0.0.1:1420> e entre como `bia_teste`. A senha fictícia das duas é `Senha ficticia 123`.
2. Em Amigos, Ana adiciona `@bia_teste`. Bia aceita em Recebidas. Antes do aceite não deve aparecer Conversar.
3. Nas duas janelas abra Amigos, Todos, Conversar. Confira o nome e o @ da outra pessoa.
4. Envie um texto de cada lado com Enter. Cada mensagem deve aparecer uma vez nas duas janelas sem atualizar. Confira uma quebra de linha com Shift+Enter.
5. Volte aos amigos e reabra a conversa. Confira a ordem. Abra um canal de servidor e confirme que as mensagens privadas não aparecem lá.
6. Opcionalmente, com a conversa aberta nos dois lados, digite `cair 1` no terminal da API se 1 for a conexão da Ana. Envie pela Bia durante a reconexão. Ana deve receber o texto uma vez após reconectar.
7. Feche o aplicativo e pare o servidor com Ctrl+C. Confira “Banco de teste apagado”.

## Verificação automatizada no Linux

- 348 testes do servidor e 395 do desktop passaram. Verificação de tipos e compilação passaram.
- Banco temporário com a versão anterior preservou a amizade. Testados acesso negado para terceiros e pedidos pendentes, reenvio, paginação, retenção e exclusão.
- Com WebSocket real, duas sessões da Ana e uma da Bia receberam as mensagens em ordem após queda. Caio não recebeu avisos.
- Chromium em rede isolada com duas janelas, uma de 320 px. Envio nos dois sentidos, histórico, mudança de nome e exclusão da conta funcionaram.
- Tauri compilado com WebKitGTK em Wayland virtual e API isolada. Recepção automática, resposta, retorno à lista e histórico funcionaram.
- Teste manual no Windows pendente. O Biome geral ainda aponta dez erros anteriores no seletor de tema e no diagnóstico de mídia.

## Teste manual no Linux

A criadora confirmou que a troca de mensagens entre as duas contas funcionou com atualização automática.
