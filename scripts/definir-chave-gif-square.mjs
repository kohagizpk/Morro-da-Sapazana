// Pede a chave do Tenor, do Klipy ou do YouTube (busca do Juntos) sem mostrá-la na tela, define na aplicação
// da Square Cloud pela CLI e reinicia o servidor. O arquivo temporário (só o
// dono lê) é apagado em seguida, mesmo se o envio falhar.
// Uso: node scripts/definir-chave-gif-square.mjs <appID> <tenor|klipy|youtube>
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const [app, fonte] = process.argv.slice(2);
const variavel = { tenor: "SAPAZANA_TENOR", klipy: "SAPAZANA_KLIPY", youtube: "SAPAZANA_YOUTUBE" }[fonte ?? ""];
if (!/^[0-9a-f]{32}$/.test(app ?? "") || variavel === undefined) {
  console.error("Uso: node scripts/definir-chave-gif-square.mjs <appID> <tenor|klipy|youtube>");
  process.exit(1);
}

// Lê uma linha do terminal sem ecoar o que é digitado ou colado.
function lerEscondido(pergunta) {
  return new Promise((resolver) => {
    process.stdout.write(pergunta);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    let texto = "";
    process.stdin.on("data", function aoDigitar(dados) {
      for (const c of dados.toString("utf8")) {
        if (c === "\r" || c === "\n") {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off("data", aoDigitar);
          process.stdout.write("\n");
          // Colar no terminal envolve o texto em \e[200~ ... \e[201~ (bracketed paste).
          return resolver(texto.replace(/\u001b\[20[01]~/g, "").trim());
        }
        if (c === "\u0003") process.exit(130); // Ctrl+C
        texto = c === "\u007f" ? texto.slice(0, -1) : texto + c;
      }
    });
  });
}

const chave = await lerEscondido(`Cole a chave do ${{ tenor: "Tenor", klipy: "Klipy", youtube: "YouTube" }[fonte]} e aperte Enter: `);
if (!/^[\x21-\x7e]{10,200}$/.test(chave)) {
  console.error(`Isso não parece uma chave (${chave.length} caracteres, com espaço ou acento?). Nada foi alterado.`);
  process.exit(1);
}
const pasta = mkdtempSync(path.join(os.tmpdir(), "sapazana-gif-"), { mode: 0o700 });
const arquivo = path.join(pasta, "gif.env");
try {
  writeFileSync(arquivo, `${variavel}=${chave}\n`, { mode: 0o600 });
  // Saída da CLI descartada: nada do conteúdo vai para o terminal.
  execFileSync("squarecloud", ["app", "env", "set", "--app", app, "--from-file", arquivo], { stdio: ["ignore", "ignore", "inherit"] });
  execFileSync("squarecloud", ["app", "restart", app], { stdio: ["ignore", "ignore", "inherit"] });
  console.log("Chave definida e servidor reiniciado. Em uns 30 segundos já funciona.");
} catch {
  console.error("Não foi possível definir a chave. Confira o login (squarecloud auth whoami).");
  process.exitCode = 1;
} finally {
  rmSync(pasta, { recursive: true, force: true });
}
