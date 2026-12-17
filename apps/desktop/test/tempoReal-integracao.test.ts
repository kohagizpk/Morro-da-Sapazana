// 1.3.4b · Integração: sessão, conversa e /ws do desktop com o servidor de
// verdade numa porta sorteada (nunca a 3000) e banco temporário apagado no fim.
// O socket é o WebSocket nativo do Node, com a origem de desenvolvimento já
// permitida pelo servidor. Dados fictícios.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { construirApp } from "../../server/src/app.ts";
import {
  aceitarConvite,
  alterarPerfil,
  BASE_API,
  cadastrarConta,
  consultarConta,
  consultarPerfil,
  criarCanal,
  criarServidor,
  entrarNaConta,
  enviarMensagem,
  gerarConvite,
  listarCanais,
  listarMensagens,
  listarServidores,
  type Opcoes,
} from "../src/api.ts";
import type { Conversa } from "../src/conversa.ts";
import { GerenciadorSessao } from "../src/sessao.ts";
import type { SocketTempoReal } from "../src/tempoReal.ts";

const SENHA = "Senha ficticia 123";
let pasta = "";
let opcoes: Opcoes = {};
let urlWs = "";
let fecharServidor: (() => Promise<void>) | null = null;
const gerenciadores: GerenciadorSessao[] = [];
let leituras = 0;

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ate(condicao: () => boolean, descricao: string): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (condicao()) return;
    await espera(10);
  }
  assert.fail(`não aconteceu: ${descricao}`);
}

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
    listarMensagens: (t, s, c, antes, o) => {
      leituras++;
      return listarMensagens(t, s, c, antes, { ...opcoes, ...o });
    },
    enviarMensagem: (t, s, c, nova, o) => enviarMensagem(t, s, c, nova, { ...opcoes, ...o }),
    abrirSocket: (url) =>
      new WebSocket(url, { headers: { Origin: "http://127.0.0.1:1420" } } as never) as unknown as SocketTempoReal,
    urlTempoReal: urlWs,
  });
  gerenciadores.push(g);
  g.iniciar(login.sessao);
  await ate(() => g.servidores().fase === "pronto" && g.tempoReal().fase === "ligado", `${username} conectada`);
  return g;
}

function conversa(g: GerenciadorSessao): Conversa {
  const e = g.conversas.estado();
  assert.notEqual(e.fase, "vazio");
  return e as Conversa;
}
const textos = (g: GerenciadorSessao) => conversa(g).mensagens.map((m) => m.text);
const pronta = (g: GerenciadorSessao) => {
  const e = g.conversas.estado();
  return e.fase === "pronta" && e.lendo === null;
};

describe("tempo real: desktop com servidor isolado", () => {
  before(async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "sapazana-teste-"));
    const app = await construirApp({ caminhoBanco: path.join(pasta, "teste.sqlite") });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as AddressInfo;
    assert.notEqual(port, 3000);
    const base = `http://127.0.0.1:${port}`;
    urlWs = `ws://127.0.0.1:${port}/ws`;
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

  it("Ana envia e Bia vê sem Atualizar; duas janelas da Ana; Caio e outro canal nada", async () => {
    for (const username of ["ana_aovivo", "bia_aovivo", "caio_aovivo"]) {
      assert.ok((await cadastrarConta({ username, password: SENHA }, opcoes)).ok);
    }
    const ana = await entrar("ana_aovivo");
    const morro = await ana.criarServidor("Morro 🐸");
    assert.ok(morro.tipo === "criado");
    const S = morro.servidor.id;
    ana.abrirCanais(S);
    const geral = await ana.criarCanal(S, "geral");
    const avisos = await ana.criarCanal(S, "avisos");
    assert.ok(geral.tipo === "criado" && avisos.tipo === "criado");
    const convite = await ana.gerarConvite(S);
    assert.ok(convite.tipo === "gerado");
    const bia = await entrar("bia_aovivo");
    assert.equal((await bia.entrarComConvite(convite.convite.code)).tipo, "entrou");
    const anaOutraJanela = await entrar("ana_aovivo");
    const caio = await entrar("caio_aovivo");

    for (const g of [ana, bia, anaOutraJanela]) g.conversas.abrir(S, geral.canal.id);
    caio.conversas.abrir(S, geral.canal.id);
    await ate(() => [ana, bia, anaOutraJanela].every(pronta), "conversas abertas");
    await ate(() => conversa(caio).fase === "sem-acesso", "Caio sem acesso");

    const antes = leituras;
    assert.equal((await ana.conversas.enviar("Oi, Bia! 🐸")).tipo, "enviada");
    await ate(() => textos(bia).includes("Oi, Bia! 🐸"), "Bia recebe sem Atualizar");
    await ate(() => textos(anaOutraJanela).includes("Oi, Bia! 🐸"), "a outra janela da Ana recebe");
    await ate(() => pronta(ana) && textos(ana).length === 1, "Ana com uma cópia");
    for (const g of [ana, bia, anaOutraJanela])
      assert.deepEqual(textos(g), ["Oi, Bia! 🐸"], "uma cópia em cada janela");
    assert.deepEqual(conversa(ana).confirmadas, []);
    assert.equal(conversa(caio).mensagens.length, 0);
    assert.ok(leituras - antes <= 4, `leituras: ${leituras - antes}`);

    // Bia troca de canal: o aviso do #geral não chega mais a ela.
    bia.conversas.abrir(S, avisos.canal.id);
    await ate(() => pronta(bia), "Bia em #avisos");
    const leiturasBia = leituras;
    assert.equal((await ana.conversas.enviar("só no geral")).tipo, "enviada");
    await ate(() => textos(anaOutraJanela).includes("só no geral"), "a outra janela recebe");
    await espera(300);
    assert.deepEqual(textos(bia), []);
    assert.ok(leituras - leiturasBia <= 3);

    // Sem eventos, nada de leituras.
    const parado = leituras;
    await espera(500);
    assert.equal(leituras, parado);

    // Saída fecha a conexão e limpa a conversa.
    bia.sair();
    assert.deepEqual(bia.tempoReal(), { fase: "desligado" });
    assert.deepEqual(bia.conversas.estado(), { fase: "vazio" });
  });
});
