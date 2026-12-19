# Morro da Sapazana

Aplicativo de comunicação open-source para conversar com amigos em servidores e canais: mensagens, chamadas de voz e câmera, e Live (compartilhar a tela com o som de um aplicativo, sem devolver as vozes da chamada para quem assiste).

- **Site e versão web:** <https://morro-da-sapazana.vercel.app>
- **App para Linux (AppImage) e Windows (.exe):** na página de [Releases](https://github.com/kohagizpk/Morro-da-Sapazana/releases/latest).
- **Privacidade:** [PRIVACIDADE.md](PRIVACIDADE.md). **Licença:** [GNU GPL v3](LICENSE).

## Como as partes se encaixam

| Parte | Pasta | Onde roda |
|---|---|---|
| Interface (React + Vite + Tailwind) | [`apps/desktop`](apps/desktop) | Compilada como site e publicada na Vercel |
| Site de apresentação e download | [`apps/web`](apps/web) | Vercel (a interface vai em `/app/`) |
| API, WebSocket e sinalização (Fastify + SQLite) | [`apps/server`](apps/server) | Square Cloud |
| Tipos e validações comuns | [`packages/shared`](packages/shared) | Usado pelo servidor e pela interface |
| App Linux e Windows (Electron) | [`electron`](electron) | Abre a versão web com o Chromium, para captura de tela e som da Live |
| Scripts de publicação e manutenção | [`scripts`](scripts) | Na sua máquina |
| Documentação | [`docs`](docs) | — |

O app Electron só abre o site: atualizar a interface é publicar o site. O workflow `app-electron.yml` só é preciso quando a pasta `electron/` muda.

> `apps/desktop/src-tauri` guarda o app Tauri antigo (até a 0.1.8), substituído pelo Electron porque o WebKitGTK não dá conta da Live. Ele ainda compila no CI e a interface ainda tem adaptadores para ele.

## Requisitos

- **Node.js 26.15.0** (arquivo `.nvmrc`; o `package.json` declara `>=26.15.0 <27`).
- **Git**.
- **Rust** só se for mexer em `apps/desktop/src-tauri` (ou rodar `npm run typecheck` completo, que inclui `cargo check`).

## Instalação

Na pasta raiz:

```bash
npm ci
```

`npm ci` instala exatamente as versões do `package-lock.json`. Se o npm avisar que bloqueou scripts de instalação (argon2, esbuild), isso é esperado. Não copie `node_modules` de um sistema para outro.

## Rodar em desenvolvimento

**Terminal 1 · API**

```bash
npm run dev:server
```

Espere `Servidor pronto em http://127.0.0.1:3000`. Confira em <http://127.0.0.1:3000/health>: deve responder `{"status":"ok"}`.

**Terminal 2 · Interface no navegador**

```bash
npm run dev:frontend -w @sapazana/desktop
```

O banco local fica em `apps/server/data/sapazana.sqlite`, é persistente e nunca vai para o Git.

Para abrir a interface dentro do app Tauri antigo, use `npm run dev:desktop` (exige Rust e as dependências do Tauri 2).

## Testes e verificações

```bash
npm run typecheck
```

```bash
npm run test:server
```

```bash
npm run test:desktop
```

Os testes usam dados fictícios e bancos temporários. Esperado: `fail 0` e nenhum erro de tipos.

A cada push na `main` e a cada pull request, o workflow [Verificações](.github/workflows/verificacoes.yml) roda no Ubuntu 24.04 e no Windows Server 2025: instalação limpa, tipos, Clippy, testes Rust, testes do servidor e da interface, e compilação. Biome (`npm run lint`, `npm run format:check`) e rustfmt (`npm run rust:fmt`) aparecem como relatório e não bloqueiam; a dívida antiga de estilo fica para tarefas próprias.

## Publicar

| O quê | Como |
|---|---|
| **Servidor** (sempre primeiro) | `bash scripts/empacotar-piloto-square.sh <zip> <nome>` e `squarecloud commit <appID> --file <zip> --snapshot --restart` |
| **Site e interface** | `npm run build:web -w @sapazana/desktop` e depois o deploy da pasta `apps/web` na Vercel |
| **App Electron** | Suba a `version` em `electron/package.json` e rode `gh workflow run app-electron.yml` |

Variáveis do servidor (todas começam com `SAPAZANA_`): `JWT` (chave fixa dos tokens), `PROXIES`, `ABERTO`, `ORIGENS` (origens liberadas na web), `PILOTO`, `KLIPY` e `TENOR` (chaves de GIF). Scripts de apoio em [`scripts`](scripts): backups, chave de GIF, JWT e vigilância do piloto na Square.

## Documentação

- [Arquitetura](docs/ARCHITECTURE.md) e [regras para quem contribui](docs/RULES.md)
- [Roadmap](ROADMAP.md) e [pendências conhecidas](docs/PENDENCIAS.md)
- [Decisão de hospedagem e web](docs/decisions/001-hospedagem-e-web.md)
- [Identidade visual](docs/visual-v3/README.md)
- [Privacidade e LGPD](PRIVACIDADE.md), [revisão](docs/REVISAO_LGPD.md)
- [Roteiros de teste por tarefa](docs/testes) (histórico das fases)

## Encerrar

Em cada terminal, **Ctrl+C**. A API fecha o banco e termina. No Windows, use Ctrl+C no próprio terminal: fechar a janela não passa pelo encerramento organizado.
