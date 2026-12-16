# 1.1c.3 · Cadastro e troca de telas

Depois que o Claude terminar, abra um terminal na pasta que contém ROADMAP.md. Deixe o servidor desligado. Use apenas os exemplos fictícios abaixo. Nenhuma conta será criada nesta etapa.

```bash
npm run dev:desktop
```

1. Na tela de login, clique em **Criar conta**. Confira o título “Crie sua conta” e o cursor no nome de usuário. Compare com as referências [escura](visual-v3/cadastro-escuro-v3.png) e [clara](visual-v3/cadastro-claro-v3.png).
2. Clique no botão roxo **Criar conta** com os dois campos vazios. Espere dois avisos e foco no nome.
3. Use o nome **Kai** (copie daqui, pois o primeiro símbolo é diferente da letra K) e a senha fictícia **12345678901234**. Os dois campos devem ser recusados. Troque o nome para **Kai_01**. Só o aviso da senha deve permanecer.
4. Cole **12345678901234🐈** na senha. São 14 algarismos e um emoji. Use o olho para exibir o texto e troque de tema. Confira que os dados continuam iguais. Pressione Enter no campo. A senha deve ficar oculta e deve aparecer “Campos válidos. A conta ainda não foi criada.”.
5. Altere o nome. O aviso deve sumir. Clique em **Entrar** abaixo do botão roxo para voltar ao login. Confira que os dois campos estão limpos, a senha está oculta e o tema foi mantido.
6. No login, use **Kai_01** e **abc**. Clique em **Entrar**. Deve aparecer o aviso de que a conexão ainda não está ativa. A exigência de 15 caracteres vale apenas no cadastro. Volte ao cadastro e confira que não sobrou nenhum valor ou aviso.
7. Use Tab e Shift+Tab para percorrer os controles. Teste Espaço no olho da senha. Reduza a largura e a altura da janela. Confira se o botão e o link de retorno continuam acessíveis, rolando para baixo se preciso.

Feche a janela pelo X. No mesmo terminal, execute:

```bash
git status -sb
```

Traga o relatório do Claude, a saída do Git e uma captura do cadastro em cada tema com a senha oculta. Se algo falhar, informe o número do passo e o que apareceu. Não envie senhas reais.
