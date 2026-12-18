// Testes do cliente da API com um fetch simulado: nenhum servidor é aberto e
// nada é enviado pela rede. Dados fictícios.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BASE_API, baseDaApi, cadastrarConta, consultarConta, entrarNaConta, lerRetryAfter, type Opcoes } from "../src/api.ts";
import { formatarDataDaConta, inicialDoNome, mensagemDeFalha, mensagemDeFalhaDaSessao } from "../src/mensagens.ts";

const CREDENCIAIS = { username: "Kai_01", password: "  Senha fictícia 🐈 com espaços  " };
const TOKEN_FICTICIO = "aaaa.bbbb.cccc";
const USUARIO = { id: "0b8c1f7e-1111-4222-8333-944455556666", username: "kai_01", createdAt: "2026-12-16T00:00:00.000Z" };
const LOGIN_OK = { accessToken: TOKEN_FICTICIO, tokenType: "Bearer", expiresIn: 900, user: USUARIO };

interface Chamada {
  url: string;
  init: RequestInit;
}

// fetch falso que devolve sempre a mesma resposta e anota cada chamada.
function falso(status: number, corpo: unknown, cabecalhos: Record<string, string> = {}) {
  const chamadas: Chamada[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    const texto = typeof corpo === "string" ? corpo : JSON.stringify(corpo);
    return new Response(texto, { status, headers: { "content-type": "application/json", ...cabecalhos } });
  }) as unknown as typeof fetch;
  return { chamadas, opcoes: { buscar } satisfies Opcoes };
}

// fetch falso que só termina quando o sinal for abortado (servidor mudo).
function mudo() {
  const buscar = ((_url: string, init: RequestInit) =>
    new Promise((_resolver, rejeitar) => {
      init.signal?.addEventListener("abort", () => rejeitar(new DOMException("abortado", "AbortError")));
    })) as unknown as typeof fetch;
  return buscar;
}

describe("endereço da API configurado no build", () => {
  it("aceita só uma origem https exata; o resto mantém a API local", () => {
    assert.equal(baseDaApi("https://api.exemplo.com"), "https://api.exemplo.com");
    for (const ruim of [undefined, "", "http://api.exemplo.com", "https://api.exemplo.com/", "https://api.exemplo.com/v1", "api.exemplo.com"]) {
      assert.equal(baseDaApi(ruim), "http://127.0.0.1:3000");
    }
  });
});

describe("cliente da API: o que é enviado", () => {
  it("cadastro: um único POST com JSON {username,password}, sem cookies, cache ou redirecionamento", async () => {
    const { chamadas, opcoes } = falso(201, { user: USUARIO });
    await cadastrarConta(CREDENCIAIS, opcoes);

    assert.equal(chamadas.length, 1, "sem novas tentativas automáticas");
    const [{ url, init }] = chamadas as [Chamada];
    assert.equal(url, `${BASE_API}/auth/register`);
    assert.equal(BASE_API, "http://127.0.0.1:3000");
    assert.ok(!url.includes("?") && !url.includes("Kai") && !url.includes("Senha"), "nada de dados na URL");
    assert.equal(init.method, "POST");
    assert.deepEqual(init.headers, { "Content-Type": "application/json" });
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    assert.ok(init.signal instanceof AbortSignal);
    // A senha vai inteira: espaços externos, acento e emoji preservados.
    assert.equal(init.body, JSON.stringify({ username: "Kai_01", password: CREDENCIAIS.password }));
  });

  it("login: mesmo formato, em /auth/login", async () => {
    const { chamadas, opcoes } = falso(200, LOGIN_OK);
    await entrarNaConta(CREDENCIAIS, opcoes);
    assert.equal(chamadas.length, 1);
    assert.equal(chamadas[0]?.url, `${BASE_API}/auth/login`);
    assert.equal(chamadas[0]?.init.method, "POST");
  });
});

describe("cliente da API: sucesso", () => {
  it("cadastro 201 devolve só o username do servidor", async () => {
    const resultado = await cadastrarConta(CREDENCIAIS, falso(201, { user: USUARIO }).opcoes);
    assert.deepEqual(resultado, { ok: true, username: "kai_01" });
  });

  it("login 200 devolve a sessão: token, prazo absoluto a partir do envio e a conta", async () => {
    const { opcoes } = falso(200, LOGIN_OK);
    const resultado = await entrarNaConta(CREDENCIAIS, { ...opcoes, agora: () => 1_000_000 });
    assert.deepEqual(resultado, {
      ok: true,
      sessao: { token: TOKEN_FICTICIO, expiraEm: 1_000_000 + 900_000, usuario: USUARIO },
    });
  });

  it("login 200: campos a mais na conta não são copiados", async () => {
    const r = await entrarNaConta(CREDENCIAIS, falso(200, { ...LOGIN_OK, user: { ...USUARIO, senha: "x" } }).opcoes);
    assert.ok(r.ok && !("senha" in r.sessao.usuario));
  });
});

describe("cliente da API: respostas de erro", () => {
  const casos: [string, () => Promise<unknown>, unknown][] = [
    ["login 401", () => entrarNaConta(CREDENCIAIS, falso(401, { erro: "x" }).opcoes), { tipo: "credenciais" }],
    ["cadastro 409", () => cadastrarConta(CREDENCIAIS, falso(409, { erro: "x" }).opcoes), { tipo: "nome-indisponivel" }],
    ["400", () => cadastrarConta(CREDENCIAIS, falso(400, { erro: "x" }).opcoes), { tipo: "dados-invalidos" }],
    ["413", () => entrarNaConta(CREDENCIAIS, falso(413, { erro: "x" }).opcoes), { tipo: "grande-demais" }],
    ["415", () => entrarNaConta(CREDENCIAIS, falso(415, { erro: "x" }).opcoes), { tipo: "formato-recusado" }],
    ["500", () => entrarNaConta(CREDENCIAIS, falso(500, { erro: "x" }).opcoes), { tipo: "erro-servidor" }],
    ["503 sem JSON", () => cadastrarConta(CREDENCIAIS, falso(503, "<html>fora</html>").opcoes), { tipo: "erro-servidor" }],
    // 401 no cadastro e 409 no login não existem nesta API.
    ["cadastro 401", () => cadastrarConta(CREDENCIAIS, falso(401, { erro: "x" }).opcoes), { tipo: "resposta-inesperada" }],
    ["login 409", () => entrarNaConta(CREDENCIAIS, falso(409, { erro: "x" }).opcoes), { tipo: "resposta-inesperada" }],
    ["cadastro 200 (esperado 201)", () => cadastrarConta(CREDENCIAIS, falso(200, { user: USUARIO }).opcoes), { tipo: "resposta-inesperada" }],
    ["login 201 (esperado 200)", () => entrarNaConta(CREDENCIAIS, falso(201, LOGIN_OK).opcoes), { tipo: "resposta-inesperada" }],
    ["404", () => entrarNaConta(CREDENCIAIS, falso(404, { erro: "x" }).opcoes), { tipo: "resposta-inesperada" }],
  ];
  for (const [nome, chamar, esperado] of casos) {
    it(nome, async () => {
      assert.deepEqual(await chamar(), { ok: false, falha: esperado });
    });
  }
});

describe("cliente da API: limite de tentativas (429)", () => {
  it("lê Retry-After em segundos", async () => {
    const r = await entrarNaConta(CREDENCIAIS, falso(429, { erro: "x" }, { "Retry-After": "120" }).opcoes);
    assert.deepEqual(r, { ok: false, falha: { tipo: "limite", segundos: 120 } });
  });

  it("ignora Retry-After ausente ou inválido", async () => {
    for (const valor of [undefined, "", "abc", "-5", "0", "1.5", "Wed, 21 Oct 2026 07:28:00 GMT", "999999999"]) {
      const cabecalhos: Record<string, string> = valor === undefined ? {} : { "Retry-After": valor };
      const r = await cadastrarConta(CREDENCIAIS, falso(429, { erro: "x" }, cabecalhos).opcoes);
      assert.deepEqual(r, { ok: false, falha: { tipo: "limite", segundos: null } }, `Retry-After: ${valor}`);
    }
    assert.equal(lerRetryAfter(" 30 "), 30);
  });

  it("as mensagens separam login de cadastro", () => {
    assert.equal(mensagemDeFalha("login", { tipo: "limite", segundos: 45 }), "Muitas tentativas de login. Aguarde 45 segundos e tente de novo.");
    assert.equal(mensagemDeFalha("cadastro", { tipo: "limite", segundos: 600 }), "Muitas tentativas de cadastro. Aguarde 10 minutos e tente de novo.");
    assert.equal(mensagemDeFalha("login", { tipo: "limite", segundos: null }), "Muitas tentativas de login. Aguarde alguns minutos e tente de novo.");
  });
});

describe("cliente da API: respostas com formato errado não viram sucesso", () => {
  const cadastrosRuins: unknown[] = [
    "não é json",
    "",
    null,
    [],
    {},
    { user: null },
    { user: { ...USUARIO, username: "Kai_01" } }, // servidor sempre devolve minúsculas
    { user: { ...USUARIO, username: "k" } },
    { user: { ...USUARIO, username: "Kai_01" } },
    { user: { ...USUARIO, id: "" } },
    { user: { ...USUARIO, id: 7 } },
    { user: { id: USUARIO.id, username: USUARIO.username } },
  ];
  for (const corpo of cadastrosRuins) {
    it(`cadastro 201 com ${JSON.stringify(corpo)}`, async () => {
      const r = await cadastrarConta(CREDENCIAIS, falso(201, corpo).opcoes);
      assert.deepEqual(r, { ok: false, falha: { tipo: "resposta-inesperada" } });
    });
  }

  const loginsRuins: [string, unknown][] = [
    ["sem token", { ...LOGIN_OK, accessToken: undefined }],
    ["token vazio", { ...LOGIN_OK, accessToken: "" }],
    ["token fora do formato JWT", { ...LOGIN_OK, accessToken: "abc" }],
    ["tokenType errado", { ...LOGIN_OK, tokenType: "bearer" }],
    ["expiresIn zero", { ...LOGIN_OK, expiresIn: 0 }],
    ["expiresIn negativo", { ...LOGIN_OK, expiresIn: -1 }],
    ["expiresIn fracionado", { ...LOGIN_OK, expiresIn: 1.5 }],
    ["expiresIn texto", { ...LOGIN_OK, expiresIn: "900" }],
    ["expiresIn exagerado", { ...LOGIN_OK, expiresIn: 10_000_000 }],
    ["sem user", { ...LOGIN_OK, user: undefined }],
    ["user inválido", { ...LOGIN_OK, user: { ...USUARIO, username: "@kai" } }],
    ["id fora do formato UUID", { ...LOGIN_OK, user: { ...USUARIO, id: "123" } }],
    ["data inválida", { ...LOGIN_OK, user: { ...USUARIO, createdAt: "ontem" } }],
  ];
  for (const [nome, corpo] of loginsRuins) {
    it(`login 200 ${nome}`, async () => {
      const r = await entrarNaConta(CREDENCIAIS, falso(200, corpo).opcoes);
      assert.deepEqual(r, { ok: false, falha: { tipo: "resposta-inesperada" } });
    });
  }
});

describe("cliente da API: rede, prazo e cancelamento", () => {
  // Espia setTimeout/clearTimeout para provar que o temporizador é sempre limpo.
  const originais = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  let criados: unknown[] = [];
  let limpos: unknown[] = [];

  beforeEach(() => {
    criados = [];
    limpos = [];
    globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => {
      const t = originais.setTimeout(...args);
      criados.push(t);
      return t;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((t: Parameters<typeof clearTimeout>[0]) => {
      limpos.push(t);
      originais.clearTimeout(t);
    }) as typeof clearTimeout;
  });

  afterEach(() => {
    globalThis.setTimeout = originais.setTimeout;
    globalThis.clearTimeout = originais.clearTimeout;
  });

  function assertTemporizadorLimpo(): void {
    assert.equal(criados.length, 1);
    assert.ok(limpos.includes(criados[0]), "o temporizador do prazo deve ser limpo");
  }

  it("servidor desligado (fetch recusa): sem conexão, uma tentativa só", async () => {
    let tentativas = 0;
    const buscar = (async () => {
      tentativas++;
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const r = await entrarNaConta(CREDENCIAIS, { buscar });
    assert.deepEqual(r, { ok: false, falha: { tipo: "sem-conexao" } });
    assert.equal(tentativas, 1);
    assertTemporizadorLimpo();
  });

  it("servidor mudo: tempo esgotado no prazo, sem travar", async () => {
    const inicio = Date.now();
    const r = await cadastrarConta(CREDENCIAIS, { buscar: mudo(), prazoMs: 50 });
    assert.deepEqual(r, { ok: false, falha: { tipo: "tempo-esgotado" } });
    assert.ok(Date.now() - inicio < 2000);
    assertTemporizadorLimpo();
  });

  it("corpo que não chega também respeita o prazo", async () => {
    const buscar = (async (_url: string, init: RequestInit) => {
      const corpo = new ReadableStream({
        start(controle) {
          init.signal?.addEventListener("abort", () => controle.error(new DOMException("abortado", "AbortError")));
        },
      });
      return new Response(corpo, { status: 200 });
    }) as unknown as typeof fetch;
    const r = await entrarNaConta(CREDENCIAIS, { buscar, prazoMs: 50 });
    assert.deepEqual(r, { ok: false, falha: { tipo: "tempo-esgotado" } });
    assertTemporizadorLimpo();
  });

  it("cancelar (tela fechada) não vira erro de conexão", async () => {
    const controle = new AbortController();
    const promessa = entrarNaConta(CREDENCIAIS, { buscar: mudo(), sinal: controle.signal });
    controle.abort();
    assert.deepEqual(await promessa, { ok: false, falha: { tipo: "cancelado" } });
    assertTemporizadorLimpo();
  });

  it("sucesso também limpa o temporizador", async () => {
    await entrarNaConta(CREDENCIAIS, falso(200, LOGIN_OK).opcoes);
    assertTemporizadorLimpo();
  });
});

describe("mensagens", () => {
  it("cadastro sem confirmação nunca afirma que a conta não foi criada", () => {
    for (const tipo of ["erro-servidor", "resposta-inesperada", "tempo-esgotado", "sem-conexao"] as const) {
      const texto = mensagemDeFalha("cadastro", { tipo });
      assert.match(texto, /tente entrar com esse nome/);
      assert.doesNotMatch(texto, /não foi criad/);
    }
  });

  it("nenhuma mensagem mostra detalhes técnicos", () => {
    for (const operacao of ["login", "cadastro"] as const) {
      for (const tipo of ["credenciais", "nome-indisponivel", "dados-invalidos", "grande-demais", "formato-recusado", "erro-servidor", "resposta-inesperada", "tempo-esgotado", "sem-conexao"] as const) {
        const texto = mensagemDeFalha(operacao, { tipo });
        assert.doesNotMatch(texto, /\b(4\d\d|5\d\d)\b|fetch|json|cors|http|abort|token/i);
      }
    }
  });
});

describe("cliente da API: GET /auth/me", () => {
  it("um único GET com Authorization Bearer, sem corpo, sem cookies, cache ou redirecionamento", async () => {
    const { chamadas, opcoes } = falso(200, { user: USUARIO });
    await consultarConta(TOKEN_FICTICIO, opcoes);
    assert.equal(chamadas.length, 1);
    const [{ url, init }] = chamadas as [Chamada];
    assert.equal(url, `${BASE_API}/auth/me`);
    assert.ok(!url.includes("?") && !url.includes(TOKEN_FICTICIO), "o token nunca vai na URL");
    assert.equal(init.method, "GET");
    assert.equal(init.body, undefined);
    assert.deepEqual(init.headers, { Authorization: `Bearer ${TOKEN_FICTICIO}` });
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    assert.ok(init.signal instanceof AbortSignal);
  });

  it("200 válido devolve os dados atuais da conta", async () => {
    const atual = { ...USUARIO, username: "kai_novo" };
    assert.deepEqual(await consultarConta(TOKEN_FICTICIO, falso(200, { user: atual }).opcoes), { ok: true, usuario: atual });
  });

  it("401 vira sessão inválida (e não erro de senha)", async () => {
    assert.deepEqual(await consultarConta(TOKEN_FICTICIO, falso(401, { erro: "x" }).opcoes), {
      ok: false,
      falha: { tipo: "sessao-invalida" },
    });
  });

  const respostas: [string, number, unknown, string][] = [
    ["500", 500, { erro: "x" }, "erro-servidor"],
    ["503 sem JSON", 503, "<html>", "erro-servidor"],
    ["sem user", 200, {}, "resposta-inesperada"],
    ["user nulo", 200, { user: null }, "resposta-inesperada"],
    ["sem id", 200, { user: { username: "kai_01", createdAt: USUARIO.createdAt } }, "resposta-inesperada"],
    ["id fora do formato", 200, { user: { ...USUARIO, id: "abc" } }, "resposta-inesperada"],
    ["username inválido", 200, { user: { ...USUARIO, username: "Kai" } }, "resposta-inesperada"],
    ["data impossível (31/02)", 200, { user: { ...USUARIO, createdAt: "2026-02-31T00:00:00.000Z" } }, "resposta-inesperada"],
    ["data sem fuso", 200, { user: { ...USUARIO, createdAt: "2026-12-15T10:00:00" } }, "resposta-inesperada"],
    ["data numérica", 200, { user: { ...USUARIO, createdAt: 1765792800000 } }, "resposta-inesperada"],
    ["corpo inválido", 200, "não é json", "resposta-inesperada"],
    ["201 (esperado 200)", 201, { user: USUARIO }, "resposta-inesperada"],
    ["429", 429, { erro: "x" }, "limite"],
  ];
  for (const [nome, status, corpo, tipo] of respostas) {
    it(`${nome} → ${tipo}`, async () => {
      const r = await consultarConta(TOKEN_FICTICIO, falso(status, corpo).opcoes);
      assert.equal(r.ok, false);
      assert.equal(!r.ok && r.falha.tipo, tipo);
    });
  }

  it("servidor desligado e servidor mudo: sem conexão e tempo esgotado", async () => {
    const recusa = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    assert.deepEqual(await consultarConta(TOKEN_FICTICIO, { buscar: recusa }), { ok: false, falha: { tipo: "sem-conexao" } });
    assert.deepEqual(await consultarConta(TOKEN_FICTICIO, { buscar: mudo(), prazoMs: 50 }), {
      ok: false,
      falha: { tipo: "tempo-esgotado" },
    });
  });
});

describe("mensagens da sessão e da tela da conta", () => {
  it("falhas temporárias oferecem tentar de novo ou sair, sem falar em senha", () => {
    for (const falha of ["sem-conexao", "tempo-esgotado", "erro-servidor"] as const) {
      const texto = mensagemDeFalhaDaSessao(falha);
      assert.match(texto, /Tente novamente ou saia da conta\.$/);
      assert.doesNotMatch(texto, /senha|token|\b[45]\d\d\b/i);
    }
  });

  it("data de criação em português", () => {
    // Meio-dia em UTC: o mesmo dia em qualquer fuso do Brasil.
    assert.equal(formatarDataDaConta("2026-12-15T12:00:00.000Z"), "15 de dezembro de 2026");
    assert.equal(formatarDataDaConta("2027-03-01T12:00:00.000Z"), "1 de março de 2027");
  });

  it("inicial do avatar", () => {
    assert.equal(inicialDoNome("nina"), "N");
    assert.equal(inicialDoNome("_kai"), "K");
    assert.equal(inicialDoNome("7042_morro"), "7");
    assert.equal(inicialDoNome("___"), "@");
  });
});
