# 1.4.5 · Presença de amigos

Em **Amigos → Meu status**, escolha **Online (automático)**, **Ausente** ou **Não perturbe**. Só amizades aceitas recebem o status. O indicador aparece na lista e nas conversas privadas.

- **Online (automático)** vira Ausente após cinco minutos sem interação na janela e volta a Online quando você retoma.
- **Ausente** e **Não perturbe** ficam ativos até você trocar o modo ou sair da conta. As mensagens continuam chegando. O app ainda não emite alertas sonoros de DM.
- Com duas sessões da mesma conta, Não perturbe tem prioridade. Caso contrário, basta uma janela ativa para aparecer Online.
- **Offline** aparece quando a última conexão da conta encerra. Se a sua própria conexão cair, o indicador informa que o status de presença está indisponível.

## Teste com duas contas

Use a API temporária e as contas do [roteiro de mensagens privadas](TESTE_1_4_3.md). Em **Amigos → Todos**, aceite a amizade entre Ana e Bia.

1. Na sessão da Ana escolha **Não perturbe**. Confira se aparece na lista de amigos da Bia. Abra a conversa e procure o mesmo status ao lado do @.
2. Envie uma DM para Ana. A mensagem deve chegar e o status deve permanecer.
3. Troque para **Ausente**. Na sessão da Bia, confira se o indicador mudou sem atualizar a página.
4. Escolha **Online (automático)**. Para testar a inatividade, fique cinco minutos sem interagir com a janela da Ana. Confira **Ausente** na janela da Bia. Volte à janela da Ana para restaurar **Online**.
5. Saia da conta da Ana. Bia deve ver **Offline**. Ao entrar de novo, o modo inicial da Ana deve ser **Online (automático)**.

## Verificação local

Os 348 testes do servidor e os 397 do desktop passaram no Linux. A verificação de tipos e a compilação passaram. O teste de inatividade usou relógio simulado. A integração com WebSocket real cobriu duas sessões por conta, reconexão, saída da última sessão e ausência de avisos para terceiros. Testei o seletor e a entrega de DMs no Tauri com WebKitGTK em Wayland virtual e no Chromium com duas janelas.

## Teste manual

A criadora confirmou que a presença funcionou no teste local. A verificação manual no Windows segue pendente.
