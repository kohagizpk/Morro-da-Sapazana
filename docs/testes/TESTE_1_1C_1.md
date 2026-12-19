# 1.1c.1 · Primeira tela do aplicativo

Depois da entrega do Claude, abra um terminal na pasta do projeto, onde fica ROADMAP.md. Não precisa iniciar a API.

```bash
npm run typecheck && npm run build && npm run dev:desktop
```

1. A janela deve mostrar o título Morro da Sapazana, a arte com o gato inteiro, a saudação e os botões Escuro e Claro. Os campos de usuário e senha chegarão na próxima etapa.
2. Compare a arte com [a referência](../visual-v3/entrada-v3.png). Teste Claro. Feche pelo X e aguarde o terminal ficar livre.
3. Na mesma pasta, execute o bloco abaixo.

```bash
npm run dev:desktop
```

4. A janela deve reabrir no tema claro. Use Tab para alcançar Escuro e Enter ou Espaço para ativá-lo. Confira o foco visível e a leitura do texto.
5. Aumente e diminua a janela. A arte não deve cobrir os controles. Feche e rode `git status -sb` no mesmo terminal.

Envie o relatório do Claude e uma captura de cada tema para revisão antes do commit. Se algo falhar, traga o comando e o erro.
