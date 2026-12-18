// Gera uma chave nova para os tokens e a define na aplicação da Square Cloud
// pela CLI, sem nunca mostrá-la. O arquivo temporário (só o dono lê) é apagado
// em seguida, mesmo se o envio falhar. Uso: node scripts/definir-jwt-square.mjs <appID>
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const app = process.argv[2];
if (!/^[0-9a-f]{32}$/.test(app ?? "")) {
  console.error("Informe o ID da aplicação (32 caracteres hexadecimais).");
  process.exit(1);
}
const pasta = mkdtempSync(path.join(os.tmpdir(), "sapazana-jwt-"), { mode: 0o700 });
const arquivo = path.join(pasta, "jwt.env");
try {
  writeFileSync(arquivo, `SAPAZANA_JWT=${randomBytes(32).toString("hex")}\n`, { mode: 0o600 });
  // Saída da CLI descartada: nada do conteúdo vai para o terminal.
  execFileSync("squarecloud", ["app", "env", "set", "--app", app, "--from-file", arquivo], { stdio: ["ignore", "ignore", "inherit"] });
  console.log("SAPAZANA_JWT definida na aplicação. Reinicie a aplicação para valer.");
} catch {
  console.error("Não foi possível definir a variável. Confira o login (squarecloud auth whoami).");
  process.exitCode = 1;
} finally {
  rmSync(pasta, { recursive: true, force: true });
}
