// Som da Live no Linux (PipeWire): todo o som do computador ou só o de um
// aplicativo, nunca o do próprio Sapazana (onde tocam as vozes da chamada).
// "Tudo" é o que o Vesktop faz com o venmic: uma entrada própria, sem ligação
// automática, que recebe a saída de cada aplicativo (menos a nossa); quem
// começa a tocar depois é ligado na próxima volta. Os blocos seguem o formato do app Tauri: 20 ms, estéreo f32, com
// cabeçalho { seq: u64, ms: f64 } (ver apps/desktop/src/diagnostico/audioLive.ts).
const { execFile, spawn } = require("node:child_process");

const QUADRO_AMOSTRAS = 960; // 20 ms a 48 kHz
const QUADRO_BYTES = QUADRO_AMOSTRAS * 2 * 4;

const executar = (cmd, args) =>
  new Promise((ok, falha) => execFile(cmd, args, { maxBuffer: 32 * 1024 * 1024 }, (e, saida) => (e ? falha(e) : ok(saida))));

// Este processo e todos os que ele abriu (o som do Chromium sai de um filho).
async function nossosPids() {
  const tabela = (await executar("ps", ["-e", "-o", "pid=,ppid="])).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
  const pids = new Set([process.pid]);
  for (let mudou = true; mudou; ) {
    mudou = false;
    for (const [pid, pai] of tabela) if (pids.has(pai) && !pids.has(pid)) (pids.add(pid), (mudou = true));
  }
  return pids;
}

const TUDO = 0;
const NOME_TUDO = `sapazana-live-${process.pid}`;

let opcoes = new Map(); // opcao -> object.serial
let captura = null;
let religar = null;

const lerDump = async () => JSON.parse(await executar("pw-dump", []));
const propsDe = (o) => o?.info?.props ?? {};

function saidasDeOutros(dump, meus) {
  return dump.filter((o) => {
    const p = propsDe(o);
    return p["media.class"] === "Stream/Output/Audio" && !meus.has(Number(p["application.process.id"]));
  });
}

async function listar() {
  const [dump, meus] = await Promise.all([lerDump(), nossosPids()]);
  opcoes = new Map();
  const lista = [{ opcao: TUDO, nome: "Todo o som do computador (menos o Sapazana)", recusa: null }];
  for (const objeto of saidasDeOutros(dump, meus)) {
    const p = propsDe(objeto);
    if (typeof p["object.serial"] !== "number") continue;
    const pid = Number(p["application.process.id"]);
    const nome = p["application.name"] || p["application.process.binary"] || p["node.name"] || "";
    const opcao = lista.length;
    opcoes.set(opcao, p["object.serial"]);
    lista.push({ opcao, nome, recusa: Number.isFinite(pid) && nome ? null : "processo-desconhecido" });
  }
  return lista;
}

function parar() {
  clearInterval(religar);
  religar = null;
  captura?.kill();
  captura = null;
}

// Liga as portas de saída dos outros aplicativos nas de entrada da nossa captura.
async function ligarTudo(feitas) {
  const [dump, meus] = await Promise.all([lerDump(), nossosPids()]);
  const nosso = dump.find((o) => propsDe(o)["node.name"] === NOME_TUDO);
  if (!nosso) return;
  const portas = dump.filter((o) => o.type === "PipeWire:Interface:Port");
  const entradas = new Map(
    portas.filter((o) => propsDe(o)["node.id"] === nosso.id && propsDe(o)["port.direction"] === "in").map((o) => [propsDe(o)["audio.channel"], o.id]),
  );
  for (const app of saidasDeOutros(dump, meus)) {
    for (const porta of portas.filter((o) => propsDe(o)["node.id"] === app.id && propsDe(o)["port.direction"] === "out")) {
      const canal = propsDe(porta)["audio.channel"];
      const destinos = canal === "MONO" ? [entradas.get("FL"), entradas.get("FR")] : [entradas.get(canal)];
      for (const destino of destinos) {
        const chave = `${porta.id}-${destino}`;
        if (destino === undefined || feitas.has(chave)) continue;
        feitas.add(chave);
        await executar("pw-link", [String(porta.id), String(destino)]).catch(() => {}); // já ligada: tudo bem
      }
    }
  }
}

function transmitir(opcao, enviar) {
  const tudo = opcao === TUDO;
  const serie = opcoes.get(opcao);
  if (!tudo && serie === undefined) throw new Error("aplicativo-sumiu");
  parar();
  const alvo = tudo ? ["--target", "0", "-P", `{ node.name = "${NOME_TUDO}" }`] : ["--target", String(serie)];
  const filho = spawn("pw-cat", ["-r", "--raw", ...alvo, "--format", "f32", "--rate", "48000", "--channels", "2", "--latency", "20ms", "-"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  captura = filho;
  if (tudo) {
    const feitas = new Set();
    religar = setInterval(() => void ligarTudo(feitas).catch(() => {}), 1000);
    setTimeout(() => void ligarTudo(feitas).catch(() => {}), 150);
  }
  let resto = Buffer.alloc(0);
  let seq = 0;
  filho.stdout.on("data", (dados) => {
    resto = resto.length ? Buffer.concat([resto, dados]) : dados;
    while (resto.length >= QUADRO_BYTES) {
      const quadro = Buffer.allocUnsafe(16 + QUADRO_BYTES);
      quadro.writeBigUInt64LE(BigInt(seq++), 0);
      quadro.writeDoubleLE(Date.now(), 8);
      resto.copy(quadro, 16, 0, QUADRO_BYTES);
      resto = resto.subarray(QUADRO_BYTES);
      enviar(quadro);
    }
  });
  filho.on("exit", () => {
    if (captura !== filho) return;
    captura = null;
    clearInterval(religar);
    religar = null;
  });
}

module.exports = { listar, transmitir, parar };
