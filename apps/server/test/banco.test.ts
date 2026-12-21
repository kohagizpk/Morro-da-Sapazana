import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import argon2 from "argon2";
import { abrirBanco } from "../src/db/banco.ts";
import { construirApp } from "../src/app.ts";
import {
  cadastrar,
  contarMigracoesAplicadas,
  criarPastaTemporaria,
  lerUsuariosDoBanco,
  SENHA_FICTICIA,
  type PastaTemporaria,
} from "./ajudantes.ts";

const PASTA_SERVIDOR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASTA_RAIZ = path.resolve(PASTA_SERVIDOR, "..", "..");

// Parte do hash no formato PHC: $argon2id$v=19$m=...,t=...,p=...$SALT$HASH
function partesDoHash(hash: string): { parametros: string; salt: string; resultado: string } {
  const partes = hash.split("$");
  assert.equal(partes.length, 6, "hash no formato $argon2id$v=..$m=..,t=..,p=..$salt$hash");
  return { parametros: partes[3] ?? "", salt: partes[4] ?? "", resultado: partes[5] ?? "" };
}

describe("senha protegida no banco", () => {
  let temporaria: PastaTemporaria;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
  });

  afterEach(async () => {
    await temporaria.remover();
  });

  it("grava hash Argon2id com parâmetros mínimos e que confere só com a senha certa", async () => {
    const app = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      assert.equal((await cadastrar(app, { username: "teste_hash", password: SENHA_FICTICIA })).statusCode, 201);
    } finally {
      await app.close();
    }

    const [linha] = lerUsuariosDoBanco(temporaria.caminhoBanco);
    assert.ok(linha);
    assert.ok(linha.password_hash.startsWith("$argon2id$v=19$"), "deve ser Argon2id versão 1.3");

    // Os parâmetros ficam gravados dentro do próprio hash.
    const { parametros } = partesDoHash(linha.password_hash);
    const valores = Object.fromEntries(parametros.split(",").map((p) => p.split("="))) as Record<string, string>;
    assert.ok(Number(valores.m) >= 19 * 1024, "memória de pelo menos 19 MiB");
    assert.ok(Number(valores.t) >= 2, "pelo menos 2 iterações");
    assert.equal(Number(valores.p), 1, "paralelismo 1");

    assert.equal(await argon2.verify(linha.password_hash, SENHA_FICTICIA), true);
    assert.equal(await argon2.verify(linha.password_hash, "Senha errada ficticia 999"), false);
    assert.equal(await argon2.verify(linha.password_hash, `${SENHA_FICTICIA.trim()} `), false);
  });

  it("guarda espaços e Unicode da senha sem alteração", async () => {
    const senha = "  Sapo verde 🐸 ação ";
    const app = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      assert.equal((await cadastrar(app, { username: "teste_unicode", password: senha })).statusCode, 201);
    } finally {
      await app.close();
    }
    const [linha] = lerUsuariosDoBanco(temporaria.caminhoBanco);
    assert.ok(linha);
    assert.equal(await argon2.verify(linha.password_hash, senha), true);
    assert.equal(await argon2.verify(linha.password_hash, senha.trim()), false, "espaços fazem parte da senha");
    assert.equal(await argon2.verify(linha.password_hash, senha.normalize("NFD")), false, "sem normalização");
  });

  it("usa salt diferente para contas com a mesma senha", async () => {
    const app = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      for (const username of ["teste_sal1", "teste_sal2", "teste_sal3"]) {
        assert.equal((await cadastrar(app, { username, password: SENHA_FICTICIA })).statusCode, 201);
      }
    } finally {
      await app.close();
    }
    const linhas = lerUsuariosDoBanco(temporaria.caminhoBanco);
    assert.equal(linhas.length, 3);
    const hashes = linhas.map((l) => partesDoHash(l.password_hash));
    assert.equal(new Set(hashes.map((h) => h.salt)).size, 3, "salts devem ser únicos");
    assert.equal(new Set(hashes.map((h) => h.resultado)).size, 3, "hashes devem ser diferentes");
    for (const linha of linhas) {
      assert.equal(await argon2.verify(linha.password_hash, SENHA_FICTICIA), true);
    }
  });
});

describe("persistência e migrações", () => {
  let temporaria: PastaTemporaria;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
  });

  afterEach(async () => {
    await temporaria.remover();
  });

  it("cria a pasta do banco quando ela não existe", async () => {
    const caminho = path.join(temporaria.pasta, "sub", "pasta", "novo.sqlite");
    const app = await construirApp({ caminhoBanco: caminho });
    await app.close();
    assert.ok(existsSync(caminho));
  });

  it("mantém a conta depois de fechar e reabrir no mesmo banco, sem repetir migrações", async () => {
    const primeira = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    let idCriado: string;
    try {
      const r = await cadastrar(primeira, { username: "teste_persiste", password: SENHA_FICTICIA });
      assert.equal(r.statusCode, 201);
      idCriado = (r.json() as { user: { id: string } }).user.id;
    } finally {
      await primeira.close();
    }
    const migracoesNaPrimeira = contarMigracoesAplicadas(temporaria.caminhoBanco);
    assert.ok(migracoesNaPrimeira >= 1);

    // Reabrir duas vezes: as migrações rodam de novo ao iniciar, sem apagar nada.
    for (let vez = 0; vez < 2; vez++) {
      const reaberta = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
      try {
        const repetida = await cadastrar(reaberta, { username: "TESTE_PERSISTE", password: SENHA_FICTICIA });
        assert.equal(repetida.statusCode, 409, "a conta antiga continua lá");
        const nova = await cadastrar(reaberta, { username: `teste_novo${vez}`, password: SENHA_FICTICIA });
        assert.equal(nova.statusCode, 201);
      } finally {
        await reaberta.close();
      }
    }

    const linhas = lerUsuariosDoBanco(temporaria.caminhoBanco);
    assert.deepEqual(
      linhas.map((l) => l.username),
      ["teste_novo0", "teste_novo1", "teste_persiste"],
    );
    assert.equal(linhas.find((l) => l.username === "teste_persiste")?.id, idCriado);
    assert.equal(await argon2.verify(linhas[2]?.password_hash ?? "", SENHA_FICTICIA), true);
    assert.equal(
      contarMigracoesAplicadas(temporaria.caminhoBanco),
      migracoesNaPrimeira,
      "reabrir não pode registrar a mesma migração de novo",
    );
  });

  it("fecha o banco quando a aplicação é fechada", async () => {
    // O banco usa o modo WAL. Enquanto está aberto existem os arquivos -wal e -shm;
    // ao fechar a última conexão o SQLite consolida os dados e apaga esses arquivos.
    const app = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    assert.equal((await cadastrar(app, { username: "teste_fecha", password: SENHA_FICTICIA })).statusCode, 201);
    assert.ok(existsSync(`${temporaria.caminhoBanco}-wal`), "com o banco aberto o arquivo -wal existe");
    await app.close();
    assert.equal(existsSync(`${temporaria.caminhoBanco}-wal`), false, "fechar deve encerrar a conexão");
    assert.equal(existsSync(`${temporaria.caminhoBanco}-shm`), false, "fechar deve encerrar a conexão");
    assert.equal(lerUsuariosDoBanco(temporaria.caminhoBanco).length, 1);
  });

  it("funciona também pelo JavaScript compilado (dist/app.js)", async () => {
    const arquivoCompilado = path.join(PASTA_SERVIDOR, "dist", "app.js");
    assert.ok(
      existsSync(arquivoCompilado),
      "dist/app.js não existe: rode npm run build antes (npm run test:server já faz isso)",
    );
    const modulo = (await import(pathToFileURL(arquivoCompilado).href)) as typeof import("../src/app.ts");

    const app = await modulo.construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      const saude = await app.inject({ method: "GET", url: "/health" });
      assert.equal(saude.statusCode, 200);
      assert.deepEqual(saude.json(), { status: "ok" });
      const r = await cadastrar(app, { username: "teste_dist", password: SENHA_FICTICIA });
      assert.equal(r.statusCode, 201, r.body);
    } finally {
      await app.close();
    }

    // O código-fonte abre o mesmo banco criado pelo compilado.
    const fonte = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      assert.equal((await cadastrar(fonte, { username: "teste_dist", password: SENHA_FICTICIA })).statusCode, 409);
    } finally {
      await fonte.close();
    }
  });
});

describe("caminhos do banco local", () => {
  it("src e dist apontam para o mesmo apps/server/data/sapazana.sqlite", async () => {
    const fonte = await import("../src/caminhos.ts");
    const esperado = path.join(PASTA_SERVIDOR, "data", "sapazana.sqlite");
    assert.equal(fonte.CAMINHO_BANCO_PADRAO, esperado);

    const arquivoCompilado = path.join(PASTA_SERVIDOR, "dist", "caminhos.js");
    const compilado = (await import(pathToFileURL(arquivoCompilado).href)) as typeof fonte;
    assert.equal(compilado.CAMINHO_BANCO_PADRAO, esperado);
    assert.equal(compilado.PASTA_MIGRACOES, fonte.PASTA_MIGRACOES);
  });
});

describe("Git não versiona bancos locais", () => {
  function git(...args: string[]): string {
    return execFileSync("git", args, { cwd: PASTA_RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  }

  function gitDisponivel(): boolean {
    try {
      git("rev-parse", "--is-inside-work-tree");
      return true;
    } catch {
      return false;
    }
  }

  it("ignora a pasta data e arquivos SQLite auxiliares", (t) => {
    if (!gitDisponivel()) {
      t.skip("git não está disponível nesta pasta");
      return;
    }
    const caminhos = [
      "apps/server/data/sapazana.sqlite",
      "apps/server/data/sapazana.sqlite-journal",
      "apps/server/data/sapazana.sqlite-wal",
      "apps/server/data/sapazana.sqlite-shm",
      "qualquer/lugar/outro.sqlite",
      "qualquer/lugar/outro.sqlite3",
      "qualquer/lugar/outro.db",
      "qualquer/lugar/outro.db-journal",
    ];
    for (const caminho of caminhos) {
      // check-ignore termina com sucesso somente se o caminho é ignorado.
      assert.doesNotThrow(() => git("check-ignore", "-q", "--no-index", caminho), `${caminho} deveria ser ignorado`);
    }
  });

  it("nenhum arquivo de banco aparece no git status", (t) => {
    if (!gitDisponivel()) {
      t.skip("git não está disponível nesta pasta");
      return;
    }
    const status = git("status", "--porcelain", "--untracked-files=all");
    const bancos = status.split("\n").filter((linha) => /\.(sqlite3?|db)(-journal|-wal|-shm)?$/i.test(linha.trim()));
    assert.deepEqual(bancos, []);
  });
});

it("cada conexão do app rejeita vínculos órfãos e respeita ON DELETE CASCADE", async () => {
  const temporaria = await criarPastaTemporaria();
  try {
    for (let vez = 0; vez < 2; vez++) {
      const { db, fechar } = await abrirBanco(temporaria.caminhoBanco);
      try {
        await db.run("CREATE TEMP TABLE pai (id INTEGER PRIMARY KEY)");
        await db.run("CREATE TEMP TABLE filho (pai_id INTEGER REFERENCES pai(id) ON DELETE CASCADE)");
        await assert.rejects(async () => db.run("INSERT INTO filho VALUES (1)"), (erro: Error) =>
          String(erro.cause ?? erro).includes("FOREIGN KEY constraint failed"),
        );
        await db.run("INSERT INTO pai VALUES (1)");
        await db.run("INSERT INTO filho VALUES (1)");
        assert.equal((await db.all("SELECT * FROM filho")).length, 1);
        await db.run("DELETE FROM pai");
        assert.equal((await db.all("SELECT * FROM filho")).length, 0);
      } finally {
        fechar();
      }
    }
  } finally {
    await temporaria.remover();
  }
});
