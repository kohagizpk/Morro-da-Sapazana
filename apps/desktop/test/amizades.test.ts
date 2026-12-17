// 1.4.2 · Amigos no desktop: cliente HTTP, leitura do @ e gerenciador, com
// respostas simuladas e relógio controlado. Sem rede, porta ou banco.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  enviarSolicitacaoAmizade,
  listarAmigos,
  listarSolicitacoesAmizade,
  responderSolicitacaoAmizade,
  type Opcoes,
  type ResultadoAmigos,
  type ResultadoRevogacao,
  type ResultadoSolicitacaoCriada,
  type ResultadoSolicitacoes,
  type SolicitacaoAmizade,
} from "../src/api.ts";
import { coerentes, lerArroba, textoDaAcao, textoDoPedido, type ResultadoPedirAmizade } from "../src/amizades.ts";
import { GerenciadorSessao, type OpcoesSessao } from "../src/sessao.ts";

const ANA = "00000000-0000-4000-8000-00000000000a";
const BIA = "00000000-0000-4000-8000-00000000000b";
const CAIO = "00000000-0000-4000-8000-00000000000c";
const P1 = "10000000-0000-4000-8000-00000000000a";
const P2 = "10000000-0000-4000-8000-000000000002";
const P3 = "10000000-0000-4000-8000-000000000003";
const createdAt = "2026-12-17T10:00:00.000Z";
const bia = { id: BIA, username: "bia_teste", displayName: "Bia" };
const caio = { id: CAIO, username: "caio_teste", displayName: "Caio" };
const pedido = (id: string, user = bia): SolicitacaoAmizade => ({ id, createdAt, user });

function resposta(status: number, dados?: unknown, cabecalhos: Record<string, string> = {}): Opcoes {
  return {
    buscar: async () =>
      new Response(status === 204 ? null : JSON.stringify(dados), { status, headers: cabecalhos }),
  };
}

describe("API de amizades", () => {
  it("envia só { username } canônico no corpo e o Bearer no cabeçalho, sem @ na URL", async () => {
    let chamadas = 0;
    const r = await enviarSolicitacaoAmizade("token.de.teste", "bia_teste", {
      buscar: async (url, op) => {
        chamadas++;
        assert.equal(String(url).endsWith("/friends/requests"), true);
        assert.equal(String(url).includes("bia"), false);
        assert.equal(op?.method, "POST");
        assert.equal(op?.body, JSON.stringify({ username: "bia_teste" }));
        assert.equal(new Headers(op?.headers).get("Authorization"), "Bearer token.de.teste");
        assert.equal(op?.cache, "no-store");
        assert.equal(op?.redirect, "error");
        assert.equal(op?.credentials, "omit");
        return Response.json({ request: { ...pedido(P1), extra: "x", user: { ...bia, bio: "segredo" } } }, { status: 201 });
      },
    });
    assert.equal(chamadas, 1);
    assert.deepEqual(r, { ok: true, solicitacao: pedido(P1) });
  });

  it("recusa @ fora do formato canônico antes do fetch", async () => {
    let chamadas = 0;
    const op = { buscar: async () => { chamadas++; return Response.json({}); } };
    for (const nome of ["@bia_teste", "Bia_teste", " bia_teste", "", "b"]) {
      assert.deepEqual(await enviarSolicitacaoAmizade("t", nome, op), { ok: false, falha: { tipo: "dados-invalidos" } });
    }
    assert.equal(chamadas, 0);
  });

  it("distingue os status do envio e confere a pessoa da resposta", async () => {
    const casos: [number, string][] = [[400, "dados-invalidos"], [401, "sessao-invalida"], [403, "cota"], [404, "nao-encontrado"], [409, "conflito"], [500, "erro-servidor"]];
    for (const [status, tipo] of casos) {
      const r = await enviarSolicitacaoAmizade("t", "bia_teste", resposta(status, { erro: "texto cru da API" }));
      assert.equal(!r.ok && r.falha.tipo, tipo, String(status));
    }
    assert.deepEqual(await enviarSolicitacaoAmizade("t", "bia_teste", resposta(429, {}, { "Retry-After": "120" })), {
      ok: false,
      falha: { tipo: "limite", segundos: 120 },
    });
    // 201 de outra pessoa ou com dados quebrados: resposta inesperada.
    for (const request of [pedido(P1, caio), { ...pedido(P1), id: P1.toUpperCase() }, { ...pedido(P1), createdAt: "ontem" }]) {
      const r = await enviarSolicitacaoAmizade("t", "bia_teste", resposta(201, { request }));
      assert.equal(!r.ok && r.falha.tipo, "resposta-inesperada");
    }
    // 200 não é o sucesso do contrato.
    assert.equal((await enviarSolicitacaoAmizade("t", "bia_teste", resposta(200, { request: pedido(P1) }))).ok, false);
  });

  it("ações usam o id da solicitação, corpo {} e aceitam 204 sem corpo", async () => {
    for (const acao of ["accept", "decline", "cancel"] as const) {
      const r = await responderSolicitacaoAmizade("t", P1, acao, {
        buscar: async (url, op) => {
          assert.equal(String(url).endsWith(`/friends/requests/${P1}/${acao}`), true);
          assert.equal(op?.body, "{}");
          assert.equal(new Headers(op?.headers).get("Content-Type"), "application/json");
          return new Response(null, { status: 204 });
        },
      });
      assert.deepEqual(r, { ok: true });
    }
    assert.deepEqual(await responderSolicitacaoAmizade("t", P1, "accept", resposta(404)), { ok: false, falha: { tipo: "nao-encontrado" } });
    assert.deepEqual(await responderSolicitacaoAmizade("t", P1, "accept", resposta(401)), { ok: false, falha: { tipo: "sessao-invalida" } });
    assert.equal((await responderSolicitacaoAmizade("t", P1, "accept", resposta(200, {}))).ok, false);
  });

  it("recusa id inválido ou ação desconhecida antes do fetch", async () => {
    let chamadas = 0;
    const op = { buscar: async () => { chamadas++; return new Response(null, { status: 204 }); } };
    await responderSolicitacaoAmizade("t", P1.toUpperCase(), "accept", op);
    await responderSolicitacaoAmizade("t", "../servers", "cancel", op);
    await responderSolicitacaoAmizade("t", P1, "remove" as "accept", op);
    assert.equal(chamadas, 0);
  });

  it("valida as listas inteiras e não copia campos a mais", async () => {
    const amizade = { id: P1, since: createdAt, user: bia };
    assert.deepEqual(await listarAmigos("t", resposta(200, { friends: [{ ...amizade, bio: "x" }] })), { ok: true, amigos: [amizade] });
    assert.deepEqual(
      await listarSolicitacoesAmizade("t", resposta(200, { incoming: [pedido(P1)], outgoing: [pedido(P2, caio)] })),
      { ok: true, solicitacoes: { incoming: [pedido(P1)], outgoing: [pedido(P2, caio)] } },
    );
    const invalidas = [
      { incoming: [pedido(P1)], outgoing: [pedido(P1, caio)] }, // mesmo id nas duas
      { incoming: [pedido(P1), pedido(P1)], outgoing: [] },
      { incoming: [{ ...pedido(P1), user: { ...bia, username: "Bia" } }], outgoing: [] },
      { incoming: [{ ...pedido(P1), user: { ...bia, displayName: " Bia" } }], outgoing: [] },
      { incoming: [{ ...pedido(P1), user: { ...bia, displayName: "" } }], outgoing: [] },
      { incoming: [{ ...pedido(P1), user: { ...bia, id: "1" } }], outgoing: [] },
      { incoming: [{ ...pedido(P1), createdAt: "2026-02-31T10:00:00.000Z" }], outgoing: [] },
      { incoming: [] },
      { incoming: null, outgoing: [] },
      [],
    ];
    for (const corpo of invalidas) {
      const r = await listarSolicitacoesAmizade("t", resposta(200, corpo));
      assert.equal(!r.ok && r.falha.tipo, "resposta-inesperada", JSON.stringify(corpo));
    }
    for (const corpo of [{ friends: [{ ...amizade, since: "x" }] }, { friends: [amizade, amizade] }, { friends: {} }, {}]) {
      assert.equal((await listarAmigos("t", resposta(200, corpo))).ok, false);
    }
    assert.deepEqual(await listarAmigos("t", resposta(401)), { ok: false, falha: { tipo: "sessao-invalida" } });
  });
});

describe("leitura do @", () => {
  it("aceita com ou sem um @ inicial e devolve o nome canônico", () => {
    for (const digitado of ["bia_teste", "@bia_teste", "  @Bia_Teste  ", "BIA_TESTE"]) {
      assert.deepEqual(lerArroba(digitado), { username: "bia_teste" }, digitado);
    }
  });
  it("recusa espaço depois do @, @ repetido, Kelvin, acentos e tamanho", () => {
    const casos: [string, string][] = [
      ["@ bia_teste", "espaco"],
      ["@@bia_teste", "arroba"],
      ["@", "vazio"],
      ["   ", "vazio"],
      ["\u212Aai_teste", "caracteres"],
      ["bía_teste", "caracteres"],
      ["bia teste", "caracteres"],
      ["bia@teste", "caracteres"],
      ["ab", "tamanho"],
      ["a".repeat(33), "tamanho"],
    ];
    for (const [digitado, problema] of casos) assert.deepEqual(lerArroba(digitado), { problema }, digitado);
  });
});

describe("listas coerentes", () => {
  it("tira das pendentes o pedido que já virou amizade e recusa a própria conta", () => {
    const amigos = [{ id: P1, since: createdAt, user: bia }];
    assert.deepEqual(coerentes(amigos, { incoming: [pedido(P1)], outgoing: [pedido(P2, caio)] }, ANA), {
      amigos,
      recebidas: [],
      enviadas: [pedido(P2, caio)],
    });
    assert.equal(coerentes([], { incoming: [pedido(P1, { ...bia, id: ANA })], outgoing: [] }, ANA), null);
  });
});

describe("textos em português", () => {
  it("diferencia 404 do envio e da ação e nunca repete texto cru", () => {
    const envio = textoDoPedido({ tipo: "nao-encontrada" });
    const acao = textoDaAcao({ tipo: "resolvida" });
    assert.ok(envio && acao && envio !== acao);
    const tipos: ResultadoPedirAmizade[] = [
      { tipo: "si-mesma" }, { tipo: "conflito" }, { tipo: "cota" }, { tipo: "recusado" }, { tipo: "incerto" },
      { tipo: "conferir" }, { tipo: "indisponivel" }, { tipo: "limite", ate: null },
    ];
    for (const r of tipos) assert.match(textoDoPedido(r) ?? "", /^[A-ZÀ-Ú].+\.$/);
    assert.equal(textoDoPedido({ tipo: "limite", ate: 5000 }), null, "a contagem regressiva aparece na tela");
  });
});

// ── Gerenciador (pela sessão) ───────────────────────────────────────────────

type Adiada<T> = { promessa: Promise<T>; resolver: (valor: T) => void };
function adiar<T>(): Adiada<T> {
  let resolver!: (valor: T) => void;
  const promessa = new Promise<T>((r) => { resolver = r; });
  return { promessa, resolver };
}
const passo = () => new Promise((r) => setTimeout(r, 0));

let agora = 0;
const usuario = (id: string, username: string) => ({ id, username, createdAt });

async function abrir(op: Partial<OpcoesSessao>, conta = usuario(ANA, "ana_teste")) {
  agora = 1000;
  const g = new GerenciadorSessao({
    consultar: async (token) => ({ ok: true, usuario: token === CAIO ? usuario(CAIO, "caio_teste") : conta }),
    consultarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    alterarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    listarServidores: async () => ({ ok: true, servidores: [] }),
    listarAmigos: async () => ({ ok: true, amigos: [] }),
    listarSolicitacoesAmizade: async () => ({ ok: true, solicitacoes: { incoming: [], outgoing: [] } }),
    relogio: { agora: () => agora, agendar: () => null, cancelar: () => {} },
    ...op,
  });
  await entrar(g, conta);
  return g;
}
async function entrar(g: GerenciadorSessao, conta = usuario(ANA, "ana_teste")) {
  g.iniciar({ usuario: conta, token: conta.id, expiraEm: agora + 900_000 });
  await passo();
}

describe("gerenciador de amizades", () => {
  it("não lê nada ao entrar; abrir duas vezes (StrictMode) faz uma leitura de cada lista", async () => {
    let amigos = 0;
    let pendentes = 0;
    const g = await abrir({
      listarAmigos: async () => { amigos++; return { ok: true, amigos: [] }; },
      listarSolicitacoesAmizade: async () => {
        pendentes++;
        return { ok: true, solicitacoes: { incoming: [pedido(P1)], outgoing: [] } };
      },
    });
    assert.equal(amigos + pendentes, 0, "o chat não espera por amizades ao abrir o app");
    g.amizades.abrir();
    g.amizades.abrir();
    assert.equal(g.amizades.estado().fase, "carregando");
    await passo();
    assert.deepEqual([amigos, pendentes], [1, 1]);
    assert.deepEqual(g.amizades.estado().recebidas, [pedido(P1)]);
    assert.equal(g.amizades.estado().fase, "pronto");
  });

  it("bloqueia o pedido para si sem enviar e envia só o nome canônico", async () => {
    const enviados: string[] = [];
    const g = await abrir({
      enviarSolicitacaoAmizade: async (_t, username) => {
        enviados.push(username);
        return { ok: true, solicitacao: pedido(P1) };
      },
    });
    assert.equal((await g.amizades.enviar("  @ANA_teste ")).tipo, "si-mesma");
    assert.equal((await g.amizades.enviar("@ bia")).tipo, "invalido");
    assert.equal((await g.amizades.enviar("@Bia_Teste")).tipo, "enviada");
    assert.deepEqual(enviados, ["bia_teste"]);
    assert.deepEqual(g.amizades.estado().enviadas, [pedido(P1)], "aparece em Enviadas antes da releitura");
  });

  it("clique duplo envia um POST só; ações na mesma solicitação também", async () => {
    const envio = adiar<ResultadoSolicitacaoCriada>();
    const acao = adiar<ResultadoRevogacao>();
    let posts = 0;
    let acoes = 0;
    const g = await abrir({
      enviarSolicitacaoAmizade: () => { posts++; return envio.promessa; },
      responderSolicitacaoAmizade: () => { acoes++; return acao.promessa; },
      listarSolicitacoesAmizade: async () => ({ ok: true, solicitacoes: { incoming: [pedido(P2, caio)], outgoing: [] } }),
    });
    g.amizades.abrir();
    await passo();
    const primeiro = g.amizades.enviar("bia_teste");
    assert.equal((await g.amizades.enviar("bia_teste")).tipo, "ocupado");
    assert.equal(g.amizades.estado().enviando, true);
    const aceitar = g.amizades.responder(P2, "accept");
    assert.equal((await g.amizades.responder(P2, "decline")).tipo, "ocupado");
    assert.deepEqual(g.amizades.estado().agindo, [P2]);
    envio.resolver({ ok: true, solicitacao: pedido(P1) });
    acao.resolver({ ok: true });
    assert.equal((await primeiro).tipo, "enviada");
    assert.equal((await aceitar).tipo, "feito");
    assert.deepEqual([posts, acoes], [1, 1]);
  });

  it("resultado incerto trava envios e ações até uma leitura posterior dar certo", async () => {
    let posts = 0;
    let leituras = 0;
    const lenta = adiar<ResultadoAmigos>();
    const g = await abrir({
      enviarSolicitacaoAmizade: async () => { posts++; return { ok: false, falha: { tipo: "tempo-esgotado" } }; },
      responderSolicitacaoAmizade: async () => { throw new Error("não deveria agir"); },
      listarAmigos: () => (++leituras === 1 ? lenta.promessa : Promise.resolve({ ok: true, amigos: [] })),
    });
    g.amizades.abrir(); // leitura começa ANTES do envio incerto
    assert.equal((await g.amizades.enviar("bia_teste")).tipo, "incerto");
    assert.equal(g.amizades.estado().conferir, true);
    lenta.resolver({ ok: true, amigos: [] });
    await passo();
    assert.equal(g.amizades.estado().conferir, true, "leitura iniciada antes não conta como conferência");
    assert.equal((await g.amizades.enviar("bia_teste")).tipo, "conferir");
    assert.equal((await g.amizades.responder(P1, "accept")).tipo, "conferir");
    assert.equal(posts, 1, "nunca repete o POST sozinho");
    g.amizades.atualizar();
    await passo();
    assert.equal(g.amizades.estado().conferir, false);
  });

  it("429 com Retry-After vale só para o envio desta conta", async () => {
    let posts = 0;
    const g = await abrir({
      enviarSolicitacaoAmizade: async () => { posts++; return { ok: false, falha: { tipo: "limite", segundos: 60 } }; },
      responderSolicitacaoAmizade: async () => ({ ok: true }),
    });
    assert.deepEqual(await g.amizades.enviar("bia_teste"), { tipo: "limite", ate: 61_000 });
    assert.deepEqual(await g.amizades.enviar("caio_teste"), { tipo: "limite", ate: 61_000 });
    assert.equal(posts, 1);
    assert.equal((await g.amizades.responder(P1, "cancel")).tipo, "feito", "outras funções seguem livres");
    await entrar(g, usuario(CAIO, "caio_teste"));
    assert.equal(g.amizades.bloqueio(), null, "outra conta não herda o bloqueio");
    await g.amizades.enviar("bia_teste");
    assert.equal(posts, 2);
    await entrar(g);
    assert.equal(g.amizades.bloqueio(), 61_000, "o bloqueio volta com a conta");
    agora = 61_000;
    await g.amizades.enviar("bia_teste");
    assert.equal(posts, 3, "terminado o prazo, envia de novo");
  });

  it("404, 409 e 403 do envio; 404 da ação sincroniza", async () => {
    const falhas: ResultadoSolicitacaoCriada[] = [
      { ok: false, falha: { tipo: "nao-encontrado" } },
      { ok: false, falha: { tipo: "conflito" } },
      { ok: false, falha: { tipo: "cota" } },
      { ok: false, falha: { tipo: "dados-invalidos" } },
    ];
    let leituras = 0;
    let pendentes: SolicitacaoAmizade[] = [pedido(P1), pedido(P2, caio)];
    const g = await abrir({
      enviarSolicitacaoAmizade: async () => falhas.shift() ?? { ok: false, falha: { tipo: "erro-servidor" } },
      responderSolicitacaoAmizade: async () => ({ ok: false, falha: { tipo: "nao-encontrado" } }),
      listarSolicitacoesAmizade: async () => {
        leituras++;
        return { ok: true, solicitacoes: { incoming: pendentes, outgoing: [] } };
      },
    });
    g.amizades.abrir();
    await passo();
    const tipos = [];
    for (let i = 0; i < 4; i++) tipos.push((await g.amizades.enviar("bia_teste")).tipo);
    assert.deepEqual(tipos, ["nao-encontrada", "conflito", "cota", "recusado"]);
    await passo();
    assert.equal(leituras, 2, "o 409 relê as listas, sem aceite automático");
    pendentes = [pedido(P2, caio)];
    assert.equal((await g.amizades.responder(P1, "accept")).tipo, "resolvida");
    assert.deepEqual(g.amizades.estado().recebidas, [pedido(P2, caio)], "a linha some na hora");
    await passo();
    assert.equal(leituras, 3);
    assert.equal(g.amizades.estado().conferir, false);
  });

  it("leitura antiga não traz de volta o pedido resolvido", async () => {
    const antiga = adiar<ResultadoSolicitacoes>();
    let leituras = 0;
    const g = await abrir({
      listarSolicitacoesAmizade: () =>
        ++leituras === 2 ? antiga.promessa : Promise.resolve({ ok: true, solicitacoes: { incoming: leituras === 1 ? [pedido(P1)] : [], outgoing: [] } }),
      responderSolicitacaoAmizade: async () => ({ ok: true }),
    });
    g.amizades.abrir();
    await passo();
    g.amizades.atualizar(); // leitura 2, ainda com o pedido, fica pendurada
    assert.equal((await g.amizades.responder(P1, "decline")).tipo, "feito");
    antiga.resolver({ ok: true, solicitacoes: { incoming: [pedido(P1)], outgoing: [] } });
    await passo();
    assert.deepEqual(g.amizades.estado().recebidas, []);
    assert.equal(leituras, 3);
  });

  it("falha numa das listas mantém as anteriores; dados com a própria conta são recusados", async () => {
    let modo: "ok" | "falha" | "propria" = "ok";
    const g = await abrir({
      listarAmigos: async () =>
        modo === "falha"
          ? { ok: false, falha: { tipo: "sem-conexao" } }
          : { ok: true, amigos: [{ id: P3, since: createdAt, user: modo === "propria" ? { ...bia, id: ANA } : bia }] },
    });
    g.amizades.abrir();
    await passo();
    assert.equal(g.amizades.estado().amigos.length, 1);
    modo = "falha";
    g.amizades.atualizar();
    assert.equal(g.amizades.estado().lendo, true);
    await passo();
    assert.equal(g.amizades.estado().falhaLeitura, true);
    assert.equal(g.amizades.estado().amigos.length, 1);
    modo = "propria";
    g.amizades.atualizar();
    await passo();
    assert.equal(g.amizades.estado().falhaLeitura, true);
    assert.equal(g.amizades.estado().amigos[0].user.id, BIA);
  });

  it("401 numa ação encerra a sessão e apaga as listas", async () => {
    const g = await abrir({
      listarSolicitacoesAmizade: async () => ({ ok: true, solicitacoes: { incoming: [pedido(P1)], outgoing: [] } }),
      responderSolicitacaoAmizade: async () => ({ ok: false, falha: { tipo: "sessao-invalida" } }),
    });
    g.amizades.abrir();
    await passo();
    assert.equal((await g.amizades.responder(P1, "accept")).tipo, "encerrada");
    assert.equal(g.estado().fase, "fora");
    assert.equal(g.amizades.estado().fase, "vazio");
    assert.deepEqual(g.amizades.estado().recebidas, []);
  });

  it("respostas atrasadas de outra conta são ignoradas", async () => {
    const leitura = adiar<ResultadoSolicitacoes>();
    const envio = adiar<ResultadoSolicitacaoCriada>();
    const acao = adiar<ResultadoRevogacao>();
    let primeira = true;
    const g = await abrir({
      listarSolicitacoesAmizade: () => {
        if (primeira) { primeira = false; return leitura.promessa; }
        return Promise.resolve({ ok: true, solicitacoes: { incoming: [], outgoing: [] } });
      },
      enviarSolicitacaoAmizade: () => envio.promessa,
      responderSolicitacaoAmizade: () => acao.promessa,
    });
    g.amizades.abrir();
    const enviando = g.amizades.enviar("bia_teste");
    const agindo = g.amizades.responder(P1, "cancel");
    await entrar(g, usuario(CAIO, "caio_teste")); // troca de conta no meio
    assert.equal(g.amizades.estado().fase, "vazio");
    leitura.resolver({ ok: true, solicitacoes: { incoming: [pedido(P1)], outgoing: [] } });
    envio.resolver({ ok: true, solicitacao: pedido(P2) });
    acao.resolver({ ok: true });
    assert.equal((await enviando).tipo, "encerrada");
    assert.equal((await agindo).tipo, "encerrada");
    await passo();
    const depois = g.amizades.estado();
    assert.deepEqual([depois.fase, depois.recebidas, depois.enviadas, depois.agindo, depois.enviando], ["vazio", [], [], [], false]);
    g.amizades.abrir();
    await passo();
    assert.deepEqual(g.amizades.estado().recebidas, [], "Caio não vê o pedido da Ana");
    g.sair();
    assert.equal(g.amizades.estado().fase, "vazio");
  });

  it("perda de resposta numa ação é incerta e nada é repetido", async () => {
    let acoes = 0;
    const g = await abrir({
      listarSolicitacoesAmizade: async () => ({ ok: true, solicitacoes: { incoming: [pedido(P1)], outgoing: [] } }),
      responderSolicitacaoAmizade: async () => { acoes++; throw new TypeError("rede caiu"); },
    });
    g.amizades.abrir();
    await passo();
    assert.equal((await g.amizades.responder(P1, "accept")).tipo, "incerto");
    assert.deepEqual(g.amizades.estado().recebidas, [pedido(P1)], "a linha continua até conferir");
    assert.equal((await g.amizades.responder(P1, "accept")).tipo, "conferir");
    assert.equal(acoes, 1);
  });
});
