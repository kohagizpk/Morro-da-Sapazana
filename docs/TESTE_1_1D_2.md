# 1.1d.2 · Conferir a edição do perfil no aplicativo

Use depois de o Claude entregar a 1.1d.2. O teste usa um servidor de teste com banco temporário. Esse banco é apagado ao fechar o servidor, e o banco pessoal em `apps/server/data` não é usado. Use só nomes e senhas fictícios.

Abra dois terminais na pasta que contém ROADMAP.md. Se usar fish, digite `bash` em cada terminal antes dos blocos abaixo.

## Antes de começar

Se o seu servidor de sempre estiver aberto, feche-o com Ctrl+C no terminal dele. O servidor de teste usa a mesma porta 3000.

```bash
npm ci && npm run typecheck && npm run test:desktop && npm run test:server
```

Espere `ℹ fail 0` nas duas suítes.

## Terminal 1: servidor de teste

Copie o bloco inteiro, inclusive a última linha `NODE`.

```bash
node --conditions=sapazana-fonte --input-type=module <<'NODE'
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { construirApp } from "./apps/server/src/app.ts";
const pasta = mkdtempSync(join(tmpdir(), "sapazana-teste-"));
const app = await construirApp({ caminhoBanco: join(pasta, "teste.sqlite") });
const limpar = async () => { await app.close(); rmSync(pasta, { recursive: true, force: true }); console.log("Banco de teste apagado."); process.exit(0); };
process.on("SIGINT", limpar);
process.on("SIGTERM", limpar);
await app.listen({ host: "127.0.0.1", port: 3000 });
console.log("Servidor de teste pronto. Banco temporário:", pasta);
NODE
```

Espere “Servidor de teste pronto”. Se aparecer `EADDRINUSE`, outro servidor já está na porta 3000. Pare aqui e feche esse servidor antes de tentar de novo. Deixe o terminal aberto.

## Terminal 2: aplicativo

```bash
npm run dev:desktop
```

1. Em **Criar conta**, crie `Perfil_Teste` com a senha `Senha ficticia 123`. Crie também `ocupado` com a mesma senha. Entre com `perfil_teste`.
2. **Minha conta** mostra o nome de exibição `perfil_teste`, o `@perfil_teste`, “Sem bio.”, a data, **Editar perfil** e **Sair da conta**.
3. Clique em **Editar perfil**. O cursor vai para **Nome de exibição** e os três campos vêm preenchidos. O `@` fica do lado de fora do campo **Usuário**. Abaixo dele aparece o aviso de que mudar o usuário muda o próximo login.
4. Escreva qualquer coisa nos campos. Troque o tema entre Escuro e Claro: o que você escreveu continua lá. Clique em **Cancelar**. Deve aparecer “Edição cancelada. Nada foi alterado.” e o perfil continua igual.
5. Edite de novo. Apague o nome e escreva `@abc` no usuário. Clique em **Salvar**. Cada campo mostra o próprio erro em vermelho e nada é enviado.
6. Escreva um nome com acento e emoji, por exemplo `Sapo Cururu 🐸`. Na bio, escreva duas linhas usando Enter e inclua `<b>teste</b>`. O contador mostra quantos caracteres faltam, e um emoji vale 1. Clique em **Salvar**. Deve aparecer “Perfil salvo.”, o nome novo, a bio em duas linhas e o `<b>` como texto comum, sem negrito.
7. Edite e troque o usuário para `OCUPADO`. Altere a bio também. Clique em **Salvar**. O erro “Esse @ já está em uso” aparece junto ao usuário, e o resto do que você escreveu continua nos campos.
8. Troque o usuário para `Novo_Perfil`, apague toda a bio e salve. A tela mostra `@novo_perfil` e “Sem bio.”.
9. Reduza a largura da janela. Os textos longos quebram de linha, sem ficar cortados.
10. Use Tab e Shift+Tab na edição. O foco passa por nome, usuário, bio, **Salvar**, **Cancelar** e **Sair da conta**, sempre com contorno visível.
11. Clique em **Sair da conta**. Tente entrar com `perfil_teste`: deve dar “Usuário ou senha inválidos”. Entre com `NOVO_PERFIL` e a mesma senha. O perfil salvo aparece.
12. Feche o aplicativo pelo X e abra de novo com `npm run dev:desktop`. Entre com `novo_perfil`. O perfil continua salvo.

Opcional, para ver o aviso de envio sem resposta: com a edição aberta, pare o terminal 1 com Ctrl+Z e clique em **Salvar**. Depois de uns 10 segundos aparece o aviso de que a alteração pode ter sido aplicada, com **Consultar situação**. No terminal 1, digite `fg` e Enter. Clique em **Consultar situação** e depois em **Salvar**. O aplicativo nunca reenvia sozinho.

## Limpeza

1. Feche o aplicativo pelo X.
2. No terminal 1, pressione Ctrl+C. Espere “Banco de teste apagado.”.
3. Rode `git status -sb` e envie à Chefe o resumo do Claude, os resultados e a lista de arquivos. Não envie senhas, tokens ou bancos.

## Resultado da revisão

- **Tauri no Linux:** fluxo automatizado no app compilado, numa rede isolada com servidor e banco temporários. Os passos 1 a 12 passaram, mais o envio sem resposta. Nele, o envio perdido foi aplicado quando o servidor voltou, e depois de consultar o app disse “Nenhuma alteração para salvar.”, sem reenviar. Larguras testadas: 552, 407 e 220 pixels. O contorno do foco não pôde ser conferido pela automação, porque o WebKit só o mostra com teclado de verdade. Confira no passo 10.
- **Navegador (Chromium sem tela, Vite):** rodou numa rede isolada, com servidor e banco temporários. Falhas foram simuladas pedido a pedido. Passaram:
  - foco visível e ativação pelo teclado (Tab, Shift+Tab e Enter);
  - Enter na bio quebra a linha sem enviar;
  - falha na leitura do perfil, com **Tentar novamente**, sem nova tentativa automática;
  - clique duplo em **Salvar**, que gera um único envio;
  - queda da sessão durante a edição, com o rascunho de volta depois;
  - 401 ao salvar, que volta ao login sem dados da conta;
  - troca de conta, sem nenhum dado da conta anterior na tela;
  - nada além do tema guardado no navegador;
  - nenhum erro de JavaScript.
- **Windows:** não testado.
- **Testes automáticos:** 272 do desktop, incluindo 2 de integração com o servidor isolado, e 233 do servidor.

## Revisão posterior à automação visual

Dois testes de regressão cobrem a atualização do rascunho após nova leitura do perfil. Os dados novos entram nos campos intocados. Alterações locais permanecem no formulário. O foco de “Consultar situação” agora aguarda o botão aparecer.

Para repetir com duas sessões da mesma conta fictícia, abra a edição em A e altere só a bio. Em B, mude o @ e salve. Espere 31 segundos e volte para A. Após a revalidação, confira o @ novo e a bio em edição. Salve e entre de novo pelo @ novo. A bio deve estar atualizada.

Ainda falta repetir esse cenário na interface, confirmar o foco de “Consultar situação” e validar o perfil no Windows. A expiração durante a edição foi coberta com relógio simulado.
