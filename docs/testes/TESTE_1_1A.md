# Testar a 1.1a · Cadastro local

Use este roteiro **depois** que o Claude entregar a 1.1a. O cadastro será feito pelo terminal. A janela continua vazia até a 1.1c. Use somente dados fictícios. O teste manual cria uma conta local que continuará no banco.

Abra dois terminais na pasta do projeto, onde ficam ROADMAP.md e package.json. Se algo falhar, pare e traga o comando e o erro sem dados pessoais.

## Terminal 1 · Verificar e iniciar

```bash
npm ci && npm run typecheck && npm run build && npm run test:server && npm run dev:server
```

Espere os testes passarem e o servidor anunciar 127.0.0.1:3000. Deixe este terminal aberto.

## Terminal 2 · Criar e repetir o cadastro

Use o Bash nos dois terminais. Se você usa fish, digite `bash` e pressione Enter antes de continuar. Copie o bloco inteiro uma vez. Ele cria um nome fictício novo e deixa o comando de cadastro disponível neste terminal.

```bash
usuario_teste="teste_$(date +%s)"
cadastrar_teste_sapazana() {
  curl --max-time 10 -i -H 'Content-Type: application/json' \
    --data "{\"username\":\"$usuario_teste\",\"password\":\"Exemplo ficticio 123\"}" \
    http://127.0.0.1:3000/auth/register
  printf '\n'
}
cadastrar_teste_sapazana
```

Espere **201** e apenas o identificador, o nome e a data de criação dentro de user. Se aparecer a senha ou o hash, pare. No mesmo terminal, repita somente esta linha.

```bash
cadastrar_teste_sapazana
```

Espere **409** porque o nome já existe. Agora teste uma senha curta.

```bash
curl --max-time 10 -i -H 'Content-Type: application/json' --data '{"username":"teste_curto","password":"curta"}' http://127.0.0.1:3000/auth/register
```

Espere **400**. Se receber **429**, aguarde o prazo indicado pelo servidor antes de repetir.

## Confirmar que o cadastro foi salvo

No terminal 1, pressione Ctrl+C e execute `npm run dev:server` novamente. Quando o endereço aparecer, volte ao terminal 2 sem fechá-lo e execute o bloco abaixo.

```bash
cadastrar_teste_sapazana
curl --max-time 5 -i http://127.0.0.1:3000/health
git status --short --untracked-files=all
```

Espere **409** novamente, seguido de **200** e **{"status":"ok"}**. Nenhum arquivo de banco deve aparecer na lista do Git. Encerre com Ctrl+C no terminal 1. Traga o resumo do Claude e os resultados para revisão antes do commit e da 1.1b.
