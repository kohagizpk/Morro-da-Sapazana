import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { construirApp } from "../src/app.ts";
import {
  agoraEmSegundos,
  cadastrar,
  CHAVE_TESTE,
  consultarConta,
  criarPastaTemporaria,
  entrar,
  lerPayloadDoToken,
  lerUsuariosDoBanco,
  SENHA_FICTICIA,
  type PastaTemporaria,
} from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const ERRO_CREDENCIAIS = { erro: "Usuário ou senha inválidos." };
const FORMATO_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

interface RespostaLogin {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: { id: string; username: string; createdAt: string };
}

function assertSemSegredos(resposta: LightMyRequestResponse, senha: string): void {
  assert.ok(!resposta.body.includes(senha), "a resposta não pode conter a senha");
  assert.ok(!resposta.body.includes("$argon2"), "a resposta não pode conter o hash");
  assert.ok(!/hash/i.test(resposta.body), "a resposta não pode citar hash");
}

function assertSemCache(resposta: LightMyRequestResponse): void {
  assert.equal(resposta.headers["cache-control"], "no-store");
}

describe("POST /auth/login", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    app = await construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      chaveJwt: CHAVE_TESTE,
      limiteCadastro: LIMITE_FOLGADO,
      limiteLogin: LIMITE_FOLGADO,
    });
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  async function criarConta(username: string, password = SENHA_FICTICIA): Promise<{ id: string; createdAt: string }> {
    const r = await cadastrar(app, { username, password });
    assert.equal(r.statusCode, 201, r.body);
    return (r.json() as { user: { id: string; createdAt: string } }).user;
  }

  describe("sucesso", () => {
    it("cadastro, login e /auth/me funcionam em sequência", async () => {
      const conta = await criarConta("teste_fluxo");

      const login = await entrar(app, { username: "teste_fluxo", password: SENHA_FICTICIA });
      assert.equal(login.statusCode, 200, login.body);
      const corpo = login.json() as RespostaLogin;

      const me = await consultarConta(app, `Bearer ${corpo.accessToken}`);
      assert.equal(me.statusCode, 200, me.body);
      assert.deepEqual(me.json(), {
        user: { id: conta.id, username: "teste_fluxo", createdAt: conta.createdAt },
      });
    });

    it("responde 200 com exatamente os campos combinados", async () => {
      const conta = await criarConta("teste_campos");
      const login = await entrar(app, { username: "teste_campos", password: SENHA_FICTICIA });

      assert.equal(login.statusCode, 200, login.body);
      assert.match(String(login.headers["content-type"]), /^application\/json/);
      assertSemCache(login);

      const corpo = login.json() as RespostaLogin;
      assert.deepEqual(Object.keys(corpo), ["accessToken", "tokenType", "expiresIn", "refreshToken", "user"]);
      assert.match(corpo.accessToken, FORMATO_JWT);
      assert.equal(corpo.tokenType, "Bearer");
      assert.equal(corpo.expiresIn, 900);
      assert.deepEqual(corpo.user, { id: conta.id, username: "teste_campos", createdAt: conta.createdAt });
      assertSemSegredos(login, SENHA_FICTICIA);
    });

    it("o token só carrega sub, iss, aud, iat e exp, sem dados pessoais", async () => {
      const conta = await criarConta("teste_claims");
      const antes = agoraEmSegundos();
      const login = await entrar(app, { username: "teste_claims", password: SENHA_FICTICIA });
      const depois = agoraEmSegundos();
      const { accessToken } = login.json() as RespostaLogin;

      const cabecalho = JSON.parse(Buffer.from(accessToken.split(".")[0] ?? "", "base64url").toString("utf8"));
      assert.equal(cabecalho.alg, "HS256");

      const payload = lerPayloadDoToken(accessToken);
      assert.deepEqual(Object.keys(payload).sort(), ["aud", "exp", "iat", "iss", "sub"]);
      assert.equal(payload.sub, conta.id);
      assert.equal(payload.iss, "sapazana-server");
      assert.equal(payload.aud, "sapazana-desktop");
      assert.ok(typeof payload.iat === "number" && payload.iat >= antes && payload.iat <= depois);
      assert.equal((payload.exp as number) - (payload.iat as number), 900);

      const textoPayload = JSON.stringify(payload);
      assert.ok(!textoPayload.includes("teste_claims"), "o nome não vai no token");
      assert.ok(!textoPayload.includes(SENHA_FICTICIA), "a senha não vai no token");
    });

    it("aceita o nome com maiúsculas e espaços externos", async () => {
      await criarConta("teste_caixa");
      const login = await entrar(app, { username: "  TESTE_Caixa  ", password: SENHA_FICTICIA });
      assert.equal(login.statusCode, 200, login.body);
      assert.equal((login.json() as RespostaLogin).user.username, "teste_caixa");
    });

    it("recusa o símbolo Kelvin (U+212A) no lugar do K, mas aceita KAI com espaços", async () => {
      // Regressão: "\u212Aai".toLowerCase() === "kai". O formato ASCII é conferido
      // antes da conversão, então esse nome segue o caminho do hash fictício (401).
      await criarConta("Kai");
      const kelvin = await entrar(app, { username: "\u212Aai", password: SENHA_FICTICIA });
      assert.equal(kelvin.statusCode, 401, kelvin.body);
      assert.deepEqual(kelvin.json(), ERRO_CREDENCIAIS);
      const normal = await entrar(app, { username: " KAI ", password: SENHA_FICTICIA });
      assert.equal(normal.statusCode, 200, normal.body);
      assert.equal((normal.json() as RespostaLogin).user.username, "kai");
    });

    it("usa a senha exatamente como foi cadastrada (espaços e Unicode)", async () => {
      const senha = "  Sapo verde 🐸 ação  ";
      await criarConta("teste_unicode", senha);

      assert.equal((await entrar(app, { username: "teste_unicode", password: senha })).statusCode, 200);
      // Sem os espaços, ou com outra forma Unicode, a senha é outra.
      for (const variacao of [senha.trim(), ` ${senha}`, senha.normalize("NFD"), senha.toUpperCase()]) {
        const r = await entrar(app, { username: "teste_unicode", password: variacao });
        assert.equal(r.statusCode, 401, `variação deveria falhar: ${JSON.stringify(variacao)}`);
      }
    });

    it("logins em segundos diferentes geram tokens diferentes e todos funcionam", async () => {
      await criarConta("teste_dois");
      const a = (await entrar(app, { username: "teste_dois", password: SENHA_FICTICIA })).json() as RespostaLogin;
      // Garante iat diferente para não depender da coincidência de segundos.
      await new Promise((resolver) => setTimeout(resolver, 1100));
      const b = (await entrar(app, { username: "teste_dois", password: SENHA_FICTICIA })).json() as RespostaLogin;
      assert.notEqual(a.accessToken, b.accessToken);
      assert.equal((await consultarConta(app, `Bearer ${a.accessToken}`)).statusCode, 200);
      assert.equal((await consultarConta(app, `Bearer ${b.accessToken}`)).statusCode, 200);
    });

    it("não altera nada no banco ao fazer login", async () => {
      await criarConta("teste_intacto");
      const antes = lerUsuariosDoBanco(temporaria.caminhoBanco);
      await entrar(app, { username: "teste_intacto", password: SENHA_FICTICIA });
      await entrar(app, { username: "teste_intacto", password: "Senha errada ficticia 9" });
      assert.deepEqual(lerUsuariosDoBanco(temporaria.caminhoBanco), antes);
    });
  });

  describe("credenciais erradas", () => {
    it("responde 401 igual para senha errada, nome inexistente e nome impossível", async () => {
      await criarConta("teste_existe");
      const tentativas = [
        { username: "teste_existe", password: "Senha errada ficticia 9" },
        { username: "teste_nao_existe", password: SENHA_FICTICIA },
        { username: "teste_nao_existe", password: "Senha errada ficticia 9" },
        { username: "a", password: SENHA_FICTICIA }, // curto demais para existir
        { username: "nome com espaço", password: SENHA_FICTICIA },
        { username: "teste_existe", password: "curta" }, // menor que o mínimo do cadastro
        { username: "teste_existe", password: "" },
        { username: "teste_existe", password: "x".repeat(129) },
      ];

      const respostas = [];
      for (const corpo of tentativas) {
        respostas.push(await entrar(app, corpo));
      }

      const referencia = respostas[0];
      assert.ok(referencia);
      for (const [i, r] of respostas.entries()) {
        assert.equal(r.statusCode, 401, `tentativa ${i}: ${r.body}`);
        assert.equal(r.body, JSON.stringify(ERRO_CREDENCIAIS), `tentativa ${i}`);
        assertSemCache(r);
        // Mesmos cabeçalhos (fora data e contador de tentativas).
        const ignorar = new Set(["date", "x-ratelimit-remaining", "x-ratelimit-reset"]);
        const chaves = (x: LightMyRequestResponse) => Object.keys(x.headers).filter((h) => !ignorar.has(h)).sort();
        assert.deepEqual(chaves(r), chaves(referencia), `tentativa ${i}`);
        assert.equal(r.headers["content-length"], referencia.headers["content-length"]);
        assert.equal(r.headers["www-authenticate"], undefined);
      }
    });

    it("gasta tempo parecido com nome inexistente e com senha errada (hash fictício)", async () => {
      await criarConta("teste_tempo");
      async function medir(corpo: unknown): Promise<number> {
        const tempos: number[] = [];
        for (let i = 0; i < 5; i++) {
          const inicio = performance.now();
          await entrar(app, corpo);
          tempos.push(performance.now() - inicio);
        }
        return tempos.sort((x, y) => x - y)[2] ?? 0; // mediana
      }
      const senhaErrada = await medir({ username: "teste_tempo", password: "Senha errada ficticia 9" });
      const inexistente = await medir({ username: "teste_fantasma", password: SENHA_FICTICIA });
      const impossivel = await medir({ username: "x", password: SENHA_FICTICIA });
      // Sem o hash fictício, a resposta para nome inexistente seria quase instantânea.
      assert.ok(inexistente > senhaErrada * 0.4, `inexistente ${inexistente}ms vs senha errada ${senhaErrada}ms`);
      assert.ok(impossivel > senhaErrada * 0.4, `impossível ${impossivel}ms vs senha errada ${senhaErrada}ms`);
    });

    it("não autentica quem envia a senha usada no hash fictício nem textos vazios", async () => {
      // Sem contas no banco, nenhuma combinação pode entrar.
      for (const corpo of [
        { username: "teste_x", password: SENHA_FICTICIA },
        { username: "", password: "" },
        { username: "teste_x", password: "" },
      ]) {
        assert.equal((await entrar(app, corpo)).statusCode, 401);
      }
    });
  });

  describe("formato inválido", () => {
    const casos: Array<[string, unknown]> = [
      ["sem username", { password: SENHA_FICTICIA }],
      ["sem password", { username: "teste_x" }],
      ["objeto vazio", {}],
      ["username numérico", { username: 123, password: SENHA_FICTICIA }],
      ["password numérico", { username: "teste_x", password: 1234567890123456 }],
      ["password nulo", { username: "teste_x", password: null }],
      ["username como lista", { username: ["teste_x"], password: SENHA_FICTICIA }],
      ["propriedade extra", { username: "teste_x", password: SENHA_FICTICIA, lembrar: true }],
      ["corpo é uma lista", [{ username: "teste_x", password: SENHA_FICTICIA }]],
      ["senha com Unicode quebrado", { username: "teste_x", password: "senha ficticia \ud800 quebrada" }],
    ];

    for (const [nome, corpo] of casos) {
      it(`responde 400 para ${nome}`, async () => {
        const r = await entrar(app, corpo);
        assert.equal(r.statusCode, 400, r.body);
        assert.deepEqual(Object.keys(r.json() as object), ["erro"]);
        assertSemCache(r);
      });
    }

    it("responde 400 para JSON malformado e JSON vazio", async () => {
      for (const payload of ['{"username":"teste_x",', ""]) {
        const r = await app.inject({
          method: "POST",
          url: "/auth/login",
          headers: { "content-type": "application/json" },
          payload,
        });
        assert.equal(r.statusCode, 400, r.body);
      }
    });

    it("responde 415 para formatos que não são JSON", async () => {
      for (const tipo of ["text/plain", "application/x-www-form-urlencoded"]) {
        const r = await app.inject({
          method: "POST",
          url: "/auth/login",
          headers: { "content-type": tipo },
          payload: "username=teste_x&password=senha",
        });
        assert.equal(r.statusCode, 415, r.body);
      }
    });

    it("responde 413 para corpo maior que 4 KiB", async () => {
      const r = await entrar(app, { username: "teste_x", password: "x".repeat(5000) });
      assert.equal(r.statusCode, 413, r.body);
    });

    it("não aceita login por GET nem credenciais na URL", async () => {
      const r = await app.inject({
        method: "GET",
        url: `/auth/login?username=teste_x&password=${encodeURIComponent(SENHA_FICTICIA)}`,
      });
      assert.equal(r.statusCode, 404);
    });
  });

  describe("falhas internas", () => {
    it("responde 500 genérico se o banco falhar, sem fingir que a senha está errada", async () => {
      await criarConta("teste_falha");
      // Simula um banco quebrado apagando a tabela por fora (só no banco temporário).
      const outra = new DatabaseSync(temporaria.caminhoBanco);
      outra.exec("DROP TABLE users");
      outra.close();

      const erroOriginal = console.error;
      const registros: string[] = [];
      console.error = (...partes: unknown[]) => void registros.push(partes.join(" "));
      let r: LightMyRequestResponse;
      try {
        r = await entrar(app, { username: "teste_falha", password: SENHA_FICTICIA });
      } finally {
        console.error = erroOriginal;
      }
      assert.equal(r.statusCode, 500);
      assert.deepEqual(r.json(), { erro: "Erro interno no servidor. Tente novamente mais tarde." });
      const tudo = registros.join("\n") + r.body;
      assert.ok(!tudo.includes(SENHA_FICTICIA), "nada da senha nos registros");
      assert.ok(!/users|select|teste_falha/i.test(tudo), "nada da consulta nos registros");
    });
  });
});

describe("limites de tentativas de login", () => {
  let temporaria: PastaTemporaria;
  let app: FastifyInstance;

  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    app = await construirApp({
      caminhoBanco: temporaria.caminhoBanco,
      chaveJwt: CHAVE_TESTE,
      limiteCadastro: { maximo: 3, janelaMs: 60_000 },
      limiteLogin: { maximo: 3, janelaMs: 60_000 },
    });
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  it("bloqueia com 429, Retry-After e mensagem de login", async () => {
    for (let i = 0; i < 3; i++) {
      assert.equal((await entrar(app, { username: "teste_x", password: SENHA_FICTICIA })).statusCode, 401);
    }
    const r = await entrar(app, { username: "teste_x", password: SENHA_FICTICIA });
    assert.equal(r.statusCode, 429, r.body);
    assert.ok(Number(r.headers["retry-after"]) > 0);
    const { erro } = r.json() as { erro: string };
    assert.match(erro, /login/i);
    assert.match(erro, /\d+ segundos/);
    assert.doesNotMatch(erro, /cadastro/i);
  });

  it("bloqueia antes de ler o corpo (corpo enorme também recebe 429)", async () => {
    for (let i = 0; i < 3; i++) {
      await entrar(app, { username: "teste_x", password: SENHA_FICTICIA });
    }
    const r = await entrar(app, { username: "teste_x", password: "x".repeat(20_000) });
    assert.equal(r.statusCode, 429, r.body);
  });

  it("conta login e cadastro separadamente", async () => {
    // Esgota o login...
    for (let i = 0; i < 4; i++) {
      await entrar(app, { username: "teste_x", password: SENHA_FICTICIA });
    }
    assert.equal((await entrar(app, { username: "teste_x", password: SENHA_FICTICIA })).statusCode, 429);
    // ...e o cadastro continua livre.
    assert.equal((await cadastrar(app, { username: "teste_sep", password: SENHA_FICTICIA })).statusCode, 201);
    // Esgota o cadastro...
    for (let i = 0; i < 3; i++) {
      await cadastrar(app, { username: "x", password: "curta" });
    }
    const bloqueado = await cadastrar(app, { username: "teste_sep2", password: SENHA_FICTICIA });
    assert.equal(bloqueado.statusCode, 429);
    assert.match((bloqueado.json() as { erro: string }).erro, /cadastro/i);
  });

  it("o cadastro esgotado não bloqueia o login", async () => {
    assert.equal((await cadastrar(app, { username: "teste_ok", password: SENHA_FICTICIA })).statusCode, 201);
    for (let i = 0; i < 3; i++) {
      await cadastrar(app, { username: "x", password: "curta" });
    }
    assert.equal((await cadastrar(app, { username: "teste_ok2", password: SENHA_FICTICIA })).statusCode, 429);
    assert.equal((await entrar(app, { username: "teste_ok", password: SENHA_FICTICIA })).statusCode, 200);
  });

  it("conta cada endereço IP separadamente", async () => {
    for (let i = 0; i < 4; i++) {
      await entrar(app, { username: "teste_x", password: SENHA_FICTICIA }, { remoteAddress: "10.0.0.1" });
    }
    const outro = await entrar(app, { username: "teste_x", password: SENHA_FICTICIA }, { remoteAddress: "10.0.0.2" });
    assert.equal(outro.statusCode, 401);
  });

  it("não limita /auth/me nem /health", async () => {
    for (let i = 0; i < 10; i++) {
      assert.equal((await consultarConta(app)).statusCode, 401);
      assert.equal((await app.inject({ method: "GET", url: "/health" })).statusCode, 200);
    }
  });
});

describe("limite padrão de login", () => {
  it("vem ligado com 10 tentativas sem configuração explícita", async () => {
    const temporaria = await criarPastaTemporaria();
    const app = await construirApp({ caminhoBanco: temporaria.caminhoBanco });
    try {
      for (let i = 0; i < 10; i++) {
        // Corpo inválido: conta como tentativa sem gastar tempo com hash.
        assert.equal((await entrar(app, {})).statusCode, 400);
      }
      const r = await entrar(app, {});
      assert.equal(r.statusCode, 429);
      // Janela de 15 minutos: espera informada perto de 900 segundos.
      const espera = Number(r.headers["retry-after"]);
      assert.ok(espera > 890 && espera <= 900, `retry-after ${espera}`);
    } finally {
      await app.close();
      await temporaria.remover();
    }
  });
});
