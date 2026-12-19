# 1.1c.6 · Validação da autenticação no Linux e no Windows

Em 16 de dezembro de 2026, a etapa foi concluída com base nos testes abaixo.

- **Linux.** O Tauri compilado passou pelos testes de cadastro, login, consulta da conta e saída. Com o servidor desligado, a conta continuou visível ao voltar à janela dentro dos primeiros 30 segundos. Após o intervalo, o aplicativo informou a falha e permitiu sair.
- **Windows.** A criadora testou o aplicativo no Windows e relatou funcionamento normal. O relato confirma o uso geral, sem detalhar cada cenário do roteiro.
- **Pacote Windows x64 revisado.** Em rede isolada, o servidor extraído do ZIP e executado pelo Wine respondeu com 201 no cadastro, 200 no login e 200 na consulta da conta.
- **Testes automatizados.** Passaram 104 testes do desktop e 172 do servidor. A expiração de 15 minutos foi verificada com relógio controlado. A espera manual de 15 minutos não foi confirmada separadamente.

Para repetir os cenários de sessão, consultar o [roteiro da 1.1c.5](TESTE_1_1C_5.md).
