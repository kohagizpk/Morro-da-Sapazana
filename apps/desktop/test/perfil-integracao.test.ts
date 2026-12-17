// 1.1d.2 · Integração: o cliente e o gerenciador de sessão do desktop falando
// com o servidor de verdade, aberto por este teste numa porta sorteada (nunca
// a 3000) e com um banco temporário apagado no fim. Dados fictícios.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { construirApp } from "../../server/src/app.ts";
import {
  alterarPerfil,
  BASE_API,
  cadastrarConta,
  consultarConta,
  consultarPerfil,
  entrarNaConta,
  type Opcoes,
} from "../src/api.ts";
import { GerenciadorSessao, type EstadoPerfil } from "../src/sessao.ts";

const SENHA = "Senha ficticia 123";
let pasta = "";
let caminhoBanco = "";
let fecharServidor: (() => Promise<void>) | null = null;
let opcoes: Opcoes = {};

// Abre o servidor isolado e confere que é ele quem responde na porta.
async function abrirServidor(): Promise<void> {
  const app = await construirApp({ caminhoBanco });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as AddressInfo;
  assert.notEqual(port, 3000);
  assert.ok(existsSync(caminhoBanco), "o banco usado é o temporário deste teste");
  const base = `http://127.0.0.1:${port}`;
  const buscar = ((url: string, init: RequestInit) => {
    assert.ok(url.startsWith(BASE_API));
    return fetch(base + url.slice(BASE_API.length), init);
  }) as typeof fetch;
  opcoes = { buscar };
  const saude = await fetch(`${base}/health`);
  assert.deepEqual(await saude.json(), { status: "ok" });
  fecharServidor = () => app.close();
}

function novoGerenciador() {
  return new GerenciadorSessao({
    consultar: (token, { sinal }) => consultarConta(token, { ...opcoes, sinal }),
    consultarPerfil: (token, { sinal }) => consultarPerfil(token, { ...opcoes, sinal }),
    alterarPerfil: (token, campos, { sinal }) => alterarPerfil(token, campos, { ...opcoes, sinal }),
  });
}

async function esperarPerfil(g: GerenciadorSessao): Promise<EstadoPerfil & { fase: "pronto" }> {
  for (let i = 0; i < 200; i++) {
    const perfil = g.perfil();
    if (perfil.fase === "pronto") return perfil;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`perfil não carregou: ${JSON.stringify(g.perfil())}`);
}

async function entrar(username: string) {
  const login = await entrarNaConta({ username, password: SENHA }, opcoes);
  assert.ok(login.ok, JSON.stringify(login));
  const g = novoGerenciador();
  g.iniciar(login.sessao);
  return { g, sessao: login.sessao, perfil: await esperarPerfil(g) };
}

describe("perfil: desktop com servidor isolado", () => {
  before(async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "sapazana-teste-"));
    caminhoBanco = path.join(pasta, "teste.sqlite");
    await abrirServidor();
  });

  after(async () => {
    await fecharServidor?.();
    await rm(pasta, { recursive: true, force: true });
  });

  it("salvar, trocar o @, conflito, bio apagada, sair, reabrir e entrar pelo novo @", async () => {
    assert.deepEqual(await cadastrarConta({ username: "Perfil_Teste", password: SENHA }, opcoes), {
      ok: true,
      username: "perfil_teste",
    });
    assert.ok((await cadastrarConta({ username: "ocupado", password: SENHA }, opcoes)).ok);

    const { g, sessao, perfil } = await entrar("perfil_teste");
    assert.deepEqual(perfil.perfil, { username: "perfil_teste", displayName: "perfil_teste", bio: "" });

    // Nome e bio com emoji composto e quebras de linha.
    const salvo = await g.salvarPerfil({ displayName: "Sapo 👩‍💻", bio: "linha 1\nlinha 2" });
    assert.deepEqual(salvo, { tipo: "salvo", perfil: { username: "perfil_teste", displayName: "Sapo 👩‍💻", bio: "linha 1\nlinha 2" } });

    // @ ocupado, inclusive em outra caixa: conflito, nada muda.
    assert.deepEqual(await g.salvarPerfil({ username: "ocupado" }), { tipo: "conflito" });
    assert.equal((await esperarPerfil(g)).perfil.username, "perfil_teste");

    // Troca do @: a sessão acompanha sem novo login, mesmo id e prazo.
    assert.equal((await g.salvarPerfil({ username: "novo_arroba" })).tipo, "salvo");
    const estado = g.estado();
    assert.equal(estado.fase, "ativa");
    assert.equal(estado.fase === "ativa" && estado.usuario.username, "novo_arroba");
    assert.equal(estado.fase === "ativa" && estado.usuario.id, sessao.usuario.id);
    assert.equal(g.expiraEm, sessao.expiraEm);
    const conta = await consultarConta(sessao.token, opcoes);
    assert.ok(conta.ok && conta.usuario.username === "novo_arroba" && conta.usuario.id === sessao.usuario.id);

    // Bio apagada com texto vazio.
    assert.equal((await g.salvarPerfil({ bio: "" })).tipo, "salvo");
    assert.equal((await esperarPerfil(g)).perfil.bio, "");
    assert.deepEqual(await g.salvarPerfil({}), { tipo: "sem-alteracao" });

    g.sair();
    assert.deepEqual(g.perfil(), { fase: "vazio" });

    // O login antigo falha; o novo entra na mesma conta com a mesma senha.
    assert.deepEqual(await entrarNaConta({ username: "perfil_teste", password: SENHA }, opcoes), {
      ok: false,
      falha: { tipo: "credenciais" },
    });

    // Reabre o servidor no mesmo banco: tudo continua lá.
    await fecharServidor?.();
    await abrirServidor();
    const reaberto = await entrar("NOVO_ARROBA");
    assert.equal(reaberto.sessao.usuario.id, sessao.usuario.id);
    assert.deepEqual(reaberto.perfil.perfil, { username: "novo_arroba", displayName: "Sapo 👩‍💻", bio: "" });
    reaberto.g.sair();
  });

  it("token inválido: a leitura do perfil encerra a sessão", async () => {
    const fins: string[] = [];
    const g = new GerenciadorSessao({
      consultar: async () => ({ ok: true, usuario: { id: "0b8c1f7e-1111-4222-8333-944455556666", username: "x_x_x", createdAt: "2026-12-16T00:00:00.000Z" } }),
      consultarPerfil: (token, { sinal }) => consultarPerfil(token, { ...opcoes, sinal }),
      alterarPerfil: (token, campos, { sinal }) => alterarPerfil(token, campos, { ...opcoes, sinal }),
      aoEncerrar: (motivo) => fins.push(motivo),
    });
    g.iniciar({
      token: "aaaa.bbbb.cccc",
      expiraEm: Date.now() + 60_000,
      usuario: { id: "0b8c1f7e-1111-4222-8333-944455556666", username: "x_x_x", createdAt: "2026-12-16T00:00:00.000Z" },
    });
    for (let i = 0; i < 200 && fins.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(fins, ["recusada"]);
    assert.deepEqual(g.estado(), { fase: "fora" });
  });
});
