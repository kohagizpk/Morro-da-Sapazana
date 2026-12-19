# 1.1c.4 · Primeiro cadastro real pelo aplicativo

Só faça este teste depois da entrega do Claude. O cadastro grava uma conta de teste no banco local. Não use seu nome definitivo nem uma senha pessoal. A conexão desta etapa usa o servidor do seu próprio computador.

Abra dois terminais na pasta que contém ROADMAP.md. Se precisar localizar a pasta no Artix, use em cada terminal:

```bash
cd "$HOME/.gemini/antigravity/scratch/morro-da-sapazana"
```

## Terminal 1 · Servidor

```bash
npm run dev:server
```

Espere “Servidor pronto em http://127.0.0.1:3000”. Deixe o terminal aberto. Se a porta estiver ocupada, pare e informe o erro.

## Terminal 2 · Aplicativo

```bash
npm run dev:desktop
```

1. Clique em **Criar conta**. Escolha um nome fictício novo, como **teste_morro_7042**. Anote o nome e use a senha de teste **Ensaio local 7042**. Se o nome já existir, troque os números.
2. Clique uma vez em **Criar conta**. Espere voltar ao login com o nome preenchido, a senha vazia e a mensagem **Conta criada. Entre com sua senha.**
3. Digite **senha errada**. Pressione Enter. Espere **Usuário ou senha inválidos.** Confira se a senha foi apagada.
4. Digite a senha de teste correta. Clique em **Entrar**. Espere **Login confirmado para @teste_morro_7042.** O nome será o que você escolheu. Continuar no login é esperado até a 1.1c.5.
5. Volte ao cadastro e tente criar a mesma conta. O aplicativo deve avisar que o nome está indisponível. Volte ao login pelo botão de texto **Entrar**.
6. No terminal 1, pressione Ctrl+C. Com o aplicativo aberto, tente entrar. Espere um aviso de conexão e confira se os controles voltam a funcionar. Não deve aparecer sucesso.
7. No terminal 1, rode novamente `npm run dev:server`. Espere a mensagem de servidor pronto. No aplicativo, entre com a conta do passo 1. O login deve voltar a funcionar sem recriar a conta.
8. Alterne os temas. Confira se consegue ler os avisos e usar o teclado. Não precisa provocar o limite de tentativas. Se receber o aviso de limite, aguarde o prazo informado.

Feche a janela pelo X e, no terminal 1, pressione Ctrl+C. No terminal 2, execute:

```bash
git status -sb
```

Traga o relatório, o resultado dos passos e o status do Git. Se algo falhar, diga em qual passo e qual aviso apareceu. Não compartilhe senhas, tokens ou o banco. Não avance para a 1.1c.5 antes da revisão.
