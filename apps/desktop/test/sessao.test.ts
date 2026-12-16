// Testes do gerenciador de sessão com relógio controlado e servidor simulado.
// Nada de rede, nada de espera real: o prazo de 900 s é o mesmo do app e o
// tempo é avançado à mão (sem encurtar o prazo do aplicativo).
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { ResultadoConta, SessaoDoLogin, Usuario } from "../src/api.ts";
import { GerenciadorSessao, type MotivoFim, type Relogio } from "../src/sessao.ts";

const PRAZO_MS = 900 * 1000;
const TOKEN_A = "aaaa.bbbb.cccc";
const TOKEN_B = "dddd.eeee.ffff";
const CONTA_A: Usuario = { id: "0b8c1f7e-1111-4222-8333-944455556666", username: "conta_a", createdAt: "2026-12-15T12:00:00.000Z" };
const CONTA_B: Usuario = { id: "7d1e2f3a-aaaa-4bbb-8ccc-ddddeeeeffff", username: "conta_b", createdAt: "2026-12-14T12:00:00.000Z" };

// Relógio falso: "avancar" dispara os temporizadores na ordem; "pular" faz o
// tempo passar SEM disparar nada (como um computador que dormiu).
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
  pular(ms: number): void {
    this.t += ms;
  }
}

// Servidor simulado: cada consulta fica pendente até o teste responder.
interface Consulta {
  token: string;
  sinal: AbortSignal;
  responder: (r: ResultadoConta) => void;
  falhar: (erro: unknown) => void;
}

function montar() {
  const relogio = new RelogioFalso();
  const consultas: Consulta[] = [];
  const fins: MotivoFim[] = [];
  const g = new GerenciadorSessao({
    relogio,
    consultar: (token, { sinal }) =>
      new Promise<ResultadoConta>((responder, falhar) => consultas.push({ token, sinal, responder, falhar })),
    aoEncerrar: (motivo) => fins.push(motivo),
  });
  const login = (usuario = CONTA_A, token = TOKEN_A): SessaoDoLogin => ({ token, expiraEm: relogio.agora() + PRAZO_MS, usuario });
  return { relogio, consultas, fins, g, login };
}

const ok = (usuario: Usuario): ResultadoConta => ({ ok: true, usuario });
const falha = (tipo: "sem-conexao" | "tempo-esgotado" | "erro-servidor" | "sessao-invalida" | "resposta-inesperada"): ResultadoConta => ({
  ok: false,
  falha: { tipo },
});
const tick = () => new Promise((r) => setImmediate(r));

describe("sessão: confirmação no servidor", () => {
  it("só mostra a conta depois do /auth/me, com os dados ATUAIS do servidor", async () => {
    const { g, consultas, login } = montar();
    g.iniciar(login());
    assert.deepEqual(g.estado(), { fase: "verificando", usuario: null });
    assert.equal(consultas.length, 1);
    assert.equal(consultas[0]?.token, TOKEN_A);

    const atual = { ...CONTA_A, username: "conta_a_nova" };
    consultas[0]?.responder(ok(atual));
    await tick();
    assert.deepEqual(g.estado(), { fase: "ativa", usuario: atual });
  });

  it("o token nunca aparece no estado (que é o que o React enxerga)", async () => {
    const { g, consultas, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    assert.ok(!JSON.stringify(g.estado()).includes(TOKEN_A));
  });

  it("conta divergente (outro id) encerra sem mostrar dados", async () => {
    const { g, consultas, fins, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(ok(CONTA_B));
    await tick();
    assert.deepEqual(g.estado(), { fase: "fora" });
    assert.deepEqual(fins, ["invalida"]);
  });

  it("resposta fora do formato encerra sem mostrar dados", async () => {
    const { g, consultas, fins, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(falha("resposta-inesperada"));
    await tick();
    assert.deepEqual(g.estado(), { fase: "fora" });
    assert.deepEqual(fins, ["invalida"]);
  });

  it("401 do /auth/me invalida a sessão na hora", async () => {
    const { g, consultas, fins, relogio, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(falha("sessao-invalida"));
    await tick();
    assert.deepEqual(g.estado(), { fase: "fora" });
    assert.deepEqual(fins, ["recusada"]);
    assert.equal(relogio.tarefas.size, 0, "o temporizador do prazo foi cancelado");
    assert.equal(g.expiraEm, null);
  });
});

describe("sessão: falhas temporárias e nova tentativa", () => {
  for (const tipo of ["sem-conexao", "tempo-esgotado", "erro-servidor"] as const) {
    it(`${tipo}: oferece tentar de novo, sem dados, mantendo o prazo original`, async () => {
      const { g, consultas, relogio, login } = montar();
      g.iniciar(login());
      const prazo = g.expiraEm;
      consultas[0]?.responder(falha(tipo));
      await tick();
      assert.deepEqual(g.estado(), { fase: "falha", falha: tipo });

      relogio.avancar(60_000);
      g.tentarNovamente();
      assert.deepEqual(g.estado(), { fase: "verificando", usuario: null });
      g.tentarNovamente(); // clique repetido durante a conferência
      assert.equal(consultas.length, 2, "sem consultas duplicadas");
      consultas[1]?.responder(ok(CONTA_A));
      await tick();
      assert.deepEqual(g.estado(), { fase: "ativa", usuario: CONTA_A });
      assert.equal(g.expiraEm, prazo, "o prazo não foi estendido");
    });
  }

  it("erro inesperado na consulta conta como falha de conexão", async () => {
    const { g, consultas, login } = montar();
    g.iniciar(login());
    consultas[0]?.falhar(new Error("algo"));
    await tick();
    assert.deepEqual(g.estado(), { fase: "falha", falha: "sem-conexao" });
  });

  it("uma falha depois de confirmada some com os dados da tela", async () => {
    const { g, consultas, relogio, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    relogio.avancar(30_000);
    g.retomar();
    assert.deepEqual(g.estado(), { fase: "verificando", usuario: CONTA_A });
    consultas[1]?.responder(falha("sem-conexao"));
    await tick();
    assert.deepEqual(g.estado(), { fase: "falha", falha: "sem-conexao" });
  });
});

describe("sessão: prazo absoluto", () => {
  it("expira exatamente no prazo do login, com o aviso de expiração", async () => {
    const { g, consultas, fins, relogio, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    relogio.avancar(PRAZO_MS - 1);
    assert.equal(g.estado().fase, "ativa");
    relogio.avancar(1);
    assert.deepEqual(g.estado(), { fase: "fora" });
    assert.deepEqual(fins, ["expirou"]);
    assert.equal(relogio.tarefas.size, 0);
  });

  it("consultas no meio do caminho NÃO renovam o prazo", async () => {
    const { g, consultas, fins, relogio, login } = montar();
    g.iniciar(login());
    const prazo = g.expiraEm;
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    // Confirma de novo aos 5, 10 e 14 minutos.
    for (const passo of [300_000, 300_000, 240_000]) {
      relogio.avancar(passo);
      g.retomar();
      consultas.at(-1)?.responder(ok(CONTA_A));
      await tick();
      assert.equal(g.expiraEm, prazo);
      assert.equal(g.estado().fase, "ativa");
    }
    relogio.avancar(59_999);
    assert.equal(g.estado().fase, "ativa");
    relogio.avancar(1); // 15 minutos depois do login, nem um a mais
    assert.deepEqual(fins, ["expirou"]);
  });

  it("depois de o computador dormir, voltar à janela expira sem consultar o servidor", async () => {
    const { g, consultas, fins, relogio, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    relogio.pular(PRAZO_MS + 1000); // nenhum temporizador disparou
    assert.equal(g.estado().fase, "ativa");
    g.retomar();
    assert.deepEqual(g.estado(), { fase: "fora" });
    assert.deepEqual(fins, ["expirou"]);
    assert.equal(consultas.length, 1);
  });

  it("resposta que chega depois do prazo não mostra dados", async () => {
    const { g, consultas, fins, relogio, login } = montar();
    g.iniciar(login());
    relogio.pular(PRAZO_MS);
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    assert.deepEqual(g.estado(), { fase: "fora" });
    assert.deepEqual(fins, ["expirou"]);
  });

  it("expirar durante a conferência cancela a requisição", async () => {
    const { g, consultas, relogio, login } = montar();
    g.iniciar(login());
    relogio.avancar(PRAZO_MS);
    assert.equal(consultas[0]?.sinal.aborted, true);
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    assert.deepEqual(g.estado(), { fase: "fora" });
  });

  it("um login que já chega vencido não consulta o servidor", () => {
    const { g, consultas, fins, relogio } = montar();
    g.iniciar({ token: TOKEN_A, expiraEm: relogio.agora(), usuario: CONTA_A });
    assert.deepEqual(g.estado(), { fase: "fora" });
    assert.deepEqual(fins, ["expirou"]);
    assert.equal(consultas.length, 0);
  });
});

describe("sessão: voltar para a janela", () => {
  it("vários eventos de foco/visibilidade viram uma única consulta", async () => {
    const { g, consultas, relogio, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    relogio.avancar(30_000);
    g.retomar();
    g.retomar();
    g.retomar();
    assert.equal(consultas.length, 2);
    consultas[1]?.responder(ok(CONTA_A));
    await tick();
    assert.equal(g.estado().fase, "ativa");
  });

  it("sem sessão, voltar à janela não faz nada", () => {
    const { g, consultas } = montar();
    g.retomar();
    assert.equal(consultas.length, 0);
    assert.deepEqual(g.estado(), { fase: "fora" });
  });

  it("servidor reiniciado (token antigo recusado) volta ao login", async () => {
    const { g, consultas, fins, relogio, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    relogio.avancar(30_000);
    g.retomar();
    consultas[1]?.responder(falha("sessao-invalida"));
    await tick();
    assert.deepEqual(fins, ["recusada"]);
  });
});

describe("sessão: sair", () => {
  it("funciona sem servidor: limpa tudo, cancela a requisição e o temporizador", async () => {
    const { g, consultas, fins, relogio, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(falha("sem-conexao"));
    await tick();
    g.retomar(); // nova tentativa pendente
    g.sair();
    assert.deepEqual(g.estado(), { fase: "fora" });
    assert.deepEqual(fins, ["saiu"]);
    assert.equal(consultas[1]?.sinal.aborted, true);
    assert.equal(relogio.tarefas.size, 0);
    assert.equal(g.expiraEm, null);
  });

  it("resposta atrasada depois de sair é ignorada", async () => {
    const { g, consultas, fins, login } = montar();
    g.iniciar(login());
    g.sair();
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    assert.deepEqual(g.estado(), { fase: "fora" });
    assert.deepEqual(fins, ["saiu"]);
  });

  it("sair duas vezes avisa uma vez só", () => {
    const { g, fins, login } = montar();
    g.iniciar(login());
    g.sair();
    g.sair();
    assert.deepEqual(fins, ["saiu"]);
  });

  it("os ouvintes (a tela) são avisados de cada mudança e podem sair", async () => {
    const { g, consultas, login } = montar();
    const vistos: string[] = [];
    const parar = g.assinar(() => vistos.push(g.estado().fase));
    g.iniciar(login());
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    parar();
    g.sair();
    assert.deepEqual(vistos, ["verificando", "ativa"]);
  });
});

describe("sessão: troca entre duas contas", () => {
  it("a resposta atrasada da conta A não aparece na sessão da conta B", async () => {
    const { g, consultas, fins, login } = montar();
    g.iniciar(login(CONTA_A, TOKEN_A));
    g.sair();
    g.iniciar(login(CONTA_B, TOKEN_B));
    assert.equal(consultas[1]?.token, TOKEN_B);
    consultas[0]?.responder(ok(CONTA_A)); // A chega por último
    await tick();
    assert.deepEqual(g.estado(), { fase: "verificando", usuario: null });
    consultas[1]?.responder(ok(CONTA_B));
    await tick();
    assert.deepEqual(g.estado(), { fase: "ativa", usuario: CONTA_B });
    assert.deepEqual(fins, ["saiu"]);
  });

  it("um novo login sem sair antes também descarta a sessão anterior", async () => {
    const { g, consultas, relogio, login } = montar();
    g.iniciar(login(CONTA_A, TOKEN_A));
    g.iniciar(login(CONTA_B, TOKEN_B));
    assert.equal(consultas[0]?.sinal.aborted, true);
    assert.equal(relogio.tarefas.size, 1, "só o prazo da sessão nova");
    consultas[1]?.responder(ok(CONTA_B));
    await tick();
    assert.deepEqual(g.estado(), { fase: "ativa", usuario: CONTA_B });
  });
});

describe("sessão: nada é guardado fora da memória", () => {
  const nomes = ["localStorage", "sessionStorage", "document", "indexedDB"] as const;
  const originais = new Map<string, PropertyDescriptor | undefined>();
  const acessos: string[] = [];

  beforeEach(() => {
    acessos.length = 0;
    for (const nome of nomes) {
      originais.set(nome, Object.getOwnPropertyDescriptor(globalThis, nome));
      Object.defineProperty(globalThis, nome, {
        configurable: true,
        get: () => {
          acessos.push(nome);
          return new Proxy({}, { get: (_alvo, chave) => (acessos.push(`${nome}.${String(chave)}`), () => {}) });
        },
      });
    }
  });

  afterEach(() => {
    for (const nome of nomes) {
      const original = originais.get(nome);
      if (original === undefined) delete (globalThis as Record<string, unknown>)[nome];
      else Object.defineProperty(globalThis, nome, original);
    }
  });

  it("login, confirmação, retomada, expiração e saída não tocam em armazenamento nem cookies", async () => {
    const { g, consultas, relogio, login } = montar();
    g.iniciar(login());
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    relogio.avancar(30_000);
    g.retomar();
    consultas[1]?.responder(ok(CONTA_A));
    await tick();
    relogio.avancar(PRAZO_MS);
    g.iniciar(login());
    g.sair();
    assert.deepEqual(acessos, []);
  });
});

describe("intervalo e desmontagem", () => {
  it("conta 30 s desde a resposta, sem adiar o prazo a cada foco", async () => {
    const { g, consultas, relogio, login } = montar();
    g.iniciar(login());
    relogio.avancar(2000);
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    g.retomar();
    relogio.avancar(29_999);
    g.retomar();
    assert.equal(consultas.length, 1);
    assert.equal(g.estado().fase, "ativa");
    relogio.avancar(1);
    g.retomar();
    assert.equal(consultas.length, 2);
  });

  it("expira mesmo com confirmação recente e temporizador suspenso", async () => {
    const { g, consultas, relogio, login, fins } = montar();
    g.iniciar({ ...login(), expiraEm: relogio.agora() + 1000 });
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    relogio.pular(1000);
    g.retomar();
    assert.deepEqual(fins, ["expirou"]);
    assert.equal(consultas.length, 1);
  });

  it("desmontar duas vezes libera recursos sem avisar e permite remontar", async () => {
    const { g, consultas, relogio, login, fins } = montar();
    g.iniciar(login());
    g.destruir();
    g.destruir();
    assert.equal(consultas[0]?.sinal.aborted, true);
    assert.equal(relogio.tarefas.size, 0);
    assert.equal(g.expiraEm, null);
    consultas[0]?.responder(ok(CONTA_A));
    await tick();
    assert.equal(g.estado().fase, "fora");
    assert.deepEqual(fins, []);
    g.iniciar(login());
    consultas[1]?.responder(ok(CONTA_A));
    await tick();
    assert.equal(g.estado().fase, "ativa");
  });
});
