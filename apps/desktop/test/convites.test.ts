import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aceitarConvite, gerarConvite, listarConvites, revogarConvite, type Opcoes, type ResultadoServidor, type ResultadoServidores } from "../src/api.ts";
import { GerenciadorSessao, type OpcoesSessao } from "../src/sessao.ts";

const id = "00000000-0000-4000-8000-000000000001";
const outro = "00000000-0000-4000-8000-000000000002";
const createdAt = "2026-12-17T10:00:00.000Z";
const convite = { id, createdAt, expiresAt: "2026-12-18T10:00:00.000Z" };
const code = "Az_-".repeat(8);
const servidor = { id, createdAt, name: "Teste", isOwner: false };
const usuario = { id, createdAt, username: "ana_teste" };
function resposta(status: number, dados?: unknown): Opcoes {
  return { buscar: async () => new Response(JSON.stringify(dados), { status, headers: { "retry-after": "45" } }) };
}

describe("API de convites", () => {
  it("só envia o código no corpo e o Bearer no cabeçalho", async () => {
    const r = await aceitarConvite("exemplo", code, { buscar: async (url, op) => {
      assert.equal(String(url).endsWith("/invites/accept"), true);
      assert.equal(String(url).includes(code), false);
      assert.equal(op?.body, JSON.stringify({ code }));
      assert.equal(new Headers(op?.headers).get("Authorization"), "Bearer exemplo");
      assert.equal(op?.cache, "no-store");
      assert.equal(op?.redirect, "error");
      return Response.json({ server: servidor });
    } });
    assert.deepEqual(r, { ok: true, servidor });
  });
  it("recusa IDs inválidos antes do fetch", async () => {
    let chamadas = 0;
    const op = { buscar: async () => { chamadas++; return Response.json({}); } };
    await listarConvites("t", "inválido", op);
    await gerarConvite("t", "inválido", op);
    await revogarConvite("t", id, "inválido", op);
    assert.equal(chamadas, 0);
  });
  it("descarta o código da lista e recusa datas inválidas", async () => {
    assert.deepEqual(await listarConvites("t", id, resposta(200, { invites: [{ ...convite, code }] })), { ok: true, convites: [convite] });
    assert.equal((await listarConvites("t", id, resposta(200, { invites: [{ ...convite, expiresAt: "ontem" }] }))).ok, false);
  });
  it("valida código e status da geração", async () => {
    for (const invalido of ["", code.slice(1), `${code}x`, "!".repeat(32)]) {
      assert.equal((await gerarConvite("t", id, resposta(201, { invite: { ...convite, code: invalido } }))).ok, false);
    }
    assert.equal((await gerarConvite("t", id, resposta(200, { invite: { ...convite, code } }))).ok, false);
  });
  it("revogar aceita 204 sem corpo e distingue 404", async () => {
    assert.deepEqual(await revogarConvite("t", id, outro, resposta(204)), { ok: true });
    assert.deepEqual(await revogarConvite("t", id, outro, resposta(404)), { ok: false, falha: { tipo: "nao-encontrado" } });
  });
  it("lê Retry-After no 429", async () => {
    assert.deepEqual(await aceitarConvite("t", code, resposta(429)), { ok: false, falha: { tipo: "limite", segundos: 45 } });
  });
});

let agora = 0;
async function login(g: GerenciadorSessao, conta = usuario) {
  g.iniciar({ usuario: conta, token: conta.id, expiraEm: agora + 900000 });
  await new Promise(r => setTimeout(r, 0));
}
async function abrir(op: Partial<OpcoesSessao>) {
  agora = 1000;
  const g = new GerenciadorSessao({
    consultar: async token => ({ ok: true, usuario: { ...usuario, id: token } }),
    consultarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    alterarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    listarServidores: async () => ({ ok: true, servidores: [] }),
    relogio: { agora: () => agora, agendar: () => null, cancelar: () => {} },
    ...op,
  });
  await login(g);
  return g;
}

describe("sessão e convites", () => {
  it("bloqueio independente por ação e por conta, inclusive após novo login", async () => {
    let pedidos = 0;
    const g = await abrir({
      aceitarConvite: async () => { pedidos++; return { ok: false, falha: { tipo: "limite", segundos: 45 } }; },
      gerarConvite: async () => ({ ok: false, falha: { tipo: "limite", segundos: 60 } }),
    });
    assert.equal((await g.entrarComConvite(code)).tipo, "limite");
    assert.equal(g.bloqueiosConvite().geracao, null);
    await g.gerarConvite(id);
    assert.deepEqual(g.bloqueiosConvite(), { geracao: 61000, entrada: 46000 });
    await login(g, { ...usuario, id: outro });
    assert.deepEqual(g.bloqueiosConvite(), { geracao: null, entrada: null });
    await login(g);
    await g.entrarComConvite(code);
    assert.equal(pedidos, 1);
    agora = 46000;
    await g.entrarComConvite(code);
    assert.equal(pedidos, 2);
  });
  it("impede envio duplo e ignora resposta após trocar de conta", async () => {
    let terminar!: (r: ResultadoServidor) => void;
    const g = await abrir({ aceitarConvite: async () => new Promise(r => { terminar = r; }) });
    const primeiro = g.entrarComConvite(code);
    assert.equal((await g.entrarComConvite(code)).tipo, "ocupado");
    await login(g, { ...usuario, id: outro });
    terminar({ ok: true, servidor });
    assert.equal((await primeiro).tipo, "encerrada");
    assert.deepEqual(g.servidores(), { fase: "pronto", servidores: [] });
  });
  it("consulta antiga não apaga adesão confirmada", async () => {
    let resolver!: (r: ResultadoServidores) => void;
    let primeira = true;
    const g = await abrir({ listarServidores: async () => {
      if (primeira) { primeira = false; return { ok: true, servidores: [] }; }
      return new Promise(r => { resolver = r; });
    }, aceitarConvite: async () => ({ ok: true, servidor }) });
    g.carregarServidores();
    await g.entrarComConvite(code);
    resolver({ ok: true, servidores: [] });
    await new Promise(r => setTimeout(r, 0));
    assert.deepEqual(g.servidores(), { fase: "pronto", servidores: [servidor] });
  });
  it("401 encerra a sessão", async () => {
    const g = await abrir({ listarConvites: async () => ({ ok: false, falha: { tipo: "sessao-invalida" } }) });
    assert.equal((await g.listarConvites(id)).tipo, "encerrada");
    assert.equal(g.estado().fase, "fora");
  });
  it("resposta perdida não causa reenvio", async () => {
    let total = 0;
    const g = await abrir({ gerarConvite: async () => { total++; throw Error(); } });
    assert.equal((await g.gerarConvite(id)).tipo, "incerto");
    assert.equal(total, 1);
  });
});
