// 1.3.3b · Conversa no desktop: cliente da API de mensagens e estado da
// conversa com um servidor simulado em memória. Nada de rede real, dados fictícios.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  enviarMensagem,
  listarMensagens,
  type Mensagem,
  type NovaMensagem,
  type Opcoes,
  type ResultadoEnvioMensagem,
  type ResultadoMensagens,
  type Usuario,
} from "../src/api.ts";
import { juntarRecentes, mensagensAgrupadas, type Conversa } from "../src/conversa.ts";
import { GerenciadorSessao, type MotivoFim, type OpcoesSessao } from "../src/sessao.ts";

const SERV_A = "00000000-0000-4000-8000-00000000000a";
const SERV_B = "00000000-0000-4000-8000-00000000000b";
const CANAL_1 = "00000000-0000-4000-8000-0000000000c1";
const CANAL_2 = "00000000-0000-4000-8000-0000000000c2";
const MESMA_HORA = "2026-12-17T12:00:00.000Z";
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

const tick = () => new Promise((r) => setImmediate(r));
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function adiada<T>() {
  let resolver!: (valor: T) => void;
  const promessa = new Promise<T>((r) => (resolver = r));
  return { promessa, resolver };
}

function mensagem(n: number, autor: Usuario = CONTA_B, text = `mensagem ${n}`, channelId = CANAL_1): Mensagem {
  return {
    id: uuid(n),
    channelId,
    createdAt: MESMA_HORA,
    text,
    author: { id: autor.id, username: autor.username, displayName: autor.username },
  };
}

function responder(status: number, corpo?: unknown, cabecalhos?: Record<string, string>): Opcoes {
  return {
    buscar: async () => new Response(corpo === undefined ? "" : JSON.stringify(corpo), { status, headers: cabecalhos }),
  };
}

describe("mensagens: cliente da API", () => {
  it("GET e POST: URL só com UUIDs, before como cursor, corpo exatamente { text, clientMessageId }", async () => {
    const pedidos: { url: string; init: RequestInit }[] = [];
    const buscar = (async (url: string, init: RequestInit) => {
      pedidos.push({ url, init });
      if (init.method === "POST")
        return Response.json({ message: mensagem(1, CONTA_A, " <b>oi</b>\n\n  🐸 ") }, { status: 201 });
      return Response.json({ messages: [mensagem(2)], nextCursor: uuid(2) });
    }) as typeof fetch;
    const pagina = await listarMensagens("tok", SERV_A, CANAL_1, uuid(9), { buscar });
    assert.deepEqual(pagina, { ok: true, pagina: { messages: [mensagem(2)], nextCursor: uuid(2) } });
    const nova: NovaMensagem = { text: " <b>oi</b>\n\n  🐸 ", clientMessageId: uuid(77) };
    const enviada = await enviarMensagem("tok", SERV_A, CANAL_1, nova, { buscar });
    assert.deepEqual(enviada, { ok: true, mensagem: mensagem(1, CONTA_A, " <b>oi</b>\n\n  🐸 "), criada: true });
    assert.equal(
      pedidos[0].url,
      `http://127.0.0.1:3000/servers/${SERV_A}/channels/${CANAL_1}/messages?before=${uuid(9)}`,
    );
    assert.equal(pedidos[1].url, `http://127.0.0.1:3000/servers/${SERV_A}/channels/${CANAL_1}/messages`);
    assert.equal(pedidos[1].init.body, JSON.stringify(nova));
    assert.equal(new Headers(pedidos[1].init.headers).get("Authorization"), "Bearer tok");
    assert.ok(!pedidos.some((p) => p.url.includes("tok")));
    await listarMensagens("tok", SERV_A, CANAL_1, null, { buscar });
    assert.ok(pedidos[2].url.endsWith("/messages"), "sem cursor, sem consulta");
  });

  it("recusa IDs e cursor que não são UUID antes do fetch", async () => {
    let chamadas = 0;
    const op = {
      buscar: (async () => {
        chamadas++;
        return Response.json({});
      }) as typeof fetch,
    };
    for (const id of ["", "../auth/me", `${CANAL_1}/x`, `${CANAL_1}?limit=50`, CANAL_1.toUpperCase()]) {
      assert.equal((await listarMensagens("t", id, CANAL_1, null, op)).ok, false);
      assert.equal((await listarMensagens("t", SERV_A, id, null, op)).ok, false);
      assert.equal((await listarMensagens("t", SERV_A, CANAL_1, id, op)).ok, false);
      assert.equal((await enviarMensagem("t", SERV_A, id, { text: "oi", clientMessageId: uuid(1) }, op)).ok, false);
      assert.equal((await enviarMensagem("t", SERV_A, CANAL_1, { text: "oi", clientMessageId: id }, op)).ok, false);
    }
    assert.equal(chamadas, 0);
  });

  it("recusa a página inteira com qualquer desvio e descarta campos extras", async () => {
    const extra = { ...mensagem(1), seq: 7, author: { ...mensagem(1).author, passwordHash: "x" } };
    assert.deepEqual(
      await listarMensagens("t", SERV_A, CANAL_1, null, responder(200, { messages: [extra], nextCursor: null })),
      {
        ok: true,
        pagina: { messages: [mensagem(1)], nextCursor: null },
      },
    );
    const invalidas: unknown[] = [
      { messages: [mensagem(1, CONTA_B, "x", CANAL_2)], nextCursor: null },
      { messages: [mensagem(1), mensagem(1)], nextCursor: null },
      { messages: [mensagem(1), mensagem(2)], nextCursor: uuid(2) },
      { messages: [], nextCursor: uuid(1) },
      { messages: [{ ...mensagem(1), text: "" }], nextCursor: null },
      { messages: [{ ...mensagem(1), text: "a\u0000b" }], nextCursor: null },
      { messages: [{ ...mensagem(1), text: "🐸".repeat(2001) }], nextCursor: null },
      { messages: [{ ...mensagem(1), createdAt: "2026-02-31T10:00:00.000Z" }], nextCursor: null },
      { messages: [{ ...mensagem(1), author: { ...mensagem(1).author, id: "x" } }], nextCursor: null },
      { messages: [{ ...mensagem(1), author: { ...mensagem(1).author, username: "Ana" } }], nextCursor: null },
      { messages: [{ ...mensagem(1), author: { ...mensagem(1).author, displayName: " Ana" } }], nextCursor: null },
      { messages: [mensagem(1)] },
      { messages: {}, nextCursor: null },
      null,
    ];
    for (const corpo of invalidas) {
      assert.deepEqual(
        await listarMensagens("t", SERV_A, CANAL_1, null, responder(200, corpo)),
        { ok: false, falha: { tipo: "resposta-inesperada" } },
        JSON.stringify(corpo),
      );
    }
  });

  it("POST: 200 é repetição, texto ou canal diferentes são resposta inesperada, e os status de erro", async () => {
    const nova = { text: "oi", clientMessageId: uuid(5) };
    const ok = mensagem(1, CONTA_A, "oi");
    assert.deepEqual(await enviarMensagem("t", SERV_A, CANAL_1, nova, responder(200, { message: ok })), {
      ok: true,
      mensagem: ok,
      criada: false,
    });
    for (const corpo of [{ message: { ...ok, text: "oi " } }, { message: { ...ok, channelId: CANAL_2 } }, {}]) {
      assert.deepEqual(await enviarMensagem("t", SERV_A, CANAL_1, nova, responder(201, corpo)), {
        ok: false,
        falha: { tipo: "resposta-inesperada" },
      });
    }
    const casos: [number, unknown][] = [
      [400, { tipo: "dados-invalidos" }],
      [401, { tipo: "sessao-invalida" }],
      [404, { tipo: "nao-encontrado" }],
      [409, { tipo: "conflito" }],
      [413, { tipo: "grande-demais" }],
      [500, { tipo: "erro-servidor" }],
    ];
    for (const [status, falha] of casos) {
      assert.deepEqual(await enviarMensagem("t", SERV_A, CANAL_1, nova, responder(status, { erro: "x" })), {
        ok: false,
        falha,
      });
    }
    assert.deepEqual(
      await enviarMensagem("t", SERV_A, CANAL_1, nova, responder(429, { erro: "x" }, { "Retry-After": "42" })),
      {
        ok: false,
        falha: { tipo: "limite", segundos: 42 },
      },
    );
    assert.deepEqual(
      await listarMensagens("t", SERV_A, CANAL_1, uuid(1), responder(400, { erro: "Cursor inválido." })),
      {
        ok: false,
        falha: { tipo: "dados-invalidos" },
      },
    );
  });
});

describe("mensagens: juntar páginas", () => {
  it("remove mensagens antigas quando a página atual já contém todo o histórico disponível", () => {
    const janela = [mensagem(1), mensagem(2), mensagem(3)];
    const pagina = { messages: [mensagem(2), mensagem(3)], nextCursor: null };
    assert.deepEqual(juntarRecentes(janela, uuid(1), pagina), { mensagens: pagina.messages, cursor: null });
  });

  it("depois de uma mensagem apagada, a página recente começa antes da janela e ainda encaixa", () => {
    const janela = [mensagem(3), mensagem(4), mensagem(5)];
    const pagina = { messages: [mensagem(2), mensagem(3), mensagem(5)], nextCursor: uuid(2) };
    assert.deepEqual(juntarRecentes(janela, uuid(3), pagina), { mensagens: pagina.messages, cursor: uuid(2) });
  });

  it("encaixa a página recente na janela ou recomeça quando há lacuna", () => {
    const janela = [mensagem(1), mensagem(2), mensagem(3)];
    assert.deepEqual(
      juntarRecentes(janela, uuid(1), { messages: [mensagem(2), mensagem(3), mensagem(4)], nextCursor: uuid(2) }),
      {
        mensagens: [mensagem(1), mensagem(2), mensagem(3), mensagem(4)],
        cursor: uuid(1),
      },
    );
    assert.deepEqual(juntarRecentes(janela, uuid(1), { messages: [mensagem(8), mensagem(9)], nextCursor: uuid(8) }), {
      mensagens: [mensagem(8), mensagem(9)],
      cursor: uuid(8),
    });
    assert.deepEqual(juntarRecentes(janela, uuid(1), { messages: [], nextCursor: null }), {
      mensagens: [],
      cursor: null,
    });
  });
});

// Servidor simulado: ordem de inserção, cursor exclusivo, 404 para quem não
// participa, idempotência por conta, canal e clientMessageId.
class ServidorFalso {
  readonly canais = new Map<string, Mensagem[]>();
  readonly gravadas = new Map<string, Mensagem>();
  readonly membros = new Map<string, Set<string>>([
    [SERV_A, new Set([CONTA_A.id, CONTA_B.id])],
    [SERV_B, new Set([CONTA_A.id])],
  ]);
  leituras: { serverId: string; channelId: string; antes: string | null }[] = [];
  envios: NovaMensagem[] = [];
  seq = 1000;
  // Ganchos dos testes.
  aoListar: ((padrao: () => ResultadoMensagens) => Promise<ResultadoMensagens>) | null = null;
  aoEnviar: ((padrao: () => ResultadoEnvioMensagem) => Promise<ResultadoEnvioMensagem>) | null = null;

  conta(token: string): Usuario {
    return token === "tok-b" ? CONTA_B : CONTA_A;
  }

  lista(serverId: string, channelId: string): Mensagem[] {
    const id = `${serverId}/${channelId}`;
    if (!this.canais.has(id)) this.canais.set(id, []);
    return this.canais.get(id) as Mensagem[];
  }

  semear(serverId: string, channelId: string, total: number, autor = CONTA_B): void {
    for (let i = 0; i < total; i++)
      this.lista(serverId, channelId).push(mensagem(++this.seq, autor, `mensagem ${this.seq}`, channelId));
  }

  readonly listar: NonNullable<OpcoesSessao["listarMensagens"]> = (token, serverId, channelId, antes) => {
    this.leituras.push({ serverId, channelId, antes });
    const padrao = (): ResultadoMensagens => {
      if (!this.membros.get(serverId)?.has(this.conta(token).id))
        return { ok: false, falha: { tipo: "nao-encontrado" } };
      const todas = this.lista(serverId, channelId);
      let fim = todas.length;
      if (antes !== null) {
        fim = todas.findIndex((m) => m.id === antes);
        if (fim < 0) return { ok: false, falha: { tipo: "dados-invalidos" } };
      }
      const inicio = Math.max(0, fim - 30);
      const messages = todas.slice(inicio, fim);
      return { ok: true, pagina: { messages, nextCursor: inicio > 0 ? messages[0].id : null } };
    };
    return this.aoListar ? this.aoListar(padrao) : Promise.resolve(padrao());
  };

  readonly enviar: NonNullable<OpcoesSessao["enviarMensagem"]> = (token, serverId, channelId, nova) => {
    this.envios.push(nova);
    const padrao = (): ResultadoEnvioMensagem => {
      const autor = this.conta(token);
      if (!this.membros.get(serverId)?.has(autor.id)) return { ok: false, falha: { tipo: "nao-encontrado" } };
      const chave = `${autor.id}/${channelId}/${nova.clientMessageId}`;
      const antiga = this.gravadas.get(chave);
      if (antiga)
        return antiga.text === nova.text
          ? { ok: true, mensagem: antiga, criada: false }
          : { ok: false, falha: { tipo: "conflito" } };
      const novaMensagem = mensagem(++this.seq, autor, nova.text, channelId);
      this.gravadas.set(chave, novaMensagem);
      this.lista(serverId, channelId).push(novaMensagem);
      return { ok: true, mensagem: novaMensagem, criada: true };
    };
    return this.aoEnviar ? this.aoEnviar(padrao) : Promise.resolve(padrao());
  };
}

async function abrir(
  op: Partial<OpcoesSessao> = {},
  conta = CONTA_A,
  servidor = new ServidorFalso(),
  agora = { valor: 1000 },
) {
  const motivos: MotivoFim[] = [];
  let leiturasDeCanais = 0;
  const g = new GerenciadorSessao({
    consultar: async (token) => ({ ok: true, usuario: token === "tok-b" ? CONTA_B : CONTA_A }),
    consultarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    alterarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    listarServidores: async () => ({ ok: true, servidores: [] }),
    listarCanais: async () => {
      leiturasDeCanais++;
      return { ok: true, canais: [] };
    },
    listarMensagens: servidor.listar,
    enviarMensagem: servidor.enviar,
    relogio: { agora: () => agora.valor, agendar: () => null, cancelar: () => {} },
    aoEncerrar: (motivo) => motivos.push(motivo),
    ...op,
  });
  g.iniciar({ token: conta === CONTA_B ? "tok-b" : "tok-a", expiraEm: 10_000_000, usuario: conta });
  await tick();
  assert.equal(g.estado().fase, "ativa");
  return { g, c: g.conversas, servidor, motivos, agora, canaisLidos: () => leiturasDeCanais };
}

function aberta(g: GerenciadorSessao): Conversa {
  const estado = g.conversas.estado();
  assert.notEqual(estado.fase, "vazio");
  return estado as Conversa;
}
const textos = (g: GerenciadorSessao) => aberta(g).mensagens.map((m) => m.text);

describe("mensagens: fixar, reagir, responder e apagar", () => {
  // Troca o fetch global: estas ações usam o cliente de verdade.
  async function comRede(resposta: (metodo: string, caminho: string) => Response, teste: (pedidos: string[]) => Promise<void>) {
    const original = globalThis.fetch;
    const pedidos: string[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      const caminho = new URL(url).pathname;
      pedidos.push(`${init.method} ${caminho}`);
      assert.equal(init.body, undefined);
      return resposta(init.method as string, caminho);
    }) as typeof fetch;
    try {
      await teste(pedidos);
    } finally {
      globalThis.fetch = original;
    }
  }
  const BASE = `/servers/${SERV_A}/channels/${CANAL_1}/messages`;

  it("a mudança aparece na janela; a apagada some e quem a citava fica sem autor", async () => {
    const { g, c, servidor } = await abrir();
    servidor.semear(SERV_A, CANAL_1, 35);
    const todas = servidor.lista(SERV_A, CANAL_1);
    const [primeira, segunda] = todas.slice(5);
    const citado = { id: primeira.id, author: primeira.author, text: primeira.text };
    todas[34] = { ...todas[34], reply: citado };
    c.abrir(SERV_A, CANAL_1);
    await tick();
    assert.equal(aberta(g).cursor, primeira.id);

    const reagida = { ...segunda, reactions: [{ emoji: "👍", count: 1, me: true }] };
    await comRede(
      (metodo) => (metodo === "PUT" ? Response.json({ message: reagida }) : new Response(null, { status: 204 })),
      async (pedidos) => {
        assert.equal(await c.agir(segunda.id, { tipo: "reagir", emoji: "👍", ligar: true }), null);
        assert.deepEqual(aberta(g).mensagens[1], reagida);
        assert.equal(await c.agir(primeira.id, { tipo: "apagar" }), null);
        assert.deepEqual(pedidos, [`PUT ${BASE}/${segunda.id}/reactions/${encodeURIComponent("👍")}`, `DELETE ${BASE}/${primeira.id}`]);
      },
    );
    assert.equal(aberta(g).mensagens.length, 29);
    assert.equal(aberta(g).cursor, segunda.id);
    assert.deepEqual(aberta(g).mensagens.at(-1)?.reply, { id: primeira.id, author: null, text: "" });
  });

  it("recusa do servidor vira aviso e não muda a janela", async () => {
    const { g, c, servidor } = await abrir();
    servidor.semear(SERV_A, CANAL_1, 2);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    const antes = aberta(g).mensagens;
    await comRede(
      () => Response.json({ erro: "x" }, { status: 409 }),
      async () => assert.match((await c.agir(antes[0].id, { tipo: "fixar", ligar: true })) ?? "", /50 mensagens fixadas/),
    );
    assert.deepEqual(aberta(g).mensagens, antes);
  });

  it("a resposta vai com o id da mensagem citada", async () => {
    const { c, servidor } = await abrir();
    servidor.semear(SERV_A, CANAL_1, 1);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    const id = servidor.lista(SERV_A, CANAL_1)[0].id;
    await c.enviar("resposta", undefined, id);
    assert.equal(servidor.envios[0].replyTo, id);
  });
});

describe("mensagens: estado da conversa", () => {
  it("65 mensagens com o mesmo horário em três páginas, na ordem do servidor e sem repetição", async () => {
    const { g, c, servidor } = await abrir();
    servidor.semear(SERV_A, CANAL_1, 65);
    c.abrir(SERV_A, CANAL_1);
    c.abrir(SERV_A, CANAL_1); // StrictMode: o efeito roda duas vezes
    assert.equal(aberta(g).fase, "carregando");
    await tick();
    assert.equal(servidor.leituras.length, 1);
    const ordem = servidor.lista(SERV_A, CANAL_1).map((m) => m.text);
    assert.deepEqual(textos(g), ordem.slice(35));
    assert.equal(aberta(g).cursor, servidor.lista(SERV_A, CANAL_1)[35].id);
    c.carregarAnteriores();
    c.carregarAnteriores(); // clique duplo: uma leitura só
    await tick();
    assert.deepEqual(textos(g), ordem.slice(5));
    c.carregarAnteriores();
    await tick();
    assert.deepEqual(textos(g), ordem);
    assert.equal(aberta(g).cursor, null);
    assert.equal(new Set(aberta(g).mensagens.map((m) => m.id)).size, 65);
    assert.deepEqual(
      servidor.leituras.map((l) => l.antes),
      [null, servidor.lista(SERV_A, CANAL_1)[35].id, servidor.lista(SERV_A, CANAL_1)[5].id],
    );
    c.carregarAnteriores(); // fim do histórico: nada a pedir
    await tick();
    assert.equal(servidor.leituras.length, 3);
  });

  it("histórico vazio, Atualizar com encaixe e lacuna que recomeça a janela", async () => {
    const { g, c, servidor } = await abrir();
    c.abrir(SERV_A, CANAL_1);
    await tick();
    assert.deepEqual(
      { ...aberta(g), serverId: undefined },
      {
        fase: "pronta",
        serverId: undefined,
        channelId: CANAL_1,
        mensagens: [],
        cursor: null,
        lendo: null,
        falhaLeitura: null,
        confirmadas: [],
        envio: null,
        lacuna: false,
      },
    );
    servidor.semear(SERV_A, CANAL_1, 40);
    c.atualizar();
    await tick();
    assert.equal(aberta(g).mensagens.length, 30);
    // Mais 5: a página recente se encaixa e a janela cresce sem lacuna.
    servidor.semear(SERV_A, CANAL_1, 5);
    c.atualizar();
    await tick();
    assert.deepEqual(
      textos(g),
      servidor
        .lista(SERV_A, CANAL_1)
        .slice(10)
        .map((m) => m.text),
    );
    // Mais 31: não há como ligar os trechos, então a janela volta a ser só a página nova.
    servidor.semear(SERV_A, CANAL_1, 31);
    c.atualizar();
    await tick();
    const todas = servidor.lista(SERV_A, CANAL_1);
    assert.deepEqual(
      textos(g),
      todas.slice(-30).map((m) => m.text),
    );
    assert.equal(aberta(g).cursor, todas.at(-30)?.id);
  });

  it("cursor vencido: aviso, janela preservada e Recarregar recentes", async () => {
    const { g, c, servidor } = await abrir();
    servidor.semear(SERV_A, CANAL_1, 40);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    const antes = textos(g);
    // A retenção apagou as 15 mais antigas, inclusive a do cursor.
    servidor.lista(SERV_A, CANAL_1).splice(0, 15);
    c.carregarAnteriores();
    await tick();
    assert.equal(aberta(g).falhaLeitura, "cursor");
    assert.deepEqual(textos(g), antes);
    c.recarregar();
    await tick();
    assert.equal(aberta(g).falhaLeitura, null);
    assert.deepEqual(
      textos(g),
      servidor.lista(SERV_A, CANAL_1).map((m) => m.text),
    );
    assert.equal(aberta(g).cursor, null);
  });

  it("A, B, A: leituras antigas são canceladas e ignoradas", async () => {
    const servidor = new ServidorFalso();
    servidor.semear(SERV_A, CANAL_1, 2);
    servidor.semear(SERV_A, CANAL_2, 3);
    const respostas: {
      sinal: AbortSignal;
      resposta: ReturnType<typeof adiada<ResultadoMensagens>>;
      padrao: () => ResultadoMensagens;
    }[] = [];
    const { g, c } = await abrir(
      {
        listarMensagens: (t, s, ch, antes, o) => {
          const resposta = adiada<ResultadoMensagens>();
          servidor.aoListar = async (padrao) => {
            respostas.push({ sinal: o.sinal, resposta, padrao });
            return resposta.promessa;
          };
          return servidor.listar(t, s, ch, antes, o);
        },
      },
      CONTA_A,
      servidor,
    );
    c.abrir(SERV_A, CANAL_1);
    c.abrir(SERV_A, CANAL_2);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    assert.equal(respostas.length, 3);
    assert.ok(respostas[0].sinal.aborted && respostas[1].sinal.aborted && !respostas[2].sinal.aborted);
    // Respostas fora de ordem: só a última vale.
    respostas[2].resposta.resolver(respostas[2].padrao());
    await tick();
    respostas[1].resposta.resolver(respostas[1].padrao());
    respostas[0].resposta.resolver({ ok: true, pagina: { messages: [], nextCursor: null } });
    await tick();
    assert.equal(aberta(g).channelId, CANAL_1);
    assert.equal(aberta(g).mensagens.length, 2);
    c.fechar();
    assert.deepEqual(c.estado(), { fase: "vazio" });
  });

  it("Unicode, 2.000 e 2.001 emojis e texto parecido com HTML saem exatamente como digitados", async () => {
    const { g, c, servidor } = await abrir();
    c.abrir(SERV_A, CANAL_1);
    await tick();
    const limite = "🐸".repeat(2000);
    const html = " <img src=x onerror=alert(1)>\n\n  **oi** https://exemplo.invalid ";
    assert.equal((await c.enviar(limite)).tipo, "enviada");
    assert.deepEqual(await c.enviar("🐸".repeat(2001)), { tipo: "invalido", problema: "tamanho" });
    assert.deepEqual(await c.enviar(" \n\t "), { tipo: "invalido", problema: "vazio" });
    assert.equal((await c.enviar(html)).tipo, "enviada");
    assert.equal((await c.enviar("família 👩‍👩‍👧")).tipo, "enviada");
    await tick();
    assert.deepEqual(
      servidor.envios.map((e) => e.text),
      [limite, html, "família 👩‍👩‍👧"],
    );
    for (const { clientMessageId } of servidor.envios) assert.match(clientMessageId, /^[0-9a-f-]{36}$/);
    assert.equal(new Set(servidor.envios.map((e) => e.clientMessageId)).size, 3);
    assert.deepEqual(textos(g), [limite, html, "família 👩‍👩‍👧"]);
    assert.deepEqual(aberta(g).confirmadas, [], "reconciliadas com a leitura depois do envio");
  });

  it("rede cai depois da gravação: guarda texto e ID, Tentar novamente não duplica", async () => {
    const { g, c, servidor } = await abrir();
    c.abrir(SERV_A, CANAL_1);
    await tick();
    servidor.aoEnviar = async (padrao) => {
      padrao(); // gravou, mas a resposta se perdeu
      return { ok: false, falha: { tipo: "sem-conexao" } };
    };
    assert.deepEqual(await c.enviar("oi, Bia"), { tipo: "incerto" });
    const envio = aberta(g).envio;
    assert.equal(envio?.fase, "incerto");
    assert.equal(envio?.texto, "oi, Bia");
    // Outra mensagem só depois de resolver a pendente.
    assert.deepEqual(await c.enviar("outra"), { tipo: "pendente" });
    // Trocar de canal e voltar mantém o par na memória da sessão.
    c.abrir(SERV_A, CANAL_2);
    await tick();
    assert.equal(aberta(g).envio, null);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    assert.deepEqual(aberta(g).envio, envio);
    servidor.aoEnviar = null;
    assert.equal((await c.repetir()).tipo, "enviada");
    await tick();
    assert.equal(servidor.envios.length, 2);
    assert.equal(servidor.envios[1].clientMessageId, envio?.clientMessageId);
    assert.equal(servidor.lista(SERV_A, CANAL_1).length, 1);
    assert.deepEqual(textos(g), ["oi, Bia"]);
    assert.equal(aberta(g).envio, null);
  });

  it("409 na repetição só permite descartar; resposta de outra conta fica incerta", async () => {
    const { g, c, servidor } = await abrir();
    c.abrir(SERV_A, CANAL_1);
    await tick();
    servidor.aoEnviar = async () => ({ ok: false, falha: { tipo: "tempo-esgotado" } });
    await c.enviar("primeira");
    servidor.aoEnviar = async () => ({ ok: false, falha: { tipo: "conflito" } });
    assert.deepEqual(await c.repetir(), { tipo: "conflito" });
    assert.equal(aberta(g).envio?.fase, "conflito");
    assert.deepEqual(await c.repetir(), { tipo: "indisponivel" });
    assert.equal(servidor.envios.length, 2, "nada é repetido sozinho");
    c.descartar();
    assert.equal(aberta(g).envio, null);
    // Autor diferente do da sessão: não aceita como confirmação.
    servidor.aoEnviar = async () => ({ ok: true, mensagem: mensagem(1, CONTA_B, "segunda"), criada: true });
    assert.deepEqual(await c.enviar("segunda"), { tipo: "incerto" });
    assert.deepEqual(aberta(g).confirmadas, []);
  });

  it("clique duplo envia uma vez; recusa mantém o texto fora da memória pendente", async () => {
    const { g, c, servidor } = await abrir();
    c.abrir(SERV_A, CANAL_1);
    await tick();
    const lenta = adiada<void>();
    servidor.aoEnviar = async (padrao) => {
      await lenta.promessa;
      return padrao();
    };
    const primeiro = c.enviar("oi");
    assert.deepEqual(await c.enviar("oi"), { tipo: "ocupado" });
    lenta.resolver();
    assert.equal((await primeiro).tipo, "enviada");
    assert.equal(servidor.envios.length, 1);
    servidor.aoEnviar = async () => ({ ok: false, falha: { tipo: "dados-invalidos" } });
    assert.deepEqual(await c.enviar("de novo"), { tipo: "recusado" });
    assert.equal(aberta(g).envio, null);
  });

  it("429 com Retry-After bloqueia o envio da conta em todos os canais, não o de outra conta", async () => {
    const servidor = new ServidorFalso();
    const agora = { valor: 1000 };
    const { g, c } = await abrir({}, CONTA_A, servidor, agora);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    servidor.aoEnviar = async () => ({ ok: false, falha: { tipo: "limite", segundos: 60 } });
    assert.deepEqual(await c.enviar("muitas"), { tipo: "limite", ate: 61_000 });
    assert.equal(c.bloqueio(), 61_000);
    servidor.aoEnviar = null;
    c.abrir(SERV_A, CANAL_2);
    await tick();
    assert.deepEqual(await c.enviar("noutro canal"), { tipo: "limite", ate: 61_000 });
    assert.equal(servidor.envios.length, 1);
    // A Bia, no mesmo gerenciador, não herda o bloqueio da Ana.
    g.iniciar({ token: "tok-b", expiraEm: 10_000_000, usuario: CONTA_B });
    await tick();
    assert.equal(c.bloqueio(), null);
    c.abrir(SERV_A, CANAL_2);
    await tick();
    assert.equal((await c.enviar("da bia")).tipo, "enviada");
    // De volta à Ana: o aviso continua até o prazo.
    g.iniciar({ token: "tok-a", expiraEm: 10_000_000, usuario: CONTA_A });
    await tick();
    assert.equal(c.bloqueio(), 61_000);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    agora.valor = 61_000;
    assert.equal((await c.enviar("depois")).tipo, "enviada");
  });

  it("uma leitura antiga não apaga o envio confirmado; falha da reconciliação o mantém à parte", async () => {
    const { g, c, servidor } = await abrir();
    servidor.semear(SERV_A, CANAL_1, 2);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    const antiga = adiada<void>();
    servidor.aoListar = async (padrao) => {
      const pagina = padrao(); // tirada antes do envio
      await antiga.promessa;
      return pagina;
    };
    c.atualizar();
    servidor.aoListar = async () => ({ ok: false, falha: { tipo: "sem-conexao" } });
    assert.equal((await c.enviar("minha")).tipo, "enviada");
    antiga.resolver();
    await tick();
    await tick();
    assert.equal(textos(g).length, 2);
    assert.deepEqual(
      aberta(g).confirmadas.map((m) => m.text),
      ["minha"],
    );
    assert.equal(aberta(g).falhaLeitura, "recentes");
    // A Bia escreve entre a leitura e o POST: a próxima leitura traz a ordem real.
    servidor.semear(SERV_A, CANAL_1, 1);
    servidor.aoListar = null;
    c.atualizar();
    await tick();
    assert.deepEqual(
      textos(g),
      servidor.lista(SERV_A, CANAL_1).map((m) => m.text),
    );
    assert.deepEqual(aberta(g).confirmadas, []);
  });

  it("404 na leitura ou no envio limpa a conversa e relê os canais", async () => {
    const { g, c, servidor, canaisLidos } = await abrir();
    servidor.semear(SERV_A, CANAL_1, 3);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    const antes = canaisLidos();
    servidor.membros.get(SERV_A)?.delete(CONTA_A.id);
    assert.deepEqual(await c.enviar("ainda aqui?"), { tipo: "nao-encontrado" });
    assert.equal(aberta(g).fase, "sem-acesso");
    assert.deepEqual(aberta(g).mensagens, []);
    assert.equal(canaisLidos(), antes + 1);
    // Isolamento entre servidores: a Bia não participa de B.
    const bia = await abrir({}, CONTA_B, servidor);
    bia.c.abrir(SERV_B, CANAL_1);
    await tick();
    assert.equal(aberta(bia.g).fase, "sem-acesso");
  });

  it("401 encerra a sessão e apaga a conversa", async () => {
    const { g, c, motivos } = await abrir({
      listarMensagens: async () => ({ ok: false, falha: { tipo: "sessao-invalida" } }),
    });
    c.abrir(SERV_A, CANAL_1);
    await tick();
    assert.deepEqual(motivos, ["recusada"]);
    assert.deepEqual(c.estado(), { fase: "vazio" });
    assert.equal(g.estado().fase, "fora");
  });

  it("sair durante leitura e envio: respostas tardias não chegam à conta seguinte", async () => {
    const servidor = new ServidorFalso();
    servidor.semear(SERV_A, CANAL_1, 3);
    const leitura = adiada<void>();
    const envio = adiada<void>();
    const { g, c } = await abrir({}, CONTA_A, servidor);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    servidor.aoListar = async (padrao) => {
      await leitura.promessa;
      return padrao();
    };
    servidor.aoEnviar = async (padrao) => {
      await envio.promessa;
      return padrao();
    };
    c.atualizar();
    const enviando = c.enviar("segredo da ana");
    g.sair();
    assert.deepEqual(c.estado(), { fase: "vazio" });
    servidor.aoListar = null;
    servidor.aoEnviar = null;
    g.iniciar({ token: "tok-b", expiraEm: 10_000_000, usuario: CONTA_B });
    await tick();
    c.abrir(SERV_A, CANAL_2);
    await tick();
    leitura.resolver();
    envio.resolver();
    assert.deepEqual(await enviando, { tipo: "encerrada" });
    await tick();
    assert.equal(aberta(g).channelId, CANAL_2);
    assert.deepEqual(aberta(g).mensagens, []);
    assert.equal(aberta(g).envio, null);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    assert.equal(aberta(g).envio, null, "o pendente da Ana não passa para a Bia");
    assert.deepEqual(aberta(g).confirmadas, []);
  });

  it("StrictMode: destruir e reabrir o gerenciador recomeça sem estado antigo", async () => {
    const { g, c, servidor } = await abrir();
    servidor.semear(SERV_A, CANAL_1, 2);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    g.destruir();
    assert.deepEqual(c.estado(), { fase: "vazio" });
    g.iniciar({ token: "tok-a", expiraEm: 10_000_000, usuario: CONTA_A });
    await tick();
    c.abrir(SERV_A, CANAL_1);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    assert.equal(servidor.leituras.length, 2);
    assert.equal(aberta(g).mensagens.length, 2);
  });

  it("mensagensAgrupadas agrupa só do mesmo autor em até 5 min no mesmo dia, fora respostas e fixadas", () => {
    const base = mensagem(1, CONTA_A, "oi");
    const seguida = { ...mensagem(2, CONTA_A, "tudo bem?"), createdAt: "2026-12-17T12:04:59.000Z" };
    const tarde = { ...mensagem(3, CONTA_A, "mais tarde"), createdAt: "2026-12-17T12:05:01.000Z" };
    const outro = { ...mensagem(4, CONTA_B, "oi"), createdAt: "2026-12-17T12:01:00.000Z" };
    const resposta = { ...seguida, reply: { id: base.id, text: base.text, author: base.author } };
    const fixada = { ...seguida, pinnedAt: seguida.createdAt };

    assert.equal(mensagensAgrupadas(undefined, base), false);
    assert.equal(mensagensAgrupadas(base, seguida), true);
    assert.equal(mensagensAgrupadas(base, tarde), false);
    assert.equal(mensagensAgrupadas(base, outro), false);
    assert.equal(mensagensAgrupadas(base, resposta), false);
    assert.equal(mensagensAgrupadas(base, fixada), false);
  });
});
