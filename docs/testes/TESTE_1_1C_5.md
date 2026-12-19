# 1.1c.5 · Sessão e saída

Depois da entrega do Claude, abra dois terminais. Em ambos, entre na pasta do projeto.

```bash
cd "$HOME/.gemini/antigravity/scratch/morro-da-sapazana"
```

No primeiro terminal, inicie a API e aguarde o aviso de servidor pronto.

```bash
npm run dev:server
```

No segundo terminal, abra o aplicativo.

```bash
npm run dev:desktop
```

Use uma conta descartável com uma senha exclusiva de teste. Se precisar, crie outra pelo cadastro. O cadastro grava uma conta no banco local. Não envie a senha, o token ou capturas com credenciais visíveis.

1. Faça login. Espere **Minha conta** com seu @ e a data da conta. Teste o seletor de tema. Confira o foco com Tab e pressione Enter em **Sair da conta**. Você deve voltar ao login com campos vazios.
2. Entre novamente e feche pelo X. Quando o segundo terminal ficar livre, execute `npm run dev:desktop` de novo. O tema deve permanecer e a sessão deve estar encerrada.
3. Entre novamente. Alterne entre janelas algumas vezes nos primeiros 30 segundos. A conta deve continuar visível sem repetir “Verificando sessão…”. No primeiro terminal, pressione Ctrl+C e espere passar pelo menos 30 segundos desde a última confirmação da conta. Volte à janela do aplicativo. Ao tentar confirmar a sessão, ele deve indicar falha de conexão e permitir tentar de novo ou sair. Se necessário, alterne para outra janela e volte. Clique em **Sair da conta** com o servidor ainda desligado. A saída deve funcionar.
4. Rode `npm run dev:server` no primeiro terminal. Entre novamente. Pare e reinicie o servidor. Espere passar pelo menos 30 segundos desde a última confirmação antes de voltar à janela do aplicativo. Ao recuperar o foco ou clicar em **Tentar novamente**, a sessão antiga deve ser recusada. O cadastro continua salvo e um novo login deve funcionar.
5. Para testar o prazo real, entre e deixe o app aberto por 15 minutos com o servidor ligado. A sessão deve expirar e pedir novo login. Se não esperar, informe que esse teste manual ficou pendente.

Feche o aplicativo e encerre o servidor com Ctrl+C. No segundo terminal, rode `git status -sb`. Traga o relatório do Claude, os resultados e uma captura de cada tema, ocultando seu @ se preferir.
