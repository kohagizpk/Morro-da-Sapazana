# 1.1c.2 · Testar o formulário de login

Depois da entrega do Claude, abra um terminal na pasta que contém ROADMAP.md. O servidor pode ficar desligado. Use apenas dados fictícios.

```bash
npm run typecheck && npm run build && npm run dev:desktop
```

1. Confira a arte e os dois campos com o botão Entrar. Compare com as referências [escura](../visual-v3/entrada-v3.png) e [clara](../visual-v3/entrada-clara-v3.png). O link de cadastro virá na próxima tarefa.
2. Clique em **Entrar** sem digitar nada. Devem aparecer avisos nos dois campos e o cursor deve ir para o nome.
3. Digite **ab** e use Tab para chegar à senha. Digite **Teste local 1234**. Pressione Enter. O nome curto deve ser recusado. Cole **Kai** no nome e tente de novo. O primeiro caractere é o símbolo de Kelvin e também deve ser recusado.
4. Substitua o nome por **Kai_01**. Use o olho para mostrar e ocultar a senha. O texto deve continuar igual e o olho não deve enviar o formulário. Troque o tema e confira se os campos mantêm os valores.
5. Use Tab e Shift+Tab para ir e voltar pelos controles. O foco deve estar visível. No olho, teste Espaço. Com a senha visível, clique em Entrar. Ela deve voltar a ficar oculta e a janela deve exibir “Campos preenchidos. A conexão com o servidor ainda não está ativa.”. Você continua na mesma tela.
6. Edite o nome para **teste_02**. A mensagem anterior deve sumir. Pressione Enter dentro do campo. O resultado deve ser o mesmo do botão.
7. Diminua a largura e a altura da janela. Confira se ainda consegue alcançar o botão, se o gato fica inteiro e se não há rolagem horizontal.

Feche pelo X. Rode `git status -sb` na mesma pasta. Volte com o relatório do Claude, a saída do Git e uma captura de cada tema com a senha oculta. A conexão com a API entra na 1.1c.4.
