// 1.2.2 · Meus servidores no desktop: funções puras, cliente da API e o
// gerenciador com um servidor simulado. Nada de rede real, dados fictícios.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  criarServidor,
  listarServidores,
  type ResultadoServidor,
  type ResultadoServidores,
  type Servidor,
  type Usuario,
} from "../src/api.ts";
import { compararServidores, GerenciadorSessao, inserirServidor, type MotivoFim, type ResultadoCriarServidor } from "../src/sessao.ts";
import {
  contarCaracteres,
  corDoServidor,
  inicialDoServidor,
  nomesRepetidos,
  posicaoEntreHomonimos,
  problemaDoNomeDoServidor,
} from "../src/servidores.ts";

const TOKEN = "aaaa.bbbb.cccc";
const UUID_CONTA = "0b8c1f7e-1111-4222-8333-944455556666";
const CONTA: Usuario = { id: UUID_CONTA, username: "ana_teste", createdAt: "2026-12-15T12:00:00.000Z" };

function servidor(n: number, nome = `Comunidade ${n}`, isOwner = true): Servidor {
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return { id, name: nome, createdAt: `2026-12-1${n}T10:00:00.000Z`, isOwner };
}

// Resposta da API com corpo JSON e status, sem rede.
function resposta(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}

describe("servidores: ordem, cor e homônimos", () => {
  it("insere na ordem de criação e não duplica um ID", () => {
    const a = servidor(1);
    const b = servidor(2);
    const c = servidor(3);
    assert.deepEqual(inserirServidor([c, a], b).map((s) => s.id), [a.id, b.id, c.id]);
    assert.equal(inserirServidor([a, b], a).length, 2);
    assert.ok(compararServidores(a, b) < 0 && compararServidores(b, a) > 0);
  });

  it("cor é estável para o mesmo ID e sempre da paleta", () => {
    const cor = corDoServidor(servidor(7).id);
    assert.equal(cor, corDoServidor(servidor(7).id));
    assert.match(cor, /^#[0-9a-f]{6}$/);
  });

  it("inicial usa o primeiro caractere, inclusive um emoji", () => {
    assert.equal(inicialDoServidor("  morro dos sapos"), "M");
    assert.equal(inicialDoServidor("🐸 Sapos"), "🐸");
  });

  it("distingue homônimos pela posição, sem usar o ID", () => {
    const lista = [servidor(1, "Morro"), servidor(2, "Outro"), servidor(3, "Morro")];
    assert.deepEqual([...nomesRepetidos(lista)], ["Morro"]);
    assert.deepEqual(posicaoEntreHomonimos(lista, lista[0]), { posicao: 1, total: 2 });
    assert.deepEqual(posicaoEntreHomonimos(lista, lista[2]), { posicao: 2, total: 2 });
  });
});

describe("servidores: nome na tela", () => {
  it("o contador ignora espaços externos e mantém os internos como a API", () => {
    const limite = "  " + "🐸".repeat(62) + " a  ";
    assert.equal(contarCaracteres(limite), 64);
    assert.equal(problemaDoNomeDoServidor(limite), null);
    assert.equal(contarCaracteres(limite.trim() + "b "), 65);
  });
  it("aceita 64 pontos de código, emoji e acentos; recusa 65, vazio e invisível", () => {
    assert.equal(problemaDoNomeDoServidor("a".repeat(64)), null);
    assert.equal(problemaDoNomeDoServidor("Morro dos Sapos 🐸 é"), null);
    assert.match(problemaDoNomeDoServidor("a".repeat(65)) ?? "", /1 a 64/);
    assert.equal(problemaDoNomeDoServidor("   "), "Digite um nome para o servidor.");
    assert.match(problemaDoNomeDoServidor("​​") ?? "", /invisíveis/);
    assert.match(problemaDoNomeDoServidor("linha\nnova") ?? "", /quebras de linha/);
  });

  it("conta emoji como um caractere", () => {
    assert.equal(contarCaracteres("🐸🐸"), 2);
  });
});

describe("api: GET e POST /servers", () => {
  it("listarServidores envia o token só no cabeçalho e aceita a lista da API", async () => {
    const pedidos: { url: string; init: RequestInit }[] = [];
    const buscar = (async (url: string, init: RequestInit) => {
      pedidos.push({ url, init });
      return resposta(200, { servers: [servidor(1)] });
    }) as typeof fetch;
    const r = await listarServidores(TOKEN, { buscar });
    assert.ok(r.ok);
    assert.equal(r.servidores.length, 1);
    assert.equal(pedidos[0].url.endsWith("/servers"), true);
    assert.equal(pedidos[0].url.includes(TOKEN), false);
    assert.deepEqual(pedidos[0].init.headers, { Authorization: `Bearer ${TOKEN}` });
  });

  it("listarServidores recusa item fora do formato e 401 vira sessão inválida", async () => {
    const invalido = { ...servidor(1), isOwner: "sim" };
    const r1 = await listarServidores(TOKEN, { buscar: (async () => resposta(200, { servers: [invalido] })) as typeof fetch });
    assert.deepEqual(r1, { ok: false, falha: { tipo: "resposta-inesperada" } });
    const r2 = await listarServidores(TOKEN, { buscar: (async () => resposta(401, { erro: "x" })) as typeof fetch });
    assert.deepEqual(r2, { ok: false, falha: { tipo: "sessao-invalida" } });
  });

  it("criarServidor envia só { name } com espaços externos removidos", async () => {
    let corpoEnviado = "";
    const buscar = (async (_url: string, init: RequestInit) => {
      corpoEnviado = String(init.body);
      return resposta(201, { server: servidor(4, "Morro dos Sapos 🐸") });
    }) as typeof fetch;
    const r = await criarServidor(TOKEN, "  Morro dos Sapos 🐸  ", { buscar });
    assert.ok(r.ok);
    assert.deepEqual(JSON.parse(corpoEnviado), { name: "Morro dos Sapos 🐸" });
  });

  it("criarServidor com 200 em vez de 201 é resposta inesperada, e 400 é dados inválidos", async () => {
    const r1 = await criarServidor(TOKEN, "x", { buscar: (async () => resposta(200, { server: servidor(1) })) as typeof fetch });
    assert.deepEqual(r1, { ok: false, falha: { tipo: "resposta-inesperada" } });
    const r2 = await criarServidor(TOKEN, "x", { buscar: (async () => resposta(400, { erro: "x" })) as typeof fetch });
    assert.deepEqual(r2, { ok: false, falha: { tipo: "dados-invalidos" } });
  });

  it("criarServidor sem resposta devolve sem-conexao (sem repetir o envio)", async () => {
    let chamadas = 0;
    const buscar = (async () => {
      chamadas++;
      throw new TypeError("falhou");
    }) as typeof fetch;
    const r = await criarServidor(TOKEN, "x", { buscar });
    assert.deepEqual(r, { ok: false, falha: { tipo: "sem-conexao" } });
    assert.equal(chamadas, 1);
  });
});

// Servidor simulado do gerenciador: cada chamada fica pendente até o teste responder.
function pendente<T>() {
  let responder!: (valor: T) => void;
  let rejeitar!: (erro: unknown) => void;
  const promessa = new Promise<T>((res, rej) => {
    responder = res;
    rejeitar = rej;
  });
  return { promessa, responder, rejeitar };
}

async function esperar(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

function criarGerenciador(opcoes: {
  listar?: (token: string, sinal: AbortSignal) => Promise<unknown>;
  criar?: (token: string, nome: string, sinal: AbortSignal) => Promise<unknown>;
  aoEncerrar?: (motivo: MotivoFim) => void;
}) {
  const relogio = { agora: () => 1_000_000, agendar: () => null, cancelar: () => {} };
  return new GerenciadorSessao({
    relogio,
    consultar: async () => ({ ok: true, usuario: CONTA }),
    consultarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    alterarPerfil: async () => ({ ok: false, falha: { tipo: "sem-conexao" } }),
    listarServidores: (token, { sinal }) =>
      (opcoes.listar ?? (async () => ({ ok: true, servidores: [] })))(token, sinal) as Promise<ResultadoServidores>,
    criarServidor: (token, nome, { sinal }) =>
      (opcoes.criar ?? (async () => ({ ok: false, falha: { tipo: "resposta-inesperada" } })))(token, nome, sinal) as Promise<ResultadoServidor>,
    aoEncerrar: opcoes.aoEncerrar,
  });
}

async function entrar(g: GerenciadorSessao): Promise<void> {
  g.iniciar({ token: TOKEN, expiraEm: 1_000_000 + 900_000, usuario: CONTA });
  await esperar();
}

describe("gerenciador: lista e criação de servidores", () => {
  it("carrega a lista depois da confirmação e mostra a ordem da API", async () => {
    const g = criarGerenciador({ listar: async () => ({ ok: true, servidores: [servidor(1), servidor(2)] }) });
    await entrar(g);
    const estado = g.servidores();
    assert.equal(estado.fase, "pronto");
    assert.equal(estado.fase === "pronto" && estado.servidores.length, 2);
  });

  it("criação confirmada entra na lista e fica selecionável pelo ID", async () => {
    const criado = servidor(3, "Novo");
    const g = criarGerenciador({
      listar: async () => ({ ok: true, servidores: [servidor(1)] }),
      criar: async () => ({ ok: true, servidor: criado }),
    });
    await entrar(g);
    const r = await g.criarServidor("Novo");
    assert.deepEqual(r, { tipo: "criado", servidor: criado });
    const estado = g.servidores();
    assert.ok(estado.fase === "pronto" && estado.servidores.some((s) => s.id === criado.id));
  });

  it("uma leitura antiga, sem o servidor criado, não o apaga", async () => {
    const antiga = pendente<unknown>();
    let leituras = 0;
    const criado = servidor(5, "Recém-criado");
    const g = criarGerenciador({
      listar: () => {
        leituras++;
        return leituras === 1 ? Promise.resolve({ ok: true, servidores: [] }) : antiga.promessa;
      },
      criar: async () => ({ ok: true, servidor: criado }),
    });
    await entrar(g);
    g.carregarServidores(); // leitura que vai chegar depois, sem o servidor novo
    await esperar();
    await g.criarServidor("Recém-criado");
    antiga.responder({ ok: true, servidores: [] });
    await esperar();
    const estado = g.servidores();
    assert.ok(estado.fase === "pronto" && estado.servidores.some((s) => s.id === criado.id), "a criação confirmada continua na lista");
  });

  it("resposta perdida vira incerto e o envio não é repetido sozinho", async () => {
    let envios = 0;
    const g = criarGerenciador({
      listar: async () => ({ ok: true, servidores: [] }),
      criar: async () => {
        envios++;
        return { ok: false, falha: { tipo: "sem-conexao" } };
      },
    });
    await entrar(g);
    const r: ResultadoCriarServidor = await g.criarServidor("Talvez");
    assert.deepEqual(r, { tipo: "incerto" });
    await esperar();
    assert.equal(envios, 1);
  });

  it("um segundo envio enquanto o primeiro não volta é recusado como ocupado", async () => {
    const primeiro = pendente<ResultadoServidor>();
    let envios = 0;
    const g = criarGerenciador({
      listar: async () => ({ ok: true, servidores: [] }),
      criar: () => {
        envios++;
        return primeiro.promessa;
      },
    });
    await entrar(g);
    const emCurso = g.criarServidor("Um");
    assert.deepEqual(await g.criarServidor("Um"), { tipo: "ocupado" });
    primeiro.responder({ ok: true, servidor: servidor(9, "Um") });
    await emCurso;
    assert.equal(envios, 1);
  });

  it("401 na criação encerra a sessão com o motivo recusada", async () => {
    const motivos: MotivoFim[] = [];
    const g = criarGerenciador({
      listar: async () => ({ ok: true, servidores: [] }),
      criar: async () => ({ ok: false, falha: { tipo: "sessao-invalida" } }),
      aoEncerrar: (motivo) => motivos.push(motivo),
    });
    await entrar(g);
    assert.deepEqual(await g.criarServidor("x"), { tipo: "encerrada" });
    assert.deepEqual(motivos, ["recusada"]);
    assert.equal(g.servidores().fase, "vazio");
  });

  it("sair limpa a lista e ignora a criação que ainda estava em curso", async () => {
    const pendenteCriacao = pendente<ResultadoServidor>();
    const g = criarGerenciador({
      listar: async () => ({ ok: true, servidores: [servidor(1)] }),
      criar: () => pendenteCriacao.promessa,
    });
    await entrar(g);
    const emCurso = g.criarServidor("x");
    g.sair();
    assert.equal(g.servidores().fase, "vazio");
    pendenteCriacao.responder({ ok: true, servidor: servidor(2, "x") });
    assert.deepEqual(await emCurso, { tipo: "encerrada" });
    assert.equal(g.servidores().fase, "vazio");
  });
});
