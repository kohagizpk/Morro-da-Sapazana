// Diagnóstico local de mídia (1.1e.1). Só existe em desenvolvimento.
//
// Este arquivo não depende do React nem do DOM diretamente: quem cria o
// diagnóstico entrega o ambiente (as APIs da WebView), o relógio e as sondas
// que medem sinal. Assim tudo pode ser testado com recursos simulados.
//
// Regras:
// - ao abrir, só confere se as APIs EXISTEM; nada pede permissão sozinho;
// - uma captura por vez, sempre depois de um clique e de "Permitir uma vez";
// - no Linux em desenvolvimento, o Rust só libera o recurso confirmado,
//   uma vez (ver src-tauri/src/diagnostico_midia.rs);
// - nada é gravado, enviado, guardado ou registrado: nem mídia, nem nomes de
//   janelas, nem identificadores ou rótulos de dispositivos;
// - ao parar, voltar, fechar, perder a fonte ou falhar, todas as trilhas,
//   sondas e temporizadores são liberados. Uma permissão que chega depois
//   disso tem a trilha parada na hora.

// ── Ambiente ───────────────────────────────────────────────────────────────

// Uma trilha de mídia, só com o que o diagnóstico usa.
export interface TrilhaMidia {
  readonly readyState: string;
  stop(): void;
  addEventListener(tipo: "ended", ouvinte: () => void): void;
  removeEventListener(tipo: "ended", ouvinte: () => void): void;
}

export interface FluxoMidia {
  getTracks(): TrilhaMidia[];
}

export interface DispositivoMidia {
  readonly kind: string;
}

export interface DispositivosMidia {
  getUserMedia?: (restricoes: { audio: boolean; video: boolean }) => Promise<FluxoMidia>;
  getDisplayMedia?: (opcoes: { audio: boolean; video: boolean }) => Promise<FluxoMidia>;
  enumerateDevices?: () => Promise<readonly DispositivoMidia[]>;
}

export interface AmbienteMidia {
  contextoSeguro: boolean;
  temRTCPeerConnection: boolean;
  temSetSinkId: boolean;
  mediaDevices: DispositivosMidia | undefined;
}

// Lê o ambiente real da WebView sem chamar nenhuma API de mídia.
export function lerAmbiente(janela: typeof globalThis = globalThis): AmbienteMidia {
  const navegador = (janela as { navigator?: { mediaDevices?: DispositivosMidia } }).navigator;
  const elementoDeMidia = (janela as { HTMLMediaElement?: { prototype: object } }).HTMLMediaElement;
  return {
    contextoSeguro: (janela as { isSecureContext?: boolean }).isSecureContext === true,
    temRTCPeerConnection: typeof (janela as { RTCPeerConnection?: unknown }).RTCPeerConnection === "function",
    temSetSinkId: elementoDeMidia !== undefined && "setSinkId" in elementoDeMidia.prototype,
    mediaDevices: navegador?.mediaDevices,
  };
}

// ── Estado ─────────────────────────────────────────────────────────────────

export type Recurso = "contexto" | "webrtc" | "dispositivos" | "microfone" | "camera" | "tela" | "saida";
export type Captura = "microfone" | "camera" | "tela";

export const RECURSOS: readonly Recurso[] = ["contexto", "webrtc", "dispositivos", "microfone", "camera", "tela", "saida"];

// "nao-testado": a API só foi detectada (ou nem existe).
// "aguardando": o pedido foi feito e a resposta ainda não chegou.
// "em-andamento": captura aberta agora.
// "testado": houve uma tentativa e há um resultado.
export type Tentativa = "nao-testado" | "aguardando" | "em-andamento" | "testado";

// O que foi observado na trilha aberta.
// "aguardando": ainda dentro do prazo de observação.
// "observado": houve som acima do ruído (microfone) ou quadros de vídeo.
// "sem-sinal": a trilha abriu, mas nada foi observado no prazo.
export type Sinal = "aguardando" | "observado" | "sem-sinal";

export type Resultado =
  | { tipo: "contagens"; microfones: number; saidas: number; cameras: number }
  | { tipo: "trilha"; situacao: "aberta" | "parada" | "interrompida"; sinal: Sinal }
  // NotAllowedError ou SecurityError: a pessoa recusou ou cancelou, ou o
  // sistema ou a WebView bloquearam. A WebView não diz qual dos casos.
  | { tipo: "recusada" }
  // A pessoa clicou em Cancelar no app. antesDoPedido: nada foi pedido à
  // WebView (cancelou a confirmação ou o seletor ainda não tinha aberto).
  | { tipo: "cancelada"; antesDoPedido: boolean }
  // O tratador do app recusou registrar a autorização (janela ou origem
  // inesperadas, ou falha). Nada foi pedido à WebView.
  | { tipo: "nao-autorizado" }
  // A autorização da tela venceu antes de abrir o seletor do sistema.
  | { tipo: "expirada" }
  | { tipo: "sem-dispositivo" }
  | { tipo: "indisponivel" }
  | { tipo: "sem-trilha" }
  | { tipo: "erro-previa"; codigo: number }
  // Só o nome do erro (por exemplo, "TypeError"); nunca a mensagem.
  | { tipo: "erro"; nome: string };

// O que o tratador nativo (Rust) viu na última tentativa. Só tipos e
// decisões, nunca conteúdo, identificadores ou endereços.
export interface PedidoRust {
  tipo: string;
  decisao: string;
  // false: o pedido chegou sem nenhuma autorização pendente.
  daTentativa: boolean;
}

export type RelatoRust =
  // Sem tratador nativo nesta plataforma (por exemplo, Windows): a WebView
  // decide sozinha, com o próprio aviso.
  | { estado: "sem-tratador" }
  | { estado: "autorizacao-recusada"; motivo: string }
  | { estado: "consultando" }
  | { estado: "nao-chegou" }
  | { estado: "chegou"; pedidos: PedidoRust[] }
  | { estado: "erro-consulta" };

export interface Linha {
  presente: boolean;
  tentativa: Tentativa;
  resultado: Resultado | null;
  rust: RelatoRust | null;
}

// "confirmando": a confirmação do app está aberta (Cancelar / Permitir uma vez).
// "autorizando": registrando a autorização no tratador nativo.
// "pronta": só para a tela; falta o clique que abre o seletor do sistema.
// "aguardando": o pedido foi feito à WebView; ainda não é sucesso.
// "ativa": captura aberta.
export type FaseCaptura = "confirmando" | "autorizando" | "pronta" | "aguardando" | "ativa";

export interface CapturaAtual {
  recurso: Captura;
  fase: FaseCaptura;
  // Nível do microfone entre 0 e 1 (só para o medidor da tela).
  nivel: number | null;
  fluxo: FluxoMidia | null;
}

export interface EstadoDiagnostico {
  linhas: Readonly<Record<Recurso, Linha>>;
  captura: CapturaAtual | null;
  listando: boolean;
}

// ── Sondas e relógio ───────────────────────────────────────────────────────

// Mede o sinal de uma captura aberta. Microfone: nível de som, sem tocar nos
// fones. Câmera e tela: se algum quadro de vídeo chegou à prévia.
export interface Sonda {
  amostra(): { nivel: number | null; sinal: boolean };
  fechar(): void;
}

export type CriarSonda = (recurso: Captura, fluxo: FluxoMidia) => Sonda;

export interface Relogio {
  agendar(acao: () => void, ms: number): unknown;
  cancelar(id: unknown): void;
}

export const RELOGIO_DO_SISTEMA: Relogio = {
  agendar: (acao, ms) => setTimeout(acao, ms),
  cancelar: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export const INTERVALO_AMOSTRA_MS = 100;
export const PRAZO_SINAL_MS = 5_000;
// Menor que a validade no Rust (30 s), para o app desistir antes.
export const PRAZO_SELETOR_MS = 25_000;

// ── Autorização no tratador nativo ─────────────────────────────────────────

export type RespostaAutorizacao =
  | { tipo: "autorizado"; tentativa: number }
  | { tipo: "sem-tratador" }
  | { tipo: "recusado"; motivo: string };

export interface Autorizador {
  // Registra "Permitir uma vez" para um único recurso.
  autorizar(recurso: Captura): Promise<RespostaAutorizacao>;
  // Encerra a tentativa (invalida o que sobrou) e conta o que chegou ao Rust.
  encerrar(tentativa: number): Promise<PedidoRust[]>;
}

// Sem tratador (testes antigos, navegador comum): a WebView decide sozinha.
export const SEM_TRATADOR: Autorizador = {
  autorizar: () => Promise.resolve({ tipo: "sem-tratador" }),
  encerrar: () => Promise.resolve([]),
};

// Códigos vindos do Rust: só letras minúsculas e hífen. Qualquer outra coisa
// vira "erro", para nunca mostrar texto livre.
export function codigoSeguro(texto: unknown): string {
  return typeof texto === "string" && /^[a-z][a-z-]{0,29}$/.test(texto) ? texto : "erro";
}

// Erro do invoke ao autorizar. "Command … not found": o comando não existe
// nesta compilação (Windows, macOS). Outro texto: recusa do tratador.
export function falhaAoAutorizar(erro: unknown): RespostaAutorizacao {
  if (typeof erro === "string" && /^Command [a-z_]+ not found$/.test(erro)) return { tipo: "sem-tratador" };
  return { tipo: "recusado", motivo: codigoSeguro(erro) };
}

export function pedidosRust(resposta: unknown): PedidoRust[] {
  if (!Array.isArray(resposta)) return [];
  return resposta.slice(0, 16).flatMap((item: unknown) =>
    Array.isArray(item) && item.length === 3 && typeof item[2] === "boolean"
      ? [{ tipo: codigoSeguro(item[0]), decisao: codigoSeguro(item[1]), daTentativa: item[2] }]
      : [],
  );
}

export interface OpcoesDiagnostico {
  ambiente: AmbienteMidia;
  criarSonda: CriarSonda;
  relogio?: Relogio;
  autorizador?: Autorizador;
}

// ── Diagnóstico ────────────────────────────────────────────────────────────

export class DiagnosticoMidia {
  readonly #ambiente: AmbienteMidia;
  readonly #criarSonda: CriarSonda;
  readonly #relogio: Relogio;
  readonly #autorizador: Autorizador;
  readonly #ouvintes = new Set<() => void>();

  #estado: EstadoDiagnostico;
  // Muda a cada captura, parada ou saída: respostas atrasadas de uma
  // geração antiga são descartadas e suas trilhas, paradas.
  #geracao = 0;
  // Idem para a lista de dispositivos: muda só ao sair da tela.
  #geracaoLista = 0;
  #fluxo: FluxoMidia | null = null;
  #sonda: Sonda | null = null;
  #temporizador: unknown = null;
  #aoTerminarTrilha: (() => void) | null = null;
  #sinal: Sinal = "aguardando";
  #msSemSinal = 0;
  // Tentativa registrada no Rust e ainda não encerrada.
  #tentativaRust: number | null = null;
  // Consulta do relato do Rust em andamento, por recurso.
  readonly #consultas = new Map<Captura, number>();

  constructor(opcoes: OpcoesDiagnostico) {
    this.#ambiente = opcoes.ambiente;
    this.#criarSonda = opcoes.criarSonda;
    this.#relogio = opcoes.relogio ?? RELOGIO_DO_SISTEMA;
    this.#autorizador = opcoes.autorizador ?? SEM_TRATADOR;
    this.#estado = { linhas: linhasIniciais(opcoes.ambiente), captura: null, listando: false };
  }

  // Para o React (useSyncExternalStore): funções fixas.
  readonly estado = (): EstadoDiagnostico => this.#estado;

  readonly assinar = (ouvinte: () => void): (() => void) => {
    this.#ouvintes.add(ouvinte);
    return () => this.#ouvintes.delete(ouvinte);
  };

  // Conta dispositivos por tipo. Nunca lê rótulos nem identificadores.
  async listarDispositivos(): Promise<void> {
    const listar = this.#ambiente.mediaDevices?.enumerateDevices;
    if (listar === undefined || this.#estado.listando) return;
    const geracao = this.#geracaoLista;
    this.#mudar({ listando: true }, { dispositivos: { tentativa: "aguardando", resultado: null } });
    let resultado: Resultado;
    try {
      const lista = await listar.call(this.#ambiente.mediaDevices);
      resultado = {
        tipo: "contagens",
        microfones: lista.filter((d) => d.kind === "audioinput").length,
        saidas: lista.filter((d) => d.kind === "audiooutput").length,
        cameras: lista.filter((d) => d.kind === "videoinput").length,
      };
    } catch (erro) {
      resultado = resultadoDeErro(erro);
    }
    // Saiu da tela enquanto esperava: não mostra nada.
    if (geracao !== this.#geracaoLista) return;
    this.#mudar({ listando: false }, { dispositivos: { tentativa: "testado", resultado } });
  }

  // Botão "Testar": abre a confirmação do app. Não pede nada à WebView nem
  // ao Rust. Só funciona se nenhuma outra captura estiver em andamento.
  iniciar(recurso: Captura): void {
    if (this.#estado.captura !== null || this.#funcaoDeCaptura(recurso) === null) return;
    this.#geracao++;
    this.#mudar({ captura: { recurso, fase: "confirmando", nivel: null, fluxo: null } });
  }

  // "Permitir uma vez": registra a autorização para este recurso só. Para
  // microfone e câmera, o pedido à WebView vem logo depois. Para a tela,
  // espera o clique em "Abrir seletor do sistema" (abrirSeletor).
  permitirUmaVez(): void {
    const captura = this.#estado.captura;
    if (captura === null || captura.fase !== "confirmando") return;
    const { recurso } = captura;
    const geracao = this.#geracao;
    this.#consultas.delete(recurso);
    this.#mudar(
      { captura: { ...captura, fase: "autorizando" } },
      { [recurso]: { tentativa: "aguardando", resultado: null, rust: null } },
    );
    let resposta: Promise<RespostaAutorizacao>;
    try {
      resposta = this.#autorizador.autorizar(recurso);
    } catch (erro) {
      resposta = Promise.reject(erro);
    }
    resposta.then(
      (r) => this.#aoAutorizar(geracao, recurso, r),
      (erro: unknown) => this.#aoAutorizar(geracao, recurso, falhaAoAutorizar(erro)),
    );
  }

  // Só a tela: chamado direto no clique, sem esperar nada antes, para a
  // WebView reconhecer o gesto da pessoa.
  abrirSeletor(): void {
    const captura = this.#estado.captura;
    if (captura === null || captura.fase !== "pronta") return;
    if (this.#temporizador !== null) this.#relogio.cancelar(this.#temporizador);
    this.#temporizador = null;
    this.#pedir(captura.recurso);
  }

  // O elemento de vídeo pode falhar sem que a trilha dispare "ended".
  // Uma falha atrasada nunca pode encerrar a próxima tentativa.
  falhaNaPrevia(fluxo: FluxoMidia, codigo: number): void {
    const captura = this.#estado.captura;
    if (captura?.fase !== "ativa" || captura.recurso === "microfone" || captura.fluxo !== fluxo) return;
    this.#liberar();
    this.#mudar({ captura: null }, {
      [captura.recurso]: { tentativa: "testado", resultado: { tipo: "erro-previa", codigo } },
    });
  }

  // Botão Parar (ou Cancelar, antes da captura abrir).
  parar(): void {
    const captura = this.#estado.captura;
    if (captura === null) return;
    const tentativa = this.#tentativaRust;
    this.#tentativaRust = null;
    const resultado: Resultado =
      captura.fase === "ativa"
        ? { tipo: "trilha", situacao: "parada", sinal: this.#sinal }
        : { tipo: "cancelada", antesDoPedido: captura.fase !== "aguardando" };
    this.#liberar();
    this.#mudar({ captura: null }, { [captura.recurso]: { tentativa: "testado", resultado } });
    if (tentativa !== null) this.#encerrarNoRust(captura.recurso, tentativa, true);
  }

  // Voltar, fechar a janela ou desmontar a tela. Libera tudo, encerra a
  // autorização no Rust e descarta respostas atrasadas. Pode ser chamado
  // várias vezes (StrictMode).
  destruir(): void {
    const captura = this.#estado.captura;
    const tentativa = this.#tentativaRust;
    this.#tentativaRust = null;
    this.#liberar();
    this.#geracaoLista++;
    this.#consultas.clear();
    if (captura !== null && tentativa !== null) this.#encerrarNoRust(captura.recurso, tentativa, false);
    if (captura === null && !this.#estado.listando) return;
    const mudancas: Partial<Record<Recurso, Partial<Linha>>> = {};
    if (captura !== null) {
      mudancas[captura.recurso] =
        captura.fase === "ativa"
          ? { tentativa: "testado", resultado: { tipo: "trilha", situacao: "parada", sinal: this.#sinal } }
          : { tentativa: "testado", resultado: { tipo: "cancelada", antesDoPedido: captura.fase !== "aguardando" } };
    }
    if (this.#estado.listando) mudancas.dispositivos = { tentativa: "nao-testado", resultado: null };
    this.#mudar({ captura: null, listando: false }, mudancas);
  }

  #aoAutorizar(geracao: number, recurso: Captura, resposta: RespostaAutorizacao): void {
    if (geracao !== this.#geracao) {
      // Cancelou, voltou ou fechou enquanto registrava: invalida na hora.
      if (resposta.tipo === "autorizado") this.#encerrarNoRust(recurso, resposta.tentativa, false);
      return;
    }
    if (resposta.tipo === "recusado") {
      this.#mudar(
        { captura: null },
        {
          [recurso]: {
            tentativa: "testado",
            resultado: { tipo: "nao-autorizado" },
            rust: { estado: "autorizacao-recusada", motivo: codigoSeguro(resposta.motivo) },
          },
        },
      );
      return;
    }
    this.#tentativaRust = resposta.tipo === "autorizado" ? resposta.tentativa : null;
    const rust: RelatoRust | null = resposta.tipo === "sem-tratador" ? { estado: "sem-tratador" } : null;
    if (recurso === "tela") {
      this.#mudar({ captura: { recurso, fase: "pronta", nivel: null, fluxo: null } }, { tela: { rust } });
      this.#temporizador = this.#relogio.agendar(() => {
        this.#temporizador = null;
        this.#expirar();
      }, PRAZO_SELETOR_MS);
      return;
    }
    this.#mudar({}, { [recurso]: { rust } });
    this.#pedir(recurso);
  }

  #expirar(): void {
    const captura = this.#estado.captura;
    if (captura === null || captura.fase !== "pronta") return;
    const tentativa = this.#tentativaRust;
    this.#tentativaRust = null;
    this.#liberar();
    this.#mudar({ captura: null }, { [captura.recurso]: { tentativa: "testado", resultado: { tipo: "expirada" } } });
    if (tentativa !== null) this.#encerrarNoRust(captura.recurso, tentativa, true);
  }

  // Pede à WebView. Sem nenhum await antes da chamada.
  #pedir(recurso: Captura): void {
    const pedir = this.#funcaoDeCaptura(recurso);
    if (pedir === null) return;
    const geracao = this.#geracao;
    const tentativa = this.#tentativaRust;
    this.#mudar({ captura: { recurso, fase: "aguardando", nivel: null, fluxo: null } });

    let promessa: Promise<FluxoMidia>;
    try {
      promessa = pedir();
    } catch (erro) {
      promessa = Promise.reject(erro);
    }
    // A WebView respondeu: a autorização acaba aqui, deu certo ou não.
    const encerrar = () => {
      const atual = geracao === this.#geracao;
      if (atual) this.#tentativaRust = null;
      if (tentativa !== null) this.#encerrarNoRust(recurso, tentativa, atual);
      return atual;
    };
    promessa.then(
      (fluxo) => {
        if (!encerrar()) {
          // Chegou depois de parar, voltar ou fechar: para na hora.
          pararTrilhas(fluxo);
          return;
        }
        this.#abrir(recurso, fluxo);
      },
      (erro: unknown) => {
        if (!encerrar()) return;
        this.#mudar({ captura: null }, { [recurso]: { tentativa: "testado", resultado: resultadoDeErro(erro) } });
      },
    );
  }

  // Invalida a autorização no Rust e, se pedido, mostra na linha o que
  // chegou lá. Erros nunca liberam nada: no pior caso, a autorização vence
  // sozinha em 30 s ou na próxima navegação.
  #encerrarNoRust(recurso: Captura, tentativa: number, mostrar: boolean): void {
    if (mostrar) {
      this.#consultas.set(recurso, tentativa);
      this.#mudar({}, { [recurso]: { rust: { estado: "consultando" } } });
    }
    const atual = () => mostrar && this.#consultas.get(recurso) === tentativa;
    let resposta: Promise<PedidoRust[]>;
    try {
      resposta = this.#autorizador.encerrar(tentativa);
    } catch (erro) {
      resposta = Promise.reject(erro);
    }
    resposta.then(
      (pedidos) => {
        if (!atual()) return;
        this.#consultas.delete(recurso);
        const limpos = pedidos.slice(0, 16).map((p) => ({
          tipo: codigoSeguro(p.tipo),
          decisao: codigoSeguro(p.decisao),
          daTentativa: p.daTentativa === true,
        }));
        this.#mudar({}, { [recurso]: { rust: limpos.length === 0 ? { estado: "nao-chegou" } : { estado: "chegou", pedidos: limpos } } });
      },
      () => {
        if (!atual()) return;
        this.#consultas.delete(recurso);
        this.#mudar({}, { [recurso]: { rust: { estado: "erro-consulta" } } });
      },
    );
  }

  #funcaoDeCaptura(recurso: Captura): (() => Promise<FluxoMidia>) | null {
    const dispositivos = this.#ambiente.mediaDevices;
    if (dispositivos === undefined) return null;
    if (recurso === "tela") {
      // Só vídeo por enquanto: o áudio isolado fica para a 1.1e.2 e a 1.1e.3.
      return dispositivos.getDisplayMedia === undefined
        ? null
        : () => dispositivos.getDisplayMedia!({ audio: false, video: true });
    }
    if (dispositivos.getUserMedia === undefined) return null;
    const restricoes = recurso === "microfone" ? { audio: true, video: false } : { audio: false, video: true };
    return () => dispositivos.getUserMedia!(restricoes);
  }

  #abrir(recurso: Captura, fluxo: FluxoMidia): void {
    const trilhas = fluxo.getTracks();
    if (trilhas.length === 0 || trilhas.every((t) => t.readyState === "ended")) {
      pararTrilhas(fluxo);
      this.#mudar({ captura: null }, { [recurso]: { tentativa: "testado", resultado: { tipo: "sem-trilha" } } });
      return;
    }

    this.#fluxo = fluxo;
    this.#sinal = "aguardando";
    this.#msSemSinal = 0;
    // A fonte sumiu (janela fechada, dispositivo removido, "parar
    // compartilhamento" do sistema): encerra e avisa.
    const geracao = this.#geracao;
    const aoTerminar = () => {
      if (geracao !== this.#geracao) return;
      const sinal = this.#sinal;
      this.#liberar();
      this.#mudar(
        { captura: null },
        { [recurso]: { tentativa: "testado", resultado: { tipo: "trilha", situacao: "interrompida", sinal } } },
      );
    };
    this.#aoTerminarTrilha = aoTerminar;
    for (const trilha of trilhas) trilha.addEventListener("ended", aoTerminar);

    this.#mudar(
      { captura: { recurso, fase: "ativa", nivel: null, fluxo } },
      { [recurso]: { tentativa: "em-andamento", resultado: { tipo: "trilha", situacao: "aberta", sinal: "aguardando" } } },
    );

    try {
      this.#sonda = this.#criarSonda(recurso, fluxo);
    } catch (erro) {
      this.#liberar();
      this.#mudar({ captura: null }, { [recurso]: { tentativa: "testado", resultado: resultadoDeErro(erro) } });
      return;
    }
    this.#agendarAmostra(recurso);
  }

  #agendarAmostra(recurso: Captura): void {
    this.#temporizador = this.#relogio.agendar(() => {
      this.#temporizador = null;
      const sonda = this.#sonda;
      const captura = this.#estado.captura;
      if (sonda === null || captura === null || captura.fase !== "ativa") return;
      const { nivel, sinal } = sonda.amostra();
      if (sinal) {
        this.#sinal = "observado";
      } else if (this.#sinal === "aguardando") {
        this.#msSemSinal += INTERVALO_AMOSTRA_MS;
        if (this.#msSemSinal >= PRAZO_SINAL_MS) this.#sinal = "sem-sinal";
      }
      this.#mudar(
        { captura: { ...captura, nivel } },
        { [recurso]: { tentativa: "em-andamento", resultado: { tipo: "trilha", situacao: "aberta", sinal: this.#sinal } } },
      );
      this.#agendarAmostra(recurso);
    }, INTERVALO_AMOSTRA_MS);
  }

  // Para trilhas, sonda, ouvintes e temporizador. Muda a geração, para que
  // qualquer resposta pendente seja descartada (e sua trilha, parada).
  #liberar(): void {
    this.#geracao++;
    if (this.#temporizador !== null) this.#relogio.cancelar(this.#temporizador);
    this.#temporizador = null;
    if (this.#sonda !== null) {
      try {
        this.#sonda.fechar();
      } catch {
        // Fechar a sonda nunca impede parar as trilhas.
      }
    }
    this.#sonda = null;
    if (this.#fluxo !== null) {
      for (const trilha of this.#fluxo.getTracks()) {
        if (this.#aoTerminarTrilha !== null) trilha.removeEventListener("ended", this.#aoTerminarTrilha);
      }
      pararTrilhas(this.#fluxo);
    }
    this.#fluxo = null;
    this.#aoTerminarTrilha = null;
  }

  #mudar(parcial: Partial<Omit<EstadoDiagnostico, "linhas">>, linhas: Partial<Record<Recurso, Partial<Linha>>> = {}): void {
    const novasLinhas = { ...this.#estado.linhas };
    for (const [recurso, mudanca] of Object.entries(linhas) as [Recurso, Partial<Linha>][]) {
      novasLinhas[recurso] = { ...novasLinhas[recurso], ...mudanca };
    }
    this.#estado = { ...this.#estado, ...parcial, linhas: novasLinhas };
    for (const ouvinte of [...this.#ouvintes]) ouvinte();
  }
}

function linhasIniciais(ambiente: AmbienteMidia): Record<Recurso, Linha> {
  const md = ambiente.mediaDevices;
  const presente: Record<Recurso, boolean> = {
    contexto: ambiente.contextoSeguro,
    webrtc: ambiente.temRTCPeerConnection,
    dispositivos: typeof md?.enumerateDevices === "function",
    microfone: typeof md?.getUserMedia === "function",
    camera: typeof md?.getUserMedia === "function",
    tela: typeof md?.getDisplayMedia === "function",
    saida: ambiente.temSetSinkId,
  };
  const linhas = {} as Record<Recurso, Linha>;
  for (const recurso of RECURSOS) {
    linhas[recurso] = { presente: presente[recurso], tentativa: "nao-testado", resultado: null, rust: null };
  }
  return linhas;
}

function pararTrilhas(fluxo: FluxoMidia): void {
  for (const trilha of fluxo.getTracks()) {
    try {
      trilha.stop();
    } catch {
      // Uma trilha com defeito não impede parar as outras.
    }
  }
}

// Traduz o erro da WebView. Só o nome é usado; a mensagem pode trazer
// detalhes do sistema e nunca é mostrada nem guardada.
export function resultadoDeErro(erro: unknown): Resultado {
  const nome = typeof erro === "object" && erro !== null && typeof (erro as { name?: unknown }).name === "string"
    ? (erro as { name: string }).name
    : "Erro";
  switch (nome) {
    case "NotAllowedError":
    case "SecurityError":
      return { tipo: "recusada" };
    case "NotFoundError":
    case "OverconstrainedError":
      return { tipo: "sem-dispositivo" };
    case "NotReadableError":
      return { tipo: "indisponivel" };
    default:
      return { tipo: "erro", nome: /^[A-Za-z]{1,40}$/.test(nome) ? nome : "Erro" };
  }
}
