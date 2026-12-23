// 1.3.4a · Avisos de mensagens por WebSocket. Servidor real em 127.0.0.1,
// porta 0 sorteada pelo sistema (nunca a 3000), banco temporário, dados
// fictícios e prazos curtos só aqui. Tudo é fechado em finally.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { describe, it, mock } from "node:test";
import { CHAMADA_MAXIMO_PARTICIPANTES, WS_FECHAMENTO, WS_QUADRO_MAXIMO_BYTES } from "@sapazana/shared";
import type { FastifyInstance } from "fastify";
import { construirApp } from "../src/app.ts";
import { emitirToken } from "../src/auth/token.ts";
import type { OpcoesTempoReal } from "../src/tempoReal.ts";
import { cadastrar, criarPastaTemporaria, SENHA_FICTICIA } from "./ajudantes.ts";

const ORIGEM = "tauri://localhost";
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Cliente de teste com o WebSocket nativo do Node. Guarda eventos em fila.
class Cliente {
  readonly ws: WebSocket;
  readonly eventos: Record<string, unknown>[] = [];
  readonly #esperas: ((evento: Record<string, unknown>) => void)[] = [];
  readonly aberto: Promise<boolean>;
  readonly fechamento: Promise<{ code: number; reason: string }>;

  constructor(url: string, origem: string | null = ORIGEM, extras: Record<string, unknown> = {}) {
    this.ws = new WebSocket(url, { headers: origem === null ? {} : { Origin: origem }, ...extras } as never);
    this.aberto = new Promise((r) => {
      this.ws.addEventListener("open", () => r(true));
      this.ws.addEventListener("error", () => r(false));
    });
    this.fechamento = new Promise((r) =>
      this.ws.addEventListener("close", (e) => r({ code: e.code, reason: e.reason })),
    );
    this.ws.addEventListener("message", (m) => {
      const evento = JSON.parse(String(m.data)) as Record<string, unknown>;
      const esperando = this.#esperas.shift();
      if (esperando) esperando(evento);
      else this.eventos.push(evento);
    });
  }

  enviar(comando: unknown): void {
    this.ws.send(typeof comando === "string" ? comando : JSON.stringify(comando));
  }

  proximo(ms = 2000): Promise<Record<string, unknown>> {
    const pronto = this.eventos.shift();
    if (pronto) return Promise.resolve(pronto);
    return new Promise((resolver, recusar) => {
      const receber = (evento: Record<string, unknown>) => {
        clearTimeout(prazo);
        resolver(evento);
      };
      const prazo = setTimeout(() => {
        this.#esperas.splice(this.#esperas.indexOf(receber), 1);
        recusar(new Error("nenhum evento chegou"));
      }, ms);
      this.#esperas.push(receber);
    });
  }

  async nada(ms = 200): Promise<void> {
    await espera(ms);
    assert.deepEqual(this.eventos, []);
  }

  async fechou(ms = 3000): Promise<{ code: number; reason: string }> {
    let prazo: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.fechamento,
        new Promise<never>((_r, recusar) => {
          prazo = setTimeout(() => recusar(new Error("a conexão não fechou")), ms);
        }),
      ]);
    } finally {
      clearTimeout(prazo);
    }
  }

  async autenticar(token: string): Promise<void> {
    assert.ok(await this.aberto, "a conexão abriu");
    this.enviar({ type: "auth", token });
    assert.deepEqual(await this.proximo(), { type: "auth.ok" });
  }

  async inscrever(serverId: string, channelId: string): Promise<void> {
    this.enviar({ type: "subscribe", serverId, channelId });
    assert.deepEqual(await this.proximo(), { type: "subscribe.ok", serverId, channelId });
  }

  sair(): void {
    if (this.ws.readyState <= 1) this.ws.close();
  }
}

interface Ambiente {
  app: FastifyInstance;
  url: string;
  caminhoBanco: string;
  clientes: Cliente[];
  cliente(origem?: string | null, extras?: Record<string, unknown>, caminho?: string): Cliente;
  conta(username: string): Promise<{ id: string; token: string }>;
  pedir(
    metodo: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    token: string,
    payload?: unknown,
  ): Promise<{ status: number; corpo: Record<string, unknown> }>;
}

// Monta uma instância isolada, roda o teste e fecha tudo, mesmo com falha.
async function comServidor(tempoReal: Partial<OpcoesTempoReal>, teste: (a: Ambiente) => Promise<void>, agora?: () => number): Promise<void> {
  const pasta = await criarPastaTemporaria();
  const app = await construirApp({
    caminhoBanco: pasta.caminhoBanco,
    limiteCadastro: { maximo: 100, janelaMs: 60_000 },
    limiteEnvioMensagens: { maximo: 500, janelaMs: 60_000 },
    tempoReal,
    agora,
  });
  const clientes: Cliente[] = [];
  try {
    const endereco = await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as AddressInfo;
    assert.notEqual(port, 3000);
    assert.equal(endereco, `http://127.0.0.1:${port}`, "o endereço é o desta instância");
    const url = `ws://127.0.0.1:${port}/ws`;
    const ambiente: Ambiente = {
      app,
      url,
      caminhoBanco: pasta.caminhoBanco,
      clientes,
      cliente(origem = ORIGEM, extras = {}, caminho = url) {
        const c = new Cliente(caminho, origem, extras);
        clientes.push(c);
        return c;
      },
      async conta(username) {
        const r = await cadastrar(app, { username, password: SENHA_FICTICIA });
        assert.equal(r.statusCode, 201);
        const id = (r.json() as { user: { id: string } }).user.id;
        return { id, token: emitirToken(app, id) };
      },
      async pedir(metodo, caminho, token, payload) {
        const r = await app.inject({
          method: metodo,
          url: caminho,
          payload: payload as never,
          headers: { authorization: `Bearer ${token}` },
        });
        return { status: r.statusCode, corpo: r.body === "" ? {} : r.json() };
      },
    };
    await teste(ambiente);
  } finally {
    for (const c of clientes) c.sair();
    await app.close();
    await pasta.remover();
  }
}

// Ana dona de um servidor com dois canais; Bia membro; Caio de fora.
async function comunidade(a: Ambiente) {
  const ana = await a.conta("ana_ws");
  const bia = await a.conta("bia_ws");
  const caio = await a.conta("caio_ws");
  const servidor = (await a.pedir("POST", "/servers", ana.token, { name: "Morro" })).corpo.server as { id: string };
  const canal = async (name: string, kind = "text") =>
    ((await a.pedir("POST", `/servers/${servidor.id}/channels`, ana.token, { name, kind })).corpo.channel as { id: string })
      .id;
  const geral = await canal("geral");
  const outro = await canal("outro");
  // Chamadas só em canal de voz.
  const vozGeral = await canal("geral", "voice");
  const vozOutro = await canal("outro", "voice");
  const convite = (await a.pedir("POST", `/servers/${servidor.id}/invites`, ana.token, {})).corpo.invite as {
    code: string;
  };
  assert.equal((await a.pedir("POST", "/invites/accept", bia.token, { code: convite.code })).status, 200);
  const enviar = (conta: { token: string }, channelId: string, text: string, clientMessageId = crypto.randomUUID()) =>
    a.pedir("POST", `/servers/${servidor.id}/channels/${channelId}/messages`, conta.token, { text, clientMessageId });
  return { ana, bia, caio, S: servidor.id, geral, outro, vozGeral, vozOutro, enviar };
}

describe("tempo real: entrada na conexão", () => {
  it("aceita só as três origens do app, sem consulta e sem subprotocolo", async () => {
    await comServidor({}, async (a) => {
      for (const origem of ["http://127.0.0.1:1420", "tauri://localhost", "http://tauri.localhost"]) {
        assert.equal(await a.cliente(origem).aberto, true, origem);
      }
      const recusadas: [string | null, Record<string, unknown>, string][] = [
        [null, {}, a.url],
        ["null", {}, a.url],
        ["http://localhost:1420", {}, a.url],
        ["http://127.0.0.1:1420.exemplo.invalid", {}, a.url],
        ["https://tauri.localhost", {}, a.url],
        [ORIGEM, {}, `${a.url}?token=abc`],
        [ORIGEM, {}, `${a.url}?`],
        [ORIGEM, { protocols: ["bearer.abc"] }, a.url],
      ];
      for (const [origem, extras, caminho] of recusadas) {
        assert.equal(await a.cliente(origem, extras, caminho).aberto, false, `${origem} ${caminho}`);
      }
      // A API HTTP continua igual.
      const saude = await fetch(`${a.url.replace("ws:", "http:").replace("/ws", "/health")}`);
      assert.equal(saude.status, 200);
    });
  });

  it("autenticação: ausente, inválida, vencida, repetida, conta apagada e comandos antes dela", async () => {
    const erros = mock.method(console, "error", () => {});
    try {
      await comServidor({ prazoAutenticacaoMs: 200 }, async (a) => {
        const ana = await a.conta("ana_auth");
        const vencido = a.app.jwt.sign({ sub: ana.id, iat: Math.floor(Date.now() / 1000) - 2000 });

        assert.equal((await a.cliente().fechou()).code, WS_FECHAMENTO.AUTENTICACAO_DEMOROU);
        const casos: [unknown, number][] = [
          [{ type: "auth", token: "a.b.c" }, WS_FECHAMENTO.AUTENTICACAO_RECUSADA],
          [{ type: "auth", token: vencido }, WS_FECHAMENTO.AUTENTICACAO_RECUSADA],
          [{ type: "subscribe", serverId: ana.id, channelId: ana.id }, WS_FECHAMENTO.PROTOCOLO],
          [{ type: "unsubscribe" }, WS_FECHAMENTO.PROTOCOLO],
          [{ type: "auth", token: ana.token, extra: 1 }, WS_FECHAMENTO.PROTOCOLO],
          [`{"type":"auth","token":`, WS_FECHAMENTO.PROTOCOLO],
          [{ type: "message", text: "oi" }, WS_FECHAMENTO.PROTOCOLO],
          [`{"type":"auth","token":"${"a".repeat(WS_QUADRO_MAXIMO_BYTES + 100)}"}`, WS_FECHAMENTO.GRANDE_DEMAIS],
        ];
        for (const [comando, codigo] of casos) {
          const c = a.cliente();
          assert.ok(await c.aberto);
          c.enviar(comando);
          const fim = await c.fechou();
          // Quadro enorme: o servidor fecha no meio do envio e, no Windows, o cliente vê a queda (1006) em vez do 1009.
          const grande = codigo === WS_FECHAMENTO.GRANDE_DEMAIS;
          assert.ok(fim.code === codigo || (grande && fim.code === 1006), `${fim.code}: ${JSON.stringify(comando).slice(0, 60)}`);
          assert.ok(!fim.reason.includes(ana.token) && !fim.reason.includes(vencido));
          assert.deepEqual(c.eventos, [], "nada antes de autenticar");
        }
        // Quadro binário.
        const binario = a.cliente();
        assert.ok(await binario.aberto);
        binario.ws.send(new Uint8Array([1, 2, 3]));
        assert.equal((await binario.fechou()).code, WS_FECHAMENTO.FORMATO);

        // Auth repetido depois de aceito.
        const duas = a.cliente();
        await duas.autenticar(ana.token);
        duas.enviar({ type: "auth", token: ana.token });
        assert.equal((await duas.fechou()).code, WS_FECHAMENTO.PROTOCOLO);

        // Conta apagada: o token assinado continua bem formado, mas é recusado.
        const banco = new DatabaseSync(a.caminhoBanco);
        try {
          banco.prepare("DELETE FROM users WHERE id = ?").run(ana.id);
        } finally {
          banco.close();
        }
        const apagada = a.cliente();
        assert.ok(await apagada.aberto);
        apagada.enviar({ type: "auth", token: ana.token });
        assert.equal((await apagada.fechou()).code, WS_FECHAMENTO.AUTENTICACAO_RECUSADA);

        const registros = erros.mock.calls.map((c) => String(c.arguments[0])).join("\n");
        assert.ok(!registros.includes(ana.token) && !registros.includes(vencido), "nenhum token no terminal");
      });
    } finally {
      erros.mock.restore();
    }
  });

  it("um só IP não passa do limite de conexões, mesmo sem autenticar", async () => {
    await comServidor({ conexoesPorIp: 2 }, async (a) => {
      const um = a.cliente();
      const dois = a.cliente();
      assert.ok((await um.aberto) && (await dois.aberto));
      assert.equal(await a.cliente().aberto, false, "a terceira do mesmo IP é recusada no upgrade");
    });
  });

  it("conexões já autenticadas não contam no limite por IP (CGNAT)", async () => {
    await comServidor({ conexoesPorIp: 2 }, async (a) => {
      const { ana } = await comunidade(a);
      await a.cliente().autenticar(ana.token);
      await a.cliente().autenticar(ana.token);
      assert.equal(await a.cliente().aberto, true, "as logadas liberam a cota de quem ainda não autenticou");
    });
  });

  it("limites de comandos, de conexões por conta e no total", async () => {
    await comServidor(
      { comandos: { maximo: 4, janelaMs: 10_000 }, conexoesPorConta: 2, conexoesTotais: 4 },
      async (a) => {
        const { ana, S, geral } = await comunidade(a);
        const rapido = a.cliente();
        await rapido.autenticar(ana.token);
        for (let i = 0; i < 4; i++) rapido.enviar({ type: "subscribe", serverId: S, channelId: geral });
        assert.equal((await rapido.fechou()).code, WS_FECHAMENTO.MUITOS_COMANDOS);

        const um = a.cliente();
        const dois = a.cliente();
        await um.autenticar(ana.token);
        await dois.autenticar(ana.token);
        const tres = a.cliente();
        assert.ok(await tres.aberto);
        tres.enviar({ type: "auth", token: ana.token });
        assert.equal((await tres.fechou()).code, WS_FECHAMENTO.MUITAS_CONEXOES);

        // No total: duas abertas + duas sem auth enchem o limite de 4.
        const x = a.cliente();
        const y = a.cliente();
        assert.ok((await x.aberto) && (await y.aberto));
        assert.equal(await a.cliente().aberto, false, "a quinta é recusada no upgrade");
      },
    );
  });
});

describe("tempo real: avisos", () => {
  it("Ana envia, Bia e a outra janela da Ana recebem o aviso, Caio nada; o GET traz o conteúdo", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, caio, S, geral, enviar } = await comunidade(a);
      const daBia = a.cliente();
      await daBia.autenticar(bia.token);
      await daBia.inscrever(S, geral);
      const outraJanelaDaAna = a.cliente("http://127.0.0.1:1420");
      await outraJanelaDaAna.autenticar(ana.token);
      await outraJanelaDaAna.inscrever(S, geral);
      const doCaio = a.cliente();
      await doCaio.autenticar(caio.token);
      doCaio.enviar({ type: "subscribe", serverId: S, channelId: geral });
      assert.deepEqual(await doCaio.proximo(), {
        type: "subscribe.error",
        serverId: S,
        channelId: geral,
        error: "not-found",
      });

      const clientMessageId = crypto.randomUUID();
      const envio = await enviar(ana, geral, "Oi, Bia! segredo fictício", clientMessageId);
      assert.equal(envio.status, 201);
      const messageId = (envio.corpo.message as { id: string }).id;
      const aviso = { type: "message.created", serverId: S, channelId: geral, messageId };
      assert.deepEqual(await daBia.proximo(), aviso);
      assert.deepEqual(await outraJanelaDaAna.proximo(), aviso);
      const lido = await a.pedir("GET", `/servers/${S}/channels/${geral}/messages`, bia.token);
      assert.deepEqual(
        (lido.corpo.messages as { id: string; text: string }[]).map((m) => [m.id, m.text]),
        [[messageId, "Oi, Bia! segredo fictício"]],
      );

      // Repetição idempotente (200), conflito (409) e recusa (400): nenhum aviso.
      assert.equal((await enviar(ana, geral, "Oi, Bia! segredo fictício", clientMessageId)).status, 200);
      assert.equal((await enviar(ana, geral, "outro texto", clientMessageId)).status, 409);
      assert.equal((await enviar(ana, geral, "   ")).status, 400);
      assert.equal((await enviar(caio, geral, "intruso")).status, 404);
      await daBia.nada();
      await outraJanelaDaAna.nada();
      await doCaio.nada();
    });
  });

  it("1.4.8c: avisos de servidores, canais e convites só para quem pode ler a lista", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, caio, S } = await comunidade(a);
      const daAna = a.cliente();
      await daAna.autenticar(ana.token);
      const daBia = a.cliente();
      await daBia.autenticar(bia.token);
      const doCaio = a.cliente();
      await doCaio.autenticar(caio.token);

      // Canal novo: os dois membros, sem o nome do canal; Caio nada.
      assert.equal((await a.pedir("POST", `/servers/${S}/channels`, ana.token, { name: "novo" })).status, 201);
      assert.deepEqual(await daAna.proximo(), { type: "channels.changed", serverId: S });
      assert.deepEqual(await daBia.proximo(), { type: "channels.changed", serverId: S });
      // Recusas (membro sem ser dono, nome repetido) não avisam ninguém.
      assert.equal((await a.pedir("POST", `/servers/${S}/channels`, bia.token, { name: "intruso" })).status, 404);
      assert.equal((await a.pedir("POST", `/servers/${S}/channels`, ana.token, { name: "novo" })).status, 409);

      // Convites: só a dona lista, então só a dona recebe.
      const convite = (await a.pedir("POST", `/servers/${S}/invites`, ana.token, {})).corpo.invite as { id: string; code: string };
      assert.deepEqual(await daAna.proximo(), { type: "invites.changed", serverId: S });
      assert.equal((await a.pedir("POST", `/servers/${S}/invites`, bia.token, {})).status, 404);

      // Caio entra: só a lista dele muda.
      assert.equal((await a.pedir("POST", "/invites/accept", caio.token, { code: convite.code })).status, 200);
      assert.deepEqual(await doCaio.proximo(), { type: "servers.changed" });

      const revogacao = await a.app.inject({
        method: "POST",
        url: `/servers/${S}/invites/${convite.id}/revoke`,
        payload: {},
        headers: { authorization: `Bearer ${ana.token}` },
      });
      assert.equal(revogacao.statusCode, 204);
      assert.deepEqual(await daAna.proximo(), { type: "invites.changed", serverId: S });

      // Servidor novo da Bia: só as janelas dela.
      assert.equal((await a.pedir("POST", "/servers", bia.token, { name: "Da Bia" })).status, 201);
      assert.deepEqual(await daBia.proximo(), { type: "servers.changed" });

      await daAna.nada();
      await daBia.nada();
      await doCaio.nada();
    });
  });

  it("dois canais: troca, A-B-A sem esperar, falha que remove a anterior e cancelamento", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, S, geral, outro, enviar } = await comunidade(a);
      const c = a.cliente();
      await c.autenticar(bia.token);
      await c.inscrever(S, geral);
      await c.inscrever(S, outro);
      await enviar(ana, geral, "no geral");
      await c.nada();
      const noOutro = await enviar(ana, outro, "no outro");
      assert.equal((await c.proximo()).messageId, (noOutro.corpo.message as { id: string }).id);

      // A, B, A em sequência: as respostas vêm em ordem e só a última vale.
      c.enviar({ type: "subscribe", serverId: S, channelId: geral });
      c.enviar({ type: "subscribe", serverId: S, channelId: outro });
      c.enviar({ type: "subscribe", serverId: S, channelId: geral });
      assert.deepEqual(
        [(await c.proximo()).channelId, (await c.proximo()).channelId, (await c.proximo()).channelId],
        [geral, outro, geral],
      );
      await enviar(ana, outro, "ignorado");
      const noGeral = await enviar(ana, geral, "vale");
      assert.deepEqual(await c.proximo(), {
        type: "message.created",
        serverId: S,
        channelId: geral,
        messageId: (noGeral.corpo.message as { id: string }).id,
      });
      await c.nada();

      // Uma inscrição que falha também tira a anterior. Não revela se o canal existe.
      const inexistente = crypto.randomUUID();
      c.enviar({ type: "subscribe", serverId: S, channelId: inexistente });
      assert.deepEqual(await c.proximo(), {
        type: "subscribe.error",
        serverId: S,
        channelId: inexistente,
        error: "not-found",
      });
      c.enviar({ type: "subscribe", serverId: crypto.randomUUID(), channelId: geral });
      assert.equal((await c.proximo()).type, "subscribe.error");
      await enviar(ana, geral, "sem inscrição");
      await c.nada();

      await c.inscrever(S, geral);
      c.enviar({ type: "unsubscribe" });
      assert.deepEqual(await c.proximo(), { type: "unsubscribe.ok" });
      await enviar(ana, geral, "depois de cancelar");
      await c.nada();

      // UUID inválido depois do auth: comando fora do formato fecha a conexão.
      c.enviar({ type: "subscribe", serverId: "x", channelId: geral });
      assert.equal((await c.fechou()).code, WS_FECHAMENTO.PROTOCOLO);

      // Fechar com a consulta da inscrição ainda em andamento não deixa resto.
      const apressado = a.cliente();
      await apressado.autenticar(bia.token);
      apressado.enviar({ type: "subscribe", serverId: S, channelId: geral });
      apressado.ws.close();
      await apressado.fechou();
      await espera(100);
      assert.equal(a.app.websocketServer.clients.size, 0);
      await enviar(ana, geral, "ninguém inscrito");
    });
  });

  it("comandos no mesmo ciclo respeitam a ordem e não deixam inscrição antiga", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, S, geral, enviar } = await comunidade(a);
      const c = a.cliente();
      await c.autenticar(bia.token);
      const [socket] = a.app.websocketServer.clients;
      // Simula dois quadros já disponíveis na mesma leitura do socket.
      const receber = (comando: object) => socket.emit("message", Buffer.from(JSON.stringify(comando)), false);
      const valido = { type: "subscribe", serverId: S, channelId: geral };
      receber(valido);
      receber({ type: "unsubscribe" });
      assert.equal((await c.proximo()).type, "subscribe.ok");
      assert.equal((await c.proximo()).type, "unsubscribe.ok");
      assert.equal((await enviar(ana, geral, "após sair")).status, 201);
      await c.nada();

      receber(valido);
      receber({ ...valido, channelId: crypto.randomUUID() });
      assert.equal((await c.proximo()).type, "subscribe.ok");
      assert.equal((await c.proximo()).type, "subscribe.error");
      assert.equal((await enviar(ana, geral, "após recusa")).status, 201);
      await c.nada();
    });
  });

  it("o batimento encerra a inscrição sem vínculo mesmo em canal silencioso", async () => {
    await comServidor({ intervaloPingMs: 150 }, async (a) => {
      const { bia, S, geral } = await comunidade(a);
      const c = a.cliente();
      await c.autenticar(bia.token);
      await c.inscrever(S, geral);
      const banco = new DatabaseSync(a.caminhoBanco);
      try {
        banco.prepare("DELETE FROM server_members WHERE user_id = ?").run(bia.id);
      } finally {
        banco.close();
      }
      assert.deepEqual(await c.proximo(), { type: "subscription.ended", serverId: S, channelId: geral });
      await c.nada();
    });
  });

  it("perda de vínculo e conta apagada com a conexão aberta", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, S, geral, enviar } = await comunidade(a);
      const c = a.cliente();
      await c.autenticar(bia.token);
      await c.inscrever(S, geral);
      const banco = new DatabaseSync(a.caminhoBanco);
      try {
        banco.prepare("DELETE FROM server_members WHERE user_id = ?").run(bia.id);
        await enviar(ana, geral, "a Bia não pode ver");
        assert.deepEqual(await c.proximo(), { type: "subscription.ended", serverId: S, channelId: geral });
        await enviar(ana, geral, "nem esta");
        await c.nada();

        // Outra conta, inscrita, apagada direto no banco: a próxima entrega fecha.
        const dani = await a.conta("dani_ws");
        banco.prepare("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)").run(S, dani.id);
        const d = a.cliente();
        await d.autenticar(dani.token);
        await d.inscrever(S, geral);
        banco.prepare("DELETE FROM users WHERE id = ?").run(dani.id);
        await enviar(ana, geral, "para ninguém");
        assert.equal((await d.fechou()).code, WS_FECHAMENTO.SESSAO_ENCERRADA);
        assert.deepEqual(d.eventos, []);
      } finally {
        banco.close();
      }
    });
  });

  it("o prazo do token fecha uma conexão ociosa, sem renovar", async () => {
    await comServidor({}, async (a) => {
      const ana = await a.conta("ana_prazo");
      // Emitido há 898 s: faltam cerca de 2 s dos 900.
      const curto = a.app.jwt.sign({ sub: ana.id, iat: Math.floor(Date.now() / 1000) - 898 });
      const c = a.cliente();
      await c.autenticar(curto);
      const inicio = Date.now();
      assert.equal((await c.fechou(5000)).code, WS_FECHAMENTO.SESSAO_ENCERRADA);
      assert.ok(Date.now() - inicio < 4000);
    });
  });

  it("1.8: auth.renew da mesma conta estende o prazo; de outra conta ou antes do auth, fecha", async () => {
    await comServidor({}, async (a) => {
      const ana = await a.conta("ana_renova");
      const bia = await a.conta("bia_renova");
      const curto = a.app.jwt.sign({ sub: ana.id, iat: Math.floor(Date.now() / 1000) - 898 });

      const c = a.cliente();
      await c.autenticar(curto);
      c.enviar({ type: "auth.renew", token: emitirToken(a.app, ana.id) });
      await c.nada(3000); // passou do prazo antigo (~2 s) e continua aberta, sem resposta
      assert.equal(c.ws.readyState, WebSocket.OPEN);

      const outra = a.cliente();
      await outra.autenticar(ana.token);
      outra.enviar({ type: "auth.renew", token: bia.token });
      assert.equal((await outra.fechou()).code, WS_FECHAMENTO.AUTENTICACAO_RECUSADA);

      const cedo = a.cliente();
      assert.ok(await cedo.aberto);
      cedo.enviar({ type: "auth.renew", token: ana.token });
      assert.equal((await cedo.fechou()).code, WS_FECHAMENTO.PROTOCOLO);
    });
  });
});

describe("tempo real: falhas e encerramento", () => {
  it("erro de banco na inscrição derruba só a conexão; o HTTP continua", async () => {
    const erros = mock.method(console, "error", () => {});
    try {
      await comServidor({}, async (a) => {
        const { bia, S, geral, enviar, ana } = await comunidade(a);
        const c = a.cliente();
        await c.autenticar(bia.token);
        const banco = new DatabaseSync(a.caminhoBanco);
        try {
          banco.exec("ALTER TABLE server_members RENAME TO membros_fora");
          c.enviar({ type: "subscribe", serverId: S, channelId: geral });
          assert.equal((await c.fechou()).code, 1006);
          banco.exec("ALTER TABLE membros_fora RENAME TO server_members");
        } finally {
          banco.close();
        }
        assert.equal((await enviar(ana, geral, "segue funcionando")).status, 201);
        const registros = erros.mock.calls.map((x) => String(x.arguments[0])).join("\n");
        assert.match(registros, /Erro na conexão de tempo real/);
        assert.ok(!registros.includes(bia.token) && !registros.includes("server_members"));
      });
    } finally {
      erros.mock.restore();
    }
  });

  it("cliente lento e falha de entrega não viram erro no POST", async () => {
    await comServidor({ filaMaximaBytes: 1024 }, async (a) => {
      const { ana, bia, S, geral, enviar } = await comunidade(a);
      const lento = a.cliente();
      await lento.autenticar(bia.token);
      await lento.inscrever(S, geral);
      const quebrado = a.cliente();
      await quebrado.autenticar(ana.token);
      await quebrado.inscrever(S, geral);
      const normal = a.cliente();
      await normal.autenticar(bia.token);
      await normal.inscrever(S, geral);
      const [doLento, doQuebrado] = [...a.app.websocketServer.clients];
      Object.defineProperty(doLento, "bufferedAmount", { value: 5000 });
      doQuebrado.send = () => {
        throw new Error("falha simulada");
      };
      const envio = await enviar(ana, geral, "para todos");
      assert.equal(envio.status, 201);
      assert.equal((await normal.proximo()).type, "message.created");
      assert.equal((await lento.fechou()).code, WS_FECHAMENTO.CLIENTE_LENTO);
      assert.equal((await quebrado.fechou()).code, 1006);
      // O servidor solta o socket ao concluir o fechamento, logo depois do cliente.
      await espera(100);
      assert.equal(a.app.websocketServer.clients.size, 1);
    });
  });

  it("ping sem pong derruba a conexão; quem responde continua", async () => {
    await comServidor({ intervaloPingMs: 100 }, async (a) => {
      const ana = await a.conta("ana_ping");
      const mudo = a.cliente();
      await mudo.autenticar(ana.token);
      const vivo = a.cliente();
      await vivo.autenticar(ana.token);
      const [doMudo] = [...a.app.websocketServer.clients];
      // Sem ping de verdade, o cliente nunca responde: simula a rede caída.
      doMudo.ping = () => {};
      assert.equal((await mudo.fechou(2000)).code, 1006);
      await espera(350);
      assert.equal(vivo.ws.readyState, WebSocket.OPEN);
    });
  });

  it("app.close() fecha as conexões abertas com 1001 e não deixa nada pendurado", async () => {
    const pasta = await criarPastaTemporaria();
    const app = await construirApp({ caminhoBanco: pasta.caminhoBanco, tempoReal: { prazoAutenticacaoMs: 60_000 } });
    try {
      await app.listen({ host: "127.0.0.1", port: 0 });
      const { port } = app.server.address() as AddressInfo;
      const r = await cadastrar(app, { username: "ana_fim", password: SENHA_FICTICIA });
      const token = emitirToken(app, (r.json() as { user: { id: string } }).user.id);
      const autenticado = new Cliente(`ws://127.0.0.1:${port}/ws`);
      await autenticado.autenticar(token);
      const semAuth = new Cliente(`ws://127.0.0.1:${port}/ws`);
      assert.ok(await semAuth.aberto);
      const inicio = Date.now();
      await app.close();
      assert.ok(Date.now() - inicio < 2000, "fecha rápido mesmo com sockets abertos");
      assert.equal((await autenticado.fechou()).code, WS_FECHAMENTO.SERVIDOR_SAINDO);
      assert.equal((await semAuth.fechou()).code, WS_FECHAMENTO.SERVIDOR_SAINDO);
      assert.equal(app.websocketServer.clients.size, 0);
    } finally {
      await app.close();
      await pasta.remover();
    }
  });
});

describe("2.1 · chamadas de voz", () => {
  const oferta = { type: "offer", sdp: "v=0 oferta" };
  const resposta = { type: "answer", sdp: "v=0 resposta" };
  // Pula os calls.state que chegam a todos os membros a cada mudança.
  async function ate(c: Cliente, ...tipos: string[]): Promise<Record<string, unknown>> {
    for (let i = 0; i < 20; i += 1) {
      const evento = await c.proximo();
      if (tipos.includes(evento.type as string)) return evento;
    }
    throw new Error(`nenhum ${tipos.join(" ou ")}`);
  }

  it("entrar, ver quem está, repassar a conexão só dentro da chamada e sair", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, caio, S, vozGeral: geral } = await comunidade(a);
      const [A, B, C] = [a.cliente(), a.cliente(), a.cliente()];
      await A.autenticar(ana.token);
      await B.autenticar(bia.token);
      await C.autenticar(caio.token);

      // Caio é de fora: não vê nem entra.
      C.enviar({ type: "calls.get", serverId: S });
      assert.deepEqual(await C.proximo(), { type: "calls.state", serverId: S, calls: [] });
      C.enviar({ type: "call.join", serverId: S, channelId: geral });
      assert.deepEqual(await C.proximo(), { type: "call.error", serverId: S, channelId: geral, error: "not-found" });

      A.enviar({ type: "call.join", serverId: S, channelId: geral });
      assert.deepEqual(await A.proximo(), { type: "call.joined", serverId: S, channelId: geral, participants: [] });
      const soAna = { type: "calls.state", serverId: S, calls: [{ channelId: geral, participants: [ana.id] }] };
      assert.deepEqual(await A.proximo(), soAna);
      assert.deepEqual(await B.proximo(), soAna);

      B.enviar({ type: "call.join", serverId: S, channelId: geral });
      assert.deepEqual(await B.proximo(), { type: "call.joined", serverId: S, channelId: geral, participants: [ana.id] });
      const anaEBia = { type: "calls.state", serverId: S, calls: [{ channelId: geral, participants: [ana.id, bia.id] }] };
      assert.deepEqual(await B.proximo(), anaEBia);
      assert.deepEqual(await A.proximo(), anaEBia);

      // Quem entrou oferece; quem estava responde.
      B.enviar({ type: "call.signal", to: ana.id, description: oferta });
      assert.deepEqual(await A.proximo(), { type: "call.signal", from: bia.id, description: oferta });
      A.enviar({ type: "call.signal", to: bia.id, description: resposta });
      assert.deepEqual(await B.proximo(), { type: "call.signal", from: ana.id, description: resposta });

      // Fora da chamada, o sinal some; para alguém fora dela também.
      C.enviar({ type: "call.signal", to: ana.id, description: oferta });
      A.enviar({ type: "call.signal", to: caio.id, description: oferta });
      // Formato errado fecha a conexão, como qualquer comando inválido.
      const D = a.cliente();
      await D.autenticar(caio.token);
      D.enviar({ type: "call.signal", to: ana.id, description: { type: "pranswer", sdp: "x" } });
      assert.equal((await D.fechou()).code, WS_FECHAMENTO.PROTOCOLO);
      await A.nada();
      await C.nada();

      B.enviar({ type: "call.leave" });
      assert.deepEqual(await B.proximo(), { type: "call.left", reason: "requested" });
      assert.deepEqual(await B.proximo(), soAna);
      assert.deepEqual(await A.proximo(), soAna);

      // Fechar a janela tira da chamada.
      A.sair();
      assert.deepEqual(await B.proximo(), { type: "calls.state", serverId: S, calls: [] });
    });
  });

  it("lista de membros traz o status só de quem está conectado", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, S } = await comunidade(a);
      const A = a.cliente();
      await A.autenticar(ana.token);
      A.enviar({ type: "presence.set", status: "away" });
      await espera(100);
      const r = await a.pedir("GET", `/servers/${S}/members`, bia.token);
      const status = Object.fromEntries((r.corpo.members as { id: string; presence?: string }[]).map((m) => [m.id, m.presence]));
      assert.deepEqual([status[ana.id], status[bia.id]], ["away", undefined]);
    });
  });

  it("cronômetro e status da chamada: só para quem pediu, mudados por quem está nela", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, S, vozGeral: geral } = await comunidade(a);
      const [A, B] = [a.cliente(), a.cliente()];
      await A.autenticar(ana.token);
      await B.autenticar(bia.token);
      A.enviar({ type: "call.info.enable" });
      A.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(A, "call.info");
      // Quem está fora da chamada não muda nada.
      B.enviar({ type: "call.topic", text: "de fora" });
      A.enviar({ type: "call.topic", text: " 😐 la ele " });
      const info = await ate(A, "call.info");
      const [chamada] = info.calls as { channelId: string; elapsed: number; status: string }[];
      assert.deepEqual([chamada.channelId, chamada.status, chamada.elapsed >= 0], [geral, "😐 la ele", true]);
      // B não pediu: só recebe calls.state.
      await ate(B, "calls.state");
      assert.ok(!B.eventos.some((e) => e.type === "call.info"));
    });
  });

  it("marcação: avisa o marcado, @everyone avisa os membros, nunca o autor nem quem é de fora", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, caio, S, geral, enviar } = await comunidade(a);
      const [A, B, C] = [a.cliente(), a.cliente(), a.cliente()];
      for (const [c, quem] of [[A, ana], [B, bia], [C, caio]] as const) {
        await c.autenticar(quem.token);
        c.enviar({ type: "mentions.enable" });
      }
      await A.nada();
      assert.equal((await enviar(ana, geral, "oi @everyone e @ana")).status, 201);
      assert.deepEqual(await B.proximo(), { type: "chat.mention", serverId: S, channelId: geral, from: ana.id });
      assert.equal((await enviar(ana, geral, "sem marcar, só email@bia")).status, 201);
      await B.nada();
      // De quem não é dono nem admin, @everyone e @here não avisam ninguém.
      assert.equal((await enviar(bia, geral, "oi @everyone @here")).status, 201);
      await A.nada();
      await C.nada();
    });
  });

  it("Juntos: só quem está na chamada mexe na fila, e o fim do mesmo vídeo puxa uma vez só", async () => {
    let agora = Date.now();
    await comServidor({}, async (a) => {
      const { ana, bia, S, vozGeral } = await comunidade(a);
      const base = `/servers/${S}/channels/${vozGeral}/juntos`;
      const video = (n: number) => ({ id: `dQw4w9WgXc${n}`, title: `Vídeo ${n}`, duration: 10 });
      const A = a.cliente();
      await A.autenticar(ana.token);
      A.enviar({ type: "call.join", serverId: S, channelId: vozGeral });
      await ate(A, "call.joined");
      for (const [metodo, url] of [["POST", "queue"], ["DELETE", "queue/x"], ["POST", "next"]] as const)
        assert.equal((await a.pedir(metodo, `${base}/${url}`, bia.token, metodo === "POST" ? video(1) : undefined)).status, 403, url);
      for (const n of [1, 2, 3]) assert.equal((await a.pedir("POST", `${base}/queue`, ana.token, video(n))).status, 204);
      const proximo = async (corpo: object) => ((await a.pedir("POST", `${base}/next`, ana.token, corpo)).corpo.item as { id: string } | null)?.id;
      assert.equal(await proximo({ id: video(0).id }), video(1).id);
      assert.equal(await proximo({ id: video(0).id }), undefined, "a outra janela avisou o mesmo fim");
      assert.equal(await proximo({ id: video(1).id }), video(2).id);
      agora += 10_000;
      assert.equal(await proximo({ id: video(1).id }), video(3).id, "o mesmo vídeo tocado de novo");
      assert.equal(await proximo({}), undefined, "fila vazia");
    }, () => agora);
  });

  it("sair, apagar canal e apagar servidor fecham a chamada e avisam quem estava", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, S, geral, vozGeral, vozOutro } = await comunidade(a);
      const [A, B] = [a.cliente(), a.cliente()];
      await A.autenticar(ana.token);
      await B.autenticar(bia.token);
      await A.inscrever(S, geral);
      A.enviar({ type: "call.join", serverId: S, channelId: vozGeral });
      await ate(A, "call.joined");
      B.enviar({ type: "call.join", serverId: S, channelId: vozOutro });
      await ate(B, "call.joined");

      // Só a dona apaga; quem está em outro canal continua.
      assert.equal((await a.pedir("DELETE", `/servers/${S}/channels/${vozGeral}`, bia.token)).status, 404);
      assert.equal((await a.pedir("DELETE", `/servers/${S}/channels/${vozGeral}`, ana.token)).status, 204);
      assert.equal((await ate(A, "call.left")).reason, "removed");
      assert.equal((await a.pedir("DELETE", `/servers/${S}/channels/${geral}`, ana.token)).status, 204);
      assert.equal((await ate(A, "subscription.ended")).channelId, geral);
      await espera(100);
      assert.ok(!B.eventos.some((e) => e.type === "call.left"));

      // A dona não sai; a Bia sai sozinha.
      assert.equal((await a.pedir("DELETE", `/servers/${S}/members/${ana.id}`, ana.token)).status, 403);
      B.eventos.length = 0;
      assert.equal((await a.pedir("DELETE", `/servers/${S}/members/${bia.id}`, bia.token)).status, 204);
      assert.equal((await ate(B, "call.left")).reason, "removed");
      assert.deepEqual((await a.pedir("GET", "/servers", bia.token)).corpo, { servers: [] });

      assert.equal((await a.pedir("DELETE", `/servers/${S}`, bia.token)).status, 404);
      A.eventos.length = 0;
      assert.equal((await a.pedir("DELETE", `/servers/${S}`, ana.token)).status, 204);
      await ate(A, "servers.changed");
      assert.deepEqual((await a.pedir("GET", "/servers", ana.token)).corpo, { servers: [] });
    });
  });

  it("chat do canal de voz: avisa só quem está na chamada dele", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, S, vozGeral: geral, enviar } = await comunidade(a);
      const [A, B] = [a.cliente(), a.cliente()];
      await A.autenticar(ana.token);
      await B.autenticar(bia.token);
      A.enviar({ type: "notices.enable" });
      A.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(A, "call.joined");
      assert.equal((await enviar(bia, geral, "oi da voz")).status, 201);
      // Os dois avisos, em qualquer ordem (o chat.new espera a consulta dos membros).
      const chegaram = [await ate(A, "call.message", "chat.new"), await ate(A, "call.message", "chat.new")];
      assert.deepEqual(
        chegaram.sort((x, y) => String(x.type).localeCompare(String(y.type))),
        [{ type: "call.message", serverId: S, channelId: geral }, { type: "chat.new", serverId: S, channelId: geral, from: bia.id }],
      );
      // Bia não está na chamada nem pediu os avisos: só o calls.state da entrada da Ana.
      await ate(B, "calls.state");
      await B.nada();
    });
  });

  it("chat.new: avisa os membros que pediram, nunca o autor nem versões antigas", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, caio, S, geral, enviar } = await comunidade(a);
      const [A, B, B2, C] = [a.cliente(), a.cliente(), a.cliente(), a.cliente()];
      for (const [c, quem] of [[A, ana], [B, bia], [B2, bia], [C, caio]] as const) await c.autenticar(quem.token);
      for (const c of [A, B, C]) c.enviar({ type: "notices.enable" });
      await A.nada();
      assert.equal((await enviar(ana, geral, "oi")).status, 201);
      assert.deepEqual(await B.proximo(), { type: "chat.new", serverId: S, channelId: geral, from: ana.id });
      // A autora recebe o próprio aviso (o app ignora pelo from); B2 é versão antiga; Caio é de fora.
      assert.deepEqual(await A.proximo(), { type: "chat.new", serverId: S, channelId: geral, from: ana.id });
      await B2.nada();
      await C.nada();
    });
  });

  it("2.3 · chat da chamada só para quem está nela e avisou que entende", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, caio, S, vozGeral: geral, vozOutro: outro } = await comunidade(a);
      const [A, B, V, C] = [a.cliente(), a.cliente(), a.cliente(), a.cliente()];
      for (const [c, quem] of [
        [A, ana],
        [B, bia],
        [V, bia],
        [C, caio],
      ] as const)
        await c.autenticar(quem.token);
      // V é uma versão antiga na mesma chamada: não avisou, não recebe.
      A.enviar({ type: "call.chat.enable" });
      B.enviar({ type: "call.chat.enable" });
      C.enviar({ type: "call.chat.enable" });
      A.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(A, "call.joined");
      B.enviar({ type: "call.join", serverId: S, channelId: outro });
      await ate(B, "call.joined");

      // Bia está em outra chamada; Caio em nenhuma: ninguém além da Ana recebe.
      A.enviar({ type: "call.chat", text: "oi, só eu aqui" });
      const sozinha = await ate(A, "call.chat");
      assert.equal(sozinha.from, ana.id);
      assert.equal(sozinha.text, "oi, só eu aqui");
      assert.ok(!Number.isNaN(Date.parse(sozinha.sentAt as string)));
      C.enviar({ type: "call.chat", text: "de fora" });

      B.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(B, "call.joined");
      V.enviar({ type: "calls.get", serverId: S });
      B.enviar({ type: "call.chat", text: "cheguei" });
      for (const c of [A, B]) {
        const e = await ate(c, "call.chat");
        assert.deepEqual([e.from, e.text], [bia.id, "cheguei"]);
      }

      // Texto vazio ou só de espaços é comando inválido.
      const D = a.cliente();
      await D.autenticar(caio.token);
      D.enviar({ type: "call.chat", text: "   " });
      assert.equal((await D.fechou()).code, WS_FECHAMENTO.PROTOCOLO);

      await espera(200);
      for (const c of [V, C]) assert.ok(!c.eventos.some((e) => e.type === "call.chat"), "sem chat para quem não pode");
    });
  });

  it("2.7 · Juntos vai a quem está na chamada, chega a quem entra depois e some quando ela esvazia", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, S, vozGeral: geral } = await comunidade(a);
      const [A, B] = [a.cliente(), a.cliente()];
      await A.autenticar(ana.token);
      await B.autenticar(bia.token);
      const video = { tipo: "youtube", id: "dQw4w9WgXcQ" };
      for (const c of [A, B]) c.enviar({ type: "call.chat.enable" });
      A.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(A, "call.joined");
      A.enviar({ type: "call.together", media: video, playing: true, position: 10 });
      await espera(300);

      // Bia entra depois: recebe a atividade com a posição já andada.
      B.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(B, "call.joined");
      const tarde = await ate(B, "call.together");
      assert.deepEqual([tarde.from, tarde.media, tarde.playing], [ana.id, video, true]);
      assert.ok((tarde.position as number) > 10.2 && (tarde.position as number) < 12, `posição ${tarde.position}`);

      B.enviar({ type: "call.together", media: video, playing: false, position: 30 });
      assert.deepEqual(await ate(A, "call.together"), { type: "call.together", from: bia.id, media: video, playing: false, position: 30 });

      // Formato errado fecha a conexão.
      const D = a.cliente();
      await D.autenticar(bia.token);
      D.enviar({ type: "call.together", media: { tipo: "spotify", caminho: "/track/x" }, playing: true, position: 0 });
      assert.equal((await D.fechou()).code, WS_FECHAMENTO.PROTOCOLO);

      // Esvaziou: quem entra de novo não recebe nada antigo.
      A.enviar({ type: "call.leave" });
      B.enviar({ type: "call.leave" });
      await ate(A, "call.left");
      await ate(B, "call.left");
      A.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(A, "call.joined");
      await espera(200);
      assert.ok(!A.eventos.some((e) => e.type === "call.together"));
    });
  });

  it("Juntos: só a dona troca ou encerra; quem assiste a Live de quem chega a quem entende", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, S, vozGeral: geral } = await comunidade(a);
      const [A, B] = [a.cliente(), a.cliente()];
      await A.autenticar(ana.token);
      await B.autenticar(bia.token);
      const video = { tipo: "youtube", id: "dQw4w9WgXcQ" };
      for (const c of [A, B]) c.enviar({ type: "call.chat.enable" });
      A.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(A, "call.joined");
      A.enviar({ type: "call.watching", ids: [] });
      B.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(B, "call.joined");
      B.enviar({ type: "call.watching", ids: [ana.id] });
      assert.deepEqual(await ate(A, "call.watching"), { type: "call.watching", from: bia.id, ids: [ana.id] });
      assert.deepEqual(await ate(B, "call.watching"), { type: "call.watching", from: ana.id, ids: [] });

      A.enviar({ type: "call.together", media: video, playing: true, position: 0 });
      assert.equal((await ate(B, "call.together")).owner, ana.id);
      // Bia pausa (pode), mas encerrar não: o estado volta para ela.
      B.enviar({ type: "call.together", media: video, playing: false, position: 5 });
      assert.equal((await ate(A, "call.together")).playing, false);
      B.enviar({ type: "call.together", media: null, playing: false, position: 0 });
      const devolvido = await ate(B, "call.together");
      assert.deepEqual([devolvido.media, devolvido.owner], [video, ana.id]);
      A.enviar({ type: "call.together", media: null, playing: false, position: 0 });
      assert.equal((await ate(B, "call.together")).media, null);
    });
  });

  it("admin: declara admins, silencia, ensurdece, expulsa e move de chamada só quem está abaixo", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, caio, S, vozGeral: geral, vozOutro: outro } = await comunidade(a);
      const convite = (await a.pedir("POST", `/servers/${S}/invites`, ana.token, {})).corpo as { invite: { code: string } };
      assert.equal((await a.pedir("POST", "/invites/accept", caio.token, { code: convite.invite.code })).status, 200);
      const membro = (quem: { id: string }) => `/servers/${S}/members/${quem.id}`;
      const estado = async () => (await a.pedir("GET", `/servers/${S}/moderation`, bia.token)).corpo;

      // Membro comum não administra nada.
      assert.equal((await a.pedir("PATCH", membro(caio), bia.token, { muted: true })).status, 403);
      assert.equal((await a.pedir("DELETE", membro(caio), bia.token)).status, 403);
      // O dono declara a Bia admin; ela declara o Caio; só o dono tira o cargo.
      assert.equal((await a.pedir("PATCH", membro(bia), ana.token, { admin: true })).status, 204);
      assert.equal((await a.pedir("PATCH", membro(caio), bia.token, { admin: true })).status, 204);
      assert.deepEqual(await estado(), { owner: ana.id, admins: [bia.id, caio.id].sort(), muted: [], deafened: [] });
      assert.equal((await a.pedir("PATCH", membro(caio), bia.token, { admin: false })).status, 403);
      assert.equal((await a.pedir("PATCH", membro(caio), ana.token, { admin: false })).status, 204);
      // Ninguém mexe no dono, em si mesmo nem em outro admin (fora o dono).
      assert.equal((await a.pedir("PATCH", membro(ana), bia.token, { muted: true })).status, 403);
      assert.equal((await a.pedir("DELETE", membro(ana), bia.token)).status, 403);
      assert.equal((await a.pedir("PATCH", membro(bia), bia.token, { muted: true })).status, 403);
      assert.equal((await a.pedir("PATCH", membro(bia), ana.token, { admin: "sim" })).status, 400);
      assert.equal((await a.pedir("PATCH", membro(bia), ana.token, { nome: true })).status, 400);
      // Silenciar e ensurdecer no servidor inteiro; o dono desfaz.
      assert.equal((await a.pedir("PATCH", membro(caio), bia.token, { muted: true, deafened: true })).status, 204);
      assert.deepEqual([(await estado() as { muted: string[]; deafened: string[] }).muted, (await estado() as { deafened: string[] }).deafened], [[caio.id], [caio.id]]);
      assert.equal((await a.pedir("PATCH", membro(caio), ana.token, { muted: false, deafened: false })).status, 204);
      assert.deepEqual((await estado() as { muted: string[] }).muted, []);

      // Mover: Bia (admin) leva o Caio da chamada "geral" para "outro"; o Caio não leva a Bia.
      const [A, B, C] = [a.cliente(), a.cliente(), a.cliente()];
      await A.autenticar(ana.token);
      await B.autenticar(bia.token);
      await C.autenticar(caio.token);
      C.enviar({ type: "call.chat.enable" });
      C.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(C, "call.joined");
      B.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(B, "call.joined");
      C.enviar({ type: "call.move", userId: bia.id, channelId: outro });
      B.enviar({ type: "call.move", userId: caio.id, channelId: outro });
      assert.deepEqual(await ate(C, "call.moved"), { type: "call.moved", serverId: S, channelId: outro });
      // A Bia continua onde estava; quem quer vir entra por conta própria.
      let sobrou: unknown;
      for (let i = 0; i < 5 && JSON.stringify(sobrou) !== JSON.stringify([bia.id]); i += 1) {
        sobrou = ((await ate(B, "calls.state")).calls as { participants: string[] }[])[0]?.participants;
      }
      assert.deepEqual(sobrou, [bia.id]);

      // Expulsar: sai do servidor e da chamada na hora.
      C.enviar({ type: "call.join", serverId: S, channelId: outro });
      await ate(C, "call.joined");
      assert.equal((await a.pedir("DELETE", membro(caio), bia.token)).status, 204);
      assert.equal((await ate(C, "call.left")).reason, "removed");
      assert.equal((await a.pedir("GET", `/servers/${S}/moderation`, caio.token)).status, 404);
      assert.equal((await a.pedir("DELETE", membro(caio), bia.token)).status, 404);
    });
  });

  it("mudo e ensurdecido: repassa só a janelas novas, e quem entra depois já recebe", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, caio, S, vozGeral: geral } = await comunidade(a);
      const [A, B, C] = [a.cliente(), a.cliente(), a.cliente()];
      await A.autenticar(ana.token);
      await B.autenticar(bia.token);
      await C.autenticar(caio.token);
      A.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(A, "call.joined");
      A.enviar({ type: "call.watching", ids: [] });
      B.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(B, "call.joined");
      B.enviar({ type: "call.watching", ids: [] });
      A.enviar({ type: "call.status", muted: true, deafened: false });
      assert.deepEqual(await ate(B, "call.status"), { type: "call.status", from: ana.id, muted: true, deafened: false });
      // Quem chega depois já recebe o estado de quem estava mudo.
      const banco = new DatabaseSync(a.caminhoBanco);
      try {
        banco.prepare("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)").run(S, caio.id);
      } finally {
        banco.close();
      }
      C.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(C, "call.joined");
      C.enviar({ type: "call.watching", ids: [] });
      assert.deepEqual(await ate(C, "call.status"), { type: "call.status", from: ana.id, muted: true, deafened: false });
    });
  });

  it("uma chamada por conta: a outra janela sai; o batimento tira quem perdeu o acesso", async () => {
    await comServidor({ intervaloPingMs: 150 }, async (a) => {
      const { ana, bia, S, vozGeral: geral, vozOutro: outro } = await comunidade(a);
      const [A1, A2, B] = [a.cliente(), a.cliente(), a.cliente()];
      await A1.autenticar(ana.token);
      await A2.autenticar(ana.token);
      await B.autenticar(bia.token);

      A1.enviar({ type: "call.join", serverId: S, channelId: geral });
      await ate(A1, "call.joined");
      A2.enviar({ type: "call.join", serverId: S, channelId: outro });
      await ate(A2, "call.joined");
      assert.equal((await ate(A1, "call.left")).reason, "elsewhere");

      B.enviar({ type: "call.join", serverId: S, channelId: outro });
      assert.deepEqual((await ate(B, "call.joined")).participants, [ana.id]);

      const banco = new DatabaseSync(a.caminhoBanco);
      try {
        banco.prepare("DELETE FROM server_members WHERE user_id = ?").run(bia.id);
      } finally {
        banco.close();
      }
      assert.equal((await ate(B, "call.left")).reason, "removed");
    });
  });

  it("chamada cheia recusa a nona pessoa", async () => {
    await comServidor({ conexoesTotais: 50 }, async (a) => {
      const { ana, S, vozGeral: geral } = await comunidade(a);
      const banco = new DatabaseSync(a.caminhoBanco);
      const contas = [ana];
      try {
        for (let i = 0; i < CHAMADA_MAXIMO_PARTICIPANTES; i += 1) {
          const conta = await a.conta(`cheia_${i}`);
          banco.prepare("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)").run(S, conta.id);
          contas.push(conta);
        }
      } finally {
        banco.close();
      }
      for (const [i, conta] of contas.entries()) {
        const c = a.cliente();
        await c.autenticar(conta.token);
        c.enviar({ type: "call.join", serverId: S, channelId: geral });
        const evento = await ate(c, "call.joined", "call.error");
        assert.equal(evento.type, i < CHAMADA_MAXIMO_PARTICIPANTES ? "call.joined" : "call.error", `pessoa ${i + 1}`);
      }
    });
  });
});

describe("tempo real: soundboard", () => {
  it("avisa só a chamada do canal, confere o som e segura o excesso", async () => {
    await comServidor({}, async (a) => {
      const { ana, bia, S, vozGeral, vozOutro } = await comunidade(a);
      // Um som deste servidor e outro de outro servidor (linhas diretas: o envio do arquivo tem teste próprio).
      const outroServidor = ((await a.pedir("POST", "/servers", ana.token, { name: "Outro" })).corpo.server as { id: string }).id;
      const meu = crypto.randomUUID();
      const alheio = crypto.randomUUID();
      const banco = new DatabaseSync(a.caminhoBanco);
      try {
        for (const [id, servidor] of [[meu, S], [alheio, outroServidor]]) {
          banco.prepare("INSERT INTO server_sounds (id, server_id, name, type, size, duration_ms, created_by, created_at) VALUES (?, ?, 'Som', 'audio/ogg', 10, 1000, ?, '2026-01-01T00:00:00.000Z')")
            .run(id, servidor, ana.id);
        }
      } finally {
        banco.close();
      }
      const [A, B] = [a.cliente(), a.cliente()];
      await A.autenticar(ana.token);
      await B.autenticar(bia.token);
      for (const c of [A, B]) c.enviar({ type: "call.sound.enable" });
      A.enviar({ type: "call.join", serverId: S, channelId: vozGeral });
      B.enviar({ type: "call.join", serverId: S, channelId: vozGeral });
      const limpar = async () => {
        await espera(200);
        A.eventos.length = 0;
        B.eventos.length = 0;
      };
      await limpar();

      // Som de outro servidor e canal que não é o da chamada: ignorados.
      A.enviar({ type: "call.sound", serverId: S, channelId: vozGeral, soundId: alheio });
      A.enviar({ type: "call.sound", serverId: S, channelId: vozOutro, soundId: meu });
      await A.nada();
      await B.nada();

      // Valido: chega a quem está na chamada, inclusive a quem tocou.
      const evento = { type: "call.sound", serverId: S, channelId: vozGeral, soundId: meu, userId: ana.id };
      A.enviar({ type: "call.sound", serverId: S, channelId: vozGeral, soundId: meu });
      assert.deepEqual(await A.proximo(), evento);
      assert.deepEqual(await B.proximo(), evento);

      // Segundo disparo da mesma conta dentro de 3 s: ignorado.
      A.enviar({ type: "call.sound", serverId: S, channelId: vozGeral, soundId: meu });
      await A.nada();
      await B.nada();

      // Bia vai para outra chamada: o disparo dela não chega à de Ana.
      B.enviar({ type: "call.join", serverId: S, channelId: vozOutro });
      await limpar();
      B.enviar({ type: "call.sound", serverId: S, channelId: vozOutro, soundId: meu });
      assert.deepEqual(await B.proximo(), { type: "call.sound", serverId: S, channelId: vozOutro, soundId: meu, userId: bia.id });
      await A.nada();

      // Silenciada no servidor: o som dela não toca.
      assert.equal((await a.pedir("PATCH", `/servers/${S}/members/${bia.id}`, ana.token, { muted: true })).status, 204);
      await limpar();
      B.enviar({ type: "call.sound", serverId: S, channelId: vozOutro, soundId: meu });
      await B.nada();
      assert.equal((await a.pedir("PATCH", `/servers/${S}/members/${bia.id}`, ana.token, { muted: false })).status, 204);
      await limpar();

      // Fora de uma chamada, nada acontece; formato errado fecha a conexão.
      B.enviar({ type: "call.leave" });
      await limpar();
      B.enviar({ type: "call.sound", serverId: S, channelId: vozOutro, soundId: meu });
      await B.nada();
      B.enviar({ type: "call.sound", serverId: S, channelId: vozOutro });
      assert.equal((await B.fechou()).code, WS_FECHAMENTO.PROTOCOLO);
    });
  });
});
