// Baixa para o seu computador os backups do piloto que ainda não estão aqui e
// confere cada um (integrity_check). Usa a CLI da Square Cloud já logada.
// Uso: node scripts/baixar-backups-square.mjs <appID> [pasta]   (padrão: ~/sapazana-backups)
// shortcut: copia só os arquivos, sem apagar os antigos, apague à mão quando quiser.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const [app, pastaArg] = process.argv.slice(2);
if (!/^[0-9a-f]{32}$/.test(app ?? "")) {
  console.error("Informe o ID da aplicação (32 caracteres hexadecimais).");
  process.exit(1);
}
const pasta = path.resolve(pastaArg ?? path.join(os.homedir(), "sapazana-backups"));
mkdirSync(pasta, { recursive: true, mode: 0o700 });
chmodSync(pasta, 0o700);

const cli = (...args) => execFileSync("squarecloud", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const nomes = [...cli("app", "file", "list", "/dados-piloto/backups", "--app", app).matchAll(/sapazana-\d{8}-\d{6}\.sqlite/g)].map((m) => m[0]);
let novos = 0;
for (const nome of new Set(nomes)) {
  const destino = path.join(pasta, nome);
  if (existsSync(destino)) continue;
  const parcial = `${destino}.parcial`;
  try {
    cli("app", "file", "read", `/dados-piloto/backups/${nome}`, "--app", app, "-y", "-o", parcial);
    const banco = new DatabaseSync(parcial, { readOnly: true });
    try {
      const [{ integrity_check: resultado }] = banco.prepare("PRAGMA integrity_check").all();
      if (resultado !== "ok") throw new Error("integrity_check falhou");
    } finally {
      banco.close();
    }
    chmodSync(parcial, 0o600);
    renameSync(parcial, destino);
    novos += 1;
    console.log(`Baixado e conferido: ${nome}`);
  } catch {
    rmSync(parcial, { force: true });
    console.error(`Falhou: ${nome}`);
    process.exitCode = 1;
  }
}
console.log(`${novos} cópia(s) nova(s) em ${pasta}. Total no servidor: ${new Set(nomes).size}.`);
