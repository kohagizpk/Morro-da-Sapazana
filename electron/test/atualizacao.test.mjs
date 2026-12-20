// Atualização com um clique (Linux, instalado pelo instalar-linux.sh): roda
// atualizacao.js com o Electron e o GitHub de mentira numa instalação falsa.
// node --test test/
import { createHash, generateKeyPairSync, verify } from "node:crypto";
import { fileURLToPath } from "node:url";
import Module from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import test from "node:test";

test("troca a pasta do app pela versão nova e reabre", async (t) => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "sapazana-"));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const base = path.join(raiz, "morro-da-sapazana");
  for (const d of [`${base}/app`, `${raiz}/pacote/Morro-da-Sapazana-linux-x64`]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(`${base}/app/morro-da-sapazana`, "velho");
  fs.writeFileSync(`${raiz}/pacote/Morro-da-Sapazana-linux-x64/morro-da-sapazana`, "novo");
  fs.chmodSync(`${raiz}/pacote/Morro-da-Sapazana-linux-x64/morro-da-sapazana`, 0o755);
  const nome = "Morro-da-Sapazana-linux-x64.zip";
  const pasta = `${raiz}/electron`;
  fs.mkdirSync(pasta + "/dist", { recursive: true });
  fs.mkdirSync(raiz + "/scripts");
  fs.copyFileSync(new URL("../atualizacao.js", import.meta.url), pasta + "/atualizacao.js");
  fs.copyFileSync(new URL("../../scripts/instalar-linux.sh", import.meta.url), raiz + "/scripts/instalar-linux.sh");
  fs.writeFileSync(pasta + "/package.json", JSON.stringify({ version: "0.3.0" }));
  const pacote = pasta + "/dist/" + nome;
  execFileSync("zip", ["-qr", pacote, "."], { cwd: `${raiz}/pacote/Morro-da-Sapazana-linux-x64` });
  const par = generateKeyPairSync("rsa", { modulusLength: 3072 });
  const env = {
    ...process.env,
    SAPAZANA_UPDATE_PRIVATE_KEY: par.privateKey.export({ type: "pkcs8", format: "pem" }),
    SAPAZANA_UPDATE_PUBLIC_KEY: par.publicKey.export({ type: "spki", format: "pem" }),
  };
  for (const tarefa of ["preparar", "linux"])
    execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/assinar-app.mjs", import.meta.url)), tarefa], { cwd: pasta, env });
  const instalar = () => execFileSync("sh", [pasta + "/dist/instalar-linux.sh", pacote], {
    env: { ...process.env, HOME: raiz, XDG_DATA_HOME: raiz + "/dados" }, stdio: "pipe",
  });
  instalar();
  assert.ok(!fs.readFileSync(raiz + "/dados/applications/morro-da-sapazana.desktop", "utf8").includes("--no-sandbox"));
  const exe = `${base}/app/morro-da-sapazana`;
  let relancou = false, saiu = null;
  const app = { isPackaged: true, getVersion: () => "0.2.9", relaunch: () => (relancou = true), exit: (c) => (saiu = c), quit() {} };

  const assets = ["", ".sig"].map((sufixo) => ({
    name: nome + sufixo, size: fs.statSync(pacote + sufixo).size,
    browser_download_url: "https://github.com/kohagizpk/Morro-da-Sapazana/releases/download/v0.3.0/" + nome + sufixo,
  }));
  const net = {
     sigGrande: false,
    async fetch(url) {
      if (url.includes("api.github.com")) return new Response(JSON.stringify({ tag_name: "v0.3.0", assets }));
      if (url.endsWith(".sig")) return new Response(net.sigGrande ? Buffer.alloc(2048, 1) : fs.readFileSync(pacote + ".sig"));
      return new Response(Readable.toWeb(fs.createReadStream(pacote)));
    },
  };
  const carregar = Module._load;
  Module._load = (pedido, ...r) => (pedido === "electron" ? { app, net } : carregar(pedido, ...r));
  const executavel = process.execPath;
  t.after(() => Object.defineProperty(process, "execPath", { value: executavel }));
  Object.defineProperty(process, "execPath", { value: exe });
  fs.writeFileSync(`${base}/app/marca-velha`, "1");
  const a = Module.createRequire(import.meta.url)(pasta + "/atualizacao.js");
  Module._load = carregar;
  fs.mkdirSync(base + "/app.velha");
  a.limpar();
  assert.ok(fs.existsSync(base + "/app.velha"), "instalação manual não limpa pastas vizinhas");
  fs.writeFileSync(base + "/app/.sapazana-gerenciado", "sapazana-v1");
  a.limpar();
  assert.ok(fs.existsSync(base + "/app.velha"), "pasta sem marca não pode ser removida");
  fs.rmdirSync(base + "/app.velha");
  const assinatura = assets.pop();
  assert.equal(await a.verificar(), null, "sem assinatura não oferece a atualização");
  assets.push(assinatura);
  assert.ok(a.comparar("0.10.0", "0.9.9") > 0 && a.comparar("0.3.0", "0.3.0") === 0 && a.comparar("0.2.9", "0.3.0") < 0);
  assert.deepEqual(await a.verificar(), { atual: "0.2.9", nova: "0.3.0", modo: "pasta" });
  net.sigGrande = true;
  await assert.rejects(a.instalar(() => {}), /assinatura inválida/);
  net.sigGrande = false;
  const original = fs.readFileSync(pacote);
  const alterado = Buffer.from(original);
  alterado[0] ^= 1;
  fs.writeFileSync(pacote, alterado);
  assert.throws(instalar);
  await assert.rejects(a.instalar(() => {}), /assinatura inválida/);
  assert.equal(fs.readFileSync(exe, "utf8"), "velho");
  assert.equal(relancou, false);
  fs.writeFileSync(pacote, original);
  const progresso = [];
  await a.instalar((p) => progresso.push(p));
  assert.ok(relancou && saiu === 0, "reabre");
  assert.equal(fs.readFileSync(exe, "utf8"), "novo");
  assert.ok(!fs.existsSync(`${base}/app/marca-velha`), "pasta nova no lugar");
  assert.ok(fs.existsSync(`${base}/app.velha/marca-velha`), "velha guardada até reabrir");
  assert.ok(progresso.length > 0 && progresso.at(-1) === 99);
  a.limpar();
  assert.ok(!fs.existsSync(`${base}/app.velha`), "velha apagada");
  assert.deepEqual(fs.readdirSync(base).sort(), ["app"]);
});

test("a assinatura do Windows vincula nome do pacote, versão e conteúdo", (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "sapazana-win-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.mkdirSync(path.join(cwd, "dist"));
  fs.writeFileSync(path.join(cwd, "package.json"), JSON.stringify({ version: "1.2.3" }));
  const nome = "Morro-da-Sapazana-windows-x64.exe";
  const conteudo = Buffer.from("simulação de instalador");
  const pacote = path.join(cwd, "dist", nome);
  fs.writeFileSync(pacote, conteudo);
  const par = generateKeyPairSync("rsa", { modulusLength: 3072 });
  const env = {
    ...process.env,
    SAPAZANA_UPDATE_PRIVATE_KEY: par.privateKey.export({ type: "pkcs8", format: "pem" }),
    SAPAZANA_UPDATE_PUBLIC_KEY: par.publicKey.export({ type: "spki", format: "pem" }),
  };
  for (const tarefa of ["preparar", "windows"])
    execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/assinar-app.mjs", import.meta.url)), tarefa], { cwd, env });
  const conferir = (versao, arquivo, bytes) => verify("sha256",
    Buffer.from(`${versao} ${arquivo} ${createHash("sha256").update(bytes).digest("hex")}\n`),
    par.publicKey, fs.readFileSync(pacote + ".sig"));
  assert.ok(conferir("v1.2.3", nome, conteudo));
  assert.ok(!conferir("v1.2.4", nome, conteudo));
  assert.ok(!conferir("v1.2.3", "outro.exe", conteudo));
  assert.ok(!conferir("v1.2.3", nome, Buffer.from("outro")));
});
