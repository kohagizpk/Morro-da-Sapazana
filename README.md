# Morro da Sapazana

Aplicativo de comunicação open-source para conversar com amigos em servidores e canais. O objetivo do MVP inclui voz e compartilhamento de tela com o som de um aplicativo, sem devolver a voz da chamada para quem assiste. A [arquitetura](ARCHITECTURE.md) descreve o plano completo.

## Estágio atual

Em desenvolvimento, sem versão publicada. Tudo roda no próprio computador: a API só aceita conexões locais (`127.0.0.1`, porta 3000). Ainda não há comunicação entre dois PCs pela internet. O andamento fica no [roadmap](ROADMAP.md) e os riscos conhecidos em [docs/PENDENCIAS.md](docs/PENDENCIAS.md).

## O que já funciona

- Cadastro, login e saída da conta no aplicativo desktop (Tauri 2).
- Edição do perfil em texto (nome de exibição, @ e bio).
- Criar servidores, navegar entre eles e ver a coluna de canais (ainda sem mensagens).
- Gerar, revogar e aceitar convites para servidores.
- Diagnóstico de mídia exclusivo de desenvolvimento, usado nas provas da Live. Ainda não há chamadas.

Cadastro e login foram testados no Linux e no Windows. Edição de perfil, servidores e convites foram confirmados no Linux; o teste no Windows está pendente.

## Requisitos

- **Node.js 26.15.0**, a linha adotada e testada pelo projeto (arquivo `.nvmrc`). O `package.json` declara `>=26.15.0 <27`. Outras versões não foram testadas e o npm pode avisar ao instalar.
- **Git**.
- Para o desktop: **Rust** e as dependências do Tauri 2 do seu sistema.
  - **Linux:** WebKitGTK 4.1 e pacotes de compilação. Veja a lista do [Tauri para Linux](https://v2.tauri.app/start/prerequisites/) e o [guia da Fase 0](docs/GUIA_FASE_0.md) (feito no Artix).
  - **Windows 10/11:** Visual Studio Build Tools (Desenvolvimento para desktop com C++), WebView2 e Rust MSVC pelo rustup. Passo a passo no [guia da Fase 0](docs/GUIA_FASE_0.md).

A API sozinha precisa apenas do Node.js.

## Instalação

Na pasta raiz do projeto (onde fica este README):

```bash
npm ci
```

Use `npm ci`, que instala exatamente as versões do `package-lock.json`. Se o npm avisar que bloqueou scripts de instalação (argon2, esbuild), isso é esperado: o projeto funciona sem eles e não é preciso aprová-los. Não copie `node_modules` ou `target` de um sistema para outro: instale de novo em cada sistema.

## Rodar em desenvolvimento (dois terminais)

Os dois comandos rodam na pasta raiz.

**Terminal 1 · API**

```bash
npm run dev:server
```

Espere `Servidor pronto em http://127.0.0.1:3000`. Se aparecer que a porta 3000 já está em uso, feche o outro servidor e tente de novo.

**Terminal 2 · Desktop**

```bash
npm run dev:desktop
```

A primeira compilação do Rust pode demorar vários minutos.

### Conferir a API

Com o terminal 1 aberto, abra no navegador <http://127.0.0.1:3000/health>. O resultado esperado é:

```json
{"status":"ok"}
```

Uma rota inexistente responde 404 com `{"erro":"Rota não encontrada."}`.

### Banco de dados local

`npm run dev:server` guarda as contas em `apps/server/data/sapazana.sqlite`. Esse banco é **persistente**: continua entre execuções e nunca vai para o Git. Não apague nem copie esse arquivo sem um motivo.

Para testar sem usar o banco local, siga um roteiro isolado, como o [teste da 1.2.4](docs/TESTE_1_2_4.md). Ele cria contas fictícias num banco temporário e o apaga ao terminar.

## Testes e verificações

Na pasta raiz:

```bash
npm run typecheck
```

```bash
npm run test:server
```

```bash
npm run test:desktop
```

Os testes usam dados fictícios e bancos temporários; não tocam no banco local. Resultado esperado: `fail 0` no final de cada teste e nenhum erro na verificação de tipos.

### Verificações automáticas (GitHub Actions)

A cada push na `main` e a cada pull request para ela, o GitHub roda o workflow [Verificações](.github/workflows/verificacoes.yml) no Ubuntu 24.04 e no Windows Server 2025. Os dois sistemas terminam de forma independente. O resultado fica na aba **Actions** do repositório. O [roteiro da 1.2.6](docs/TESTE_1_2_6.md) mostra como ler o resultado.

**Bloqueiam** (um X vermelho indica problema real):

| Verificação | Comando local |
|---|---|
| Instalação limpa | `npm ci --ignore-scripts` |
| Testes Rust | `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml` |
| Tipos (TypeScript e `cargo check`) | `npm run typecheck` |
| Clippy, só erros | `npm run rust:clippy` |
| Testes do servidor | `npm run test:server` |
| Testes do desktop | `npm run test:desktop` |
| Compilação | `npm run build` |

**Relatório, não bloqueiam** (dívida antiga de estilo, medida na 1.2.6):

| Verificação | Comando local | Situação inicial |
|---|---|---|
| Biome lint | `npm run lint` | 24 erros e 99 avisos |
| Biome formatação | `npm run format:check` | 51 de 73 arquivos com diferenças |
| rustfmt | `npm run rust:fmt` | 179 trechos com diferenças |

Esses comandos só conferem e não alteram nada. Os avisos do Clippy (7 na medição inicial) aparecem no registro, mas não bloqueiam. O projeto não foi reformatado de uma vez. A correção da dívida antiga fica para tarefas próprias.

O CI executa os testes Rust padrão. Testes ignorados, dispositivos físicos e interface continuam fora da cobertura automática. As provas isoladas de PipeWire dependem das ferramentas locais e podem ser puladas. No Windows o diagnóstico nativo ainda requer a opção `diagnostico-teste`. A auditoria `npm audit --omit=dev` gera um relatório no Linux sem bloquear a compilação.

### Dados da conta

Consulte [Privacidade na versão local](PRIVACIDADE.md) e o [roteiro de teste com dados fictícios](docs/TESTE_PRIVACIDADE.md).

## Compilação

```bash
npm run build
```

Compila a API (`apps/server/dist`) e uma versão de depuração do desktop, sem instalador. Para rodar a API compilada:

```bash
npm start -w @sapazana/server
```

Ela usa o mesmo banco local do modo de desenvolvimento.

## Encerrar

- Em cada terminal, aperte **Ctrl+C**. A API mostra `Recebido SIGINT. Encerrando o servidor…`, fecha o banco e termina.
- Se apertar Ctrl+C de novo durante o encerramento, aparece `O servidor já está sendo encerrado. Aguarde…`. O banco é fechado uma única vez.
- No Windows, use Ctrl+C no próprio terminal. Fechar a janela do terminal ou encerrar pelo Gerenciador de Tarefas não passa por esse encerramento organizado.

## Licença

[GNU GPL v3](LICENSE).
