# 1.4.7c · Receber convite de servidor na DM

Inicie o servidor de teste com banco descartável e o app de desenvolvimento conforme o [roteiro de DMs](TESTE_1_4_3.md). Entre com Ana em uma janela e Bia em outra. Aceite a amizade e deixe Bia com a DM da Ana aberta.

1. Na sessão de Ana, selecione **Jogatina → Convites → Convidar amigo → Bia**.
2. Na DM da Bia, confirme que o cartão mostra **Jogatina** sem recarregar. O servidor ainda não deve estar na faixa lateral.
3. Na sessão de Bia, clique em **Entrar no servidor**. Jogatina deve aparecer uma vez na faixa lateral. No cartão agora aparece **Abrir servidor**. Clique e confira se abre Jogatina.
4. Em outra comunidade de teste, abra a DM de Bia na sessão da Ana. Use **Convidar para servidor**, escolha a comunidade e envie. Confira se o segundo cartão aparece para Bia.
5. Antes de Bia aceitar esse segundo convite, revogue o convite no painel do servidor. Confira se o cartão some. A participação em Jogatina continua.

O aplicativo consulta os convites ao abrir a conversa e ao reconectar. O WebSocket avisa a dupla quando o convite muda. O cartão fica na conversa acima do histórico de mensagens. O envio continua restrito ao dono do servidor e a amizades aceitas.

## Verificações

Passaram 352 testes do servidor e 398 do desktop. A verificação de tipos e a compilação passaram. No Chromium com duas contas, conferi a chegada em tempo real, a entrada, a faixa de servidores, o atalho de envio e a revogação. No Tauri com WebKitGTK em Wayland virtual, conferi o recebimento e a inclusão do servidor na barra. Windows ainda precisa de teste.

## Teste manual da criadora

A criadora confirmou que o fluxo de receber o convite na conversa funcionou no teste local.
