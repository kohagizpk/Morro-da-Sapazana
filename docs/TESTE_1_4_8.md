# Teste 1.4.8 — Atualização automática sem botões

## O que mudou

- Saíram os botões “Atualizar” da conversa (canal e DM), o ícone de atualizar dos canais e o “Atualizar lista” fixo dos convites. “Tentar de novo” aparece só quando uma leitura falha. Os botões de conferência depois de um envio sem resposta continuam.
- Três avisos novos no WebSocket. Eles só invalidam a lista, e o conteúdo continua vindo do GET autenticado:

| Aviso | Quando | Quem recebe |
| :--- | :--- | :--- |
| `servers.changed` | criar servidor, entrar por convite | as janelas da própria conta |
| `channels.changed` + `serverId` | criar canal | membros do servidor naquele instante |
| `invites.changed` + `serverId` | gerar ou revogar convite | só a dona (única que lista convites) |

- Os destinatários são lidos no banco depois da gravação. O aviso leva só o id de um servidor que a conta já conhece.
- O desktop relê só a lista afetada: os canais apenas se o servidor estiver aberto. A lista de convites espera uma operação ou confirmação em curso terminar antes de reler.
- Ao reconectar (`auth.ok`), o desktop relê servidores, canais abertos e convites, porque os avisos perdidos durante a queda não são reenviados.

## Testes automáticos

- Servidor (`apps/server/test/tempoReal.test.ts`): a dona e a membro recebem `channels.changed`; quem é de fora não recebe nada. Recusas (403/404/409) não avisam. `invites.changed` vai só para a dona. `servers.changed` vai só para quem entrou ou criou.
- Desktop (`apps/desktop/test/tempoReal.test.ts`): o formato exato dos três avisos, recusando campos extras e ids inválidos. A releitura só do servidor aberto, a revisão de convites e a releitura completa após queda e reconexão.
- Resultado: servidor 355/355 e desktop 400/400.

## Pendente (manual)

- Duas janelas (Linux e Windows), com contas diferentes. A dona cria um canal e a outra janela mostra o canal sem clicar. A dona gera e revoga um convite em uma janela e a lista muda na outra janela da mesma conta.
- Derrubar a rede, criar um canal pela outra conta e reconectar. O canal deve aparecer depois do “Reconectar”.
