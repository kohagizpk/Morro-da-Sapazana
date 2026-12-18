// Troca o segredo de acesso do piloto (SAPAZANA_PILOTO) por um novo, sem mostrá-lo.
// Envia à aplicação pela CLI da Square Cloud e guarda uma cópia em
// ~/.config/sapazana/piloto.key (só o dono lê), de onde testar-piloto-square.mjs
// lê quando a variável de ambiente não existe. Reinicie a aplicação depois.
// Uso: node scripts/trocar-segredo-piloto-square.mjs <appID>
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const app = process.argv[2];
if (!/^[0-9a-f]{32}$/.test(app ?? "")) {
  console.error("Informe o ID da aplicação (32 caracteres hexadecimais).");
  process.exit(1);
}
const segredo = randomBytes(32).toString("hex");
const pastaChave = path.join(os.homedir(), ".config", "sapazana");
const arquivoChave = path.join(pastaChave, "piloto.key");
const pasta = mkdtempSync(path.join(os.tmpdir(), "sapazana-piloto-"), { mode: 0o700 });
try {
  const temporario = path.join(pasta, "piloto.env");
  writeFileSync(temporario, `SAPAZANA_PILOTO=${segredo}\n`, { mode: 0o600 });
  // Saída da CLI descartada: nada do conteúdo vai para o terminal.
  execFileSync("squarecloud", ["app", "env", "set", "--app", app, "--from-file", temporario], { stdio: ["ignore", "ignore", "inherit"] });
  // Só guarda a cópia local depois que a aplicação recebeu o valor.
  mkdirSync(pastaChave, { recursive: true, mode: 0o700 });
  writeFileSync(arquivoChave, `${segredo}\n`, { mode: 0o600 });
  chmodSync(arquivoChave, 0o600);
  console.log(`Segredo novo definido na aplicação e guardado em ${arquivoChave}. Reinicie a aplicação.`);
} catch {
  console.error("Não foi possível trocar o segredo. Confira o login (squarecloud auth whoami).");
  process.exitCode = 1;
} finally {
  rmSync(pasta, { recursive: true, force: true });
}
