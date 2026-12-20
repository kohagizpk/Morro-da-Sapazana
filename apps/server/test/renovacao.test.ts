import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { FastifyInstance } from "fastify";
import { construirApp } from "../src/app.ts";
import { INATIVIDADE_SESSAO_MS, MAXIMO_SESSOES_POR_CONTA } from "../src/auth/renovacao.ts";
import { cadastrar, CHAVE_TESTE, consultarConta, criarPastaTemporaria, entrar, SENHA_FICTICIA, type PastaTemporaria } from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };

interface Sessao { accessToken: string; refreshToken: string; expiresIn: number; user: { id: string; username: string } }

describe("sessões renováveis (1.8)", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;
  let relogio: number;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    relogio = Date.parse("2027-01-01T00:00:00.000Z");
    app = await construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      chaveJwt: CHAVE_TESTE,
      limiteCadastro: LIMITE_FOLGADO,
      limiteLogin: LIMITE_FOLGADO,
      limiteRenovacao: LIMITE_FOLGADO,
      agora: () => relogio,
    });
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  async function logar(nome = "sapo_renova"): Promise<Sessao> {
    if ((await cadastrar(app, { username: nome, password: SENHA_FICTICIA })).statusCode !== 201) throw new Error("cadastro");
    const r = await entrar(app, { username: nome, password: SENHA_FICTICIA });
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as Sessao;
  }

  const renovar = (corpo: unknown) => app.inject({ method: "POST", url: "/auth/renovar", payload: corpo as object });
  const sair = (corpo: unknown) => app.inject({ method: "POST", url: "/auth/sair", payload: corpo as object });

  it("login entrega o código; renovar troca o código e devolve um token que funciona", async () => {
    const login = await logar();
    assert.match(login.refreshToken, /^[A-Za-z0-9_-]{43}$/);

    const r = await renovar({ refreshToken: login.refreshToken });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.headers["cache-control"], "no-store");
    const nova = r.json() as Sessao;
    assert.notEqual(nova.refreshToken, login.refreshToken);
    assert.equal(nova.user.username, "sapo_renova");
    assert.equal((await consultarConta(app, `Bearer ${nova.accessToken}`)).statusCode, 200);

    // A cadeia continua: o código novo renova de novo.
    assert.equal((await renovar({ refreshToken: nova.refreshToken })).statusCode, 200);
  });

  it("código antigo reaproveitado (cópia) derruba a sessão inteira", async () => {
    const login = await logar();
    const nova = (await renovar({ refreshToken: login.refreshToken })).json() as Sessao;

    relogio += 61_000; // passou a janela de repetição
    const copia = await renovar({ refreshToken: login.refreshToken });
    assert.equal(copia.statusCode, 401);
    // Nem o dono, com o código mais novo, renova mais: precisa entrar de novo.
    assert.equal((await renovar({ refreshToken: nova.refreshToken })).statusCode, 401);
  });

  it("resposta perdida: o código anterior, logo depois, devolve um código novo uma única vez sem derrubar a sessão", async () => {
    const login = await logar();
    assert.equal((await renovar({ refreshToken: login.refreshToken })).statusCode, 200); // resposta que se perdeu
    const outra = await renovar({ refreshToken: login.refreshToken });
    assert.equal(outra.statusCode, 200, outra.body);
    // Tentar reutilizar o código anterior uma segunda vez na mesma janela é recusado.
    assert.equal((await renovar({ refreshToken: login.refreshToken })).statusCode, 401);
    assert.equal((await renovar({ refreshToken: (outra.json() as Sessao).refreshToken })).statusCode, 200);
  });

  it("sair apaga a sessão e responde 204 até para código desconhecido", async () => {
    const login = await logar();
    assert.equal((await sair({ refreshToken: login.refreshToken })).statusCode, 204);
    assert.equal((await renovar({ refreshToken: login.refreshToken })).statusCode, 401);
    assert.equal((await sair({ refreshToken: "a".repeat(43) })).statusCode, 204);
  });

  it("90 dias sem uso encerram; usar antes disso mantém a sessão", async () => {
    const login = await logar();
    relogio += INATIVIDADE_SESSAO_MS - 1000;
    const nova = (await renovar({ refreshToken: login.refreshToken })).json() as Sessao;
    relogio += INATIVIDADE_SESSAO_MS - 1000;
    const outra = await renovar({ refreshToken: nova.refreshToken });
    assert.equal(outra.statusCode, 200);
    relogio += INATIVIDADE_SESSAO_MS + 1000;
    assert.equal((await renovar({ refreshToken: (outra.json() as Sessao).refreshToken })).statusCode, 401);
  });

  it("recusa corpo fora do formato e código desconhecido", async () => {
    await logar();
    for (const corpo of [{}, { refreshToken: 1 }, { refreshToken: "curto" }, { refreshToken: "a".repeat(43), extra: 1 }]) {
      assert.equal((await renovar(corpo)).statusCode, 400, JSON.stringify(corpo));
    }
    assert.equal((await renovar({ refreshToken: "b".repeat(43) })).statusCode, 401);
  });

  it("o banco guarda só o hash do código e apagar a conta leva as sessões", async () => {
    const login = await logar();
    assert.ok(!readFileSync(temporaria.caminhoBanco).includes(login.refreshToken));

    const apagar = await app.inject({
      method: "POST",
      url: "/auth/me/delete",
      headers: { authorization: `Bearer ${login.accessToken}` },
      payload: { password: SENHA_FICTICIA, confirmation: "EXCLUIR" },
    });
    assert.equal(apagar.statusCode, 204, apagar.body);
    assert.equal((await renovar({ refreshToken: login.refreshToken })).statusCode, 401);
    const banco = new DatabaseSync(temporaria.caminhoBanco);
    try {
      assert.equal((banco.prepare("SELECT COUNT(*) AS n FROM user_sessions").get() as { n: number }).n, 0);
    } finally {
      banco.close();
    }
  });

  it(`guarda no máximo ${MAXIMO_SESSOES_POR_CONTA} logins por conta; o mais antigo sai`, async () => {
    const primeiro = await logar();
    for (let i = 0; i < MAXIMO_SESSOES_POR_CONTA; i++) {
      relogio += 1000;
      assert.equal((await entrar(app, { username: "sapo_renova", password: SENHA_FICTICIA })).statusCode, 200);
    }
    assert.equal((await renovar({ refreshToken: primeiro.refreshToken })).statusCode, 401);
  });
});
