# 1.1c.7 · Conferência do login e cadastro no Linux e no Windows

## Linux

Depois do relatório do Claude, feche qualquer servidor anterior que você mesma iniciou. Abra dois terminais na pasta do projeto. Este teste manual usa sua base de desenvolvimento. Criar uma conta grava um novo cadastro. Use dados descartáveis.

No primeiro terminal, rode `npm run dev:server`. Espere “Servidor pronto”. Se aparecer erro de porta ocupada, pare aqui para identificar o servidor. No segundo terminal, rode `npm run dev:desktop`.

1. Em **Criar conta**, cole `Kai` no nome. A primeira letra é o símbolo Kelvin. O formulário deve recusar esse nome. Alguns teclados podem substituir o símbolo, por isso também existe o teste automático.
2. Digite um nome novo como `Teste_Morro_17`. Use uma senha fictícia de 14 caracteres. Confira a mensagem de tamanho. Complete pelo menos 15 caracteres e envie. A tela deve voltar ao login com o nome em minúsculas e a senha vazia.
3. Tente entrar com o nome precedido de @. O formulário deve pedir a remoção do @. Em seguida use o nome sem @ e uma senha errada curta. O erro deve ser de credenciais, sem exigir o tamanho de cadastro.
4. Entre com o nome em maiúsculas, espaços nas pontas e a senha correta. Confira **Minha conta**, o @ em minúsculas e a saída para o formulário vazio.
5. Feche o aplicativo e pressione Ctrl+C no terminal do servidor. Informe quais passos funcionaram. Não envie a senha, o token ou o banco.

## Windows x64

Use `Morro-da-Sapazana-1.1c.7-Windows-x64.zip`. O ZIP anterior não inclui as novas regras compartilhadas.

1. Feche o servidor de teste anterior com Ctrl+C. Extraia o ZIP inteiro numa pasta nova. Use só contas fictícias e deixe o banco antigo na pasta original.
2. Abra `Sapazana/1-Servidor.cmd`. Aguarde “Servidor pronto”. Em caso de erro, pare e anote a mensagem.
3. Deixe o terminal aberto e execute `2-Sapazana.exe`. Essa versão de teste requer WebView2 e não tem assinatura digital. Se o Windows bloquear a execução, mantenha as proteções ativas e informe o aviso.
4. Repita os passos 1 a 5 do roteiro Linux a partir de **Criar conta**. O banco de teste fica em `Sapazana/servidor/data`. Não envie a pasta.

## Resultado da revisão

- Linux — fluxo automatizado no Tauri compilado com banco temporário. Passaram os casos de Kelvin, senha de 14 e 15 caracteres, @ no login, senha errada curta, maiúsculas com espaços, consulta da conta e saída com campos vazios.
- Windows x64 — a criadora confirmou que o teste do ZIP 1.1c.7 funcionou no Windows real. O teste anterior do servidor no Wine foi complementar.
- Testes automatizados — 143 do desktop e 209 do servidor passaram. Compilação e verificação de tipos passaram.
