# 1.4.7a · Convite de servidor com destinatário

A API vincula o convite ao servidor, ao amigo escolhido e à amizade aceita. O convite vence em 24 horas e pode ser revogado pelo dono do servidor. Encerrar a amizade elimina o convite, inclusive quando o vínculo é encerrado por bloqueio.

- O dono cria com `POST /servers/:serverId/invites` e corpo `{"recipientId":"UUID da conta amiga"}`. A resposta tem o identificador, o destinatário e as datas.
- O convite só é criado se a amizade estiver aceita, se não houver bloqueio e se o destinatário ainda estiver fora do servidor. Pedidos simultâneos geram apenas um convite ativo para o par servidor e destinatário.
- A conta escolhida aceita com `POST /invites/direct/accept` e corpo `{"inviteId":"UUID do convite"}`. A API confere o destinatário, a amizade, a permissão e a validade antes de gravar o vínculo. Repetir o aceite de um convite ainda válido devolve o mesmo servidor.
- Os convites por código continuam sendo criados com corpo vazio e aceitos pelo código em `POST /invites/accept`. A listagem e a revogação do dono atendem os dois tipos.
- Se o destinatário já entrou, revogar o convite ou encerrar a amizade preserva a participação no servidor.

A tela de seleção com busca fica na 1.4.7b. O cartão na DM e a atualização da faixa de servidores ficam na 1.4.7c.

## Teste automatizado

Na raiz do projeto, rode o comando abaixo. Os testes usam banco temporário e dados fictícios.

```bash
npm run test:server
```

Confira que `1.4.7a · convites com destinatário` passou e que a linha final de falhas mostra `fail 0`.
