// Atualização com um clique: procura a versão mais nova no GitHub e instala sem
// reinstalar à mão.
// - Linux (instalado pelo instalar-linux.sh numa pasta da pessoa): baixa o .zip,
//   troca a pasta do app e reabre.
// - Windows: baixa o instalador e roda em silêncio; ele fecha o app, instala e reabre.
// - Linux por pacote (pasta sem permissão de escrita) ou AppImage antigo: só avisa.
const { app, net } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFile, spawn } = require("node:child_process");

const REPO = "kohagizpk/Morro-da-Sapazana";
// Só baixa arquivos dos Releases deste repositório.
const DOWNLOAD = `https://github.com/${REPO}/releases/download/`;
const ARQUIVO = process.platform === "win32" ? "Morro-da-Sapazana-windows-x64.exe" : "Morro-da-Sapazana-linux-x64.zip";

// Negativo se a for mais velha que b ("0.3.0" contra "0.10.0" funciona).
function comparar(a, b) {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

// Como este app foi instalado decide como ele se atualiza. null: sem atualização (rodando do código).
function modo() {
  if (!app.isPackaged) return null;
  if (process.platform === "win32") return "instalador";
  if (process.platform !== "linux") return null;
  if (process.env.APPIMAGE) return "manual";
  try {
    fs.accessSync(path.dirname(path.dirname(process.execPath)), fs.constants.W_OK);
    return "pasta";
  } catch {
    return "pacote";
  }
}

let encontrada = null; // { versao, url, tamanho }

async function verificar() {
  const jeito = modo();
  if (jeito === null) return null;
  const resposta = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!resposta.ok) return null;
  const release = await resposta.json();
  const versao = String(release.tag_name ?? "").replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+$/.test(versao) || comparar(versao, app.getVersion()) <= 0) return null;
  const arquivo = (release.assets ?? []).find((a) => a.name === ARQUIVO);
  const url = arquivo?.browser_download_url;
  if (typeof url !== "string" || !url.startsWith(DOWNLOAD)) return null;
  encontrada = { versao, url, tamanho: Number(arquivo.size) || 0 };
  return { atual: app.getVersion(), nova: versao, modo: jeito };
}

async function baixar(url, destino, tamanho, aoProgresso) {
  const resposta = await net.fetch(url);
  if (!resposta.ok || !resposta.body) throw new Error(`download ${resposta.status}`);
  const saida = fs.createWriteStream(destino);
  let feito = 0;
  try {
    for await (const pedaco of resposta.body) {
      feito += pedaco.length;
      if (!saida.write(pedaco)) await new Promise((ok) => saida.once("drain", ok));
      aoProgresso(tamanho > 0 ? Math.min(99, Math.floor((feito * 100) / tamanho)) : null);
    }
  } finally {
    await new Promise((ok) => saida.end(ok));
  }
  if (tamanho > 0 && feito !== tamanho) throw new Error("download incompleto");
}

const executar = (cmd, args) => new Promise((ok, falha) => execFile(cmd, args, (e) => (e ? falha(e) : ok())));

// Pasta do app: <base>/app/morro-da-sapazana. A nova entra no lugar e a velha some na próxima abertura.
async function instalarNaPasta(aoProgresso) {
  const pasta = path.dirname(process.execPath);
  const base = path.dirname(pasta);
  const pacote = path.join(base, "atualizacao.zip");
  const nova = path.join(base, "app.nova");
  const velha = path.join(base, "app.velha");
  await baixar(encontrada.url, pacote, encontrada.tamanho, aoProgresso);
  fs.rmSync(nova, { recursive: true, force: true });
  fs.mkdirSync(nova);
  // unzip na maioria das distribuições; bsdtar (libarchive) lê zip também.
  await executar("unzip", ["-q", pacote, "-d", nova]).catch(() => executar("bsdtar", ["-xf", pacote, "-C", nova]));
  fs.rmSync(pacote, { force: true });
  if (!fs.existsSync(path.join(nova, path.basename(process.execPath)))) throw new Error("pacote sem o app");
  fs.rmSync(velha, { recursive: true, force: true });
  fs.renameSync(pasta, velha);
  fs.renameSync(nova, pasta);
  app.relaunch();
  app.exit(0);
}

async function instalarNoWindows(aoProgresso) {
  const instalador = path.join(os.tmpdir(), `Morro-da-Sapazana-${encontrada.versao}.exe`);
  await baixar(encontrada.url, instalador, encontrada.tamanho, aoProgresso);
  // O instalador do electron-builder: /S em silêncio, --force-run reabre o app no fim.
  spawn(instalador, ["/S", "--updated", "--force-run"], { detached: true, stdio: "ignore" }).unref();
  app.quit();
}

async function instalar(aoProgresso) {
  if (encontrada === null) throw new Error("nada para instalar");
  const jeito = modo();
  if (jeito === "pasta") return instalarNaPasta(aoProgresso);
  if (jeito === "instalador") return instalarNoWindows(aoProgresso);
  throw new Error("instale pelo gerenciador de pacotes");
}

// Sobra da troca anterior (Linux).
function limpar() {
  if (modo() !== "pasta") return;
  fs.rm(path.join(path.dirname(path.dirname(process.execPath)), "app.velha"), { recursive: true, force: true }, () => {});
}

module.exports = { verificar, instalar, limpar, comparar };
