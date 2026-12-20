// Uso: node scripts/baixar-backups-square.mjs <appID> [pasta] [--diario]
// Não apaga cópias locais. A CLI da Square Cloud precisa estar conectada.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { conferirBanco, restaurarBackup } from "../apps/server/src/backup.ts";

const args = process.argv.slice(2);
const diario = args.includes("--diario");
const [app, pastaArg] = args.filter((arg) => arg !== "--diario");
if (!/^[0-9a-f]{32}$/.test(app ?? "")) {
  console.error("Informe o ID da aplicação (32 caracteres hexadecimais).");
  process.exit(1);
}
const pasta = path.resolve(pastaArg ?? path.join(os.homedir(), "sapazana-backups"));
mkdirSync(pasta, { recursive: true, mode: 0o700 });
const cli = (...args) => execFileSync("squarecloud", args, {
  encoding: "utf8", timeout: 300_000, stdio: ["ignore", "pipe", "inherit"],
});

async function baixar() {
  const lista = cli("app", "file", "list", "/dados-piloto/backups", "--app", app);
  const nomes = [...new Set(lista.match(/sapazana-\d{8}-\d{6}\.sqlite/g))].sort();
  if (!nomes.length) throw new Error("Sem backups.");
  let novos = 0;
  let falhas = 0;
  const temp = mkdtempSync(path.join(pasta, ".conferir-"));
  try {
    for (const nome of nomes) {
      const destino = path.join(pasta, nome);
      try {
        if (existsSync(destino)) {
          conferirBanco(destino);
          continue;
        }
        const parcial = path.join(temp, nome);
        cli("app", "file", "read", `/dados-piloto/backups/${nome}`, "--app", app, "-y", "-o", parcial);
        chmodSync(parcial, 0o600);
        conferirBanco(parcial);
        renameSync(parcial, destino);
        novos++;
      } catch {
        falhas++;
        console.error(`Não foi possível conferir ${nome}.`);
      }
    }
    const recente = nomes.at(-1);
    await restaurarBackup(path.join(pasta, recente), path.join(temp, "restaurado.sqlite"));
    console.log(`${novos} nova(s) em ${pasta}. Restauração de ${recente} conferida.`);
    if (falhas) throw new Error("Cópias incompletas.");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

do {
  let intervalo = 24 * 60 * 60_000;
  try {
    await baixar();
  } catch {
    console.error("Falha no backup externo. Confira o ID, o login da Square Cloud e o espaço em disco.");
    if (!diario) process.exitCode = 1;
    intervalo = 60 * 60_000;
  }
  if (diario) await esperar(intervalo);
} while (diario);
