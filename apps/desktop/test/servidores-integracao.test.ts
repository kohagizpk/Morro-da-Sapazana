// 1.2.2 · Integração: o desktop (cliente e gerenciador) falando com o servidor
// de verdade, aberto por este teste numa porta sorteada (nunca a 3000) e com
// um banco temporário apagado no fim. Dados fictícios.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { construirApp } from "../../server/src/app.ts";
import {
  aceitarConvite, gerarConvite, listarConvites, revogarConvite,
  alterarPerfil,
  BASE_API,
  cadastrarConta,
  consultarConta,
  consultarPerfil,
  criarServidor,
  entrarNaConta,
  listarServidores,
  type Opcoes,
} from "../src/api.ts";
import { compararServidores, GerenciadorSessao, type EstadoServidores } from "../src/sessao.ts";

const SENHA = "Senha ficticia 123";
let pasta = "";
let caminhoBanco = "";
let fecharServidor: (() => Promise<void>) | null = null;
let opcoes: Opcoes = {};
// Toda sessão aberta é destruída no fim: o prazo de 15 min usa um temporizador real.
const gerenciadores: GerenciadorSessao[] = [];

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
  fecharServidor = () => app.close();
  assert.deepEqual(await (await fetch(base + "/health")).json(), { status: "ok" });
}

function novoGerenciador(): GerenciadorSessao {
  return new GerenciadorSessao({
    gerarConvite: (t, id, o) => gerarConvite(t, id, { ...opcoes, ...o }),
    aceitarConvite: (t, codigo, o) => aceitarConvite(t, codigo, { ...opcoes, ...o }),
    listarConvites: (t, id, o) => listarConvites(t, id, { ...opcoes, ...o }),
    revogarConvite: (t, id, convite, o) => revogarConvite(t, id, convite, { ...opcoes, ...o }),
    consultar: (token, { sinal }) => consultarConta(token, { ...opcoes, sinal }),
    consultarPerfil: (token, { sinal }) => consultarPerfil(token, { ...opcoes, sinal }),
    alterarPerfil: (token, campos, { sinal }) => alterarPerfil(token, campos, { ...opcoes, sinal }),
    listarServidores: (token, { sinal }) => listarServidores(token, { ...opcoes, sinal }),
    criarServidor: (token, nome, { sinal }) => criarServidor(token, nome, { ...opcoes, sinal }),
  });
}

// Espera a lista sair do estado "carregando" (a leitura é assíncrona).
async function esperarLista(g: GerenciadorSessao): Promise<Extract<EstadoServidores, { fase: "pronto" }>> {
  for (let i = 0; i < 200; i++) {
    const estado = g.servidores();
    if (estado.fase === "pronto") return estado;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`a lista não carregou: ${JSON.stringify(g.servidores())}`);
}

async function entrar(username: string): Promise<GerenciadorSessao> {
  const login = await entrarNaConta({ username, password: SENHA }, opcoes);
  assert.ok(login.ok, JSON.stringify(login));
  const g = novoGerenciador();
  gerenciadores.push(g);
  g.iniciar(login.sessao);
  await esperarLista(g);
  return g;
}

describe("servidores: desktop com servidor isolado", () => {
  before(async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "sapazana-teste-"));
    caminhoBanco = path.join(pasta, "teste.sqlite");
    await abrirServidor();
  });

  after(async () => {
    for (const g of gerenciadores) g.destruir();
    await fecharServidor?.();
    await rm(pasta, { recursive: true, force: true });
  });

  it("criar, homônimos, ordem estável, isolamento entre contas e nome com emoji", async () => {
    assert.ok((await cadastrarConta({ username: "ana_servidor", password: SENHA }, opcoes)).ok);
    assert.ok((await cadastrarConta({ username: "bia_servidor", password: SENHA }, opcoes)).ok);

    const ana = await entrar("ana_servidor");
    const bia = await entrar("bia_servidor");

    // Lista vazia confirmada pelo servidor.
    assert.deepEqual((await esperarLista(ana)).servidores, []);

    const primeiro = await ana.criarServidor("  Morro dos Sapos 🐸  ");
    assert.equal(primeiro.tipo, "criado");
    const segundo = await ana.criarServidor("Morro dos Sapos 🐸");
    assert.equal(segundo.tipo, "criado", "nomes podem se repetir");
    assert.ok(primeiro.tipo === "criado" && segundo.tipo === "criado" && primeiro.servidor.id !== segundo.servidor.id);

    const listaDaAna = (await esperarLista(ana)).servidores;
    // A ordem é a da API (criação e depois ID); dois nomes criados no mesmo
    // milissegundo podem empatar na data, então confere-se a regra e não a sequência.
    assert.deepEqual(listaDaAna.map((s) => s.id).sort(), [primeiro.servidor.id, segundo.servidor.id].sort());
    assert.deepEqual(listaDaAna, [...listaDaAna].sort(compararServidores));
    assert.ok(listaDaAna.every((s) => s.isOwner && s.name === "Morro dos Sapos 🐸"));

    // Isolamento: a Bia não vê nada da Ana.
    assert.deepEqual((await esperarLista(bia)).servidores, []);

    // Nome inválido é recusado pela API e não entra na lista.
    assert.equal((await ana.criarServidor("   ")).tipo, "recusado");
    assert.equal((await esperarLista(ana)).servidores.length, 2);
  });

  it("sair limpa a lista, e um novo login mostra só a conta que entrou", async () => {
    const ana = await entrar("ana_servidor");
    assert.equal((await esperarLista(ana)).servidores.length, 2);
    ana.sair();
    assert.equal(ana.servidores().fase, "vazio");

    const bia = await entrar("bia_servidor");
    assert.equal((await esperarLista(bia)).servidores.length, 0);
  });

  it("convites no desktop: dona, entrada repetida, revogação e terceira conta", async () => {
    for (const username of ["ana_convite", "bia_convite", "caio_convite"]) {
      assert.ok((await cadastrarConta({ username, password: SENHA }, opcoes)).ok);
    }
    const ana = await entrar("ana_convite");
    const bia = await entrar("bia_convite");
    const caio = await entrar("caio_convite");
    const criado = await ana.criarServidor("Comunidade");
    assert.ok(criado.tipo === "criado");
    const id = criado.servidor.id;
    const primeiro = await ana.gerarConvite(id);
    const outro = await ana.gerarConvite(id);
    assert.ok(primeiro.tipo === "gerado" && outro.tipo === "gerado");
    const convite = primeiro.convite;
    const lista = await ana.listarConvites(id);
    assert.ok(lista.tipo === "lista" && lista.convites.length === 2);
    assert.ok(lista.convites.every(c => !("code" in c)));
    const dona = await ana.entrarComConvite(convite.code);
    assert.ok(dona.tipo === "entrou" && dona.jaParticipava && dona.servidor.isOwner);
    for (const repetida of [false, true]) {
      const r = await bia.entrarComConvite(convite.code);
      assert.ok(r.tipo === "entrou" && !r.servidor.isOwner && r.jaParticipava === repetida);
    }
    assert.equal((await esperarLista(bia)).servidores.length, 1);
    assert.equal((await bia.listarConvites(id)).tipo, "nao-encontrado");
    assert.equal((await bia.gerarConvite(id)).tipo, "nao-encontrado");
    assert.equal((await bia.revogarConvite(id, convite.id)).tipo, "nao-encontrado");
    assert.equal((await ana.revogarConvite(id, convite.id)).tipo, "revogado");
    assert.equal((await caio.entrarComConvite(convite.code)).tipo, "invalido");
    assert.deepEqual(caio.servidores(), { fase: "pronto", servidores: [] });
    const restantes = await ana.listarConvites(id);
    assert.ok(restantes.tipo === "lista" && restantes.convites.length === 1 && restantes.convites[0].id === outro.convite.id);
    bia.sair();
    const novaSessao = await entrar("bia_convite");
    assert.deepEqual((await esperarLista(novaSessao)).servidores, [{ ...criado.servidor, isOwner: false }]);
  });
});
