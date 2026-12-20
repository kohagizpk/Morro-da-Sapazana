// 1.5b · Publicação: proxy, chave fixa, backup e restauração. Dados fictícios.
import assert from "node:assert/strict";
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { construirApp, type OpcoesApp } from "../src/app.ts";
import { configurarTurn } from "../src/turn.ts";
import { emitirToken } from "../src/auth/token.ts";
import { fazerBackup, MANTER_BACKUPS, restaurarBackup } from "../src/backup.ts";
import { CHAVE_TESTE, cadastrar, consultarConta, criarServidor, criarPastaTemporaria, entrar, SENHA_FICTICIA } from "./ajudantes.ts";

const PROXY = "10.0.0.1";
const SEGREDO = Buffer.from("a".repeat(64));

async function comApp(opcoes: Partial<OpcoesApp>, teste: (app: Awaited<ReturnType<typeof construirApp>>, pasta: string) => Promise<void>) {
  const temporaria = await criarPastaTemporaria();
  const app = await construirApp({ caminhoBanco: temporaria.caminhoBanco, chaveJwt: CHAVE_TESTE, ...opcoes });
  try {
    await teste(app, temporaria.pasta);
  } finally {
    await app.close();
    await temporaria.remover();
  }
}

// Login errado vindo do proxy, com o X-Forwarded-For que o proxy montou.
const tentar = (app: Awaited<ReturnType<typeof construirApp>>, encaminhado: string) =>
  app.inject({
    method: "POST",
    url: "/auth/login",
    payload: { username: "ninguem_aqui", password: SENHA_FICTICIA },
    remoteAddress: PROXY,
    headers: { "x-forwarded-for": encaminhado },
  });

describe("1.5b · IP do cliente atrás do proxy", () => {
  it("com o proxy confiável, o limite de um IP não bloqueia outro e o cabeçalho forjado não muda a identidade", async () => {
    await comApp({ proxiesConfiaveis: ["10.0.0.0/8"], limiteLogin: { maximo: 2, janelaMs: 60_000 } }, async (app) => {
      assert.equal((await tentar(app, "203.0.113.1")).statusCode, 401);
      assert.equal((await tentar(app, "203.0.113.1")).statusCode, 401);
      assert.equal((await tentar(app, "203.0.113.1")).statusCode, 429);
      // O cliente escreve um IP falso à esquerda; o proxy acrescenta o real.
      assert.equal((await tentar(app, "198.51.100.9, 203.0.113.1")).statusCode, 429);
      assert.equal((await tentar(app, "203.0.113.2")).statusCode, 401);
    });
  });

  it("quem conecta direto, sem passar pelo proxy, não consegue escolher o próprio IP pelo cabeçalho", async () => {
    await comApp({ proxiesConfiaveis: ["10.0.0.0/8"], limiteLogin: { maximo: 1, janelaMs: 60_000 } }, async (app) => {
      const direto = (encaminhado: string) =>
        app.inject({
          method: "POST",
          url: "/auth/login",
          payload: { username: "ninguem_aqui", password: SENHA_FICTICIA },
          remoteAddress: "192.0.2.50",
          headers: { "x-forwarded-for": encaminhado },
        });
      assert.equal((await direto("203.0.113.7")).statusCode, 401);
      assert.equal((await direto("203.0.113.8")).statusCode, 429);
    });
  });

  it("sem proxy configurado, todos atrás do proxy dividem o mesmo limite (o motivo da opção)", async () => {
    await comApp({ limiteLogin: { maximo: 2, janelaMs: 60_000 } }, async (app) => {
      assert.equal((await tentar(app, "203.0.113.1")).statusCode, 401);
      assert.equal((await tentar(app, "203.0.113.1")).statusCode, 401);
      assert.equal((await tentar(app, "203.0.113.2")).statusCode, 429);
    });
  });

  it("recusa proxies que confiariam em qualquer um ou fora do formato", async () => {
    for (const ruim of ["0.0.0.0/0", "::/0", "10.0.0.0/4", "*", "true", "1", "10.0.0.1/33", "10.0.0.1/8/1", "exemplo.com"]) {
      await assert.rejects(comApp({ proxiesConfiaveis: [ruim] }, async () => {}), /Proxy confiável inválido/, ruim);
    }
  });

  it("/piloto/rede só existe no piloto e só com o segredo", async () => {
    await comApp({}, async (app) => {
      assert.equal((await app.inject({ method: "GET", url: "/piloto/rede" })).statusCode, 404);
    });
    await comApp({ acessoPiloto: SEGREDO, proxiesConfiaveis: ["uniquelocal"] }, async (app) => {
      const pedir = (segredo?: string) =>
        app.inject({
          method: "GET",
          url: "/piloto/rede",
          remoteAddress: PROXY,
          headers: { "x-forwarded-for": "198.51.100.9, 203.0.113.1", ...(segredo ? { "x-sapazana-piloto": segredo } : {}) },
        });
      assert.equal((await pedir()).statusCode, 404);
      const resposta = await pedir(SEGREDO.toString());
      assert.equal(resposta.statusCode, 200);
      assert.equal(resposta.headers["cache-control"], "no-store");
      const corpo = resposta.json() as Record<string, unknown>;
      assert.equal(corpo.ip, "203.0.113.1");
      assert.equal(corpo.remoto, PROXY);
      assert.deepEqual(corpo.proxiesConfiaveis, ["uniquelocal"]);
    });
  });
});

describe("1.5b · chave fixa dos tokens", () => {
  it("um token continua valendo depois de reiniciar com a mesma chave, e não com outra", async () => {
    const temporaria = await criarPastaTemporaria();
    try {
      const primeira = await construirApp({ caminhoBanco: temporaria.caminhoBanco, chaveJwt: CHAVE_TESTE });
      const cadastro = await cadastrar(primeira, { username: "reinicio_ok", password: SENHA_FICTICIA });
      const id = (cadastro.json() as { user: { id: string } }).user.id;
      const token = emitirToken(primeira, id);
      await primeira.close();

      const mesma = await construirApp({ caminhoBanco: temporaria.caminhoBanco, chaveJwt: CHAVE_TESTE });
      assert.equal((await consultarConta(mesma, `Bearer ${token}`)).statusCode, 200);
      await mesma.close();

      const outra = await construirApp({ caminhoBanco: temporaria.caminhoBanco, chaveJwt: Buffer.alloc(32, 9) });
      assert.equal((await consultarConta(outra, `Bearer ${token}`)).statusCode, 401);
      await outra.close();
    } finally {
      await temporaria.remover();
    }
  });
});

describe("1.5b · backup e restauração", () => {
  it("copia o banco aberto em WAL, guarda só as 7 mais recentes e restaura com login funcionando", async () => {
    const temporaria = await criarPastaTemporaria();
    const pastaBackups = path.join(temporaria.pasta, "backups");
    try {
      const app = await construirApp({ caminhoBanco: temporaria.caminhoBanco, chaveJwt: CHAVE_TESTE });
      assert.equal((await cadastrar(app, { username: "antes_backup", password: SENHA_FICTICIA })).statusCode, 201);
      let ultima = "";
      for (let dia = 0; dia < MANTER_BACKUPS + 2; dia++) {
        ultima = await fazerBackup(temporaria.caminhoBanco, pastaBackups, Date.UTC(2026, 11, 1 + dia, 3));
      }
      for (let minuto = 1; minuto <= 8; minuto++) {
        ultima = await fazerBackup(temporaria.caminhoBanco, pastaBackups, Date.UTC(2026, 11, 9, 3, minuto));
      }
      // Gravado depois da cópia: não pode aparecer na restauração.
      assert.equal((await cadastrar(app, { username: "depois_backup", password: SENHA_FICTICIA })).statusCode, 201);
      await app.close();

      const copias = (await readdir(pastaBackups)).sort();
      assert.equal(copias.length, MANTER_BACKUPS);
      assert.equal(copias[0], "sapazana-20261203-030000.sqlite");
      assert.equal(path.basename(ultima), "sapazana-20261209-030800.sqlite");

      const restaurado = path.join(temporaria.pasta, "restaurado", "sapazana.sqlite");
      await restaurarBackup(ultima, restaurado);
      await assert.rejects(restaurarBackup(ultima, restaurado), /já existe/);

      const depois = await construirApp({ caminhoBanco: restaurado, chaveJwt: CHAVE_TESTE });
      try {
        assert.equal((await entrar(depois, { username: "antes_backup", password: SENHA_FICTICIA })).statusCode, 200);
        assert.equal((await entrar(depois, { username: "depois_backup", password: SENHA_FICTICIA })).statusCode, 401);
      } finally {
        await depois.close();
      }
    } finally {
      await temporaria.remover();
    }
  });

  it("recusa restaurar um arquivo que não é um banco íntegro", async () => {
    const temporaria = await criarPastaTemporaria();
    try {
      const falso = path.join(temporaria.pasta, "falso.sqlite");
      await writeFile(falso, "isto não é um banco");
      await assert.rejects(restaurarBackup(falso, path.join(temporaria.pasta, "novo.sqlite")));
      assert.deepEqual((await readdir(temporaria.pasta)).sort(), ["falso.sqlite"]);
    } finally {
      await temporaria.remover();
    }
  });
});

describe("TURN temporário", () => {
  it("recusa chave ausente, domínio inválido, porta inválida e credenciais na URL", () => {
    assert.equal(configurarTurn([]), undefined);
    assert.throws(() => configurarTurn(["turn:exemplo.test"]));
    for (const url of ["https://exemplo.test", "turn:usuario@exemplo.test", "turn:host:99999", "turns:host?transport=udp"]) {
      assert.throws(() => configurarTurn([url], "a".repeat(48)));
    }
  });

  it("só emite credenciais temporárias para membros do canal de voz, sem cache nem segredo", async () => {
    const turn = { urls: ["turn:exemplo.test:3478", "turns:exemplo.test:5349?transport=tcp"], segredo: "b".repeat(48) };
    await comApp({ tempoReal: { turn } }, async (app) => {
      const cadastrarPessoa = async (username: string) => {
        const r = await cadastrar(app, { username, password: SENHA_FICTICIA });
        const id = r.json().user.id;
        return `Bearer ${emitirToken(app, id)}`;
      };
      const authorization = await cadastrarPessoa("dona_turn");
      const outro = await cadastrarPessoa("outro_turn");
      const serverId = (await criarServidor(app, authorization, { name: "Teste" })).json().server.id;
      const canais = `/servers/${serverId}/channels`;
      const canal = await app.inject({ method: "POST", url: canais, headers: { authorization }, payload: { name: "sala", kind: "voice" } });
      const url = `${canais}/${canal.json().channel.id}/turn`;
      assert.equal((await app.inject({ url })).statusCode, 401);
      assert.equal((await app.inject({ url: "/servers/invalido/channels/invalido/turn", headers: { authorization } })).statusCode, 400);
      assert.equal((await app.inject({ url, headers: { authorization: outro } })).statusCode, 404);
      const r = await app.inject({ url, headers: { authorization } });
      assert.equal(r.statusCode, 200);
      assert.equal(r.headers["cache-control"], "no-store");
      assert.ok(!r.body.includes(turn.segredo));
      const dados = r.json();
      assert.deepEqual(dados.urls, turn.urls);
      assert.ok(Math.abs(Number(dados.username.split(":")[0]) - Date.now() / 1000 - 14400) < 5);
      assert.equal(Buffer.from(dados.credential, "base64").length, 20);
    });
  });
});
