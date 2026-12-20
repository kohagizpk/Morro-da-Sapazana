<p align="center">
  <img src="docs/images/mascot.webp" width="140" alt="A cat sculpted from transparent PET bottles with turquoise eyes">
</p>

<h1 align="center">Morro da Sapazana</h1>

<p align="center">
  Chat, voice calls and screen sharing with game sound, for you and your friends.
</p>

<p align="center">
  <a href="#download">Download</a> ·
  <a href="#what-it-does">Features</a> ·
  <a href="#run-it-locally">Run locally</a> ·
  <a href="#publishing">Publishing</a> ·
  <a href="#documentation">Docs</a>
</p>

![The sign-in screen: the PET-bottle cat on the left, a dark form on the right](docs/images/login.png)

Morro da Sapazana is a small, open-source place to talk with friends. Make a server, add text and voice channels, invite people and hang out. Its main trick is the **Live**: share your screen with the sound of one application, **without sending the voices of the call back** to the people watching.

The interface supports Brazilian Portuguese and English.

## Download

- **In your browser:** [morro-da-sapazana.vercel.app](https://morro-da-sapazana.vercel.app). Nothing to install.
- **Linux and Windows app:** on Linux run `curl -fsSL https://github.com/kohagizpk/Morro-da-Sapazana/releases/latest/download/instalar-linux.sh | sh` (no sudo; Arch users can also build `packaging/aur/PKGBUILD`); on Windows grab the `.exe` from the [latest release](https://github.com/kohagizpk/Morro-da-Sapazana/releases/latest). Both update themselves from a button inside the app. Use the app when you want to share your screen with sound: it carries its own Chromium for that.

For older Linux installations, rerun the installer from the first signed release to replace the old shortcut and enable verified updates. If AppArmor prevents startup, use the web version or a compatible system package.

## What it does

![A text channel in the dark theme with a short conversation, channels on the left and members on the right](docs/images/chat-dark.png)

- **Servers and channels** — text and voice channels, member list, invite codes and invites sent straight to a friend.
- **Friends and direct messages** — friend requests, blocking, online, away and *do not disturb* status.
- **Voice, camera and Live** — group calls with a call screen, a chat inside the voice channel and a Live that keeps the call out of the shared sound.
- **GIFs and attachments** — GIF search with favorites, plus images, video and audio.
- **Dark and light themes**, switched in one click.

<details>
<summary>See the light theme</summary>

![The same channel in the light theme](docs/images/chat-light.png)

</details>

Your account stays on the server you connect to. Read what is stored and for how long in [PRIVACIDADE.md](PRIVACIDADE.md) (Portuguese).

## How the pieces fit

| Part | Folder | Where it runs |
| --- | --- | --- |
| Interface (React, Vite, Tailwind) | [`apps/desktop`](apps/desktop) | Built as a website and served by Vercel |
| Landing page and downloads | [`apps/web`](apps/web) | Vercel. The interface lives under `/app/` |
| API, WebSocket and signaling (Fastify, SQLite) | [`apps/server`](apps/server) | Square Cloud |
| Shared types and validation | [`packages/shared`](packages/shared) | Used by the server and the interface |
| Linux and Windows app (Electron) | [`electron`](electron) | Opens the web version inside Chromium |
| Publishing and maintenance scripts | [`scripts`](scripts) | Your machine |

The Electron app only opens the website, so updating the interface means publishing the site. The Electron workflow is needed only when `electron/` changes.

> `apps/desktop/src-tauri` holds the old Tauri app (up to 0.1.8). Electron replaced it because WebKitGTK could not handle the Live. It still builds in CI, and the interface keeps a few adapters for it.

## Run it locally

You need **Node.js 26.15.0** (see `.nvmrc`) and **Git**. Rust is only needed to touch `apps/desktop/src-tauri`.

```bash
git clone https://github.com/kohagizpk/Morro-da-Sapazana.git
cd Morro-da-Sapazana
npm ci
```

`npm ci` installs the exact versions in `package-lock.json`. If npm says it blocked install scripts (argon2, esbuild), that is expected.

Start the API in one terminal and the interface in another.

```bash
npm run dev:server
```

```bash
npm run dev:frontend -w @sapazana/desktop
```

Wait for `Servidor pronto em http://127.0.0.1:3000`, then open the address Vite prints. <http://127.0.0.1:3000/health> should answer `{"status":"ok"}`.

The local database lives in `apps/server/data/sapazana.sqlite`. It persists between runs and never goes to Git.

### Tests

```bash
npm run typecheck
npm run test:server
npm run test:desktop
```

They use made-up data and temporary databases, so your local database stays untouched. Expect `fail 0` and no type errors.

Every push to `main` and every pull request runs [Verificações](.github/workflows/verificacoes.yml) on Ubuntu 24.04 and Windows Server 2025: clean install, types, Clippy, Rust tests, server and interface tests, and the build. Biome and rustfmt run as a report and never block.

## Publishing

| What | How |
| --- | --- |
| **Server** (always first) | `bash scripts/empacotar-piloto-square.sh <zip> <name>`, then `squarecloud commit <appID> --file <zip> --snapshot --restart` |
| **Website and interface** | `VITE_API_URL=https://sapazana-piloto-9c27ad6b.squareweb.app npm run build:web -w @sapazana/desktop`, then deploy `apps/web` to Vercel |
| **Electron app** | Configure [update signing](docs/ATUALIZACOES.md), raise `version` in `electron/package.json` and run `gh workflow run app-electron.yml` |

The server reads these variables, all prefixed with `SAPAZANA_`: `JWT` (fixed token key), `PROXIES`, `ABERTO`, `ORIGENS` (origins allowed on the web), `PILOTO`, `KLIPY` and `TENOR` (GIF keys), and optionally `TURN_URLS` and `TURN_SECRET` (temporary relay credentials). The [`scripts`](scripts) folder has helpers for backups, GIF keys, the JWT secret and watching the server on Square Cloud. See [TURN and daily off-site backups](docs/OPERACAO-0.3.3.md) for setup and checks.

## Documentation

Most of these are written in Portuguese.

- [Architecture](docs/ARCHITECTURE.md) and [contributing rules](docs/RULES.md)
- [Roadmap](ROADMAP.md) and [known issues](docs/PENDENCIAS.md)
- [Hosting and web decision](docs/decisions/001-hospedagem-e-web.md)
- [Visual identity](docs/visual-v3/README.md)
- [Privacy](PRIVACIDADE.md) and the [LGPD review](docs/REVISAO_LGPD.md)
- [Test scripts for each task](docs/testes), a record of the early phases

## License

[GNU GPL v3](LICENSE). The fonts are under the SIL OFL and the icons under ISC; their licenses are in `apps/desktop/public/licencas`.
