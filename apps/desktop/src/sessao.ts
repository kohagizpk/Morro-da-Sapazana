// Sessão do aplicativo (1.1c.5), só na memória.
//
// - O token do login fica num campo privado deste objeto: nunca vai para o
//   estado do React, localStorage, sessionStorage, cookies, arquivos, URL ou log.
//   Fechar ou recarregar a janela apaga tudo e exige novo login.
// - Antes de mostrar qualquer dado da conta, o servidor confirma o token em
//   GET /auth/me (a assinatura só pode ser conferida lá). O app não decodifica
//   o JWT.
// - O prazo é ABSOLUTO: vem do expiresIn do login e nunca é renovado pelas
//   consultas. Ao vencer, a sessão acaba e o app volta ao login.
// - Cada nova sessão (ou saída) muda a "geração": respostas atrasadas de uma
//   geração antiga são ignoradas.
//
// Este arquivo não depende do React nem da rede: quem cria o gerenciador
// entrega a função de consulta (no app, consultarConta de api.ts). Assim ele
// pode ser testado com um servidor simulado e um relógio controlado.
import type { Falha, ResultadoConta, SessaoDoLogin, Usuario } from "./api";

// Falhas que não dizem nada sobre o token: dá para tentar de novo.
export type FalhaTemporaria = "sem-conexao" | "tempo-esgotado" | "erro-servidor";

export type EstadoSessao =
  // Sem sessão: o app mostra o login.
  | { fase: "fora" }
  // Esperando o servidor confirmar. "usuario" só existe numa nova conferência
  // de uma sessão que já tinha sido confirmada (ao voltar para a janela).
  | { fase: "verificando"; usuario: Usuario | null }
  // Confirmada pelo servidor: os dados são os do último /auth/me.
  | { fase: "ativa"; usuario: Usuario }
  // Não deu para confirmar agora (rede, prazo ou erro do servidor).
  | { fase: "falha"; falha: FalhaTemporaria };

// Por que a sessão acabou (para o aviso na tela de login).
export type MotivoFim =
  | "saiu" // "Sair da conta"
  | "expirou" // prazo do login venceu
  | "recusada" // o servidor respondeu 401 no /auth/me
  | "invalida"; // resposta fora do formato ou de outra conta

export interface Relogio {
  agora(): number;
  agendar(acao: () => void, ms: number): unknown;
  cancelar(id: unknown): void;
}

export const RELOGIO_DO_SISTEMA: Relogio = {
  agora: () => Date.now(),
  agendar: (acao, ms) => setTimeout(acao, ms),
  cancelar: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export interface OpcoesSessao {
  // GET /auth/me com o token (no app: consultarConta).
  consultar: (token: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoConta>;
  relogio?: Relogio;
  aoEncerrar?: (motivo: MotivoFim) => void;
}

// setTimeout aceita no máximo ~24,8 dias; o prazo real é bem menor, mas a
// espera é dividida por segurança.
const ESPERA_MAXIMA_MS = 2 ** 31 - 1;

const INTERVALO_REVALIDACAO_MS = 30_000;

const FORA: EstadoSessao = { fase: "fora" };

export class GerenciadorSessao {
  readonly #consultar: OpcoesSessao["consultar"];
  readonly #relogio: Relogio;
  readonly #aoEncerrar: (motivo: MotivoFim) => void;
  readonly #ouvintes = new Set<() => void>();

  #estado: EstadoSessao = FORA;
  #token: string | null = null;
  #idDaConta: string | null = null;
  #expiraEm = 0;
  #ultimaConfirmacao = 0;
  #temporizador: unknown = null;
  #requisicao: AbortController | null = null;
  #geracao = 0;

  constructor(opcoes: OpcoesSessao) {
    this.#consultar = opcoes.consultar;
    this.#relogio = opcoes.relogio ?? RELOGIO_DO_SISTEMA;
    this.#aoEncerrar = opcoes.aoEncerrar ?? (() => {});
  }

  // Para o React (useSyncExternalStore): funções fixas, sem "this" solto.
  readonly estado = (): EstadoSessao => this.#estado;

  readonly assinar = (ouvinte: () => void): (() => void) => {
    this.#ouvintes.add(ouvinte);
    return () => this.#ouvintes.delete(ouvinte);
  };

  // Só para os testes e para o relatório: o prazo nunca muda depois do login.
  get expiraEm(): number | null {
    return this.#token === null ? null : this.#expiraEm;
  }

  // Login aceito: guarda o token na memória, marca o prazo e confirma no servidor.
  iniciar(sessao: SessaoDoLogin): void {
    this.#limpar(); // uma sessão anterior (outra conta) deixa de valer aqui
    this.#token = sessao.token;
    this.#idDaConta = sessao.usuario.id;
    this.#expiraEm = sessao.expiraEm;
    this.#agendarFim();
    if (this.#venceu()) {
      this.#encerrar("expirou");
      return;
    }
    this.#confirmar(null);
  }

  // Botão "Tentar novamente" depois de uma falha temporária.
  tentarNovamente(): void {
    if (this.#estado.fase === "falha") this.retomar();
  }

  // A janela voltou a ter foco ou ficou visível (inclusive depois de o
  // computador dormir): o prazo local sempre tem prioridade sobre o intervalo.
  retomar(): void {
    if (this.#token === null) return;
    if (this.#venceu()) {
      this.#encerrar("expirou");
      return;
    }
    if (this.#requisicao !== null) return; // já há uma conferência em andamento
    if (this.#estado.fase === "ativa") {
      const intervalo = this.#relogio.agora() - this.#ultimaConfirmacao;
      if (intervalo >= 0 && intervalo < INTERVALO_REVALIDACAO_MS) return;
      this.#confirmar(this.#estado.usuario);
    } else {
      this.#confirmar(null);
    }
  }

  // Desmontagem não é uma saída solicitada pelo usuário. O React pode
  // reutilizar o gerenciador ao montar os efeitos novamente em StrictMode.
  destruir(): void {
    this.#limpar();
    this.#estado = FORA;
  }

  // "Sair da conta": funciona sem servidor (a saída é só local).
  sair(): void {
    if (this.#token === null && this.#estado.fase === "fora") return;
    this.#encerrar("saiu");
  }

  #confirmar(usuarioAtual: Usuario | null): void {
    const token = this.#token;
    if (token === null || this.#requisicao !== null) return;

    const geracao = this.#geracao;
    const controlador = new AbortController();
    this.#requisicao = controlador;
    this.#mudar({ fase: "verificando", usuario: usuarioAtual });

    this.#consultar(token, { sinal: controlador.signal })
      .catch((): ResultadoConta => ({ ok: false, falha: { tipo: "sem-conexao" } }))
      .then((resultado) => {
        // Resposta de uma sessão que já acabou (saída, prazo, outra conta): ignora.
        if (geracao !== this.#geracao || controlador.signal.aborted) return;
        this.#requisicao = null;
        this.#tratar(resultado);
      });
  }

  #tratar(resultado: ResultadoConta): void {
    // O prazo venceu enquanto esperava: não mostra nada.
    if (this.#venceu()) {
      this.#encerrar("expirou");
      return;
    }
    if (resultado.ok) {
      // Só aceita a MESMA conta do login.
      if (resultado.usuario.id !== this.#idDaConta) {
        this.#encerrar("invalida");
        return;
      }
      this.#ultimaConfirmacao = this.#relogio.agora();
      this.#mudar({ fase: "ativa", usuario: resultado.usuario });
      return;
    }
    const temporaria = falhaTemporaria(resultado.falha);
    if (temporaria !== null) {
      // O prazo original continua valendo; os dados somem da tela.
      this.#mudar({ fase: "falha", falha: temporaria });
      return;
    }
    if (resultado.falha.tipo === "cancelado") return;
    this.#encerrar(resultado.falha.tipo === "sessao-invalida" ? "recusada" : "invalida");
  }

  #agendarFim(): void {
    const restante = this.#expiraEm - this.#relogio.agora();
    this.#temporizador = this.#relogio.agendar(
      () => {
        this.#temporizador = null;
        // Um temporizador pode disparar um pouco antes (ou ter sido dividido):
        // confere de novo no relógio antes de encerrar.
        if (this.#venceu()) this.#encerrar("expirou");
        else this.#agendarFim();
      },
      Math.min(Math.max(restante, 0), ESPERA_MAXIMA_MS),
    );
  }

  #venceu(): boolean {
    return this.#relogio.agora() >= this.#expiraEm;
  }

  #encerrar(motivo: MotivoFim): void {
    this.#limpar();
    this.#mudar(FORA);
    this.#aoEncerrar(motivo);
  }

  // Apaga token, conta, temporizador e requisição. Mudar a geração faz
  // qualquer resposta que ainda chegar ser ignorada.
  #limpar(): void {
    this.#geracao++;
    this.#requisicao?.abort();
    this.#requisicao = null;
    if (this.#temporizador !== null) this.#relogio.cancelar(this.#temporizador);
    this.#temporizador = null;
    this.#token = null;
    this.#idDaConta = null;
    this.#expiraEm = 0;
    this.#ultimaConfirmacao = 0;
  }

  #mudar(estado: EstadoSessao): void {
    this.#estado = estado;
    for (const ouvinte of [...this.#ouvintes]) ouvinte();
  }
}

function falhaTemporaria(falha: Falha): FalhaTemporaria | null {
  if (falha.tipo === "sem-conexao" || falha.tipo === "tempo-esgotado" || falha.tipo === "erro-servidor") {
    return falha.tipo;
  }
  return null;
}
