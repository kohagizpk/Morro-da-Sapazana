// Atualização com um clique (Linux, instalado pelo instalar-linux.sh): roda
// atualizacao.js com o Electron e o GitHub de mentira numa instalação falsa.
// node --test test/
import Module from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import test from "node:test";

test("troca a pasta do app pela versão nova e reabre", async () => {
const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "sapazana-"));
const base = path.join(raiz, "morro-da-sapazana");
for (const d of [`${base}/app`, `${raiz}/pacote/Morro-da-Sapazana-linux-x64`]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(`${base}/app/morro-da-sapazana`, "velho");
fs.writeFileSync(`${raiz}/pacote/Morro-da-Sapazana-linux-x64/morro-da-sapazana`, "novo");
const pacote = `${raiz}/novo.tar.gz`;
execFileSync("tar", ["-czf", pacote, "-C", `${raiz}/pacote`, "Morro-da-Sapazana-linux-x64"]);
const exe = `${base}/app/morro-da-sapazana`;
let relancou = false, saiu = null;
const app = { isPackaged: true, getVersion: () => "0.2.9", relaunch: () => (relancou = true), exit: (c) => (saiu = c), quit() {} };
const tam = fs.statSync(pacote).size;
const net = {
  async fetch(url) {
    if (url.includes("api.github.com")) return new Response(JSON.stringify({ tag_name: "v0.3.0", assets: [
      { name: "Morro-da-Sapazana-linux-x64.tar.gz", size: tam, browser_download_url: "https://github.com/kohagizpk/Morro-da-Sapazana/releases/download/v0.3.0/Morro-da-Sapazana-linux-x64.tar.gz" }] }));
    return new Response(Readable.toWeb(fs.createReadStream(pacote)));
  },
};
const carregar = Module._load;
Module._load = (pedido, ...r) => (pedido === "electron" ? { app, net } : carregar(pedido, ...r));
Object.defineProperty(process, "execPath", { value: exe });
fs.writeFileSync(`${base}/app/marca-velha`, "1");
const a = Module.createRequire(import.meta.url)("../atualizacao.js");
assert.ok(a.comparar("0.10.0", "0.9.9") > 0 && a.comparar("0.3.0", "0.3.0") === 0 && a.comparar("0.2.9", "0.3.0") < 0);
assert.deepEqual(await a.verificar(), { atual: "0.2.9", nova: "0.3.0", modo: "pasta" });
const progresso = [];
await a.instalar((p) => progresso.push(p));
assert.ok(relancou && saiu === 0, "reabre");
assert.equal(fs.readFileSync(exe, "utf8"), "novo");
assert.ok(!fs.existsSync(`${base}/app/marca-velha`), "pasta nova no lugar");
assert.ok(fs.existsSync(`${base}/app.velha/marca-velha`), "velha guardada até reabrir");
assert.ok(progresso.length > 0 && progresso.at(-1) === 99);
a.limpar();
await new Promise((r) => setTimeout(r, 300));
assert.ok(!fs.existsSync(`${base}/app.velha`), "velha apagada");
assert.deepEqual(fs.readdirSync(base).sort(), ["app"]);
fs.rmSync(raiz, { recursive: true, force: true });
});
