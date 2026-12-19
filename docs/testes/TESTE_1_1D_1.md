# 1.1d.1 · Conferir o perfil de texto no servidor

Use depois de o Claude entregar a 1.1d.1. A janela do aplicativo não muda nesta etapa. Tudo roda nos testes automáticos, com contas fictícias e bancos temporários criados e apagados pelos próprios testes. O teste não abre a API na porta 3000 e não toca no banco pessoal em `apps/server/data`.

Abra um terminal na pasta que contém ROADMAP.md. Se usar fish, digite `bash` antes do bloco abaixo. Se algo falhar, pare e traga a mensagem de erro.

## Rodar

```bash
npm ci && npm run typecheck && npm run build && npm run test:server && npm run test:desktop && git diff --check
```

Espere zero falhas. No fim de cada suíte aparecem as linhas `ℹ pass` e `ℹ fail 0`.

Para ver só os testes do perfil, rode na mesma pasta:

```bash
node --conditions=sapazana-fonte --test apps/server/test/perfil.test.ts
```

Espere **tests 24, pass 24, fail 0**.

## O que os testes conferem

| Caso | Resultado esperado |
| --- | --- |
| Banco antigo, só com a migração da 1.1a e uma conta fictícia | Ao abrir, a conta ganha nome de exibição igual ao @ e bio vazia. Id, data, hash e login continuam iguais. O @ continua único |
| Cadastro novo | Começa com o @ como nome de exibição e bio vazia |
| Trocar só o @ | O nome de exibição não muda |
| Fechar e reabrir o banco | O perfil continua igual e a migração não roda de novo |
| `GET /auth/me/profile` | 200 com `{ profile: { username, displayName, bio } }`, sem cache, sem id, hash ou token |
| `PATCH` parcial | Muda só o campo enviado. Bio vazia apaga a bio |
| Nome de exibição | 1 a 64 caracteres, sem espaços nas pontas, numa linha. Aceita acentos, emojis e repetições. Recusa vazio, nome só com marcas invisíveis, 65 caracteres, quebras de linha, tabulação e caracteres invisíveis de controle |
| Bio | Até 500 caracteres, com quebras de linha. Recusa 501 e caracteres de controle |
| HTML | Fica guardado como texto, sem ser interpretado |
| Unicode quebrado (metade de um emoji) | 400 |
| Campos a mais, `id`, `null`, número, lista, corpo vazio | 400, sem converter nem ignorar nada |
| Um campo inválido junto com outro válido | 400, e nada muda |
| @ de outra conta, inclusive em outra caixa (`OCUPADO`) | 409, e nada muda |
| Duas contas pedindo o mesmo @ ao mesmo tempo | Uma recebe 200 e a outra 409. O banco fica com um só dono |
| Tentar mudar outra conta | Recusado. A outra conta fica intacta |
| Trocar o @ | A sessão aberta vê o @ novo. O login antigo dá 401. O novo entra na mesma conta, com a mesma senha e o mesmo id. O token antigo vale até o fim dos 15 minutos originais |
| Sem token, token falso ou conta apagada | 401, sem tocar no banco |
| Erro interno do banco | 500 genérico, sem detalhes e sem virar 409 |
| Preflight de `PATCH` pelas três origens do app | Liberado com `Authorization` e `Content-Type`, sem cookies. Origem externa não recebe CORS |

Na contagem do perfil, um emoji vale 1 caractere. Um emoji composto (família, por exemplo) conta cada parte.

## Depois do teste

Rode `git status -sb`. Envie à Chefe o resumo do Claude, os resultados e a lista de arquivos alterados. Não envie senhas, tokens ou arquivos do banco. Aguarde a revisão antes do commit.

## Limites

- O desktop ainda não tem tela de perfil. Ele continua usando só cadastro, login e `GET /auth/me`, que não mudaram.
- Os pedidos "ao mesmo tempo" rodam no mesmo processo. Quem garante o @ único é o UNIQUE do banco, que vale também entre processos.
- A migração foi testada num banco fictício montado como a 1.1a deixava. O banco pessoal só recebe a migração quando a criadora abrir o servidor de novo. Ela acrescenta as duas colunas e não apaga nada.
- Trocar o @ não muda o token: a sessão é ligada ao id da conta, que é fixo.
