// A CLI é fictícia. O teste não usa a rede, a conta da Square ou dados pessoais.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { criarPastaTemporaria } from "./ajudantes.ts";

test("backup externo confere restauração, evita duplicatas e recusa arquivo corrompido", { skip: process.platform === "win32" }, async () => {
  const temp = await criarPastaTemporaria();
  try {
    const db = new DatabaseSync(temp.caminhoBanco);
    db.exec("CREATE TABLE users(id TEXT); INSERT INTO users VALUES('teste')");
    db.close();
    const destino = path.join(temp.pasta, "destino");
    const arquivo = "sapazana-20261220-030000.sqlite";
    const cli = path.join(temp.pasta, "squarecloud");
    await writeFile(cli, `#!/bin/sh
case "$3" in
  list) echo "${arquivo}" ;;
  read) cp "$ORIGEM" "$9" ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
    const rodar = () => execFileSync(process.execPath, [
      fileURLToPath(new URL("../../../scripts/baixar-backups-square.mjs", import.meta.url)), "0".repeat(32), destino,
    ], {
      env: { PATH: temp.pasta + ":/usr/bin:/bin", ORIGEM: temp.caminhoBanco },
      stdio: "pipe", encoding: "utf8",
    });
    assert.match(rodar(), /1 nova.*Restauração/);
    assert.match(rodar(), /0 nova/);
    assert.deepEqual(await readdir(destino), [arquivo]);
    await writeFile(path.join(destino, arquivo), "inválido");
    assert.throws(rodar);
    assert.deepEqual(await readdir(destino), [arquivo]);
  } finally {
    await temp.remover();
  }
});
