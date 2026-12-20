// Atualização com um clique: procura a versão mais nova no GitHub e instala sem
// reinstalar à mão.
// - Linux (instalado pelo instalar-linux.sh numa pasta da pessoa): baixa o .zip,
//   troca a pasta do app e reabre.
// - Windows: baixa o instalador e roda em silêncio; ele fecha o app, instala e reabre.
// - Linux por pacote (pasta sem permissão de escrita) ou AppImage antigo: só avisa.
const { app, net } = require("electron");
const fs = require("node:fs");
const { createHash, verify } = require("node:crypto");
const { pipeline } = require("node:stream/promises");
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
const MARCA = ".sapazana-gerenciado";
function gerenciada(pasta) {
  try {
    return !fs.lstatSync(pasta).isSymbolicLink() &&
      fs.readFileSync(path.join(pasta, MARCA), "utf8") === "sapazana-v1";
  } catch {
    return false;
  }
}

function modo() {
  if (!app.isPackaged) return null;
  if (process.platform === "win32") return "instalador";
  if (process.platform !== "linux") return null;
  if (process.env.APPIMAGE) return "manual";
  try {
    const pasta = path.dirname(process.execPath);
    fs.accessSync(path.dirname(pasta), fs.constants.W_OK);
    if (path.basename(pasta) !== "app" || !gerenciada(pasta)) return "manual";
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
  const url = `${DOWNLOAD}v${versao}/${ARQUIVO}`;
  const arquivo = release.assets?.find((a) => a.name === ARQUIVO && a.browser_download_url === url);
  if (!arquivo || !Number.isSafeInteger(arquivo.size) || arquivo.size <= 0) return null;
  if (!release.assets.some((a) => a.name === ARQUIVO + ".sig" && a.browser_download_url === url + ".sig" && a.size <= 1024)) return null;
  encontrada = { versao, url, tamanho: arquivo.size };
  return { atual: app.getVersion(), nova: versao, modo: jeito };
}

const ASSINATURA_MAXIMA_BYTES = 1024;

async function lerAssinatura(resposta) {
  if (!resposta.ok || !resposta.body) throw new Error("assinatura indisponível");
  const partes = [];
  let total = 0;
  for await (const pedaco of resposta.body) {
    total += pedaco.length;
    if (total > ASSINATURA_MAXIMA_BYTES) throw new Error("assinatura inválida");
    partes.push(Buffer.from(pedaco));
  }
  return Buffer.concat(partes);
}

async function baixar({ url, versao, tamanho }, destino, aoProgresso) {
  const chave = fs.readFileSync(path.join(__dirname, "chave-atualizacao.pem"));
  const bytes = await lerAssinatura(await net.fetch(url + ".sig"));
  const resposta = await net.fetch(url);
  if (!resposta.ok || !resposta.body) throw new Error(`download ${resposta.status}`);
  const hash = createHash("sha256");
  let feito = 0;
  await pipeline(resposta.body, async function* (origem) {
    for await (const pedaco of origem) {
      feito += pedaco.length;
      if (feito > tamanho) throw new Error("download maior que o esperado");
      hash.update(pedaco);
      aoProgresso(Math.min(99, Math.floor((feito * 100) / tamanho)));
      yield pedaco;
    }
  }, fs.createWriteStream(destino, { flags: "wx", mode: 0o600 }));
  if (feito !== tamanho) throw new Error("download incompleto");
  const manifesto = Buffer.from(`v${versao} ${ARQUIVO} ${hash.digest("hex")}\n`);
  if (!verify("sha256", manifesto, chave, bytes)) throw new Error("assinatura inválida");
}

const executar = (cmd, args) => new Promise((ok, falha) => execFile(cmd, args, (e) => (e ? falha(e) : ok())));

// Pasta do app: <base>/app/morro-da-sapazana. A nova entra no lugar e a velha some na próxima abertura.
async function instalarNaPasta(versao, aoProgresso) {
  const pasta = path.dirname(process.execPath);
  const base = path.dirname(pasta);
  const velha = path.join(base, "app.velha");
  const trabalho = fs.mkdtempSync(path.join(base, ".atualizacao-"));
  const pacote = path.join(trabalho, "atualizacao.zip");
  const nova = path.join(trabalho, "app");
  try {
    await baixar(versao, pacote, aoProgresso);
    fs.mkdirSync(nova);
    // unzip na maioria das distribuições; bsdtar (libarchive) lê zip também.
    await executar("unzip", ["-q", pacote, "-d", nova]).catch(() => executar("bsdtar", ["-xf", pacote, "-C", nova]));
    fs.accessSync(path.join(nova, path.basename(process.execPath)), fs.constants.X_OK);
    fs.writeFileSync(path.join(nova, MARCA), "sapazana-v1", { flag: "wx" });
    if (fs.existsSync(velha)) throw new Error("pasta de backup já existe");
    fs.renameSync(pasta, velha);
    try {
      fs.renameSync(nova, pasta);
    } catch (erro) {
      fs.renameSync(velha, pasta);
      throw erro;
    }
  } finally {
    fs.rmSync(trabalho, { recursive: true, force: true });
  }
  app.relaunch();
  app.exit(0);
}

async function instalarNoWindows(versao, aoProgresso) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "sapazana-"));
  const instalador = path.join(pasta, ARQUIVO);
  try {
    await baixar(versao, instalador, aoProgresso);
    // O instalador do electron-builder: /S em silêncio, --force-run reabre o app no fim.
    await new Promise((ok, falha) => {
      const filho = spawn(instalador, ["/S", "--updated", "--force-run"], { detached: true, stdio: "ignore" });
      filho.once("error", falha);
      filho.once("spawn", () => { filho.unref(); ok(); });
    });
  } catch (erro) {
    fs.rmSync(pasta, { recursive: true, force: true });
    throw erro;
  }
  app.quit();
}

let instalando = false;
async function instalar(aoProgresso) {
  if (encontrada === null || instalando) throw new Error("nada para instalar");
  const jeito = modo();
  instalando = true;
  try {
    if (jeito === "pasta") return await instalarNaPasta(encontrada, aoProgresso);
    if (jeito === "instalador") return await instalarNoWindows(encontrada, aoProgresso);
    throw new Error("instale pelo gerenciador de pacotes");
  } finally {
    instalando = false;
  }
}

// Sobra da troca anterior (Linux e Windows).
function limpar() {
  const jeito = modo();
  if (jeito === "instalador") {
    const temp = os.tmpdir();
    let nomes = [];
    try {
      nomes = fs.readdirSync(temp);
    } catch {
      return;
    }
    for (const nome of nomes) {
      if (!nome.startsWith("sapazana-")) continue;
      const pasta = path.join(temp, nome);
      try {
        if (!fs.lstatSync(pasta).isDirectory() || !fs.existsSync(path.join(pasta, ARQUIVO))) continue;
        fs.rmSync(pasta, { recursive: true, force: true });
      } catch {
        // Instalador ainda em uso. Tenta na próxima abertura.
      }
    }
    return;
  }
  if (jeito !== "pasta") return;
  const velha = path.join(path.dirname(path.dirname(process.execPath)), "app.velha");
  if (!gerenciada(velha)) return;
  try {
    fs.rmSync(velha, { recursive: true, force: true, maxRetries: 2 });
  } catch {
    // Arquivo ainda em uso. Tente de novo na próxima abertura, sem impedir o login.
  }
}

module.exports = { verificar, instalar, limpar, comparar };
