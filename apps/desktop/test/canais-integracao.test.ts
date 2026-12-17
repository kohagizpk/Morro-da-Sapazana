// 1.3.2 · Integração: o desktop (cliente e gerenciador) e o servidor de
// verdade, aberto por este teste numa porta sorteada (nunca a 3000) com um
// banco temporário apagado no fim. Instância própria: os limites de cadastro e
// login não se somam aos dos outros testes. Dados fictícios.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { construirApp } from "../../server/src/app.ts";
import {
  aceitarConvite,
  BASE_API,
  cadastrarConta,
  consultarConta,
  consultarPerfil,
  alterarPerfil,
  criarCanal,
  criarServidor,
  entrarNaConta,
  gerarConvite,
  listarCanais,
  listarServidores,
  type Opcoes,
} from "../src/api.ts";
import { GerenciadorSessao, type EstadoCanais } from "../src/sessao.ts";

const SENHA = "Senha ficticia 123";
let pasta = "";
let opcoes: Opcoes = {};
let fecharServidor: (() => Promise<void>) | null = null;
const gerenciadores: GerenciadorSessao[] = [];

async function entrar(username: string): Promise<GerenciadorSessao> {
  const login = await entrarNaConta({ username, password: SENHA }, opcoes);
  assert.ok(login.ok, JSON.stringify(login));
  const g = new GerenciadorSessao({
    consultar: (t, o) => consultarConta(t, { ...opcoes, ...o }),
    consultarPerfil: (t, o) => consultarPerfil(t, { ...opcoes, ...o }),
    alterarPerfil: (t, campos, o) => alterarPerfil(t, campos, { ...opcoes, ...o }),
    listarServidores: (t, o) => listarServidores(t, { ...opcoes, ...o }),
    criarServidor: (t, nome, o) => criarServidor(t, nome, { ...opcoes, ...o }),
    gerarConvite: (t, id, o) => gerarConvite(t, id, { ...opcoes, ...o }),
    aceitarConvite: (t, codigo, o) => aceitarConvite(t, codigo, { ...opcoes, ...o }),
    listarCanais: (t, id, o) => listarCanais(t, id, { ...opcoes, ...o }),
    criarCanal: (t, id, nome, o) => criarCanal(t, id, nome, { ...opcoes, ...o }),
  });
  gerenciadores.push(g);
  g.iniciar(login.sessao);
  for (let i = 0; i < 200 && g.servidores().fase !== "pronto"; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(g.servidores().fase, "pronto");
  return g;
}

// Espera a leitura de canais terminar (pronto, falha ou sem acesso).
async function esperarCanais(g: GerenciadorSessao): Promise<EstadoCanais> {
  for (let i = 0; i < 200; i++) {
    const estado = g.canais();
    if (estado.fase !== "carregando" && !(estado.fase === "pronto" && estado.lendo)) return estado;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`os canais não carregaram: ${JSON.stringify(g.canais())}`);
}
const nomes = (estado: EstadoCanais) => (estado.fase === "pronto" ? estado.canais.map((c) => c.name) : estado.fase);

describe("canais: desktop com servidor isolado", () => {
  before(async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "sapazana-teste-"));
    const caminhoBanco = path.join(pasta, "teste.sqlite");
    const app = await construirApp({ caminhoBanco });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as AddressInfo;
    assert.notEqual(port, 3000);
    assert.ok(existsSync(caminhoBanco), "o banco usado é o temporário deste teste");
    const base = `http://127.0.0.1:${port}`;
    opcoes = {
      buscar: ((url: string, init: RequestInit) => {
        assert.ok(url.startsWith(BASE_API));
        return fetch(base + url.slice(BASE_API.length), init);
      }) as typeof fetch,
    };
    fecharServidor = () => app.close();
  });

  after(async () => {
    for (const g of gerenciadores) g.destruir();
    await fecharServidor?.();
    await rm(pasta, { recursive: true, force: true });
  });

  it("dona cria, membro lista depois de atualizar e não cria, dois servidores e terceira conta", async () => {
    for (const username of ["ana_canal", "bia_canal", "caio_canal"]) {
      assert.ok((await cadastrarConta({ username, password: SENHA }, opcoes)).ok);
    }
    const ana = await entrar("ana_canal");
    const bia = await entrar("bia_canal");
    const caio = await entrar("caio_canal");
    const um = await ana.criarServidor("Morro 🐸");
    const dois = await ana.criarServidor("Outro");
    assert.ok(um.tipo === "criado" && dois.tipo === "criado");
    const A = um.servidor.id;
    const B = dois.servidor.id;

    // Servidor novo começa vazio.
    ana.abrirCanais(A);
    assert.deepEqual(await esperarCanais(ana), {
      fase: "pronto",
      serverId: A,
      canais: [],
      lendo: false,
      incerto: false,
    });

    // A membro entra pelo convite antes de existir canal.
    const convite = await ana.gerarConvite(A);
    assert.ok(convite.tipo === "gerado");
    assert.equal((await bia.entrarComConvite(convite.convite.code)).tipo, "entrou");
    bia.abrirCanais(A);
    assert.deepEqual(nomes(await esperarCanais(bia)), []);

    // Grafia preservada, sem # acrescentado, emoji composto e 64 pontos de código.
    const longo = "🐸".repeat(64);
    for (const nome of ["  # geral 👩‍👩‍👧  ", "Geral", longo]) {
      assert.equal((await ana.criarCanal(A, nome)).tipo, "criado", nome);
    }
    assert.deepEqual(nomes(ana.canais()), ["# geral 👩‍👩‍👧", "Geral", longo]);
    assert.equal((await ana.criarCanal(A, "Geral")).tipo, "conflito");
    assert.equal((await ana.criarCanal(A, "🐸".repeat(65))).tipo, "recusado");
    assert.equal(nomes(ana.canais()).length, 3);

    // A membro só vê depois de atualizar, e a API recusa a criação.
    assert.deepEqual(nomes(bia.canais()), []);
    bia.carregarCanais(A);
    assert.deepEqual(nomes(await esperarCanais(bia)), ["# geral 👩‍👩‍👧", "Geral", longo]);
    const servidorDaBia = bia.servidores();
    assert.ok(servidorDaBia.fase === "pronto" && servidorDaBia.servidores.find((s) => s.id === A)?.isOwner === false);
    assert.equal((await bia.criarCanal(A, "da bia")).tipo, "nao-encontrado");
    assert.equal(bia.canais().fase, "sem-acesso");
    bia.carregarCanais(A);
    assert.equal(nomes(await esperarCanais(bia)).length, 3, "atualizar devolve a lista a quem é membro");

    // Segundo servidor: lista própria e o mesmo nome aceito.
    ana.abrirCanais(B);
    assert.deepEqual(nomes(await esperarCanais(ana)), []);
    assert.equal((await ana.criarCanal(B, "Geral")).tipo, "criado");
    assert.deepEqual(nomes(ana.canais()), ["Geral"]);
    ana.abrirCanais(A);
    assert.equal(nomes(await esperarCanais(ana)).length, 3);

    // Quem não participa recebe o mesmo 404.
    caio.abrirCanais(A);
    assert.equal((await esperarCanais(caio)).fase, "sem-acesso");
    assert.equal((await caio.criarCanal(A, "intruso")).tipo, "nao-encontrado");

    // Sair apaga os canais; um novo login da membro lê de novo.
    bia.sair();
    assert.deepEqual(bia.canais(), { fase: "vazio" });
    const biaDeNovo = await entrar("bia_canal");
    biaDeNovo.abrirCanais(A);
    assert.equal(nomes(await esperarCanais(biaDeNovo)).length, 3);
  });
});
