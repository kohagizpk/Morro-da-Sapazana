// 1.3.3a · Mensagens de texto: GET e POST .../channels/:channelId/messages.
// Contas fictícias, banco temporário e app.inject (sem abrir porta).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { construirApp } from "../src/app.ts";
import { DESTINATARIO, DURACAO_TOKEN_SEGUNDOS, EMISSOR } from "../src/auth/token.ts";
import { RETENCAO_MENSAGENS_MS } from "../src/mensagens.ts";
import {
  agoraEmSegundos,
  bancoComMigracoes,
  CHAVE_TESTE,
  cadastrar,
  contarMigracoesAplicadas,
  criarPastaTemporaria,
  criarServidor,
  entrar,
  montarToken,
  type PastaTemporaria,
  SENHA_FICTICIA,
  totalDeMigracoes,
} from "./ajudantes.ts";

const LIMITE_FOLGADO = { maximo: 1000, janelaMs: 60_000 };
const ERRO_NAO_ENCONTRADO = { erro: "Canal não encontrado." };
const ERRO_SESSAO = { erro: "Sessão inválida ou expirada." };
const INICIO = Date.parse("2026-12-17T12:00:00.000Z");

interface Mensagem {
  id: string;
  channelId: string;
  createdAt: string;
  text: string;
  author: { id: string; username: string; displayName: string };
}
interface Conta {
  id: string;
  bearer: string;
}

let temporaria: PastaTemporaria;
let app: FastifyInstance;
let relogio = INICIO;

function abrir(opcoes: { chaveJwt?: Buffer; limiteEnvioMensagens?: { maximo: number; janelaMs: number } } = {}) {
  return construirApp({
    caminhoBanco: temporaria.caminhoBanco,
    agora: () => relogio,
    chaveJwt: opcoes.chaveJwt ?? CHAVE_TESTE,
    limiteCadastro: LIMITE_FOLGADO,
    limiteLogin: LIMITE_FOLGADO,
    limiteGeracaoConvites: LIMITE_FOLGADO,
    limiteEntradaConvite: LIMITE_FOLGADO,
    limiteEnvioMensagens: opcoes.limiteEnvioMensagens ?? LIMITE_FOLGADO,
  });
}

function sqlite<T>(fazer: (banco: DatabaseSync) => T): T {
  const banco = new DatabaseSync(temporaria.caminhoBanco);
  try {
    banco.exec("PRAGMA foreign_keys = ON");
    return fazer(banco);
  } finally {
    banco.close();
  }
}

async function login(username: string): Promise<Conta> {
  const r = await entrar(app, { username, password: SENHA_FICTICIA });
  assert.equal(r.statusCode, 200);
  const corpo = r.json() as { accessToken: string; user: { id: string } };
  return { id: corpo.user.id, bearer: `Bearer ${corpo.accessToken}` };
}

async function conta(username: string): Promise<Conta> {
  assert.equal((await cadastrar(app, { username, password: SENHA_FICTICIA })).statusCode, 201);
  return login(username);
}

async function novoServidor(dono: Conta, nome = "Morro"): Promise<string> {
  const r = await criarServidor(app, dono.bearer, { name: nome });
  assert.equal(r.statusCode, 201);
  return (r.json() as { server: { id: string } }).server.id;
}

async function novoCanal(dono: Conta, serverId: string, nome = "geral"): Promise<string> {
  const r = await app.inject({
    method: "POST",
    url: `/servers/${serverId}/channels`,
    headers: { authorization: dono.bearer },
    payload: { name: nome },
  });
  assert.equal(r.statusCode, 201);
  return (r.json() as { channel: { id: string } }).channel.id;
}

async function convidar(dono: Conta, serverId: string, membro: Conta): Promise<void> {
  const gerado = await app.inject({
    method: "POST",
    url: `/servers/${serverId}/invites`,
    headers: { authorization: dono.bearer },
    payload: {},
  });
  const { code } = (gerado.json() as { invite: { code: string } }).invite;
  const aceito = await app.inject({
    method: "POST",
    url: "/invites/accept",
    headers: { authorization: membro.bearer },
    payload: { code },
  });
  assert.equal(aceito.statusCode, 200);
}

const caminho = (serverId: string, channelId: string) => `/servers/${serverId}/channels/${channelId}/messages`;

function enviar(c: Conta | null, serverId: string, channelId: string, corpo: unknown): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "POST",
    url: caminho(serverId, channelId),
    headers: { "content-type": "application/json", ...(c ? { authorization: c.bearer } : {}) },
    payload: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

function ler(c: Conta | null, serverId: string, channelId: string, query = ""): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "GET",
    url: caminho(serverId, channelId) + query,
    headers: c ? { authorization: c.bearer } : {},
  });
}

async function mandar(c: Conta, serverId: string, channelId: string, text: string): Promise<Mensagem> {
  const r = await enviar(c, serverId, channelId, { text, clientMessageId: randomUUID() });
  assert.equal(r.statusCode, 201, r.body);
  return (r.json() as { message: Mensagem }).message;
}

async function lerTudo(c: Conta, serverId: string, channelId: string): Promise<Mensagem[]> {
  const r = await ler(c, serverId, channelId, "?limit=50");
  assert.equal(r.statusCode, 200, r.body);
  return (r.json() as { messages: Mensagem[] }).messages;
}

// Ana (dona), Bia (membro por convite), Caio (de fora), com um canal.
async function cenario() {
  const ana = await conta("ana_teste");
  const bia = await conta("bia_teste");
  const caio = await conta("caio_teste");
  const S = await novoServidor(ana);
  const C = await novoCanal(ana, S);
  await convidar(ana, S, bia);
  return { ana, bia, caio, S, C };
}

describe("mensagens de texto (1.3.3a)", () => {
  beforeEach(async () => {
    temporaria = await criarPastaTemporaria();
    relogio = INICIO;
    app = await abrir();
  });

  afterEach(async () => {
    await app.close();
    await temporaria.remover();
  });

  it("Ana envia, Bia lê como membro, Caio recebe 404; tudo segue após reiniciar e entrar de novo", async () => {
    const { ana, bia, caio, S, C } = await cenario();
    const texto = "  Oi, Morro! 🐸\n\nSegunda linha com   espaços  ";
    const r = await enviar(ana, S, C, { text: texto, clientMessageId: randomUUID() });
    assert.equal(r.statusCode, 201);
    assert.equal(r.headers["cache-control"], "no-store");
    const { message } = r.json() as { message: Mensagem };
    assert.deepEqual(Object.keys(message).sort(), ["author", "channelId", "createdAt", "id", "text"]);
    assert.deepEqual(message.author, { id: ana.id, username: "ana_teste", displayName: "ana_teste" });
    assert.equal(message.text, texto, "texto preservado sem aparar");
    assert.equal(message.channelId, C);
    assert.equal(message.createdAt, new Date(INICIO).toISOString());

    const daBia = await ler(bia, S, C);
    assert.equal(daBia.statusCode, 200);
    assert.deepEqual(daBia.json(), { messages: [message], nextCursor: null });
    assert.deepEqual((await ler(caio, S, C)).json(), ERRO_NAO_ENCONTRADO);
    assert.equal((await ler(caio, S, C)).statusCode, 404);
    assert.equal((await enviar(caio, S, C, { text: "oi", clientMessageId: randomUUID() })).statusCode, 404);

    // O aviso de privacidade promete o histórico retido aos novos membros.
    await convidar(ana, S, caio);
    assert.deepEqual(await lerTudo(caio, S, C), [message]);

    // Reinício com outra chave: tokens antigos caem, a mensagem continua.
    await app.close();
    app = await abrir({ chaveJwt: Buffer.alloc(32, 9) });
    assert.equal((await ler(bia, S, C)).statusCode, 401);
    const biaDeNovo = await login("bia_teste");
    assert.deepEqual(await lerTudo(biaDeNovo, S, C), [message]);
  });

  it("migração nova preserva o banco da 1.3.1 e as anteriores", async () => {
    await app.close();
    await temporaria.remover();
    temporaria = await criarPastaTemporaria();
    const id = randomUUID();
    await bancoComMigracoes(temporaria.caminhoBanco, 5, [
      { id, username: "ana_antiga", createdAt: "2026-12-01T10:00:00.000Z" },
    ]);
    sqlite((b) => {
      b.prepare(
        "INSERT INTO servers (id, name, owner_id, created_at) VALUES (?, 'Antigo', ?, '2026-12-01T10:00:00.000Z')",
      ).run(id, id);
      b.prepare("INSERT INTO server_members (server_id, user_id) VALUES (?, ?)").run(id, id);
      b.prepare(
        "INSERT INTO server_channels (id, server_id, name, created_at) VALUES (?, ?, 'geral', '2026-12-01T10:00:00.000Z')",
      ).run(id, id);
    });
    app = await abrir();
    assert.equal(contarMigracoesAplicadas(temporaria.caminhoBanco), totalDeMigracoes());
    const ana = await login("ana_antiga");
    assert.deepEqual((await ler(ana, id, id)).json(), { messages: [], nextCursor: null });
    await mandar(ana, id, id, "primeira depois da migração");
    const indices = sqlite((b) =>
      b.prepare("SELECT name FROM sqlite_master WHERE tbl_name = 'channel_messages' AND type = 'index'").all(),
    ).map((l) => l.name);
    assert.ok(indices.includes("channel_messages_channel_id_seq_idx"));
    assert.ok(indices.includes("channel_messages_author_channel_client_unique"));
  });

  it("canal de outro servidor, servidor ou canal inexistentes e perda de vínculo dão o mesmo 404", async () => {
    const { ana, bia, S, C } = await cenario();
    const S2 = await novoServidor(ana, "Outro");
    const C2 = await novoCanal(ana, S2);
    await convidar(ana, S2, bia);
    const m2 = await mandar(ana, S2, C2, "só no outro");
    for (const [s, c] of [
      [S, C2],
      [S2, C],
      [randomUUID(), C],
      [S, randomUUID()],
    ]) {
      const leitura = await ler(bia, s, c);
      assert.equal(leitura.statusCode, 404);
      assert.deepEqual(leitura.json(), ERRO_NAO_ENCONTRADO);
      assert.equal((await enviar(bia, s, c, { text: "x", clientMessageId: randomUUID() })).statusCode, 404);
    }
    assert.deepEqual(await lerTudo(bia, S, C), [], "nunca dados de outro canal");
    // Cursor de outro canal não serve.
    assert.equal((await ler(bia, S, C, `?before=${m2.id}`)).statusCode, 400);

    // Bia perde o vínculo: leitura, envio e repetição passam a 404.
    const id = randomUUID();
    assert.equal((await enviar(bia, S, C, { text: "antes", clientMessageId: id })).statusCode, 201);
    sqlite((b) => b.prepare("DELETE FROM server_members WHERE server_id = ? AND user_id = ?").run(S, bia.id));
    assert.equal((await ler(bia, S, C)).statusCode, 404);
    assert.equal((await enviar(bia, S, C, { text: "antes", clientMessageId: id })).statusCode, 404);
    assert.equal((await enviar(bia, S, C, { text: "depois", clientMessageId: randomUUID() })).statusCode, 404);
  });

  it("sessão ausente, adulterada, vencida ou de conta apagada recebe 401 antes do corpo", async () => {
    const { ana, S, C } = await cenario();
    const vencido = montarToken({
      sub: ana.id,
      iss: EMISSOR,
      aud: DESTINATARIO,
      iat: agoraEmSegundos() - DURACAO_TOKEN_SEGUNDOS - 10,
      exp: agoraEmSegundos() - 10,
    });
    const apagado = montarToken({
      sub: randomUUID(),
      iss: EMISSOR,
      aud: DESTINATARIO,
      iat: agoraEmSegundos(),
      exp: agoraEmSegundos() + 60,
    });
    for (const c of [
      null,
      { id: "", bearer: "Bearer x.y.z" },
      { id: "", bearer: `Bearer ${vencido}` },
      { id: "", bearer: `Bearer ${apagado}` },
    ]) {
      const leitura = await ler(c, S, C);
      assert.equal(leitura.statusCode, 401);
      assert.deepEqual(leitura.json(), ERRO_SESSAO);
      assert.equal((await enviar(c, S, C, { autor: "falso" })).statusCode, 401, "o token é conferido antes do corpo");
    }
  });

  it("valida o texto, o corpo, os identificadores e a consulta", async () => {
    const { ana, S, C } = await cenario();
    const id = () => randomUUID();
    // Aceitos: limite exato, emojis compostos, tabulação e quebras.
    for (const text of ["a", "🐸".repeat(2000), "👩‍👩‍👧 família", "linha\r\nnova\tcom tab", "<b>html como texto</b>"]) {
      assert.equal((await enviar(ana, S, C, { text, clientMessageId: id() })).statusCode, 201, text.slice(0, 10));
    }
    // Recusados.
    for (const text of ["", "   ", "\n\n", "​​", "🐸".repeat(2001), "nulo\u0000", "bidi‮", "sep "]) {
      assert.equal(
        (await enviar(ana, S, C, { text, clientMessageId: id() })).statusCode,
        400,
        JSON.stringify(text.slice(0, 10)),
      );
    }
    // Unicode quebrado escrito direto no JSON.
    assert.equal((await enviar(ana, S, C, `{"text":"meio \\ud83d","clientMessageId":"${id()}"}`)).statusCode, 400);
    // 2.000 emojis com escapes no JSON cabem; acima do limite de bytes, 413.
    const escapado = "\\ud83d\\udc38".repeat(2000);
    assert.equal((await enviar(ana, S, C, `{"text":"${escapado}","clientMessageId":"${id()}"}`)).statusCode, 201);
    assert.equal(
      (await enviar(ana, S, C, `{"text":"${"a".repeat(40_000)}","clientMessageId":"${id()}"}`)).statusCode,
      413,
    );
    // Corpo com campos a mais, autor ou data do cliente, tipos errados, UUID maiúsculo.
    for (const corpo of [
      { text: "x" },
      { clientMessageId: id() },
      { text: "x", clientMessageId: id(), authorId: ana.id },
      { text: "x", clientMessageId: id(), createdAt: "2020-01-01T00:00:00.000Z" },
      { text: 1, clientMessageId: id() },
      { text: "x", clientMessageId: "abc" },
      { text: "x", clientMessageId: "ABCDEF01-1234-4567-89ab-0123456789ab" },
      [],
      null,
    ]) {
      assert.equal((await enviar(ana, S, C, corpo)).statusCode, 400, JSON.stringify(corpo));
    }
    assert.equal((await enviar(ana, S, C, "{quebrado")).statusCode, 400);
    const texto = await app.inject({
      method: "POST",
      url: caminho(S, C),
      headers: { authorization: ana.bearer, "content-type": "text/plain" },
      payload: "oi",
    });
    assert.equal(texto.statusCode, 415);
    // Identificadores e consulta.
    assert.equal((await ler(ana, "x", C)).statusCode, 400);
    assert.equal((await enviar(ana, S, "x", { text: "x", clientMessageId: id() })).statusCode, 400);
    for (const q of [
      "?limit=0",
      "?limit=51",
      "?limit=abc",
      "?limit=05",
      "?before=x",
      "?offset=1",
      "?limit=1&limit=2",
    ]) {
      assert.equal((await ler(ana, S, C, q)).statusCode, 400, q);
    }
    assert.equal((await ler(ana, S, C, `?before=${randomUUID()}`)).statusCode, 400);
  });

  it("empates de data e páginas sem lacunas nem repetições durante novas inserções", async () => {
    const { ana, bia, S, C } = await cenario();
    // Relógio parado: todas no mesmo milissegundo. A ordem é a de inserção.
    const enviadas: string[] = [];
    for (let n = 0; n < 70; n++) enviadas.push((await mandar(ana, S, C, `m${n}`)).text);

    const padrao = (await ler(bia, S, C)).json() as { messages: Mensagem[]; nextCursor: string };
    assert.equal(padrao.messages.length, 30, "30 por padrão");
    assert.deepEqual(
      padrao.messages.map((m) => m.text),
      enviadas.slice(40),
    );
    assert.equal(padrao.nextCursor, padrao.messages[0].id);

    // Folheia de 25 em 25 enquanto chegam mensagens novas: o cursor segura o ponto de partida.
    const vistas: string[] = [];
    let cursor: string | null = null;
    do {
      const r = await ler(bia, S, C, `?limit=25${cursor ? `&before=${cursor}` : ""}`);
      const pagina = r.json() as { messages: Mensagem[]; nextCursor: string | null };
      if (cursor === null && vistas.length === 0) vistas.push(...pagina.messages.map((m) => m.text));
      else vistas.unshift(...pagina.messages.map((m) => m.text));
      cursor = pagina.nextCursor;
      await mandar(bia, S, C, `nova ${vistas.length}`);
    } while (cursor !== null);
    assert.deepEqual(vistas, enviadas);
    assert.equal(new Set(vistas).size, 70);
    // Limite 50 e o fim sinalizado por nextCursor null.
    const tudo = (await ler(ana, S, C, "?limit=50")).json() as { messages: Mensagem[]; nextCursor: string | null };
    assert.equal(tudo.messages.length, 50);
    assert.notEqual(tudo.nextCursor, null);
  });

  it("reenvio idêntico devolve a mesma mensagem (200), texto diferente dá 409, inclusive em envios simultâneos", async () => {
    const { ana, bia, S, C } = await cenario();
    const clientMessageId = randomUUID();
    const respostas = await Promise.all(
      Array.from({ length: 6 }, () => enviar(ana, S, C, { text: "uma vez só", clientMessageId })),
    );
    assert.deepEqual(respostas.map((r) => r.statusCode).sort(), [200, 200, 200, 200, 200, 201]);
    const ids = new Set(respostas.map((r) => (r.json() as { message: Mensagem }).message.id));
    assert.equal(ids.size, 1);
    assert.equal((await enviar(ana, S, C, { text: "outro texto", clientMessageId })).statusCode, 409);
    // Outra conta (ou outro canal) pode usar o mesmo clientMessageId.
    assert.equal((await enviar(bia, S, C, { text: "da bia", clientMessageId })).statusCode, 201);
    const C2 = await novoCanal(ana, S, "outro");
    assert.equal((await enviar(ana, S, C2, { text: "uma vez só", clientMessageId })).statusCode, 201);
    assert.equal((await lerTudo(ana, S, C)).length, 2);
  });

  it("troca de @ e de nome aparece nas leituras; a identidade é o UUID", async () => {
    const { ana, bia, S, C } = await cenario();
    await mandar(bia, S, C, "oi");
    const r = await app.inject({
      method: "PATCH",
      url: "/auth/me/profile",
      headers: { authorization: bia.bearer },
      payload: { username: "bia_nova", displayName: "Bia 🌻" },
    });
    assert.equal(r.statusCode, 200);
    const [m] = await lerTudo(ana, S, C);
    assert.deepEqual(m.author, { id: bia.id, username: "bia_nova", displayName: "Bia 🌻" });
    // Outra conta pode assumir o @ antigo sem herdar a mensagem.
    const outra = await conta("bia_teste");
    assert.notEqual(outra.id, m.author.id);
  });

  it("exclusão: conta apaga as próprias mensagens; canal e servidor apagam o histórico; dona com membros continua bloqueada", async () => {
    const { ana, bia, caio, S, C } = await cenario();
    await mandar(ana, S, C, "da ana");
    await mandar(bia, S, C, "da bia");
    const apagar = (c: Conta) =>
      app.inject({
        method: "POST",
        url: "/auth/me/delete",
        headers: { authorization: c.bearer },
        payload: { password: SENHA_FICTICIA, confirmation: "EXCLUIR" },
      });

    assert.equal((await apagar(ana)).statusCode, 409, "a dona com membro não pode sair");
    assert.equal((await apagar(bia)).statusCode, 204);
    assert.deepEqual(
      (await lerTudo(ana, S, C)).map((m) => m.text),
      ["da ana"],
    );

    // Servidor só do Caio: excluir a conta leva o servidor, os canais e o histórico.
    const SC = await novoServidor(caio, "Do Caio");
    const CC = await novoCanal(caio, SC);
    await mandar(caio, SC, CC, "sozinho");
    assert.equal((await apagar(caio)).statusCode, 204);
    const total = (canal: string) =>
      sqlite(
        (b) =>
          (b.prepare("SELECT count(*) AS n FROM channel_messages WHERE channel_id = ?").get(canal) as { n: number }).n,
      );
    assert.equal(total(CC), 0);

    // Apagar o canal (direto no banco, ainda não há rota) apaga as mensagens dele.
    sqlite((b) => b.prepare("DELETE FROM server_channels WHERE id = ?").run(C));
    assert.equal(total(C), 0);
  });

  it("retenção de 30 dias: some das leituras no prazo e é apagada ao reiniciar", async () => {
    const { ana, S, C } = await cenario();
    const clientMessageId = randomUUID();
    assert.equal((await enviar(ana, S, C, { text: "antiga", clientMessageId })).statusCode, 201);
    relogio += RETENCAO_MENSAGENS_MS - 1;
    const [antiga] = await lerTudo(ana, S, C);
    const recente = await mandar(ana, S, C, "recente");
    assert.equal((await lerTudo(ana, S, C)).length, 2, "ainda dentro do prazo");
    relogio += 1;
    assert.deepEqual(await lerTudo(ana, S, C), [recente], "vencida no instante exato");
    assert.equal((await ler(ana, S, C, `?before=${antiga.id}`)).statusCode, 400, "cursor vencido");
    assert.equal(
      (await enviar(ana, S, C, { text: "antiga", clientMessageId })).statusCode,
      409,
      "repetição vencida não volta",
    );
    const linhas = () =>
      sqlite((b) =>
        b
          .prepare("SELECT text FROM channel_messages ORDER BY seq")
          .all()
          .map((l) => l.text),
      );
    assert.deepEqual(linhas(), ["antiga", "recente"], "ainda no arquivo até a limpeza");
    await app.close();
    app = await abrir();
    assert.deepEqual(linhas(), ["recente"]);
  });

  it("limite de 30 envios por minuto por conta, com Retry-After e sem afetar a outra conta", async () => {
    await app.close();
    app = await abrir({ limiteEnvioMensagens: { maximo: 30, janelaMs: 60_000 } });
    const { ana, bia, S, C } = await cenario();
    for (let n = 0; n < 30; n++)
      assert.equal((await enviar(ana, S, C, { text: `${n}`, clientMessageId: randomUUID() })).statusCode, 201);
    const bloqueado = await enviar(ana, S, C, { text: "31", clientMessageId: randomUUID() });
    assert.equal(bloqueado.statusCode, 429);
    assert.match(String(bloqueado.headers["retry-after"]), /^\d+$/);
    assert.match((bloqueado.json() as { erro: string }).erro, /envio de mensagens/);
    assert.equal((await enviar(bia, S, C, { text: "da bia", clientMessageId: randomUUID() })).statusCode, 201);
    assert.equal((await ler(ana, S, C)).statusCode, 200, "a leitura não entra no limite de envio");
  });

  it("falha do banco vira 500 sem expor texto nem detalhes; o encerramento fecha tudo", async () => {
    const { ana, S, C } = await cenario();
    await mandar(ana, S, C, "segredo de teste");
    const erros: string[] = [];
    const original = console.error;
    console.error = (...partes: unknown[]) => erros.push(partes.join(" "));
    try {
      sqlite((b) => b.exec("ALTER TABLE channel_messages RENAME TO fora_do_lugar"));
      const leitura = await ler(ana, S, C);
      const envio = await enviar(ana, S, C, { text: "segredo de teste", clientMessageId: randomUUID() });
      for (const r of [leitura, envio]) {
        assert.equal(r.statusCode, 500);
        assert.ok(!r.body.includes("segredo") && !r.body.includes("channel_messages"));
      }
    } finally {
      console.error = original;
      sqlite((b) => b.exec("ALTER TABLE fora_do_lugar RENAME TO channel_messages"));
    }
    assert.ok(erros.length > 0 && erros.every((e) => !e.includes("segredo") && !e.includes("Bearer")));
    // Encerramento: fecha o banco e o temporizador; o arquivo pode ser aberto de novo.
    await app.close();
    app = await abrir();
    assert.equal((await lerTudo(await login("ana_teste"), S, C)).length, 1);
  });
});
