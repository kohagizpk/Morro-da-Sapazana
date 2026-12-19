# 1.4.6 · Remover e bloquear contatos

Use duas contas fictícias conforme o [roteiro de DMs](TESTE_1_4_3.md). Abra **Amigos → Todos → Opções** na linha da outra conta.

1. Crie uma amizade e envie uma DM. Em **Remover amigo**, confirme a remoção. A amizade sai das duas listas. Se a outra conta estiver na DM, ela volta à lista. O histórico dessa conversa é apagado.
2. Envie uma nova solicitação e aceite. Em **Bloquear**, confirme o bloqueio. A amizade e a conversa são removidas. O bloqueio também pode ser iniciado nas opções de uma solicitação pendente.
3. Tente enviar um pedido de cada lado. Nenhuma solicitação deve aparecer. O bloqueio vale para contatos diretos. Canais de comunidades compartilhadas continuam seguindo as permissões da comunidade.
4. Na conta que bloqueou, abra **Amigos → Todos → Bloqueados** e use **Desbloquear**. A amizade só volta mediante um novo pedido aceito. O histórico antigo permanece apagado.

## Verificações

Passaram 349 testes do servidor e 397 do desktop. A verificação de tipos e a compilação passaram. A API foi testada com um banco temporário e reinicialização, incluindo persistência do bloqueio e exclusão do histórico. O fluxo foi conferido no Chromium a 320 px e no Tauri com WebKitGTK em Wayland virtual. Teste manual no Windows pendente.

## Teste manual da criadora

A criadora confirmou que o fluxo da 1.4.6 funcionou no teste local.
