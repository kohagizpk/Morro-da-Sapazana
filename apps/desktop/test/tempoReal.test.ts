// 1.3.4b · Tempo real no desktop com socket simulado e relógio controlado.
// Nada de rede real; dados fictícios.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Mensagem, ResultadoMensagens, Usuario } from "../src/api.ts";
import { AGRUPAR_AVISOS_MS, type Conversa } from "../src/conversa.ts";
import { GerenciadorSessao, type MotivoFim, type OpcoesSessao } from "../src/sessao.ts";
import {
  JANELA_COMANDOS_MS,
  LIMITE_COMANDOS,
  lerEventoWs,
  PRAZO_TEMPO_REAL_MS,
  type SocketTempoReal,
} from "../src/tempoReal.ts";

const SERV_A = "00000000-0000-4000-8000-00000000000a";
const SERV_B = "00000000-0000-4000-8000-00000000000b";
const CANAL_1 = "00000000-0000-4000-8000-0000000000c1";
const CANAL_2 = "00000000-0000-4000-8000-0000000000c2";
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
const TOKEN_A = "tok-ana-ficticio";
const TOKEN_B = "tok-bia-ficticio";

const tick = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function adiada<T>() {
  let resolver!: (valor: T) => void;
  const promessa = new Promise<T>((r) => (resolver = r));
  return { promessa, resolver };
}

class RelogioFalso {
  t = 1000;
  agora = () => this.t;
  #id = 0;
  readonly timers = new Map<number, { quando: number; acao: () => void }>();
  agendar = (acao: () => void, ms: number) => {
    const id = ++this.#id;
    this.timers.set(id, { quando: this.t + ms, acao });
    return id;
  };
  cancelar = (id: unknown) => {
    this.timers.delete(id as number);
  };
  async avancar(ms: number): Promise<void> {
    const fim = this.t + ms;
    for (;;) {
      const proximo = [...this.timers].filter(([, t]) => t.quando <= fim).sort((a, b) => a[1].quando - b[1].quando)[0];
      if (proximo === undefined) break;
      this.timers.delete(proximo[0]);
      this.t = proximo[1].quando;
      proximo[1].acao();
      await tick();
    }
    this.t = fim;
    await tick();
  }
}

class SocketFalso implements SocketTempoReal {
  readonly enviados: string[] = [];
  fechadoCom: number | null = null;
  onopen: SocketTempoReal["onopen"] = null;
  onmessage: SocketTempoReal["onmessage"] = null;
  onclose: SocketTempoReal["onclose"] = null;
  onerror: SocketTempoReal["onerror"] = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
  }
  send(texto: string) {
    this.enviados.push(texto);
  }
  close(codigo?: number) {
    this.fechadoCom = codigo ?? 1000;
  }
  abrir() {
    this.onopen?.call(this as never, new Event("open"));
  }
  receber(dado: unknown) {
    this.onmessage?.call(
      this as never,
      { data: typeof dado === "string" ? dado : JSON.stringify(dado) } as MessageEvent,
    );
  }
  cair(code: number) {
    this.onclose?.call(this as never, { code } as CloseEvent);
  }
  comandos(): Record<string, unknown>[] {
    return this.enviados.map((t) => JSON.parse(t));
  }
  get soltos(): boolean {
    return this.onopen === null && this.onmessage === null && this.onclose === null && this.onerror === null;
  }
}

function mensagem(n: number, channelId = CANAL_1): Mensagem {
  return {
    id: uuid(n),
    channelId,
    createdAt: "2026-12-17T12:00:00.000Z",
    text: `mensagem ${n}`,
    author: { id: CONTA_B.id, username: CONTA_B.username, displayName: CONTA_B.username },
  };
}

// Servidor HTTP simulado: páginas de 30, membros por servidor.
class Api {
  readonly canais = new Map<string, Mensagem[]>();
  readonly membros = new Map<string, Set<string>>([
    [SERV_A, new Set([CONTA_A.id, CONTA_B.id])],
    [SERV_B, new Set([CONTA_A.id])],
  ]);
  leituras = 0;
  emCurso = 0;
  maximoEmCurso = 0;
  seq = 0;
  segurar: Promise<void> | null = null;
  resposta: ResultadoMensagens | null = null;

  lista(serverId: string, channelId: string): Mensagem[] {
    const id = `${serverId}/${channelId}`;
    if (!this.canais.has(id)) this.canais.set(id, []);
    return this.canais.get(id) as Mensagem[];
  }
  semear(serverId: string, channelId: string, total: number): Mensagem[] {
    const novas = Array.from({ length: total }, () => mensagem(++this.seq, channelId));
    this.lista(serverId, channelId).push(...novas);
    return novas;
  }
  readonly listar: NonNullable<OpcoesSessao["listarMensagens"]> = async (token, serverId, channelId, antes) => {
    this.leituras++;
    this.emCurso++;
    this.maximoEmCurso = Math.max(this.maximoEmCurso, this.emCurso);
    try {
      const segurar = this.segurar;
      const conta = token === TOKEN_B ? CONTA_B : CONTA_A;
      const todas = [...this.lista(serverId, channelId)];
      if (segurar !== null) await segurar;
      if (this.resposta !== null) return this.resposta;
      if (!this.membros.get(serverId)?.has(conta.id)) return { ok: false, falha: { tipo: "nao-encontrado" } };
      let fim = todas.length;
      if (antes !== null) fim = todas.findIndex((m) => m.id === antes);
      const inicio = Math.max(0, fim - 30);
      const messages = todas.slice(inicio, fim);
      return { ok: true, pagina: { messages, nextCursor: inicio > 0 ? messages[0].id : null } };
    } finally {
      this.emCurso--;
    }
  };
  readonly enviar: NonNullable<OpcoesSessao["enviarMensagem"]> = async (_token, serverId, channelId, nova) => {
    const nova_ = {
      ...mensagem(++this.seq, channelId),
      text: nova.text,
      author: { id: CONTA_A.id, username: CONTA_A.username, displayName: CONTA_A.username },
    };
    this.lista(serverId, channelId).push(nova_);
    return { ok: true, mensagem: nova_, criada: true };
  };
}

async function montar(op: Partial<OpcoesSessao> = {}, expiraEm = 10_000_000) {
  const relogio = new RelogioFalso();
  const api = new Api();
  const sockets: SocketFalso[] = [];
  const motivos: MotivoFim[] = [];
  const g = new GerenciadorSessao({
    consultar: async (token) => ({ ok: true, usuario: token === TOKEN_B ? CONTA_B : CONTA_A }),
    consultarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    alterarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    listarServidores: async () => ({ ok: true, servidores: [] }),
    listarCanais: async () => ({ ok: true, canais: [] }),
    listarMensagens: api.listar,
    enviarMensagem: api.enviar,
    abrirSocket: (url) => {
      const s = new SocketFalso(url);
      sockets.push(s);
      return s;
    },
    urlTempoReal: "ws://127.0.0.1:3000/ws",
    relogio,
    aoEncerrar: (motivo) => motivos.push(motivo),
    ...op,
  });
  const entrar = async (conta = CONTA_A, fim = expiraEm) => {
    g.iniciar({ token: conta === CONTA_B ? TOKEN_B : TOKEN_A, expiraEm: fim, usuario: conta });
    await tick();
  };
  await entrar();
  assert.equal(g.estado().fase, "ativa");
  // Abre e autentica o socket mais recente.
  const ligar = async () => {
    const s = sockets.at(-1) as SocketFalso;
    s.abrir();
    s.receber({ type: "auth.ok" });
    await tick();
    return s;
  };
  return { g, c: g.conversas, api, sockets, relogio, motivos, entrar, ligar };
}

const aberta = (g: GerenciadorSessao): Conversa => {
  const e = g.conversas.estado();
  assert.notEqual(e.fase, "vazio");
  return e as Conversa;
};
const ok = (serverId: string, channelId: string) => ({ type: "subscribe.ok", serverId, channelId });
const criada = (serverId: string, channelId: string, n: number) => ({
  type: "message.created",
  serverId,
  channelId,
  messageId: uuid(n),
});

describe("tempo real: eventos do servidor", () => {
  it("aceita só o formato exato do contrato", () => {
    assert.deepEqual(lerEventoWs('{"type":"auth.ok"}'), { type: "auth.ok" });
    assert.deepEqual(lerEventoWs(JSON.stringify(criada(SERV_A, CANAL_1, 7))), criada(SERV_A, CANAL_1, 7));
    const recusados: unknown[] = [
      new Uint8Array([1]),
      "não é json",
      "[]",
      "null",
      JSON.stringify({ type: "auth.ok", extra: 1 }),
      JSON.stringify({ ...criada(SERV_A, CANAL_1, 7), text: "oi" }),
      JSON.stringify({ ...criada(SERV_A, CANAL_1, 7), messageId: SERV_A.toUpperCase() }),
      JSON.stringify({ type: "subscribe.ok", serverId: SERV_A }),
      JSON.stringify({ type: "subscribe.error", serverId: SERV_A, channelId: CANAL_1, error: "outro" }),
      JSON.stringify({ type: "message.created", serverId: SERV_A, channelId: CANAL_1, messageId: 7 }),
      JSON.stringify({ type: "desconhecido" }),
      JSON.stringify({ type: "auth.ok", x: "a".repeat(600) }),
    ];
    for (const quadro of recusados) assert.equal(lerEventoWs(quadro), null, String(quadro).slice(0, 40));
  });
});

describe("tempo real: conexão e ordem", () => {
  it("auth uma vez no open, inscrição depois do auth.ok e GET só depois do subscribe.ok", async () => {
    const { g, c, api, sockets } = await montar();
    assert.equal(sockets.length, 1);
    assert.equal(sockets[0].url, "ws://127.0.0.1:3000/ws");
    assert.equal(g.tempoReal().fase, "conectando");
    c.abrir(SERV_A, CANAL_1);
    c.abrir(SERV_A, CANAL_1); // StrictMode
    assert.deepEqual(sockets[0].enviados, [], "nada antes do open");
    sockets[0].abrir();
    assert.deepEqual(sockets[0].comandos(), [{ type: "auth", token: TOKEN_A }]);
    assert.equal(api.leituras, 0, "nada de GET antes da inscrição");
    sockets[0].receber({ type: "auth.ok" });
    await tick();
    assert.equal(g.tempoReal().fase, "ligado");
    assert.deepEqual(sockets[0].comandos().slice(1), [{ type: "subscribe", serverId: SERV_A, channelId: CANAL_1 }]);
    assert.equal(api.leituras, 0);
    sockets[0].receber(ok(SERV_A, CANAL_1));
    await tick();
    assert.equal(api.leituras, 1);
    assert.equal(aberta(g).fase, "pronta");
    // O token não aparece em nenhum estado lido pelo React.
    const visivel = JSON.stringify([g.estado(), g.tempoReal(), g.conversas.estado(), g.servidores(), g.canais()]);
    assert.ok(!visivel.includes(TOKEN_A));
    // Outra confirmação da sessão não abre outra conexão.
    g.retomar();
    await tick();
    assert.equal(sockets.length, 1);
  });

  it("trocas rápidas: um comando por vez, consolidado no último canal (A-B-A)", async () => {
    const m = await montar();
    const { g, c } = m;
    const socket = await m.ligar();
    c.abrir(SERV_A, CANAL_1);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    const base = socket.enviados.length;
    c.abrir(SERV_A, CANAL_2);
    c.abrir(SERV_B, CANAL_1);
    c.abrir(SERV_A, CANAL_1);
    assert.deepEqual(socket.comandos().slice(base), [{ type: "subscribe", serverId: SERV_A, channelId: CANAL_2 }]);
    // Aviso do canal antigo enquanto a troca está em voo: ignorado.
    const leituras = m.api.leituras;
    socket.receber(criada(SERV_A, CANAL_1, 1));
    await m.relogio.avancar(AGRUPAR_AVISOS_MS * 2);
    socket.receber(ok(SERV_A, CANAL_2));
    await tick();
    assert.deepEqual(socket.comandos().slice(base + 1), [{ type: "subscribe", serverId: SERV_A, channelId: CANAL_1 }]);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    await m.relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.equal(aberta(g).channelId, CANAL_1);
    assert.ok(m.api.leituras > leituras, "a volta ao canal sincroniza pelo GET");
    assert.equal(m.api.maximoEmCurso, 1);
    // Fechar a conversa cancela a inscrição e trata o unsubscribe.ok.
    c.fechar();
    assert.deepEqual(socket.comandos().at(-1), { type: "unsubscribe" });
    socket.receber({ type: "unsubscribe.ok" });
    await tick();
    assert.equal(g.tempoReal().fase, "ligado");
  });

  it("voltar ao canal confirmado durante o limite de comandos não trava a leitura", async () => {
    const { g, c, api, relogio, ligar } = await montar();
    const socket = await ligar();
    // O auth já usou uma vaga. A última inscrição confirmada é a do canal 1.
    for (let i = 0; i < LIMITE_COMANDOS - 1; i++) {
      const canal = i % 2 === 0 ? CANAL_1 : CANAL_2;
      c.abrir(SERV_A, canal);
      socket.receber(ok(SERV_A, canal));
      await tick();
    }
    const antes = api.leituras;
    c.abrir(SERV_A, CANAL_2);
    c.abrir(SERV_A, CANAL_1);
    await tick();
    await relogio.avancar(JANELA_COMANDOS_MS + 1);
    assert.equal(aberta(g).fase, "pronta");
    assert.equal(api.leituras, antes + 1);
    assert.equal(socket.enviados.length, LIMITE_COMANDOS);
  });

  it("respeita 20 comandos em 10 s, esperando a janela em vez de exceder", async () => {
    const { g, c, relogio, ligar: abrirSocket } = await montar();
    const socket = await abrirSocket();
    // O servidor confirma cada inscrição que recebe.
    let respondidas = 0;
    const responder = async () => {
      const inscricoes = socket.comandos().filter((x) => x.type === "subscribe");
      while (respondidas < inscricoes.length) {
        const { serverId, channelId } = inscricoes[respondidas++] as { serverId: string; channelId: string };
        socket.receber(ok(serverId, channelId));
      }
      await tick();
    };
    const canais = [CANAL_1, CANAL_2];
    for (let i = 0; i < 30; i++) {
      c.abrir(SERV_A, canais[i % 2]);
      await responder();
    }
    assert.ok(socket.enviados.length <= LIMITE_COMANDOS, `enviou ${socket.enviados.length}`);
    for (let t = 0; t < JANELA_COMANDOS_MS; t += 1000) {
      await relogio.avancar(1000);
      await responder();
    }
    assert.deepEqual(socket.comandos().at(-1), { type: "subscribe", serverId: SERV_A, channelId: canais[29 % 2] });
    assert.equal(g.tempoReal().fase, "ligado");
  });
});

describe("tempo real: avisos e leituras", () => {
  it("sem eventos, nenhuma leitura extra: nada de polling", async () => {
    const { c, api, ligar: abrirSocket, relogio } = await montar();
    const socket = await abrirSocket();
    c.abrir(SERV_A, CANAL_1);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    await relogio.avancar(10 * 60_000);
    assert.equal(api.leituras, 1);
  });

  it("rajada e avisos duplicados viram uma leitura; aviso durante o GET agenda outra, nunca em paralelo", async () => {
    const { g, c, api, ligar: abrirSocket, relogio } = await montar();
    const socket = await abrirSocket();
    api.semear(SERV_A, CANAL_1, 3);
    c.abrir(SERV_A, CANAL_1);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    assert.equal(api.leituras, 1);
    const [nova] = api.semear(SERV_A, CANAL_1, 1);
    for (let i = 0; i < 5; i++) socket.receber(criada(SERV_A, CANAL_1, api.seq));
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.equal(api.leituras, 2);
    assert.equal(aberta(g).mensagens.at(-1)?.id, nova.id);
    // Aviso no meio de um GET: a leitura em curso pode não ter a mensagem.
    const segura = adiada<void>();
    api.segurar = segura.promessa;
    socket.receber(criada(SERV_A, CANAL_1, 99));
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.equal(api.leituras, 3);
    const [durante] = api.semear(SERV_A, CANAL_1, 1);
    socket.receber(criada(SERV_A, CANAL_1, api.seq));
    await relogio.avancar(AGRUPAR_AVISOS_MS * 3);
    assert.equal(api.leituras, 3, "nenhum GET em paralelo");
    api.segurar = null;
    segura.resolver();
    await tick();
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.equal(api.leituras, 4);
    assert.equal(aberta(g).mensagens.at(-1)?.id, durante.id);
    const ids = aberta(g).mensagens.map((m) => m.id);
    assert.equal(new Set(ids).size, ids.length, "sem cópias");
    assert.equal(api.maximoEmCurso, 1);
  });

  it("aviso durante Carregar anteriores espera ela terminar", async () => {
    const { g, c, api, ligar: abrirSocket, relogio } = await montar();
    const socket = await abrirSocket();
    api.semear(SERV_A, CANAL_1, 40);
    c.abrir(SERV_A, CANAL_1);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    const segura = adiada<void>();
    api.segurar = segura.promessa;
    c.carregarAnteriores();
    api.semear(SERV_A, CANAL_1, 1);
    socket.receber(criada(SERV_A, CANAL_1, api.seq));
    await relogio.avancar(AGRUPAR_AVISOS_MS * 2);
    assert.equal(api.leituras, 2);
    api.segurar = null;
    segura.resolver();
    await tick();
    assert.equal(aberta(g).mensagens.length, 40);
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.equal(api.leituras, 3);
    assert.equal(aberta(g).mensagens.length, 41);
    assert.equal(api.maximoEmCurso, 1);
  });

  it("o aviso da própria mensagem antes da resposta do POST não duplica nem relê de novo", async () => {
    const resposta = adiada<void>();
    let gravada: Mensagem | null = null;
    const ref: { api: Api | null } = { api: null };
    const m = await montar({
      enviarMensagem: async (...args) => {
        const r = await (ref.api as Api).enviar(...args);
        if (r.ok) gravada = r.mensagem;
        await resposta.promessa;
        return r;
      },
    });
    ref.api = m.api;
    const socket = await m.ligar();
    m.c.abrir(SERV_A, CANAL_1);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    const envio = m.c.enviar("oi, Bia");
    await tick();
    const id = (gravada as Mensagem | null)?.id;
    assert.ok(id);
    socket.receber({ type: "message.created", serverId: SERV_A, channelId: CANAL_1, messageId: id });
    await m.relogio.avancar(AGRUPAR_AVISOS_MS);
    const leituras = m.api.leituras;
    assert.deepEqual(
      aberta(m.g).mensagens.map((x) => x.text),
      ["oi, Bia"],
    );
    resposta.resolver();
    assert.equal((await envio).tipo, "enviada");
    await tick();
    assert.equal(m.api.leituras, leituras, "a mensagem já estava na janela");
    assert.deepEqual(aberta(m.g).confirmadas, []);
    assert.deepEqual(
      aberta(m.g).mensagens.map((x) => x.text),
      ["oi, Bia"],
    );
  });

  it("rajada maior que a página mantém o trecho em leitura e marca a lacuna", async () => {
    const { g, c, api, ligar: abrirSocket, relogio } = await montar();
    const socket = await abrirSocket();
    api.semear(SERV_A, CANAL_1, 10);
    c.abrir(SERV_A, CANAL_1);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    const antes = aberta(g).mensagens.map((m) => m.id);
    api.semear(SERV_A, CANAL_1, 45);
    socket.receber(criada(SERV_A, CANAL_1, api.seq));
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.deepEqual(
      aberta(g).mensagens.map((m) => m.id),
      antes,
    );
    assert.equal(aberta(g).lacuna, true);
    c.recarregar();
    await tick();
    assert.equal(aberta(g).lacuna, false);
    assert.equal(aberta(g).mensagens.length, 30);
    assert.equal(aberta(g).mensagens.at(-1)?.id, uuid(api.seq));
  });

  it("429 ou falha no GET automático não vira repetição", async () => {
    const { g, c, api, ligar: abrirSocket, relogio } = await montar();
    const socket = await abrirSocket();
    c.abrir(SERV_A, CANAL_1);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    api.resposta = { ok: false, falha: { tipo: "limite", segundos: 30 } };
    socket.receber(criada(SERV_A, CANAL_1, 1));
    await relogio.avancar(60_000);
    assert.equal(api.leituras, 2);
    assert.equal(aberta(g).falhaLeitura, "recentes");
  });
});

describe("tempo real: acesso, sessão e falhas", () => {
  it("subscribe.error e subscription.ended seguem o 404: limpa e uma leitura antiga não restaura", async () => {
    const { g, c, api, ligar: abrirSocket, relogio } = await montar();
    const socket = await abrirSocket();
    api.semear(SERV_A, CANAL_1, 3);
    c.abrir(SERV_A, CANAL_1);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    const segura = adiada<void>();
    api.segurar = segura.promessa;
    socket.receber(criada(SERV_A, CANAL_1, 3));
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    socket.receber({ type: "subscription.ended", serverId: SERV_A, channelId: CANAL_1 });
    await tick();
    assert.equal(aberta(g).fase, "sem-acesso");
    assert.deepEqual(aberta(g).mensagens, []);
    api.segurar = null;
    segura.resolver();
    await tick();
    assert.deepEqual(aberta(g).mensagens, [], "a leitura antiga não traz nada de volta");
    const comandos = socket.enviados.length;
    await relogio.avancar(60_000);
    assert.equal(socket.enviados.length, comandos, "não tenta de novo sozinho");

    c.abrir(SERV_B, CANAL_2);
    socket.receber({ type: "subscribe.error", serverId: SERV_B, channelId: CANAL_2, error: "not-found" });
    await tick();
    assert.equal(aberta(g).fase, "sem-acesso");
    assert.equal(g.tempoReal().fase, "ligado", "o resto continua");
  });

  it("4001 e 4003 encerram a sessão; 1001, 4029 e rede só pausam, sem religar sozinho", async () => {
    for (const codigo of [4001, 4003]) {
      const { g, motivos, ligar: abrirSocket } = await montar();
      const socket = await abrirSocket();
      socket.cair(codigo);
      await tick();
      assert.equal(g.estado().fase, "fora");
      assert.deepEqual(motivos, ["recusada"]);
    }
    for (const [codigo, motivo] of [
      [1001, "servidor"],
      [4029, "limite"],
      [4030, "limite"],
      [4008, "limite"],
      [4002, "servidor"],
      [1006, "rede"],
    ] as const) {
      const { g, c, api, sockets, ligar: abrirSocket, relogio } = await montar();
      const socket = await abrirSocket();
      c.abrir(SERV_A, CANAL_1);
      socket.cair(codigo);
      await tick();
      assert.equal(g.estado().fase, "ativa");
      assert.deepEqual(g.tempoReal(), { fase: "pausado", motivo });
      assert.equal(api.leituras, 1, "a conversa que esperava a inscrição lê pelo HTTP");
      await relogio.avancar(10 * 60_000);
      assert.equal(sockets.length, 1, "sem reconexão automática");
      c.atualizar();
      await tick();
      assert.equal(api.leituras, 2, "Atualizar continua funcionando");
    }
  });

  it("socket que não abre ou não confirma: prazo finito e conversa pelo HTTP", async () => {
    const { g, c, api, sockets, relogio } = await montar();
    c.abrir(SERV_A, CANAL_1);
    assert.equal(api.leituras, 0);
    await relogio.avancar(PRAZO_TEMPO_REAL_MS);
    assert.deepEqual(g.tempoReal(), { fase: "pausado", motivo: "prazo" });
    assert.equal(sockets[0].fechadoCom, 1000);
    assert.equal(api.leituras, 1);

    g.reconectarTempoReal();
    const segundo = sockets[1];
    segundo.abrir();
    segundo.receber({ type: "auth.ok" });
    await tick();
    assert.deepEqual(segundo.comandos().at(-1), { type: "subscribe", serverId: SERV_A, channelId: CANAL_1 });
    await relogio.avancar(PRAZO_TEMPO_REAL_MS);
    assert.deepEqual(g.tempoReal(), { fase: "pausado", motivo: "prazo" }, "inscrição sem resposta também tem prazo");
  });

  it("quadro inválido interrompe; Reconectar inscreve de novo e sincroniza o histórico", async () => {
    const { g, c, api, sockets, ligar: abrirSocket, relogio } = await montar();
    const socket = await abrirSocket();
    api.semear(SERV_A, CANAL_1, 2);
    c.abrir(SERV_A, CANAL_1);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    socket.receber('{"type":"message.created","text":"<b>oi</b>"}');
    await tick();
    assert.deepEqual(g.tempoReal(), { fase: "pausado", motivo: "invalido" });
    assert.ok(socket.soltos);
    assert.ok(!JSON.stringify(g.conversas.estado()).includes("<b>oi</b>"));
    // O que chegou durante a pausa aparece ao reconectar.
    api.semear(SERV_A, CANAL_1, 1);
    g.reconectarTempoReal();
    assert.equal(sockets.length, 2);
    const novo = await abrirSocket();
    assert.deepEqual(novo.comandos(), [
      { type: "auth", token: TOKEN_A },
      { type: "subscribe", serverId: SERV_A, channelId: CANAL_1 },
    ]);
    novo.receber(ok(SERV_A, CANAL_1));
    await tick();
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.equal(aberta(g).mensagens.length, 3);
    // Uma inscrição que o servidor não pediu é fora de ordem: interrompe.
    novo.receber(ok(SERV_B, CANAL_2));
    await tick();
    assert.deepEqual(g.tempoReal(), { fase: "pausado", motivo: "invalido" });
  });

  it("expiração, saída e troca de conta fecham tudo e ignoram o socket antigo", async () => {
    const { g, c, api, sockets, relogio, ligar: abrirSocket, entrar, motivos } = await montar({}, 1000 + 60_000);
    const socket = await abrirSocket();
    c.abrir(SERV_A, CANAL_1);
    socket.receber(ok(SERV_A, CANAL_1));
    await tick();
    await relogio.avancar(60_000);
    assert.equal(g.estado().fase, "fora");
    assert.deepEqual(motivos, ["expirou"]);
    assert.equal(socket.fechadoCom, 1000);
    assert.ok(socket.soltos);
    assert.equal(relogio.timers.size, 0, "nenhum temporizador sobrando");

    // Nova conta: nova conexão; a antiga não mexe em nada.
    await entrar(CONTA_B, relogio.t + 600_000);
    assert.equal(sockets.length, 2);
    const leituras = api.leituras;
    socket.receber(criada(SERV_A, CANAL_1, 1));
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.equal(api.leituras, leituras);
    const daBia = await abrirSocket();
    assert.deepEqual(daBia.comandos(), [{ type: "auth", token: TOKEN_B }]);
    g.sair();
    assert.equal(daBia.fechadoCom, 1000);
    assert.deepEqual(g.tempoReal(), { fase: "desligado" });
    assert.equal(relogio.timers.size, 0);
  });
});
