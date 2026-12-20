// Rodar dentro de electron/ após assinar (ou com "antes", sem a chave privada).
// Usa o instalador real em uma pasta descartável.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";
import { copyFileSync, createReadStream, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const windows = process.platform === "win32";
const antes = process.argv[2] === "antes";
const nome = windows ? "Morro-da-Sapazana-windows-x64.exe" : "Morro-da-Sapazana-linux-x64.zip";
const arquivo = resolve("dist", nome);
const versao = JSON.parse(readFileSync("package.json", "utf8")).version;
const chave = readFileSync("chave-atualizacao.pem");
const hash = async (caminho) => {
  const resumo = createHash("sha256");
  for await (const parte of createReadStream(caminho)) resumo.update(parte);
  return resumo.digest("hex");
};
const manifesto = Buffer.from(`v${versao} ${nome} ${await hash(arquivo)}\n`);
if (!antes) assert.ok(verify("sha256", manifesto, chave, readFileSync(arquivo + ".sig")), "Assinatura inválida");
const pasta = mkdtempSync(join(tmpdir(), "sapazana-pacote-"));
try {
  const destino = windows ? join(pasta, "app") : join(pasta, "morro-da-sapazana", "app");
  if (windows) {
    // /D precisa ser o último argumento do NSIS, sem aspas mesmo com espaços.
    execFileSync(arquivo, ["/S", "/D=" + destino], { windowsVerbatimArguments: true, timeout: 120_000 });
  } else {
    let instalador = "dist/instalar-linux.sh";
    let pacote = arquivo;
    if (antes) {
      const par = generateKeyPairSync("rsa", { modulusLength: 3072 });
      const publica = par.publicKey.export({ type: "spki", format: "pem" }).toString().trim();
      pacote = join(pasta, nome);
      copyFileSync(arquivo, pacote);
      writeFileSync(pacote + ".sig", sign("sha256", manifesto, par.privateKey));
      instalador = join(pasta, "instalar-linux.sh");
      writeFileSync(
        instalador,
        readFileSync("../scripts/instalar-linux.sh", "utf8").replace("@VERSAO@", "v" + versao).replace("@CHAVE_PUBLICA@", publica),
      );
    }
    execFileSync("sh", [instalador, pacote], {
      env: { ...process.env, HOME: pasta, XDG_DATA_HOME: pasta }, timeout: 120_000,
    });
  }
  const instalado = join(destino, "resources", "app.asar");
  assert.equal(await hash(instalado), await hash(join("dist", windows ? "win-unpacked" : "linux-unpacked", "resources", "app.asar")));
  const { extractFile } = createRequire(resolve("package.json"))("@electron/asar");
  assert.deepEqual(extractFile(instalado, "chave-atualizacao.pem"), chave);
  assert.equal(JSON.parse(extractFile(instalado, "package.json")).version, versao);
  console.log(`Instalação, versão e chave conferidas em ${nome}.`);
} finally {
  rmSync(pasta, { recursive: true, force: true, maxRetries: 5 });
}
