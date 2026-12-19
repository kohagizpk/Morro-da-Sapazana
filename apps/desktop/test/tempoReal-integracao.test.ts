// 1.3.4b e 1.3.5 · Integração: sessão, conversa e /ws do desktop com o
// servidor de verdade numa porta sorteada (nunca a 3000) e banco temporário
// apagado no fim. O socket é o WebSocket nativo do Node, com a origem de
// desenvolvimento já permitida pelo servidor. Dados fictícios.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";
import { construirApp } from "../../server/src/app.ts";
import {
  aceitarConvite,
  alterarPerfil,
  BASE_API,
  DIRETA,
  cadastrarConta,
  consultarConta,
  consultarPerfil,
  criarCanal,
  criarServidor,
  entrarNaConta,
  enviarMensagem,
  excluirConta,
  gerarConvite,
  listarAmigos,
  listarSolicitacoesAmizade,
  enviarSolicitacaoAmizade,
  responderSolicitacaoAmizade,
  listarCanais,
  listarMensagens,
  listarServidores,
  type Opcoes,
} from "../src/api.ts";
import type { Conversa } from "../src/conversa.ts";
import { GerenciadorSessao, type MotivoFim } from "../src/sessao.ts";
import type { SocketTempoReal } from "../src/tempoReal.ts";

const SENHA = "Senha ficticia 123";
let pasta = "";
let opcoes: Opcoes = {};
let urlWs = "";
let porta = 0;
let fecharServidor: (() => Promise<void>) | null = null;
const gerenciadores: GerenciadorSessao[] = [];
// Sockets abertos por cada sessão e motivo do fim, para derrubar só um.
const socketsDe = new Map<GerenciadorSessao, WebSocket[]>();
const fins = new Map<GerenciadorSessao, MotivoFim>();
let leituras = 0;

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const banco = () => path.join(pasta, "teste.sqlite");

async function ate(condicao: () => boolean, descricao: string): Promise<void> {
  for (let i = 0; i < 800; i++) {
    if (condicao()) return;
    await espera(10);
  }
  assert.fail(`não aconteceu: ${descricao}`);
}

async function entrar(username: string): Promise<GerenciadorSessao> {
  const login = await entrarNaConta({ username, password: SENHA }, opcoes);
  assert.ok(login.ok, JSON.stringify(login));
  const meus: WebSocket[] = [];
  const g: GerenciadorSessao = new GerenciadorSessao({
    consultar: (t, o) => consultarConta(t, { ...opcoes, ...o }),
    consultarPerfil: (t, o) => consultarPerfil(t, { ...opcoes, ...o }),
    alterarPerfil: (t, campos, o) => alterarPerfil(t, campos, { ...opcoes, ...o }),
    listarServidores: (t, o) => listarServidores(t, { ...opcoes, ...o }),
    criarServidor: (t, nome, o) => criarServidor(t, nome, { ...opcoes, ...o }),
    gerarConvite: (t, id, o) => gerarConvite(t, id, { ...opcoes, ...o }),
    aceitarConvite: (t, codigo, o) => aceitarConvite(t, codigo, { ...opcoes, ...o }),
    listarAmigos: (t, o) => listarAmigos(t, { ...opcoes, ...o }),
    listarSolicitacoesAmizade: (t, o) => listarSolicitacoesAmizade(t, { ...opcoes, ...o }),
    enviarSolicitacaoAmizade: (t, nome, o) => enviarSolicitacaoAmizade(t, nome, { ...opcoes, ...o }),
    responderSolicitacaoAmizade: (t, id, acao, o) => responderSolicitacaoAmizade(t, id, acao, { ...opcoes, ...o }),
    listarCanais: (t, id, o) => listarCanais(t, id, { ...opcoes, ...o }),
    criarCanal: (t, id, nome, o) => criarCanal(t, id, nome, { ...opcoes, ...o }),
    listarMensagens: (t, s, c, antes, o) => {
      leituras++;
      return listarMensagens(t, s, c, antes, { ...opcoes, ...o });
    },
    enviarMensagem: (t, s, c, nova, o) => enviarMensagem(t, s, c, nova, { ...opcoes, ...o }),
    abrirSocket: (url) => {
      const ws = new WebSocket(url, { headers: { Origin: "http://127.0.0.1:1420" } } as never);
      meus.push(ws);
      return ws as unknown as SocketTempoReal;
    },
    urlTempoReal: urlWs,
    // Menor variação: a primeira tentativa sai em 0,9 s.
    aleatorio: () => 0,
    aoEncerrar: (motivo) => fins.set(g, motivo),
  });
  socketsDe.set(g, meus);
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
    // Quatro cenários compartilham o mesmo IP local.
    const app = await construirApp({
      caminhoBanco: banco(),
      limiteLogin: { maximo: 30, janelaMs: 60_000 },
      limiteCadastro: { maximo: 30, janelaMs: 60_000 },
    });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as AddressInfo;
    assert.notEqual(port, 3000);
    porta = port;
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

  // 1.3.5: o processo e o JWT continuam válidos; só a conexão da Bia cai.
  it("só o socket da Bia cai; Ana envia; Bia recupera sozinha; Caio, remoção do vínculo e conta apagada", async () => {
    for (const username of ["ana_volta", "bia_volta", "caio_volta"]) {
      assert.ok((await cadastrarConta({ username, password: SENHA }, opcoes)).ok);
    }
    const ana = await entrar("ana_volta");
    const morro = await ana.criarServidor("Morro da volta 🐸");
    assert.ok(morro.tipo === "criado");
    const S = morro.servidor.id;
    ana.abrirCanais(S);
    const geral = await ana.criarCanal(S, "geral");
    assert.ok(geral.tipo === "criado");
    const C = geral.canal.id;
    const convite = await ana.gerarConvite(S);
    assert.ok(convite.tipo === "gerado");
    const bia = await entrar("bia_volta");
    assert.equal((await bia.entrarComConvite(convite.convite.code)).tipo, "entrou");
    const caio = await entrar("caio_volta");
    for (const g of [ana, bia, caio]) g.conversas.abrir(S, C);
    await ate(() => pronta(ana) && pronta(bia), "conversas abertas");
    await ate(() => conversa(caio).fase === "sem-acesso", "Caio sem acesso");
    assert.equal((await ana.conversas.enviar("antes da queda")).tipo, "enviada");
    await ate(() => textos(bia).length === 1, "Bia em dia");

    // Derruba só a conexão da Bia, como uma queda de rede.
    const socketAna = socketsDe.get(ana)?.at(-1);
    socketsDe.get(bia)?.at(-1)?.close();
    await ate(() => bia.tempoReal().fase === "reconectando", "Bia reconectando");
    const enviadas = ["durante 1", "durante 2 🐸", "durante 3"];
    for (const texto of enviadas) assert.equal((await ana.conversas.enviar(texto)).tipo, "enviada");
    await ate(
      () => bia.tempoReal().fase === "ligado" && pronta(bia) && textos(bia).length === 4,
      "Bia recupera sem Atualizar",
    );
    assert.deepEqual(textos(bia), ["antes da queda", ...enviadas], "uma vez, na ordem do servidor");
    assert.equal(bia.estado().fase, "ativa", "a sessão e o JWT continuam");
    assert.equal(socketsDe.get(bia)?.length, 2, "uma conexão nova");
    assert.equal(socketsDe.get(ana)?.at(-1), socketAna, "a conexão da Ana não caiu");
    assert.equal(ana.tempoReal().fase, "ligado");
    assert.deepEqual(conversa(caio).mensagens, [], "Caio continua sem nada");

    // Remoção do vínculo durante a queda: a reconexão recebe subscribe.error.
    socketsDe.get(bia)?.at(-1)?.close();
    await ate(() => bia.tempoReal().fase === "reconectando", "Bia caiu de novo");
    const db = new DatabaseSync(banco());
    try {
      db.prepare("DELETE FROM server_members WHERE server_id = ? AND user_id = ?").run(
        S,
        (bia.estado() as { usuario: { id: string } }).usuario.id,
      );
    } finally {
      db.close();
    }
    await ate(() => conversa(bia).fase === "sem-acesso", "Bia sem acesso");
    assert.deepEqual(conversa(bia).mensagens, [], "a conversa é limpa");
    await ate(() => bia.tempoReal().fase === "ligado", "Bia conectada, sem o canal");
    assert.equal(bia.estado().fase, "ativa");

    // Conta apagada durante a queda: o auth é recusado e a sessão acaba.
    socketsDe.get(bia)?.at(-1)?.close();
    await ate(() => bia.tempoReal().fase === "reconectando", "Bia caiu outra vez");
    const outraJanela = await entrarNaConta({ username: "bia_volta", password: SENHA }, opcoes);
    assert.ok(outraJanela.ok);
    assert.ok((await excluirConta(outraJanela.sessao.token, SENHA, opcoes)).ok);
    await ate(() => bia.estado().fase === "fora", "Bia volta ao login");
    assert.equal(fins.get(bia), "recusada");
    assert.deepEqual(bia.tempoReal(), { fase: "desligado" });
    assert.deepEqual(bia.conversas.estado(), { fase: "vazio" });
    assert.equal(ana.tempoReal().fase, "ligado");
  });

  it("amizades sincronizam nas duas contas e após queda, sem avisar terceiros", async () => {
    for (const username of ["ana_amiga", "bia_amiga", "caio_amigo"]) {
      assert.ok((await cadastrarConta({ username, password: SENHA }, opcoes)).ok);
    }
    const ana = await entrar("ana_amiga");
    const outra = await entrar("ana_amiga");
    const bia = await entrar("bia_amiga");
    const caio = await entrar("caio_amigo");
    const terceiros: unknown[] = [];
    socketsDe.get(caio)?.[0].addEventListener("message", (e) => terceiros.push(e.data));
    const janelas = [ana, outra, bia, caio];
    for (const g of janelas) g.amizades.abrir();
    await ate(() => janelas.every((g) => g.amizades.estado().fase === "pronto"), "listas abertas");
    for (const acao of ["decline", "cancel", "accept"] as const) {
      if (acao === "accept") {
        socketsDe.get(bia)?.[0].close();
        await ate(() => bia.tempoReal().fase === "reconectando", "Bia desconectada");
      }
      const r = await ana.amizades.enviar("@bia_amiga");
      assert.ok(r.tipo === "enviada");
      const id = r.solicitacao.id;
      await ate(() => bia.amizades.estado().recebidas[0]?.id === id && outra.amizades.estado().enviadas[0]?.id === id, "pedido sincronizado");
      const autor = acao === "cancel" ? ana : bia;
      assert.equal((await autor.amizades.responder(id, acao)).tipo, "feito");
      await ate(() => [ana, outra, bia].every((g) => {
        const e = g.amizades.estado();
        return !e.lendo && !e.recebidas.length && !e.enviadas.length && e.amigos.length === (acao === "accept" ? 1 : 0);
      }), acao);
    }
    assert.deepEqual(terceiros, []);
    const situacao = (g: GerenciadorSessao) => g.amizades.estado().amigos[0]?.presence;
    await ate(() => situacao(ana) === "online" && situacao(bia) === "online", "presença após aceitar");
    ana.definirPresenca("away");
    outra.definirPresenca("dnd");
    await ate(() => situacao(bia) === "dnd", "não perturbe tem prioridade");
    outra.definirPresenca("online");
    await ate(() => situacao(bia) === "online", "uma janela ativa");
    outra.definirPresenca("away");
    await ate(() => situacao(bia) === "away", "duas janelas ausentes");
    bia.definirPresenca("dnd");
    await ate(() => situacao(ana) === "dnd", "Bia em não perturbe");
    const amizade = ana.amizades.estado().amigos[0].id;
    const dupla = [ana, outra, bia];
    for (const g of dupla) g.conversas.abrir(DIRETA, amizade);
    await ate(() => dupla.every(pronta), "DM aberta");
    const eventos: string[] = [];
    socketsDe.get(bia)?.at(-1)?.addEventListener("message", (e) => eventos.push(e.data));
    assert.equal((await ana.conversas.enviar("conversa particular")).tipo, "enviada");
    await ate(() => dupla.every((g) => textos(g).length === 1), "DM sincronizada");
    // O conteúdo nunca vai no evento; o chat.new (não lidas e som) só diz quem escreveu.
    await ate(() => eventos.length === 2, "avisos da DM");
    assert.deepEqual(eventos.map((e) => JSON.parse(e)), [
      { type: "direct.changed", channelId: amizade },
      { type: "chat.new", serverId: null, channelId: amizade, from: JSON.parse(eventos[1] ?? "{}").from },
    ]);
    assert.match(JSON.parse(eventos[1] ?? "{}").from, /^[0-9a-f-]{36}$/);
    socketsDe.get(bia)?.at(-1)?.close();
    await ate(() => bia.tempoReal().fase === "reconectando", "queda na DM");
    assert.equal((await ana.conversas.enviar("durante a queda")).tipo, "enviada");
    await ate(() => bia.tempoReal().fase === "ligado" && textos(bia).length === 2, "DM recuperada");
    assert.equal((await bia.conversas.enviar("recebi")).tipo, "enviada");
    await ate(() => dupla.every((g) => textos(g).length === 3), "resposta recebida");
    for (const g of dupla) assert.deepEqual(textos(g), ["conversa particular", "durante a queda", "recebi"]);
    await ate(() => situacao(ana) === "dnd", "não perturbe após reconectar");
    outra.sair();
    bia.definirPresenca("online");
    await ate(() => situacao(ana) === "online", "outra janela ainda conectada");
    assert.equal(situacao(bia), "away");
    ana.sair();
    await ate(() => bia.amizades.estado().amigos.length === 1 && !situacao(bia), "última sessão saiu");
    assert.deepEqual(terceiros, []);
    for (const g of janelas) g.sair();
  });

  // Separado: um servidor novo sorteia outra chave, e o token antigo deixa de valer.
  it("reinício do servidor com outra chave: a reconexão leva ao login", async () => {
    assert.ok((await cadastrarConta({ username: "dani_reinicio", password: SENHA }, opcoes)).ok);
    const dani = await entrar("dani_reinicio");
    await fecharServidor?.();
    fecharServidor = null;
    await ate(() => dani.tempoReal().fase === "reconectando", "fechamento 1001");
    assert.equal(dani.estado().fase, "ativa");
    const app = await construirApp({ caminhoBanco: banco() });
    await app.listen({ host: "127.0.0.1", port: porta });
    fecharServidor = () => app.close();
    await ate(() => dani.estado().fase === "fora", "token da chave antiga recusado");
    assert.equal(fins.get(dani), "recusada");
  });
});
