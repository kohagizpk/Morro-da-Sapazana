// 1.3.2 · Canais de texto no desktop: cliente da API e gerenciador com um
// servidor simulado. Nada de rede real, dados fictícios.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  criarCanal,
  listarCanais,
  type Canal,
  type Opcoes,
  type ResultadoCanais,
  type ResultadoCanal,
  type Usuario,
} from "../src/api.ts";
import { GerenciadorSessao, type MotivoFim, type OpcoesSessao } from "../src/sessao.ts";
import { contarCaracteres, problemaDoNomeDoCanal } from "../src/servidores.ts";

const SERV_A = "00000000-0000-4000-8000-00000000000a";
const SERV_B = "00000000-0000-4000-8000-00000000000b";
const CONTA_A: Usuario = {
  id: "0b8c1f7e-1111-4222-8333-944455556666",
  username: "ana_teste",
  createdAt: "2026-12-15T12:00:00.000Z",
};
const CONTA_B: Usuario = {
  id: "7d1e2f3a-aaaa-4bbb-8ccc-ddddeeeeffff",
  username: "bia_teste",
  createdAt: "2026-12-14T12:00:00.000Z",
};

function canal(n: number, serverId = SERV_A, name = `canal-${n}`): Canal {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    serverId,
    name,
    kind: "text",
    createdAt: `2026-12-1${n}T10:00:00.000Z`,
  };
}

function responder(status: number, corpo?: unknown): Opcoes {
  return { buscar: async () => new Response(corpo === undefined ? "" : JSON.stringify(corpo), { status }) };
}

const tick = () => new Promise((r) => setImmediate(r));

// Promessa que o teste resolve quando quiser (resposta atrasada).
function adiada<T>() {
  let resolver!: (valor: T) => void;
  const promessa = new Promise<T>((r) => (resolver = r));
  return { promessa, resolver };
}

describe("canais: cliente da API", () => {
  it("GET e POST montam a URL com o UUID e mandam só { name }, sem #", async () => {
    const pedidos: { url: string; init: RequestInit }[] = [];
    const buscar = (async (url: string, init: RequestInit) => {
      pedidos.push({ url, init });
      return init.method === "POST"
        ? Response.json({ channel: canal(1, SERV_A, "# geral 🐸") }, { status: 201 })
        : Response.json({ channels: [] });
    }) as typeof fetch;
    assert.deepEqual(await listarCanais("tok", SERV_A, { buscar }), { ok: true, canais: [] });
    const criado = await criarCanal("tok", SERV_A, "  # geral 🐸  ", { buscar });
    assert.deepEqual(criado, { ok: true, canal: canal(1, SERV_A, "# geral 🐸") });
    assert.equal(pedidos[0].url, `http://127.0.0.1:3000/servers/${SERV_A}/channels`);
    assert.equal(pedidos[1].init.body, JSON.stringify({ name: "# geral 🐸" }));
    assert.equal(new Headers(pedidos[1].init.headers).get("Authorization"), "Bearer tok");
    assert.ok(!pedidos.some((p) => p.url.includes("tok")));
  });

  it("recusa serverId que não é UUID antes do fetch", async () => {
    let chamadas = 0;
    const op = {
      buscar: (async () => {
        chamadas++;
        return Response.json({});
      }) as typeof fetch,
    };
    for (const id of ["", "../auth/me", `${SERV_A}/x`, `${SERV_A}?`]) {
      assert.equal((await listarCanais("t", id, op)).ok, false);
      assert.equal((await criarCanal("t", id, "geral", op)).ok, false);
    }
    assert.equal(chamadas, 0);
  });

  it("mantém a ordem da API e descarta campos extras", async () => {
    const lista = [canal(3), canal(1), canal(2)];
    const r = await listarCanais("t", SERV_A, responder(200, { channels: lista.map((c) => ({ ...c, ownerId: "x" })) }));
    assert.deepEqual(r, { ok: true, canais: lista });
  });

  it("recusa a lista inteira com canal inválido, de outro servidor ou ID repetido", async () => {
    const invalidas: unknown[] = [
      { channels: [canal(1), { ...canal(2), serverId: SERV_B }] },
      { channels: [canal(1), canal(1)] },
      { channels: [{ ...canal(1), id: "x" }] },
      { channels: [{ ...canal(1), name: " geral" }] },
      { channels: [{ ...canal(1), name: "a".repeat(65) }] },
      { channels: [{ ...canal(1), name: "linha\nquebrada" }] },
      { channels: [{ ...canal(1), name: "" }] },
      { channels: [{ ...canal(1), createdAt: "2026-02-31T10:00:00.000Z" }] },
      { channels: [{ ...canal(1), serverId: undefined }] },
      { channels: {} },
      [],
      null,
    ];
    for (const corpo of invalidas) {
      assert.deepEqual(
        await listarCanais("t", SERV_A, responder(200, corpo)),
        { ok: false, falha: { tipo: "resposta-inesperada" } },
        JSON.stringify(corpo),
      );
    }
    // Criação também confere o servidor e o status.
    assert.equal((await criarCanal("t", SERV_A, "geral", responder(201, { channel: canal(1, SERV_B) }))).ok, false);
    assert.equal((await criarCanal("t", SERV_A, "geral", responder(200, { channel: canal(1) }))).ok, false);
  });

  it("aceita 64 pontos de código com emoji e traduz os status", async () => {
    const nome = "🐸".repeat(64);
    assert.equal((await listarCanais("t", SERV_A, responder(200, { channels: [canal(1, SERV_A, nome)] }))).ok, true);
    assert.deepEqual(await criarCanal("t", SERV_A, "x", responder(409, { erro: "" })), {
      ok: false,
      falha: { tipo: "nome-indisponivel" },
    });
    assert.deepEqual(await criarCanal("t", SERV_A, "x", responder(404)), {
      ok: false,
      falha: { tipo: "nao-encontrado" },
    });
    assert.deepEqual(await listarCanais("t", SERV_A, responder(404)), { ok: false, falha: { tipo: "nao-encontrado" } });
    assert.deepEqual(await listarCanais("t", SERV_A, responder(401)), {
      ok: false,
      falha: { tipo: "sessao-invalida" },
    });
    assert.deepEqual(await criarCanal("t", SERV_A, "x", responder(500)), {
      ok: false,
      falha: { tipo: "erro-servidor" },
    });
  });
});

describe("canais: texto do formulário", () => {
  it("usa as regras compartilhadas e conta pontos de código", () => {
    assert.equal(problemaDoNomeDoCanal("   "), "Digite um nome para o canal.");
    assert.equal(problemaDoNomeDoCanal("🐸".repeat(64)), null);
    assert.match(problemaDoNomeDoCanal("🐸".repeat(65)) ?? "", /de 1 a 64/);
    assert.match(problemaDoNomeDoCanal("a\nb") ?? "", /quebras de linha/);
    assert.equal(problemaDoNomeDoCanal("# Geral"), null);
    assert.equal(contarCaracteres("  👩‍👩‍👧 "), 5);
  });
});

// Gerenciador com sessão confirmada e API de canais simulada.
async function abrir(op: Partial<OpcoesSessao>, conta = CONTA_A) {
  const motivos: MotivoFim[] = [];
  const g = new GerenciadorSessao({
    consultar: async (token) => ({ ok: true, usuario: token === "tok-b" ? CONTA_B : CONTA_A }),
    consultarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    alterarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    listarServidores: async () => ({ ok: true, servidores: [] }),
    relogio: { agora: () => 1000, agendar: () => null, cancelar: () => {} },
    aoEncerrar: (motivo) => motivos.push(motivo),
    ...op,
  });
  g.iniciar({ token: conta === CONTA_B ? "tok-b" : "tok-a", expiraEm: 10_000_000, usuario: conta });
  await tick();
  assert.equal(g.estado().fase, "ativa");
  return { g, motivos };
}

describe("canais: gerenciador", () => {
  it("lista vazia, uma leitura por abertura e atualização manual", async () => {
    let leituras = 0;
    const { g } = await abrir({
      listarCanais: async () => {
        leituras++;
        return { ok: true, canais: [] };
      },
    });
    g.abrirCanais(SERV_A);
    g.abrirCanais(SERV_A); // StrictMode ou clique repetido no mesmo servidor
    assert.deepEqual(g.canais(), { fase: "carregando", serverId: SERV_A, incerto: false });
    await tick();
    assert.deepEqual(g.canais(), { fase: "pronto", serverId: SERV_A, canais: [], lendo: false, incerto: false });
    g.abrirCanais(SERV_A);
    assert.equal(leituras, 1);
    g.carregarCanais(SERV_A);
    assert.deepEqual(
      g.canais(),
      { fase: "pronto", serverId: SERV_A, canais: [], lendo: true, incerto: false },
      "a lista continua na tela",
    );
    await tick();
    assert.equal(leituras, 2);
  });

  it("A, B, A: respostas antigas são ignoradas e a troca apaga a lista anterior", async () => {
    const pendentes: { serverId: string; resposta: ReturnType<typeof adiada<ResultadoCanais>> }[] = [];
    const { g } = await abrir({
      listarCanais: (_t, serverId) => {
        const resposta = adiada<ResultadoCanais>();
        pendentes.push({ serverId, resposta });
        return resposta.promessa;
      },
    });
    g.abrirCanais(SERV_A);
    g.abrirCanais(SERV_B);
    assert.deepEqual(g.canais(), { fase: "carregando", serverId: SERV_B, incerto: false });
    g.abrirCanais(SERV_A);
    // Chegam fora de ordem: a primeira leitura de A e a de B não valem mais.
    pendentes[0].resposta.resolver({ ok: true, canais: [canal(1)] });
    pendentes[1].resposta.resolver({ ok: true, canais: [canal(2, SERV_B)] });
    await tick();
    assert.deepEqual(g.canais(), { fase: "carregando", serverId: SERV_A, incerto: false });
    pendentes[2].resposta.resolver({ ok: true, canais: [canal(3)] });
    await tick();
    assert.deepEqual(g.canais(), {
      fase: "pronto",
      serverId: SERV_A,
      canais: [canal(3)],
      lendo: false,
      incerto: false,
    });
    g.fecharCanais();
    assert.deepEqual(g.canais(), { fase: "vazio" });
  });

  it("leitura antiga não apaga a criação confirmada; o canal aparece uma vez", async () => {
    const leitura = adiada<ResultadoCanais>();
    let primeira = true;
    const { g } = await abrir({
      listarCanais: async () => {
        if (!primeira) return leitura.promessa;
        primeira = false;
        return { ok: true, canais: [canal(1)] };
      },
      criarCanal: async (_t, serverId, nome) => ({ ok: true, canal: canal(2, serverId, nome) }),
    });
    g.abrirCanais(SERV_A);
    await tick();
    g.carregarCanais(SERV_A); // atualização que ficará atrasada, sem o canal novo
    const r = await g.criarCanal(SERV_A, "novo");
    assert.equal(r.tipo, "criado");
    leitura.resolver({ ok: true, canais: [canal(1)] });
    await tick();
    const estado = g.canais();
    assert.ok(estado.fase === "pronto");
    assert.deepEqual(
      estado.canais.map((c) => c.name),
      ["canal-1", "novo"],
    );
  });

  it("clique duplo envia um POST só, mesmo com a resposta atrasada", async () => {
    let posts = 0;
    const resposta = adiada<ResultadoCanal>();
    const { g } = await abrir({
      listarCanais: async () => ({ ok: true, canais: [] }),
      criarCanal: () => {
        posts++;
        return resposta.promessa;
      },
    });
    g.abrirCanais(SERV_A);
    await tick();
    const primeiro = g.criarCanal(SERV_A, "geral");
    assert.deepEqual(await g.criarCanal(SERV_A, "geral"), { tipo: "ocupado" });
    resposta.resolver({ ok: true, canal: canal(1, SERV_A, "geral") });
    assert.equal((await primeiro).tipo, "criado");
    assert.equal(posts, 1);
  });

  it("conflito, recusa e 404 (membro ou servidor sumido)", async () => {
    let status: ResultadoCanal = { ok: false, falha: { tipo: "nome-indisponivel" } };
    const { g } = await abrir({ listarCanais: async () => ({ ok: true, canais: [] }), criarCanal: async () => status });
    g.abrirCanais(SERV_A);
    await tick();
    assert.deepEqual(await g.criarCanal(SERV_A, "geral"), { tipo: "conflito" });
    status = { ok: false, falha: { tipo: "dados-invalidos" } };
    assert.deepEqual(await g.criarCanal(SERV_A, "geral"), { tipo: "recusado" });
    status = { ok: false, falha: { tipo: "nao-encontrado" } };
    assert.deepEqual(await g.criarCanal(SERV_A, "geral"), { tipo: "nao-encontrado" });
    assert.deepEqual(g.canais(), { fase: "sem-acesso", serverId: SERV_A, incerto: false });
  });

  it("criação incerta: bloqueia até uma atualização bem-sucedida, mesmo se a primeira falhar", async () => {
    let posts = 0;
    let leitura: ResultadoCanais = { ok: true, canais: [] };
    const { g } = await abrir({
      listarCanais: async () => leitura,
      criarCanal: async () => {
        posts++;
        return { ok: false, falha: { tipo: "tempo-esgotado" } };
      },
    });
    g.abrirCanais(SERV_A);
    await tick();
    assert.deepEqual(await g.criarCanal(SERV_A, "geral"), { tipo: "incerto" });
    assert.deepEqual(g.canais(), { fase: "pronto", serverId: SERV_A, canais: [], lendo: false, incerto: true });
    assert.deepEqual(await g.criarCanal(SERV_A, "geral"), { tipo: "incerto" }, "sem novo POST");
    assert.equal(posts, 1);

    leitura = { ok: false, falha: { tipo: "sem-conexao" } };
    g.carregarCanais(SERV_A);
    await tick();
    assert.deepEqual(g.canais(), { fase: "falha", serverId: SERV_A, incerto: true });
    assert.deepEqual(await g.criarCanal(SERV_A, "geral"), { tipo: "incerto" });

    // Trocar de servidor e voltar não libera sem leitura.
    leitura = { ok: true, canais: [canal(1, SERV_A, "geral")] };
    g.abrirCanais(SERV_B);
    assert.deepEqual(await g.criarCanal(SERV_A, "geral"), { tipo: "incerto" });
    await tick();
    g.abrirCanais(SERV_A);
    await tick();
    assert.deepEqual(g.canais(), {
      fase: "pronto",
      serverId: SERV_A,
      canais: [canal(1, SERV_A, "geral")],
      lendo: false,
      incerto: false,
    });
    assert.deepEqual(await g.criarCanal(SERV_A, "outro"), { tipo: "incerto" }, "o POST seguinte volta a ser enviado");
    assert.equal(posts, 2);
  });

  it("sessão recusada na leitura ou na criação encerra e apaga os canais", async () => {
    const { g, motivos } = await abrir({
      listarCanais: async () => ({ ok: true, canais: [canal(1)] }),
      criarCanal: async () => ({ ok: false, falha: { tipo: "sessao-invalida" } }),
    });
    g.abrirCanais(SERV_A);
    await tick();
    assert.deepEqual(await g.criarCanal(SERV_A, "geral"), { tipo: "encerrada" });
    assert.deepEqual(motivos, ["recusada"]);
    assert.deepEqual(g.canais(), { fase: "vazio" });

    const outra = await abrir({ listarCanais: async () => ({ ok: false, falha: { tipo: "sessao-invalida" } }) });
    outra.g.abrirCanais(SERV_A);
    await tick();
    assert.deepEqual(outra.motivos, ["recusada"]);
    assert.deepEqual(outra.g.canais(), { fase: "vazio" });
  });

  it("troca de conta: apaga a lista, a incerteza e ignora a resposta atrasada da anterior", async () => {
    const atrasada = adiada<ResultadoCanais>();
    const tokens: string[] = [];
    const { g } = await abrir({
      listarCanais: (token) => {
        tokens.push(token);
        return token === "tok-a" ? atrasada.promessa : Promise.resolve({ ok: true, canais: [] });
      },
      criarCanal: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    });
    g.abrirCanais(SERV_A);
    assert.equal((await g.criarCanal(SERV_A, "x")).tipo, "incerto");
    g.sair();
    assert.deepEqual(g.canais(), { fase: "vazio" });
    g.iniciar({ token: "tok-b", expiraEm: 10_000_000, usuario: CONTA_B });
    await tick();
    g.abrirCanais(SERV_A);
    atrasada.resolver({ ok: true, canais: [canal(1)] });
    await tick();
    assert.deepEqual(g.canais(), { fase: "pronto", serverId: SERV_A, canais: [], lendo: false, incerto: false });
    assert.deepEqual(tokens, ["tok-a", "tok-b"]);
    // A incerteza era da outra conta: a nova envia normalmente (e aqui fica incerta de novo).
    assert.equal((await g.criarCanal(SERV_A, "x")).tipo, "incerto");
    assert.equal((g.canais() as { incerto: boolean }).incerto, true);
  });
});
