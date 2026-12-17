// 1.1d.2 · Perfil no desktop: cliente da API (fetch simulado, nada vai para a
// rede) e validação do rascunho. Dados fictícios.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alterarPerfil, BASE_API, consultarPerfil, type Opcoes } from "../src/api.ts";
import {
  alteracoesDoRascunho,
  atualizarRascunho,
  contarCaracteres,
  errosDoRascunho,
  validarBio,
  validarNomeDeExibicao,
} from "../src/validacao.ts";

const TOKEN = "aaaa.bbbb.cccc";
const PERFIL = { username: "kai_01", displayName: "Kai 🐸", bio: "linha 1\nlinha 2" };

function falso(status: number, corpo: unknown) {
  const chamadas: { url: string; init: RequestInit }[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return new Response(typeof corpo === "string" ? corpo : JSON.stringify(corpo), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { chamadas, opcoes: { buscar } satisfies Opcoes };
}

const INESPERADA = { ok: false, falha: { tipo: "resposta-inesperada" } };

describe("perfil: cliente da API", () => {
  it("GET /auth/me/profile: token só no cabeçalho, sem corpo, cookies, cache ou redirecionamento", async () => {
    const { chamadas, opcoes } = falso(200, { profile: PERFIL });
    assert.deepEqual(await consultarPerfil(TOKEN, opcoes), { ok: true, perfil: PERFIL });
    const [{ url, init }] = chamadas as [{ url: string; init: RequestInit }];
    assert.equal(url, `${BASE_API}/auth/me/profile`);
    assert.equal(init.method, "GET");
    assert.deepEqual(init.headers, { Authorization: `Bearer ${TOKEN}` });
    assert.equal(init.body, undefined);
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    assert.ok(!url.includes(TOKEN));
  });

  it("PATCH envia só os campos recebidos, nunca id ou extras", async () => {
    const { chamadas, opcoes } = falso(200, { profile: { ...PERFIL, bio: "" } });
    const campos = { bio: "", id: "0b8c1f7e-1111-4222-8333-944455556666", extra: 1 } as unknown as { bio: string };
    assert.deepEqual(await alterarPerfil(TOKEN, campos, opcoes), { ok: true, perfil: { ...PERFIL, bio: "" } });
    const init = chamadas[0]?.init;
    assert.equal(init?.method, "PATCH");
    assert.deepEqual(init?.headers, { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" });
    assert.equal(init?.body, JSON.stringify({ bio: "" }));
    assert.equal(chamadas.length, 1, "sem nova tentativa automática");
  });

  it("PATCH preserva emojis compostos e quebras de linha exatamente", async () => {
    const nome = "👩‍💻 Kai";
    const { chamadas, opcoes } = falso(200, { profile: { ...PERFIL, displayName: nome } });
    await alterarPerfil(TOKEN, { displayName: nome, bio: "a\nb" }, opcoes);
    assert.deepEqual(JSON.parse(String(chamadas[0]?.init.body)), { displayName: nome, bio: "a\nb" });
  });

  it("409 no PATCH vira nome-indisponivel; 401 vira sessao-invalida; 400 dados-invalidos", async () => {
    assert.deepEqual(await alterarPerfil(TOKEN, { username: "x_y_z" }, falso(409, { erro: "x" }).opcoes), {
      ok: false,
      falha: { tipo: "nome-indisponivel" },
    });
    for (const chamar of [
      (o: Opcoes) => consultarPerfil(TOKEN, o),
      (o: Opcoes) => alterarPerfil(TOKEN, { bio: "x" }, o),
    ]) {
      assert.deepEqual(await chamar(falso(401, { erro: "x" }).opcoes), { ok: false, falha: { tipo: "sessao-invalida" } });
      assert.deepEqual(await chamar(falso(400, { erro: "x" }).opcoes), { ok: false, falha: { tipo: "dados-invalidos" } });
      assert.deepEqual(await chamar(falso(500, { erro: "x" }).opcoes), { ok: false, falha: { tipo: "erro-servidor" } });
    }
    assert.deepEqual(await consultarPerfil(TOKEN, falso(409, { erro: "x" }).opcoes), INESPERADA, "409 só vale no PATCH");
  });

  const RUINS: [string, unknown][] = [
    ["sem profile", { user: PERFIL }],
    ["profile nulo", { profile: null }],
    ["lista", { profile: [PERFIL] }],
    ["@ em maiúsculas", { profile: { ...PERFIL, username: "Kai_01" } }],
    ["@ com @", { profile: { ...PERFIL, username: "@kai_01" } }],
    ["nome vazio", { profile: { ...PERFIL, displayName: "" } }],
    ["nome com espaços nas pontas", { profile: { ...PERFIL, displayName: " Kai " } }],
    ["nome com quebra de linha", { profile: { ...PERFIL, displayName: "a\nb" } }],
    ["nome com 65", { profile: { ...PERFIL, displayName: "a".repeat(65) } }],
    ["nome invisível", { profile: { ...PERFIL, displayName: "​" } }],
    ["bio com 501", { profile: { ...PERFIL, bio: "🐸".repeat(501) } }],
    ["bio com controle", { profile: { ...PERFIL, bio: "a\u0007" } }],
    ["bio número", { profile: { ...PERFIL, bio: 1 } }],
    ["Unicode quebrado", '{"profile":{"username":"kai_01","displayName":"a\\ud83d","bio":""}}'],
    ["não é JSON", "<html>"],
  ];
  for (const [rotulo, corpo] of RUINS) {
    it(`resposta fora do formato não vira perfil: ${rotulo}`, async () => {
      assert.deepEqual(await consultarPerfil(TOKEN, falso(200, corpo).opcoes), INESPERADA);
      assert.deepEqual(await alterarPerfil(TOKEN, { bio: "x" }, falso(200, corpo).opcoes), INESPERADA);
    });
  }

  it("campos a mais na resposta não são copiados", async () => {
    const r = await consultarPerfil(TOKEN, falso(200, { profile: { ...PERFIL, id: "x", hash: "y" } }).opcoes);
    assert.deepEqual(r, { ok: true, perfil: PERFIL });
  });

  it("rede caída e cancelamento", async () => {
    const caiu = (async () => {
      throw new TypeError("rede");
    }) as unknown as typeof fetch;
    assert.deepEqual(await alterarPerfil(TOKEN, { bio: "x" }, { buscar: caiu }), { ok: false, falha: { tipo: "sem-conexao" } });
    const controlador = new AbortController();
    controlador.abort();
    assert.deepEqual(await consultarPerfil(TOKEN, { buscar: caiu, sinal: controlador.signal }), {
      ok: false,
      falha: { tipo: "cancelado" },
    });
  });
});

describe("perfil: validação do rascunho", () => {
  it("editar a bio não desfaz uma troca de @ feita em outra sessão", () => {
    const atual = { ...PERFIL, username: "novo", displayName: "Outro nome" };
    const local = { ...PERFIL, username: " KAI_01 ", bio: "minha edição" };
    const rascunho = atualizarRascunho(PERFIL, local, atual);
    assert.deepEqual(rascunho, { ...atual, bio: local.bio });
    assert.deepEqual(alteracoesDoRascunho(atual, rascunho), { bio: local.bio });
  });

  it("nova leitura preserva digitação incompleta e não reenvia alterações já aplicadas", () => {
    const local = { ...PERFIL, username: "a", displayName: "", bio: "" };
    const atual = { ...PERFIL, username: "outro", bio: "" };
    assert.deepEqual(atualizarRascunho(PERFIL, local, atual), local);
    const salvo = { ...atual, username: "novo" };
    const confirmado = atualizarRascunho(PERFIL, { ...salvo, username: "NOVO" }, salvo);
    assert.deepEqual(alteracoesDoRascunho(salvo, confirmado), {});
  });

  it("conta pontos de código: emoji simples vale 1, composto conta as partes", () => {
    assert.equal(contarCaracteres("🐸".repeat(64)), 64);
    assert.equal(contarCaracteres("👩‍💻"), 3);
    assert.equal(contarCaracteres("Ação"), 4);
  });

  it("nome de exibição: limites, uma linha, visível", () => {
    assert.equal(validarNomeDeExibicao("  Ana  "), null);
    assert.equal(validarNomeDeExibicao("🐸".repeat(64)), null);
    assert.equal(validarNomeDeExibicao("<b>oi</b>"), null);
    assert.equal(validarNomeDeExibicao(""), "Digite um nome de exibição.");
    assert.equal(validarNomeDeExibicao("   "), "Digite um nome de exibição.");
    assert.equal(validarNomeDeExibicao("🐸".repeat(65)), "O nome de exibição deve ter até 64 caracteres. Agora tem 65.");
    assert.equal(validarNomeDeExibicao("a\nb"), "Use uma linha só, com caracteres visíveis.");
    assert.equal(validarNomeDeExibicao("​"), "Use uma linha só, com caracteres visíveis.");
    assert.equal(validarNomeDeExibicao("a\uD83D"), "O nome de exibição contém caracteres inválidos.");
  });

  it("bio: vazia vale, 500 vale, 501 e controles não", () => {
    assert.equal(validarBio(""), null);
    assert.equal(validarBio("um\ndois\r\ntrês"), null);
    assert.equal(validarBio("🐸".repeat(500)), null);
    assert.equal(validarBio("🐸".repeat(501)), "A bio deve ter até 500 caracteres. Agora tem 501.");
    assert.equal(validarBio("a\u0007"), "A bio tem caracteres invisíveis que não são aceitos.");
    assert.equal(validarBio("\uDC38"), "A bio contém caracteres inválidos.");
  });

  it("@: mesmas regras do cadastro, sem o @ no valor", () => {
    assert.deepEqual(errosDoRascunho({ ...PERFIL, username: "@kai" }), { username: "Digite o nome sem o @ no começo." });
    assert.deepEqual(errosDoRascunho({ ...PERFIL, username: "Kai" }), {
      username: "Use apenas letras sem acento, números e _ (sublinhado).",
    });
    assert.deepEqual(errosDoRascunho(PERFIL), {});
  });

  it("só o que mudou, no formato do servidor", () => {
    assert.deepEqual(alteracoesDoRascunho(PERFIL, { ...PERFIL }), {});
    assert.deepEqual(alteracoesDoRascunho(PERFIL, { ...PERFIL, displayName: "  Kai 🐸  ", username: " KAI_01 " }), {});
    assert.deepEqual(alteracoesDoRascunho(PERFIL, { ...PERFIL, username: "Novo_Nome" }), { username: "novo_nome" });
    assert.deepEqual(alteracoesDoRascunho(PERFIL, { ...PERFIL, bio: "" }), { bio: "" });
    assert.deepEqual(alteracoesDoRascunho(PERFIL, { ...PERFIL, bio: "linha 1\nlinha 2 " }), { bio: "linha 1\nlinha 2 " }, "a bio vai como digitada");
    assert.deepEqual(alteracoesDoRascunho(PERFIL, { displayName: "Outro", username: "outro", bio: "x" }), {
      displayName: "Outro",
      username: "outro",
      bio: "x",
    });
  });
});
