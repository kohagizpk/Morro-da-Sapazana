// 1.3.4b · Tempo real no desktop com socket simulado e relógio controlado.
// Nada de rede real; dados fictícios.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Mensagem, ResultadoMensagens, Usuario } from "../src/api.ts";
import { AGRUPAR_AVISOS_MS, type Conversa } from "../src/conversa.ts";
import { GerenciadorSessao, type MotivoFim, type OpcoesSessao } from "../src/sessao.ts";
import {
  ESPERAS_RECONEXAO_MS,
  esperaReconexao,
  JANELA_COMANDOS_MS,
  LIMITE_COMANDOS,
  lerEventoWs,
  PRAZO_TEMPO_REAL_MS,
  type SocketTempoReal,
  ClienteTempoReal,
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
  // Pedidos de aviso ao conectar (notices.enable) ficam à parte: estes testes olham a ordem dos canais.
  readonly pedidosDeAviso: string[] = [];
  send(texto: string) {
    if (texto === '{"type":"notices.enable"}' || texto === '{"type":"mentions.enable"}') this.pedidosDeAviso.push(texto);
    else this.enviados.push(texto);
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
    // Sem variação: as esperas ficam exatamente 1, 2, 4, 8 e 16 s.
    aleatorio: () => 0.5,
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
    const chat = { type: "call.chat", from: SERV_A, text: "oi 🐸", sentAt: "2026-12-18T10:00:00.000Z" };
    assert.deepEqual(lerEventoWs(JSON.stringify(chat)), chat);
    const juntos = { type: "call.together", from: SERV_A, media: { tipo: "youtube", id: "dQw4w9WgXcQ" }, playing: true, position: 1.5 };
    assert.deepEqual(lerEventoWs(JSON.stringify(juntos)), juntos);
    assert.equal(lerEventoWs(JSON.stringify({ ...juntos, media: { tipo: "youtube", id: "x" } })), null);
    assert.equal(lerEventoWs(JSON.stringify({ ...juntos, position: -1 })), null);
    assert.deepEqual(lerEventoWs(JSON.stringify({ ...juntos, owner: SERV_A })), { ...juntos, owner: SERV_A });
    assert.equal(lerEventoWs(JSON.stringify({ ...juntos, owner: "x" })), null);
    const assistindo = { type: "call.watching", from: SERV_A, ids: [CANAL_1] };
    assert.deepEqual(lerEventoWs(JSON.stringify(assistindo)), assistindo);
    assert.equal(lerEventoWs(JSON.stringify({ ...assistindo, ids: ["x"] })), null);
    const estado = { type: "call.status", from: SERV_A, muted: true, deafened: false };
    assert.deepEqual(lerEventoWs(JSON.stringify(estado)), estado);
    assert.equal(lerEventoWs(JSON.stringify({ ...estado, muted: "sim" })), null);
    const som = { type: "call.sound", serverId: SERV_A, channelId: CANAL_1, soundId: uuid(5), userId: uuid(6) };
    assert.deepEqual(lerEventoWs(JSON.stringify(som)), som);
    assert.equal(lerEventoWs(JSON.stringify({ ...som, soundId: "x" })), null);
    assert.equal(lerEventoWs(JSON.stringify({ ...som, extra: 1 })), null);
    const movida = { type: "call.moved", serverId: SERV_A, channelId: CANAL_1 };
    assert.deepEqual(lerEventoWs(JSON.stringify(movida)), movida);
    assert.equal(lerEventoWs(JSON.stringify({ ...movida, channelId: "x" })), null);
    assert.equal(lerEventoWs(JSON.stringify({ ...movida, extra: 1 })), null);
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
      JSON.stringify({ type: "servers.changed", serverId: SERV_A }),
      JSON.stringify({ type: "channels.changed" }),
      JSON.stringify({ type: "call.chat", from: SERV_A, text: "   ", sentAt: "2026-12-18T10:00:00.000Z" }),
      JSON.stringify({ type: "call.chat", from: SERV_A, text: "oi", sentAt: "ontem" }),
      JSON.stringify({ type: "call.chat", from: SERV_A, text: "oi" }),
      JSON.stringify({ type: "channels.changed", serverId: "x" }),
      JSON.stringify({ type: "invites.changed", serverId: SERV_A, name: "vazado" }),
    ];
    for (const quadro of recusados) assert.equal(lerEventoWs(quadro), null, String(quadro).slice(0, 40));
    assert.deepEqual(lerEventoWs('{"type":"servers.changed"}'), { type: "servers.changed" });
    for (const type of ["channels.changed", "invites.changed"]) {
      assert.deepEqual(lerEventoWs(JSON.stringify({ type, serverId: SERV_A })), { type, serverId: SERV_A });
    }
  });
});

describe("tempo real: listas atualizadas por aviso (1.4.8c)", () => {
  it("servidores, canais do servidor aberto e convites; a reconexão relê tudo", async () => {
    const leituras = { servidores: 0, canais: [] as string[] };
    const { g, sockets, relogio, ligar } = await montar({
      listarServidores: async () => {
        leituras.servidores++;
        return { ok: true, servidores: [] };
      },
      listarCanais: async (_token, serverId) => {
        leituras.canais.push(serverId);
        return { ok: true, canais: [] };
      },
    });
    const s = await ligar();
    g.abrirCanais(SERV_A);
    await tick();
    const base = { servidores: leituras.servidores, canais: leituras.canais.length };
    const revisao = g.revisaoConvites();

    s.receber({ type: "servers.changed" });
    await tick();
    assert.equal(leituras.servidores, base.servidores + 1);

    // Aviso de outro servidor não relê o aberto.
    s.receber({ type: "channels.changed", serverId: SERV_B });
    await tick();
    assert.equal(leituras.canais.length, base.canais);
    s.receber({ type: "channels.changed", serverId: SERV_A });
    await tick();
    assert.deepEqual(leituras.canais.slice(base.canais), [SERV_A]);
    assert.equal(g.canais().fase, "pronto");

    s.receber({ type: "invites.changed", serverId: SERV_A });
    await tick();
    assert.equal(g.revisaoConvites(), revisao + 1);
    assert.equal(g.tempoReal().fase, "ligado");

    // Queda e reconexão: os avisos perdidos viram uma releitura de cada lista.
    s.cair(1006);
    await relogio.avancar(ESPERAS_RECONEXAO_MS[0]);
    assert.equal(sockets.length, 2);
    await ligar();
    assert.equal(leituras.servidores, base.servidores + 2);
    assert.deepEqual(leituras.canais.slice(base.canais), [SERV_A, SERV_A]);
    assert.equal(g.revisaoConvites(), revisao + 2);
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
    // O auth e o pedido de avisos já usaram duas vagas. A última inscrição confirmada é a do canal 1.
    for (let i = 0; i < LIMITE_COMANDOS - 3; i++) {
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
    assert.equal(socket.enviados.length + socket.pedidosDeAviso.length, LIMITE_COMANDOS);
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

  // 1.3.5: 1001, 4002 e rede passaram a religar sozinhos; os limites, não.
  it("4001 e 4003 encerram a sessão; 4008, 4029, 4030 e protocolo pausam sem religar; 1001, 4002 e rede religam", async () => {
    for (const codigo of [4001, 4003]) {
      const { g, motivos, ligar: abrirSocket } = await montar();
      const socket = await abrirSocket();
      socket.cair(codigo);
      await tick();
      assert.equal(g.estado().fase, "fora");
      assert.deepEqual(motivos, ["recusada"]);
    }
    for (const [codigo, motivo, religa] of [
      [1001, "servidor", true],
      [4002, "servidor", true],
      [1006, "rede", true],
      [4029, "limite", false],
      [4030, "limite", false],
      [4008, "limite", false],
      [1002, "invalido", false],
      [1007, "invalido", false],
      [1008, "invalido", false],
      [1003, "invalido", false],
      [1009, "invalido", false],
    ] as const) {
      const { g, c, api, sockets, ligar: abrirSocket, relogio } = await montar();
      const socket = await abrirSocket();
      c.abrir(SERV_A, CANAL_1);
      socket.cair(codigo);
      await tick();
      assert.equal(g.estado().fase, "ativa");
      assert.deepEqual(g.tempoReal(), { fase: religa ? "reconectando" : "pausado", motivo }, String(codigo));
      assert.equal(api.leituras, 1, "a conversa que esperava a inscrição lê pelo HTTP");
      c.atualizar();
      await tick();
      assert.equal(api.leituras, 2, "Atualizar continua funcionando durante a queda");
      await relogio.avancar(ESPERAS_RECONEXAO_MS[0]);
      assert.equal(sockets.length, religa ? 2 : 1, `religar sozinho em ${codigo}`);
      await relogio.avancar(10 * 60_000);
      assert.ok(sockets.length <= 1 + ESPERAS_RECONEXAO_MS.length, "tentativas finitas");
    }
  });

  it("socket que não abre ou não confirma: prazo finito, conversa pelo HTTP e nova tentativa", async () => {
    const { g, c, api, sockets, relogio } = await montar();
    c.abrir(SERV_A, CANAL_1);
    assert.equal(api.leituras, 0);
    await relogio.avancar(PRAZO_TEMPO_REAL_MS);
    assert.deepEqual(g.tempoReal(), { fase: "reconectando", motivo: "prazo" });
    assert.equal(sockets[0].fechadoCom, 1000);
    assert.equal(api.leituras, 1);

    g.reconectarTempoReal();
    const segundo = sockets[1];
    segundo.abrir();
    segundo.receber({ type: "auth.ok" });
    await tick();
    assert.deepEqual(segundo.comandos().at(-1), { type: "subscribe", serverId: SERV_A, channelId: CANAL_1 });
    await relogio.avancar(PRAZO_TEMPO_REAL_MS);
    assert.deepEqual(g.tempoReal(), { fase: "reconectando", motivo: "prazo" }, "inscrição sem resposta também tem prazo");
    assert.equal(segundo.fechadoCom, 1000);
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

// 1.3.5 · Reconexão automática e recuperação das mensagens.
describe("tempo real: reconexão", () => {
  type Montado = Awaited<ReturnType<typeof montar>>;
  // Socket mais recente: abre, autentica e confirma o canal (se pedido).
  async function religar(m: Montado, alvo?: [string, string]) {
    const s = await m.ligar();
    if (alvo !== undefined) {
      s.receber(ok(alvo[0], alvo[1]));
      await tick();
    }
    return s;
  }
  // Avança até a tentativa n (com aleatorio 0,5 a espera é exata).
  const esperar = (m: Montado, n: number) => m.relogio.avancar(ESPERAS_RECONEXAO_MS[n - 1]);

  it("espera de 1, 2, 4, 8 e 16 s com variação de no máximo 10%", () => {
    for (let n = 1; n <= 5; n++) {
      const base = ESPERAS_RECONEXAO_MS[n - 1];
      assert.equal(esperaReconexao(n, 0.5), base);
      for (const r of [0, 0.25, 0.999999]) {
        const ms = esperaReconexao(n, r);
        assert.ok(ms >= base * 0.9 && ms <= base * 1.1, `${n}: ${ms}`);
      }
    }
    assert.equal(esperaReconexao(9, 0.5), 16_000, "não passa de 16 s");
  });

  it("falhas repetidas: 5 tentativas crescentes, uma por vez, depois só o botão", async () => {
    const m = await montar();
    const { g, c, api, sockets, relogio } = m;
    c.abrir(SERV_A, CANAL_1);
    await religar(m, [SERV_A, CANAL_1]);
    sockets[0].cair(1006);
    await tick();
    for (let n = 1; n <= 5; n++) {
      assert.deepEqual(g.tempoReal(), { fase: "reconectando", motivo: "rede" });
      await relogio.avancar(ESPERAS_RECONEXAO_MS[n - 1] - 1);
      assert.equal(sockets.length, n, `ainda esperando a tentativa ${n}`);
      await relogio.avancar(1);
      assert.equal(sockets.length, n + 1, `tentativa ${n}`);
      // A conexão abre e cai antes do auth.ok: abrir não zera o contador.
      sockets[n].abrir();
      sockets[n].cair(1006);
      await tick();
    }
    assert.deepEqual(g.tempoReal(), { fase: "pausado", motivo: "rede" });
    assert.equal(relogio.timers.size, 1, "só o prazo da sessão fica agendado");
    await relogio.avancar(60 * 60_000);
    assert.equal(sockets.length, 6, "nada sozinho depois da quinta");
    // HTTP continua; Reconectar faz uma tentativa e, se falhar, volta à pausa.
    const leituras = api.leituras;
    c.atualizar();
    await tick();
    assert.equal(api.leituras, leituras + 1);
    g.reconectarTempoReal();
    g.reconectarTempoReal(); // clique duplo
    assert.equal(sockets.length, 7);
    assert.deepEqual(g.tempoReal(), { fase: "reconectando", motivo: "rede" });
    sockets[6].cair(1006);
    await tick();
    assert.deepEqual(g.tempoReal(), { fase: "pausado", motivo: "rede" });
    await relogio.avancar(60_000);
    assert.equal(sockets.length, 7);
  });

  it("reconexão instável não zera o contador; 30 s estável com o canal confirmado zera", async () => {
    const m = await montar();
    const { g, c, sockets, relogio } = m;
    c.abrir(SERV_A, CANAL_1);
    await religar(m, [SERV_A, CANAL_1]);
    sockets[0].cair(1006);
    await esperar(m, 1);
    // Autentica e confirma, mas cai em 5 s: a próxima espera é a segunda (2 s).
    await religar(m, [SERV_A, CANAL_1]);
    await relogio.avancar(5000);
    sockets[1].cair(1006);
    await relogio.avancar(ESPERAS_RECONEXAO_MS[0]);
    assert.equal(sockets.length, 2, "não voltou a 1 s");
    await relogio.avancar(ESPERAS_RECONEXAO_MS[1] - ESPERAS_RECONEXAO_MS[0]);
    assert.equal(sockets.length, 3);
    // Autenticada, mas sem a confirmação do canal, não conta como estável.
    await religar(m);
    await relogio.avancar(PRAZO_TEMPO_REAL_MS - 1);
    sockets[2].cair(1006);
    await esperar(m, 3);
    assert.equal(sockets.length, 4, "terceira espera (4 s)");
    // Estável por 30 s: a próxima queda volta a esperar 1 s.
    await religar(m, [SERV_A, CANAL_1]);
    assert.equal(g.tempoReal().fase, "ligado");
    await relogio.avancar(30_000);
    sockets[3].cair(1001);
    await esperar(m, 1);
    assert.equal(sockets.length, 5);
  });

  it("o tempo esperando a troca de canal não conta como conexão estável", async () => {
    const m = await montar();
    m.c.abrir(SERV_A, CANAL_1);
    (await religar(m, [SERV_A, CANAL_1])).cair(1006);
    await esperar(m, 1);
    const s = await religar(m, [SERV_A, CANAL_1]);
    await m.relogio.avancar(29_000);
    m.c.abrir(SERV_A, CANAL_2);
    await m.relogio.avancar(1500);
    s.cair(1006);
    await m.relogio.avancar(1000);
    assert.equal(m.sockets.length, 2);
    await m.relogio.avancar(1000);
    assert.equal(m.sockets.length, 3);
  });

  it("clique durante a espera cancela a tentativa agendada; foco, retomada e StrictMode não criam outras", async () => {
    const m = await montar();
    const { g, c, sockets, relogio } = m;
    c.abrir(SERV_A, CANAL_1);
    await religar(m, [SERV_A, CANAL_1]);
    sockets[0].cair(1006);
    await relogio.avancar(ESPERAS_RECONEXAO_MS[0] / 2);
    g.reconectarTempoReal();
    assert.equal(sockets.length, 2, "tentou na hora");
    await relogio.avancar(ESPERAS_RECONEXAO_MS[0] * 2);
    assert.equal(sockets.length, 2, "a espera antiga foi cancelada");
    sockets[1].cair(1006);
    await tick();
    // Foco, abrir duas vezes (StrictMode) e retomada depois de "dormir" 40 s.
    for (let i = 0; i < 5; i++) {
      g.retomar();
      c.abrir(SERV_A, CANAL_1);
      await tick();
    }
    assert.equal(sockets.length, 2);
    await relogio.avancar(ESPERAS_RECONEXAO_MS[1]);
    assert.equal(sockets.length, 3, "só a tentativa agendada (2 s)");
    relogio.t += 40_000;
    g.retomar();
    g.retomar();
    await tick();
    assert.equal(g.estado().fase, "ativa");
    assert.equal(sockets.length, 3, "a retomada não abre outra conexão");
  });

  it("Bia volta e vê uma vez, na ordem, o que Ana enviou durante a queda, sem Atualizar", async () => {
    const m = await montar();
    const { g, c, api, sockets, relogio } = m;
    await m.entrar(CONTA_B);
    api.semear(SERV_A, CANAL_1, 3);
    c.abrir(SERV_A, CANAL_1);
    await religar(m, [SERV_A, CANAL_1]);
    assert.equal(aberta(g).mensagens.length, 3);
    const leituras = api.leituras;
    sockets.at(-1)?.cair(1006);
    await tick();
    // Ana envia durante a queda; nenhum aviso chega à Bia.
    const durante = api.semear(SERV_A, CANAL_1, 4);
    assert.equal(api.leituras, leituras, "a queda não dispara leitura sozinha");
    await esperar(m, 1);
    const novo = await m.ligar();
    assert.deepEqual(novo.comandos(), [
      { type: "auth", token: TOKEN_B },
      { type: "subscribe", serverId: SERV_A, channelId: CANAL_1 },
    ]);
    novo.receber(ok(SERV_A, CANAL_1));
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.equal(api.leituras, leituras + 1, "uma leitura de sincronização, sem aviso");
    const ids = aberta(g).mensagens.map((x) => x.id);
    assert.deepEqual(
      ids,
      api.lista(SERV_A, CANAL_1).map((x) => x.id),
      "ordem do servidor",
    );
    assert.deepEqual(
      ids.slice(-4),
      durante.map((x) => x.id),
    );
    assert.equal(new Set(ids).size, ids.length, "sem cópias");
    // Um aviso atrasado da mesma mensagem não duplica.
    novo.receber(criada(SERV_A, CANAL_1, api.seq));
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.equal(aberta(g).mensagens.length, 7);
    assert.equal(aberta(g).lacuna, false);
  });

  it("mudou de canal durante a queda (inclusive A-B-A): inscreve só o último e sincroniza ele", async () => {
    const m = await montar();
    const { g, c, api, sockets } = m;
    api.semear(SERV_A, CANAL_2, 2);
    c.abrir(SERV_A, CANAL_1);
    await religar(m, [SERV_A, CANAL_1]);
    sockets[0].cair(1006);
    await tick();
    const leituras = api.leituras;
    c.abrir(SERV_A, CANAL_2);
    c.abrir(SERV_B, CANAL_1);
    c.abrir(SERV_A, CANAL_2);
    await tick();
    assert.ok(api.leituras > leituras, "o HTTP lê na hora, sem esperar a reconexão");
    assert.equal(aberta(g).fase, "pronta");
    await esperar(m, 1);
    const novo = await m.ligar();
    assert.deepEqual(novo.comandos().slice(1), [{ type: "subscribe", serverId: SERV_A, channelId: CANAL_2 }]);
    const antes = api.leituras;
    api.semear(SERV_A, CANAL_2, 1);
    novo.receber(ok(SERV_A, CANAL_2));
    await m.relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.equal(api.leituras, antes + 1);
    assert.equal(aberta(g).channelId, CANAL_2);
    assert.equal(aberta(g).mensagens.length, 3);
  });

  it("lacuna maior que uma página: trecho preservado e tudo recuperável por páginas, sem buraco nem cópia", async () => {
    const m = await montar();
    const { g, c, api, sockets } = m;
    api.semear(SERV_A, CANAL_1, 10);
    c.abrir(SERV_A, CANAL_1);
    await religar(m, [SERV_A, CANAL_1]);
    const trecho = aberta(g).mensagens.map((x) => x.id);
    sockets[0].cair(1006);
    await tick();
    api.semear(SERV_A, CANAL_1, 75);
    await esperar(m, 1);
    await religar(m, [SERV_A, CANAL_1]);
    await m.relogio.avancar(AGRUPAR_AVISOS_MS);
    assert.deepEqual(
      aberta(g).mensagens.map((x) => x.id),
      trecho,
      "o trecho em leitura fica",
    );
    assert.equal(aberta(g).lacuna, true, "a tela avisa que há novas (sem salto silencioso)");
    // "Ver mensagens novas" e depois "Carregar anteriores" até o início.
    c.recarregar();
    await tick();
    assert.equal(aberta(g).lacuna, false);
    let voltas = 0;
    while (aberta(g).cursor !== null && voltas++ < 10) {
      c.carregarAnteriores();
      await tick();
    }
    const ids = aberta(g).mensagens.map((x) => x.id);
    assert.deepEqual(
      ids,
      api.lista(SERV_A, CANAL_1).map((x) => x.id),
      "85 mensagens, na ordem, sem buraco",
    );
    assert.equal(new Set(ids).size, 85);
    assert.equal(api.maximoEmCurso, 1);
  });

  it("perdeu o acesso durante a queda: subscribe.error ou 404 limpam a conversa e nada volta", async () => {
    // subscribe.error na reconexão; uma leitura antiga, com dados, não restaura.
    {
      const m = await montar();
      const { g, c, api, sockets } = m;
      api.semear(SERV_A, CANAL_1, 3);
      c.abrir(SERV_A, CANAL_1);
      await religar(m, [SERV_A, CANAL_1]);
      sockets[0].cair(1006);
      await tick();
      const segura = adiada<void>();
      api.segurar = segura.promessa;
      c.atualizar(); // leitura pelo HTTP durante a queda
      await tick();
      api.membros.get(SERV_A)?.delete(CONTA_A.id);
      await esperar(m, 1);
      const novo = await m.ligar();
      novo.receber({ type: "subscribe.error", serverId: SERV_A, channelId: CANAL_1, error: "not-found" });
      await tick();
      assert.equal(aberta(g).fase, "sem-acesso");
      assert.deepEqual(aberta(g).mensagens, []);
      api.resposta = { ok: true, pagina: { messages: [mensagem(1)], nextCursor: null } };
      api.segurar = null;
      segura.resolver();
      await tick();
      assert.deepEqual(aberta(g).mensagens, [], "a resposta velha não traz nada de volta");
      assert.equal(g.tempoReal().fase, "ligado");
      const comandos = novo.enviados.length;
      await m.relogio.avancar(60_000);
      assert.equal(novo.enviados.length, comandos, "não insiste no canal");
    }
    // subscribe.ok (corrida com a remoção), mas o GET de sincronização volta 404.
    {
      const m = await montar();
      const { g, c, api, sockets } = m;
      api.semear(SERV_A, CANAL_1, 3);
      c.abrir(SERV_A, CANAL_1);
      await religar(m, [SERV_A, CANAL_1]);
      sockets[0].cair(1006);
      await tick();
      api.membros.get(SERV_A)?.delete(CONTA_A.id);
      await esperar(m, 1);
      await religar(m, [SERV_A, CANAL_1]);
      await m.relogio.avancar(AGRUPAR_AVISOS_MS);
      assert.equal(aberta(g).fase, "sem-acesso");
      assert.deepEqual(aberta(g).mensagens, []);
    }
  });

  it("conexão antiga: eventos e fechamento atrasados não mexem em nada", async () => {
    const m = await montar();
    const { g, c, api, sockets, relogio } = m;
    c.abrir(SERV_A, CANAL_1);
    await religar(m, [SERV_A, CANAL_1]);
    const velho = sockets[0];
    // Handlers guardados antes da queda, como um evento já na fila do navegador.
    const aoMensagem = velho.onmessage;
    const aoFechar = velho.onclose;
    velho.cair(1006);
    await tick();
    assert.ok(velho.soltos);
    await esperar(m, 1);
    const novo = await religar(m, [SERV_A, CANAL_1]);
    await relogio.avancar(AGRUPAR_AVISOS_MS);
    const leituras = api.leituras;
    aoMensagem?.call(velho as never, { data: JSON.stringify(criada(SERV_A, CANAL_1, 1)) } as MessageEvent);
    aoFechar?.call(velho as never, { code: 1006 } as CloseEvent);
    await relogio.avancar(60_000);
    assert.equal(api.leituras, leituras);
    assert.equal(sockets.length, 2);
    assert.equal(g.tempoReal().fase, "ligado");
    assert.equal(novo.fechadoCom, null);
  });

  it("sair, expirar, trocar de conta ou 4001 durante a reconexão: nada sobra agendado", async () => {
    // Sair.
    {
      const m = await montar();
      await religar(m);
      m.sockets[0].cair(1006);
      await tick();
      m.g.sair();
      assert.deepEqual(m.g.tempoReal(), { fase: "desligado" });
      assert.equal(m.relogio.timers.size, 0);
      await m.relogio.avancar(60_000);
      assert.equal(m.sockets.length, 1);
    }
    // Expirar: o prazo da sessão vence antes da tentativa e não é renovado.
    {
      const m = await montar({}, 1000 + 60_000);
      await religar(m);
      await m.relogio.avancar(59_500);
      m.sockets[0].cair(1006);
      await tick();
      assert.equal(m.g.expiraEm, 61_000);
      await m.relogio.avancar(ESPERAS_RECONEXAO_MS[0]);
      assert.equal(m.g.estado().fase, "fora");
      assert.deepEqual(m.motivos, ["expirou"]);
      assert.equal(m.sockets.length, 1);
      assert.equal(m.relogio.timers.size, 0);
    }
    // Trocar de conta: a espera da Ana não abre conexão na sessão da Bia.
    {
      const m = await montar();
      await religar(m);
      m.sockets[0].cair(1006);
      await tick();
      await m.entrar(CONTA_B);
      assert.equal(m.sockets.length, 2, "uma conexão nova, da Bia");
      const daBia = await m.ligar();
      assert.deepEqual(daBia.comandos(), [{ type: "auth", token: TOKEN_B }]);
      await m.relogio.avancar(60_000);
      assert.equal(m.sockets.length, 2);
      assert.equal(m.g.tempoReal().fase, "ligado");
    }
    // 4001 na reconexão (servidor reiniciado com outra chave): login, sem nova tentativa.
    {
      const m = await montar();
      await religar(m);
      m.sockets[0].cair(1001);
      await esperar(m, 1);
      m.sockets[1].abrir();
      m.sockets[1].cair(4001);
      await tick();
      assert.equal(m.g.estado().fase, "fora");
      assert.deepEqual(m.motivos, ["recusada"]);
      await m.relogio.avancar(60_000);
      assert.equal(m.sockets.length, 2);
      assert.equal(m.relogio.timers.size, 0);
    }
  });
});

describe("tempo real: silenciados e comandos da chamada", () => {
  const nova = (serverId: string | null, channelId: string) => ({ type: "chat.new", serverId, channelId, from: CONTA_B.id });

  it("servidor ou canal silenciado não conta nem toca", async () => {
    const { g, ligar } = await montar({ listarSilenciados: async () => ({ ok: true, ids: [SERV_B] }) });
    const s = await ligar();
    g.carregarServidores();
    await tick();
    s.receber(nova(SERV_A, CANAL_1));
    assert.equal(g.naoLidas().get(`${SERV_A}/${CANAL_1}`), 1);
    s.receber(nova(SERV_B, CANAL_2));
    assert.equal(g.naoLidas().size, 1);

    const original = globalThis.fetch;
    globalThis.fetch = (async () => new Response(null, { status: 204 })) as typeof fetch;
    try {
      assert.equal(await g.silenciar(CANAL_1, true), true);
    } finally {
      globalThis.fetch = original;
    }
    assert.equal(g.naoLidas().size, 0, "silenciar limpa o que já estava contado");
    s.receber(nova(SERV_A, CANAL_1));
    assert.equal(g.naoLidas().size, 0);
  });

  it("comandos da chamada além do limite esperam e saem em ordem, sem se perder", async () => {
    const relogio = new RelogioFalso();
    const socket = new SocketFalso("ws://x");
    const cliente = new ClienteTempoReal({
      url: "ws://x",
      abrirSocket: () => socket,
      autenticar: (enviar: (t: string) => void) => {
        enviar('{"type":"auth"}');
        return true;
      },
      inscrito: () => {},
      novidade: () => {},
      sincronizarAmigos: () => {},
      semAcesso: () => {},
      indisponivel: () => {},
      sessaoRecusada: () => {},
      avisar: () => {},
      relogio,
    });
    cliente.ligar();
    socket.abrir();
    socket.receber({ type: "auth.ok" });
    const pedidos = Array.from({ length: 40 }, (_, n) => uuid(n));
    for (const serverId of pedidos) assert.equal(cliente.enviarChamada({ type: "calls.get", serverId } as never), true);
    const enviados = () => socket.comandos().filter((c) => c.type === "calls.get").map((c) => c.serverId);
    assert.ok(enviados().length < 40, "o limite segura parte");
    await relogio.avancar(60_000);
    assert.deepEqual(enviados(), pedidos);
  });
});
