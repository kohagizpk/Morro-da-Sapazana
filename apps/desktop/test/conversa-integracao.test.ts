// 1.3.3b · Integração: cliente, sessão e conversa do desktop com o servidor de
// verdade, numa porta sorteada (nunca a 3000) e banco temporário apagado no
// fim. O limite de envio é maior só nesta instância de teste, para semear 65
// mensagens. Dados fictícios.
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

const SENHA = "Senha ficticia 123";
let pasta = "";
let opcoes: Opcoes = {};
let fecharServidor: (() => Promise<void>) | null = null;
const gerenciadores: GerenciadorSessao[] = [];
// Quando true, o próximo POST chega ao servidor, mas a resposta "se perde".
let perderResposta = false;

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
    listarMensagens: (t, s, c, antes, o) => listarMensagens(t, s, c, antes, { ...opcoes, ...o }),
    enviarMensagem: (t, s, c, nova, o) => enviarMensagem(t, s, c, nova, { ...opcoes, ...o }),
  });
  gerenciadores.push(g);
  g.iniciar(login.sessao);
  for (let i = 0; i < 200 && g.servidores().fase !== "pronto"; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(g.servidores().fase, "pronto");
  return g;
}

// Espera a leitura terminar e devolve a conversa aberta.
async function esperar(g: GerenciadorSessao): Promise<Conversa> {
  for (let i = 0; i < 300; i++) {
    const estado = g.conversas.estado();
    if (estado.fase !== "vazio" && estado.fase !== "carregando" && estado.lendo === null) return estado;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`a conversa não carregou: ${JSON.stringify(g.conversas.estado())}`);
}
const textos = (c: Conversa) => c.mensagens.map((m) => m.text);

describe("conversa: desktop com servidor isolado", () => {
  before(async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "sapazana-teste-"));
    const caminhoBanco = path.join(pasta, "teste.sqlite");
    const app = await construirApp({ caminhoBanco, limiteEnvioMensagens: { maximo: 500, janelaMs: 60_000 } });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as AddressInfo;
    assert.notEqual(port, 3000);
    assert.ok(existsSync(caminhoBanco), "o banco usado é o temporário deste teste");
    const base = `http://127.0.0.1:${port}`;
    opcoes = {
      buscar: (async (url: string, init: RequestInit) => {
        assert.ok(url.startsWith(BASE_API));
        const resposta = await fetch(base + url.slice(BASE_API.length), init);
        if (perderResposta && init.method === "POST" && url.endsWith("/messages")) {
          perderResposta = false;
          await resposta.text();
          throw new TypeError("conexão perdida");
        }
        return resposta;
      }) as typeof fetch,
    };
    fecharServidor = () => app.close();
  });

  after(async () => {
    for (const g of gerenciadores) g.destruir();
    await fecharServidor?.();
    await rm(pasta, { recursive: true, force: true });
  });

  it("Ana escreve, Bia lê e responde, Ana vê ao atualizar; Caio e outro servidor recebem 404", async () => {
    for (const username of ["ana_conversa", "bia_conversa", "caio_conversa"]) {
      assert.ok((await cadastrarConta({ username, password: SENHA }, opcoes)).ok);
    }
    const ana = await entrar("ana_conversa");
    const morro = await ana.criarServidor("Morro 🐸");
    const outro = await ana.criarServidor("Outro");
    assert.ok(morro.tipo === "criado" && outro.tipo === "criado");
    const A = morro.servidor.id;
    const B = outro.servidor.id;
    ana.abrirCanais(A);
    const geral = await ana.criarCanal(A, "geral");
    const reservado = await ana.criarCanal(B, "reservado");
    assert.ok(geral.tipo === "criado" && reservado.tipo === "criado");
    const convite = await ana.gerarConvite(A);
    assert.ok(convite.tipo === "gerado");

    ana.conversas.abrir(A, geral.canal.id);
    assert.deepEqual(textos(await esperar(ana)), []);
    assert.equal((await ana.conversas.enviar("Oi, Bia! <b>não é HTML</b>\n  segunda linha")).tipo, "enviada");
    assert.deepEqual(textos(await esperar(ana)), ["Oi, Bia! <b>não é HTML</b>\n  segunda linha"]);

    const bia = await entrar("bia_conversa");
    assert.equal((await bia.entrarComConvite(convite.convite.code)).tipo, "entrou");
    bia.conversas.abrir(A, geral.canal.id);
    const vista = await esperar(bia);
    assert.deepEqual(textos(vista), ["Oi, Bia! <b>não é HTML</b>\n  segunda linha"]);
    assert.equal(vista.mensagens[0].author.username, "ana_conversa");
    assert.equal((await bia.conversas.enviar("Oi, Ana 👋")).tipo, "enviada");

    // A Ana só vê a resposta depois de atualizar (ainda não há tempo real).
    assert.deepEqual(textos(ana.conversas.estado() as Conversa), ["Oi, Bia! <b>não é HTML</b>\n  segunda linha"]);
    ana.conversas.atualizar();
    const daAna = await esperar(ana);
    assert.deepEqual(textos(daAna), ["Oi, Bia! <b>não é HTML</b>\n  segunda linha", "Oi, Ana 👋"]);
    assert.equal(daAna.mensagens[1].author.username, "bia_conversa");

    // Caio não participa; a Bia não participa de B, nem pelo caminho com o canal de A.
    const caio = await entrar("caio_conversa");
    caio.conversas.abrir(A, geral.canal.id);
    assert.equal((await esperar(caio)).fase, "sem-acesso");
    bia.conversas.abrir(B, reservado.canal.id);
    assert.equal((await esperar(bia)).fase, "sem-acesso");
    bia.conversas.abrir(B, geral.canal.id);
    assert.equal((await esperar(bia)).fase, "sem-acesso");
    ana.conversas.abrir(B, geral.canal.id);
    assert.equal((await esperar(ana)).fase, "sem-acesso", "canal de outro servidor");

    // Sair apaga a conversa da memória.
    bia.sair();
    assert.deepEqual(bia.conversas.estado(), { fase: "vazio" });
  });

  it("65 mensagens no mesmo instante em três páginas, resposta perdida sem duplicar e limites de texto", async () => {
    assert.ok((await cadastrarConta({ username: "dani_conversa", password: SENHA }, opcoes)).ok);
    const dani = await entrar("dani_conversa");
    const criado = await dani.criarServidor("Paginação");
    assert.ok(criado.tipo === "criado");
    const S = criado.servidor.id;
    dani.abrirCanais(S);
    const canal = await dani.criarCanal(S, "historico");
    assert.ok(canal.tipo === "criado");
    dani.conversas.abrir(S, canal.canal.id);
    await esperar(dani);
    for (let n = 1; n <= 65; n++) assert.equal((await dani.conversas.enviar(`m${n}`)).tipo, "enviada");

    dani.conversas.fechar();
    dani.conversas.abrir(S, canal.canal.id);
    let conversa = await esperar(dani);
    const esperado = Array.from({ length: 65 }, (_, i) => `m${i + 1}`);
    assert.deepEqual(textos(conversa), esperado.slice(35));
    dani.conversas.carregarAnteriores();
    conversa = await esperar(dani);
    assert.deepEqual(textos(conversa), esperado.slice(5));
    dani.conversas.carregarAnteriores();
    conversa = await esperar(dani);
    assert.deepEqual(textos(conversa), esperado);
    assert.equal(conversa.cursor, null);

    // A resposta do POST se perde depois da gravação: repetir não duplica.
    perderResposta = true;
    assert.deepEqual(await dani.conversas.enviar("chegou?"), { tipo: "incerto" });
    const pendente = (dani.conversas.estado() as Conversa).envio;
    assert.equal(pendente?.fase, "incerto");
    assert.equal((await dani.conversas.repetir()).tipo, "enviada");
    conversa = await esperar(dani);
    assert.deepEqual(
      textos(conversa).filter((t) => t === "chegou?"),
      ["chegou?"],
    );
    assert.equal(conversa.envio, null);

    // 2.000 emojis cabem; 2.001 são barrados antes da rede.
    assert.equal((await dani.conversas.enviar("🐸".repeat(2000))).tipo, "enviada");
    assert.deepEqual(await dani.conversas.enviar("🐸".repeat(2001)), { tipo: "invalido", problema: "tamanho" });
    conversa = await esperar(dani);
    assert.equal(conversa.mensagens.at(-1)?.text, "🐸".repeat(2000));
  });
});
