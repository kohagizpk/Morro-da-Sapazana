// 1.8 · Renovação do login com relógio controlado e servidor simulado.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ResultadoConta, ResultadoLogin, SessaoDoLogin, Usuario } from "../src/api.ts";
import { ANTECEDENCIA_RENOVACAO_MS, type Cofre, ESPERA_NOVA_RENOVACAO_MS, GerenciadorSessao, type MotivoFim, type Relogio } from "../src/sessao.ts";

const PRAZO_MS = 900 * 1000;
const CONTA: Usuario = { id: "0b8c1f7e-1111-4222-8333-944455556666", username: "conta_a", createdAt: "2026-12-15T12:00:00.000Z" };
const OUTRA: Usuario = { id: "7d1e2f3a-aaaa-4bbb-8ccc-ddddeeeeffff", username: "conta_b", createdAt: "2026-12-14T12:00:00.000Z" };
const codigo = (n: number) => String(n).padStart(43, "c");
const tick = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

class RelogioFalso implements Relogio {
  t = 1_000_000;
  #proximo = 0;
  tarefas = new Map<number, { quando: number; acao: () => void }>();
  agora = (): number => this.t;
  agendar = (acao: () => void, ms: number): number => {
    const id = ++this.#proximo;
    this.tarefas.set(id, { quando: this.t + ms, acao });
    return id;
  };
  cancelar = (id: unknown): void => {
    this.tarefas.delete(id as number);
  };
  avancar(ms: number): void {
    const alvo = this.t + ms;
    for (;;) {
      const [id, tarefa] = [...this.tarefas].filter(([, x]) => x.quando <= alvo).sort((a, b) => a[1].quando - b[1].quando)[0] ?? [];
      if (id === undefined || tarefa === undefined) break;
      this.tarefas.delete(id);
      this.t = Math.max(this.t, tarefa.quando);
      tarefa.acao();
    }
    this.t = alvo;
  }
}

interface Pedido<R> {
  valor: string;
  responder: (r: R) => void;
}

function cofreDeTeste(): Cofre & { valor: string | null } {
  let login = "legado";
  const c = { valor: null as string | null, ler: () => c.valor ? { login, codigo: c.valor } : null,
    gravar: (v: ReturnType<Cofre["ler"]>) => { c.valor = v?.codigo ?? null; login = v?.login ?? "legado"; } };
  return c;
}

function montar(opcoes: { cofre?: Cofre & { valor: string | null }; relogio?: RelogioFalso; exclusivo?: <T>(a: () => Promise<T>) => Promise<T> } = {}) {
  const relogio = opcoes.relogio ?? new RelogioFalso();
  const cofre = opcoes.cofre ?? cofreDeTeste();
  const consultas: Pedido<ResultadoConta>[] = [];
  const renovacoes: Pedido<ResultadoLogin>[] = [];
  const saidas: string[] = [];
  const fins: MotivoFim[] = [];
  const g = new GerenciadorSessao({
    relogio,
    cofre,
    exclusivo: opcoes.exclusivo,
    consultar: (valor) => new Promise((responder) => consultas.push({ valor, responder })),
    consultarPerfil: () => new Promise(() => {}),
    alterarPerfil: () => new Promise(() => {}),
    renovar: (valor) => new Promise((responder) => renovacoes.push({ valor, responder })),
    sairNoServidor: async (valor) => {
      saidas.push(valor);
    },
    aoEncerrar: (motivo) => fins.push(motivo),
  });
  const sessao = (token: string, renovacao: string, usuario = CONTA): SessaoDoLogin => ({
    token,
    expiraEm: relogio.agora() + PRAZO_MS,
    usuario,
    renovacao,
  });
  const renovou = (token: string, renovacao: string, usuario = CONTA): ResultadoLogin => ({ ok: true, sessao: sessao(token, renovacao, usuario) });
  // Login confirmado pelo /auth/me.
  const entrar = async () => {
    g.iniciar(sessao("t.0.0", codigo(0)));
    consultas.shift()?.responder({ ok: true, usuario: CONTA });
    await tick();
    assert.equal(g.estado().fase, "ativa");
  };
  return { relogio, cofre, consultas, renovacoes, saidas, fins, g, sessao, renovou, entrar };
}

describe("1.8 · renovação do login", () => {
  it("renova um minuto antes do fim, troca o código no cofre e continua ativa sem novo login", async () => {
    const m = montar();
    await m.entrar();
    assert.equal(m.cofre.valor, codigo(0));

    m.relogio.avancar(PRAZO_MS - ANTECEDENCIA_RENOVACAO_MS - 1);
    assert.equal(m.renovacoes.length, 0);
    m.relogio.avancar(1);
    assert.equal(m.renovacoes.length, 1);
    assert.equal(m.renovacoes[0]?.valor, codigo(0));

    m.renovacoes.shift()?.responder(m.renovou("t.1.1", codigo(1)));
    await tick();
    assert.equal(m.g.estado().fase, "ativa");
    assert.equal(m.cofre.valor, codigo(1));
    assert.equal(m.g.expiraEm, m.relogio.agora() + PRAZO_MS);

    // Horas depois, a cadeia continua: ninguém foi mandado para o login.
    for (let i = 2; i < 10; i++) {
      m.relogio.avancar(PRAZO_MS - ANTECEDENCIA_RENOVACAO_MS);
      m.renovacoes.shift()?.responder(m.renovou(`t.${i}.${i}`, codigo(i)));
      await tick();
    }
    assert.deepEqual(m.fins, []);
    assert.equal(m.cofre.valor, codigo(9));
  });

  it("renovação recusada (401) encerra a sessão e esvazia o cofre", async () => {
    const m = montar();
    await m.entrar();
    m.relogio.avancar(PRAZO_MS - ANTECEDENCIA_RENOVACAO_MS);
    m.renovacoes.shift()?.responder({ ok: false, falha: { tipo: "sessao-invalida" } });
    await tick();
    assert.deepEqual(m.fins, ["recusada"]);
    assert.equal(m.cofre.valor, null);
    assert.equal(m.g.estado().fase, "fora");
  });

  it("sem rede: tenta de novo a cada 15 s; depois do prazo mostra falha e Tentar novamente renova", async () => {
    const m = montar();
    await m.entrar();
    m.relogio.avancar(PRAZO_MS - ANTECEDENCIA_RENOVACAO_MS);
    m.renovacoes.shift()?.responder({ ok: false, falha: { tipo: "sem-conexao" } });
    await tick();
    assert.equal(m.g.estado().fase, "ativa");
    m.relogio.avancar(ESPERA_NOVA_RENOVACAO_MS);
    assert.equal(m.renovacoes.length, 1);

    m.relogio.avancar(ANTECEDENCIA_RENOVACAO_MS); // o token venceu no meio
    m.renovacoes.shift()?.responder({ ok: false, falha: { tipo: "sem-conexao" } });
    await tick();
    assert.equal(m.g.estado().fase, "falha");
    assert.deepEqual(m.fins, []);
    assert.equal(m.cofre.valor, codigo(0), "o login continua guardado");

    m.g.tentarNovamente();
    m.renovacoes.shift()?.responder(m.renovou("t.1.1", codigo(1)));
    await tick();
    assert.equal(m.consultas.length, 1, "confirma no /auth/me antes de mostrar dados");
    m.consultas.shift()?.responder({ ok: true, usuario: CONTA });
    await tick();
    assert.equal(m.g.estado().fase, "ativa");
  });

  it("computador dormiu além do prazo: voltar à janela renova em vez de expirar", async () => {
    const m = montar();
    await m.entrar();
    m.relogio.t += PRAZO_MS * 3; // sem disparar temporizadores
    m.g.retomar();
    assert.equal(m.renovacoes.length, 1);
    assert.equal(m.g.estado().fase, "verificando");
    m.renovacoes.shift()?.responder(m.renovou("t.1.1", codigo(1)));
    await tick();
    m.consultas.shift()?.responder({ ok: true, usuario: CONTA });
    await tick();
    assert.equal(m.g.estado().fase, "ativa");
    assert.deepEqual(m.fins, []);
  });

  it("restaurar: com código guardado entra sozinho; sem código, mostra o login", async () => {
    const vazio = montar();
    assert.equal(vazio.g.restaurar(), false);
    assert.equal(vazio.g.estado().fase, "fora");

    const m = montar();
    m.cofre.valor = codigo(5);
    assert.equal(m.g.restaurar(), true);
    assert.equal(m.g.restaurar(), false, "uma restauração por vez");
    assert.deepEqual(m.g.estado(), { fase: "verificando", usuario: null });
    m.renovacoes.shift()?.responder(m.renovou("t.6.6", codigo(6)));
    await tick();
    m.consultas.shift()?.responder({ ok: true, usuario: CONTA });
    await tick();
    assert.equal(m.g.estado().fase, "ativa");
    assert.equal(m.cofre.valor, codigo(6));
  });

  it("restaurar com código vencido volta ao login e esvazia o cofre", async () => {
    const m = montar();
    m.cofre.valor = codigo(5);
    m.g.restaurar();
    m.renovacoes.shift()?.responder({ ok: false, falha: { tipo: "sessao-invalida" } });
    await tick();
    assert.equal(m.g.estado().fase, "fora");
    assert.equal(m.cofre.valor, null);
  });

  it("sair apaga a sessão no servidor e o código guardado", async () => {
    const m = montar();
    await m.entrar();
    m.g.sair();
    assert.deepEqual(m.saidas, [codigo(0)]);
    assert.equal(m.cofre.valor, null);
    assert.deepEqual(m.fins, ["saiu"]);
  });

  it("sair durante uma renovação descarta a resposta e não regrava o cofre", async () => {
    const m = montar();
    await m.entrar();
    m.relogio.avancar(PRAZO_MS - ANTECEDENCIA_RENOVACAO_MS);
    m.g.sair();
    m.renovacoes.shift()?.responder(m.renovou("t.1.1", codigo(1)));
    await tick();
    assert.equal(m.cofre.valor, null);
    assert.equal(m.g.estado().fase, "fora");
  });

  it("duas abas com o mesmo cofre: cada renovação usa o código que a outra acabou de gravar", async () => {
    const cofre = cofreDeTeste();
    const relogio = new RelogioFalso();
    let fila = Promise.resolve();
    const exclusivo = <T,>(acao: () => Promise<T>): Promise<T> => {
      const vez = fila.then(acao);
      fila = vez.then(() => {}, () => {});
      return vez;
    };
    const a = montar({ cofre, relogio, exclusivo });
    const b = montar({ cofre, relogio, exclusivo });
    await a.entrar();
    // A segunda aba restaura com o mesmo código.
    b.g.restaurar();
    await tick();
    b.renovacoes.shift()?.responder(b.renovou("t.b.1", codigo(1)));
    await tick();
    b.consultas.shift()?.responder({ ok: true, usuario: CONTA });
    await tick();

    // A aba A renova depois: usa o código 1 (gravado pela B), não o 0 da memória.
    relogio.avancar(PRAZO_MS - ANTECEDENCIA_RENOVACAO_MS);
    await tick();
    assert.equal(a.renovacoes[0]?.valor, codigo(1));
  });

  it("sair na aba antiga não encerra nem apaga outro login", async () => {
    const cofre = cofreDeTeste();
    const a = montar({ cofre });
    const b = montar({ cofre });
    await a.entrar();
    b.g.iniciar(b.sessao("t.b.1", codigo(9), OUTRA));
    a.g.sair();
    assert.deepEqual(a.saidas, [codigo(0)]);
    assert.equal(cofre.valor, codigo(9));
  });

  it("a outra aba recebe a saída e não reutiliza um código antigo", async () => {
    const a = montar();
    await a.entrar();
    a.cofre.gravar(null);
    a.g.conferirLoginCompartilhado();
    assert.equal(a.g.estado().fase, "fora");
    a.relogio.avancar(PRAZO_MS);
    assert.equal(a.renovacoes.length, 0);
  });

  it("uma renovação atrasada não sobrescreve o novo login", async () => {
    const cofre = cofreDeTeste();
    const a = montar({ cofre });
    const b = montar({ cofre });
    await a.entrar();
    a.relogio.avancar(PRAZO_MS - ANTECEDENCIA_RENOVACAO_MS);
    b.g.iniciar(b.sessao("t.b.1", codigo(9), OUTRA));
    a.renovacoes.shift()?.responder(a.renovou("t.a.1", codigo(1)));
    await tick();
    assert.equal(cofre.valor, codigo(9));
    assert.equal(a.g.estado().fase, "fora");
  });

  it("outra aba entrou com outra conta: esta janela encerra sem apagar o login da outra", async () => {
    const m = montar();
    await m.entrar();
    m.relogio.avancar(PRAZO_MS - ANTECEDENCIA_RENOVACAO_MS);
    m.renovacoes.shift()?.responder(m.renovou("t.x.x", codigo(7), OUTRA));
    await tick();
    assert.deepEqual(m.fins, ["invalida"]);
    assert.equal(m.cofre.valor, codigo(7));
  });
});
