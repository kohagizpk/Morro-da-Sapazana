// Conversa do canal aberto (1.3.3b), só na memória.
//
// - Não vê o token: o gerenciador da sessão entrega "listar" e "enviar", que
//   chamam a API com o token dele e devolvem null quando a sessão acabou.
// - A janela de mensagens é sempre um trecho contínuo do histórico, na ordem
//   que o servidor devolveu. Nada é ordenado por hora ou UUID. Se uma leitura
//   recente não se encaixa na janela (lacuna), a janela volta a ser só ela.
// - Uma leitura nova cancela a anterior; respostas de leituras antigas, de outro
//   canal ou de outra sessão são ignoradas (inclusive na sequência A, B, A).
// - Envio: um clientMessageId aleatório por mensagem lógica. Nunca repete
//   sozinho. Sem resposta confiável, o texto e o ID ficam na memória, ligados
//   ao canal, até "Tentar novamente" (mesmo par) ou "Descartar".
// - Mensagens confirmadas ficam à parte até uma leitura iniciada depois delas
//   trazer a ordem real do servidor. Assim nenhuma leitura antiga as apaga e
//   nenhuma mensagem de outra pessoa some entre a leitura e o envio.
// - Nada vai para o disco ou para o terminal.
import { problemaNoTextoDaMensagem, type ProblemaTextoMensagem } from "@sapazana/shared";
import type { Mensagem, NovaMensagem, PaginaMensagens, ResultadoEnvioMensagem, ResultadoMensagens } from "./api";

export interface EnvioPendente {
  texto: string;
  clientMessageId: string;
  // "incerto": sem resposta confiável, pode ter sido gravada. "conflito": a
  // repetição recebeu 409; só resta descartar.
  fase: "enviando" | "incerto" | "conflito";
}

export interface Conversa {
  // "carregando" e "falha": ainda sem nenhuma leitura bem-sucedida.
  fase: "carregando" | "falha" | "sem-acesso" | "pronta";
  serverId: string;
  channelId: string;
  mensagens: Mensagem[];
  // before para "Carregar anteriores"; null: início do histórico.
  cursor: string | null;
  lendo: "recentes" | "anteriores" | null;
  // Erro da última leitura com a janela na tela. "cursor": 400 em Carregar anteriores.
  falhaLeitura: "recentes" | "anteriores" | "cursor" | null;
  // Enviadas por esta conta, ainda não reconciliadas com a ordem do servidor.
  confirmadas: Mensagem[];
  envio: EnvioPendente | null;
}

export type EstadoConversa = { fase: "vazio" } | Conversa;

export type ResultadoEnviarMensagem =
  | { tipo: "enviada"; mensagem: Mensagem }
  | { tipo: "invalido"; problema: ProblemaTextoMensagem }
  | { tipo: "incerto" }
  | { tipo: "conflito" }
  | { tipo: "limite"; ate: number | null }
  | { tipo: "recusado" }
  | { tipo: "nao-encontrado" }
  | { tipo: "pendente" } // há um envio incerto neste canal: repetir ou descartar antes
  | { tipo: "ocupado" }
  | { tipo: "indisponivel" } // nada foi enviado (sessão não confirmada agora)
  | { tipo: "encerrada" };

export interface PortaConversa {
  listar(
    serverId: string,
    channelId: string,
    antes: string | null,
    sinal: AbortSignal,
  ): Promise<ResultadoMensagens | null>;
  enviar(serverId: string, channelId: string, nova: NovaMensagem): Promise<ResultadoEnvioMensagem | null>;
  conta(): string | null;
  agora(): number;
  // 404 na conversa aberta: a lista de canais do servidor deve ser lida de novo.
  semAcesso(serverId: string): void;
  avisar(): void;
  // Só para os testes.
  novoId?: () => string;
}

const VAZIO: EstadoConversa = { fase: "vazio" };

// Junta a página mais recente à janela atual. Se a página começa dentro da
// janela, troca só a parte final; se é o histórico inteiro, vira a janela; se
// não se encaixa, há lacuna e a janela volta a ser só a página.
export function juntarRecentes(
  janela: Mensagem[],
  cursor: string | null,
  pagina: PaginaMensagens,
): { mensagens: Mensagem[]; cursor: string | null } {
  // Sem cursor, a API já devolveu tudo. Não recoloque mensagens vencidas ou excluídas.
  if (pagina.nextCursor === null) return { mensagens: pagina.messages, cursor: null };
  const primeira = pagina.messages[0];
  if (janela.length > 0 && primeira !== undefined) {
    const inicio = janela.findIndex((m) => m.id === primeira.id);
    if (inicio >= 0) return { mensagens: [...janela.slice(0, inicio), ...pagina.messages], cursor };
  }
  return { mensagens: pagina.messages, cursor: pagina.nextCursor };
}

// Página anterior acima da janela, sem repetir IDs.
export function juntarAnteriores(janela: Mensagem[], pagina: PaginaMensagens): Mensagem[] {
  const ids = new Set(janela.map((m) => m.id));
  return [...pagina.messages.filter((m) => !ids.has(m.id)), ...janela];
}

export class GerenciadorConversa {
  readonly #porta: PortaConversa;
  #estado: EstadoConversa = VAZIO;
  #leitura: AbortController | null = null;
  // Muda a cada abertura, fechamento, leitura e perda de acesso.
  #versao = 0;
  // Muda ao sair ou trocar de conta: envios dessa época são ignorados.
  #geracao = 0;
  // Leituras iniciadas: uma confirmação só some depois de uma leitura posterior.
  #leituras = 0;
  #confirmadas: { mensagem: Mensagem; marca: number }[] = [];
  // Envios pendentes por canal ("servidor/canal") da sessão atual.
  readonly #pendentes = new Map<string, EnvioPendente>();
  // Fim do 429 de envio por conta (ms do relógio local), valendo em todos os canais.
  readonly #bloqueios = new Map<string, number>();

  constructor(porta: PortaConversa) {
    this.#porta = porta;
  }

  // Para o React (useSyncExternalStore).
  readonly estado = (): EstadoConversa => this.#estado;
  readonly bloqueio = (): number | null => {
    const conta = this.#porta.conta();
    return conta === null ? null : (this.#bloqueios.get(conta) ?? null);
  };

  // Abre um canal: uma leitura só, mesmo chamada duas vezes (StrictMode).
  abrir(serverId: string, channelId: string): void {
    const atual = this.#estado;
    if (atual.fase !== "vazio" && atual.serverId === serverId && atual.channelId === channelId) return;
    this.#cancelarLeitura();
    this.#confirmadas = [];
    this.#mudar({
      fase: "carregando",
      serverId,
      channelId,
      mensagens: [],
      cursor: null,
      lendo: null,
      falhaLeitura: null,
      confirmadas: [],
      envio: null,
    });
    void this.#ler("recentes", true);
  }

  // Nenhum canal aberto. Ao voltar a ele, tudo é lido de novo.
  fechar(): void {
    this.#cancelarLeitura();
    this.#confirmadas = [];
    if (this.#estado.fase !== "vazio") this.#mudar(VAZIO);
  }

  // Botão Atualizar: uma leitura da página mais recente, sem polling.
  atualizar(): void {
    const atual = this.#estado;
    if (atual.fase === "vazio" || atual.lendo !== null) return;
    void this.#ler("recentes", atual.fase !== "pronta");
  }

  // Depois de um cursor vencido: a janela volta a ser só a página mais recente.
  recarregar(): void {
    if (this.#estado.fase === "vazio") return;
    void this.#ler("recentes", true);
  }

  carregarAnteriores(): void {
    const atual = this.#estado;
    if (atual.fase !== "pronta" || atual.lendo !== null || atual.cursor === null) return;
    void this.#ler("anteriores", false);
  }

  // Sair, expirar ou trocar de conta: apaga mensagens, rascunhos pendentes e leituras.
  limpar(): void {
    this.#geracao++;
    this.#cancelarLeitura();
    this.#confirmadas = [];
    this.#pendentes.clear();
    this.#estado = VAZIO;
  }

  // Envio novo com o texto exatamente como digitado.
  async enviar(texto: string): Promise<ResultadoEnviarMensagem> {
    const atual = this.#estado;
    if (atual.fase === "vazio" || atual.fase === "sem-acesso") return { tipo: "indisponivel" };
    const problema = problemaNoTextoDaMensagem(texto);
    if (problema !== null) return { tipo: "invalido", problema };
    const pendente = this.#pendentes.get(chave(atual.serverId, atual.channelId));
    if (pendente !== undefined) return { tipo: pendente.fase === "enviando" ? "ocupado" : "pendente" };
    const ate = this.#bloqueadoAte();
    if (ate !== null) return { tipo: "limite", ate };
    const clientMessageId = (this.#porta.novoId ?? (() => crypto.randomUUID()))().toLowerCase();
    return this.#enviar(atual.serverId, atual.channelId, { texto, clientMessageId, fase: "enviando" }, false);
  }

  // "Tentar novamente": o mesmo texto com o mesmo clientMessageId.
  async repetir(): Promise<ResultadoEnviarMensagem> {
    const atual = this.#estado;
    if (atual.fase === "vazio" || atual.fase === "sem-acesso") return { tipo: "indisponivel" };
    const pendente = this.#pendentes.get(chave(atual.serverId, atual.channelId));
    if (pendente === undefined || pendente.fase === "conflito") return { tipo: "indisponivel" };
    if (pendente.fase === "enviando") return { tipo: "ocupado" };
    const ate = this.#bloqueadoAte();
    if (ate !== null) return { tipo: "limite", ate };
    return this.#enviar(atual.serverId, atual.channelId, { ...pendente, fase: "enviando" }, true);
  }

  // Descarte explícito do envio pendente do canal aberto.
  descartar(): void {
    const atual = this.#estado;
    if (atual.fase === "vazio") return;
    const id = chave(atual.serverId, atual.channelId);
    if (this.#pendentes.get(id)?.fase === "enviando") return;
    if (this.#pendentes.delete(id)) this.#mudar({ ...atual });
  }

  async #enviar(
    serverId: string,
    channelId: string,
    pendente: EnvioPendente,
    repeticao: boolean,
  ): Promise<ResultadoEnviarMensagem> {
    const id = chave(serverId, channelId);
    const conta = this.#porta.conta();
    const geracao = this.#geracao;
    this.#pendentes.set(id, pendente);
    this.#atualizarEnvio();
    const resultado = await this.#porta
      .enviar(serverId, channelId, { text: pendente.texto, clientMessageId: pendente.clientMessageId })
      .catch((): ResultadoEnvioMensagem => ({ ok: false, falha: { tipo: "sem-conexao" } }));
    if (geracao !== this.#geracao) return { tipo: "encerrada" };
    const voltar = (fase: EnvioPendente["fase"] | null) => {
      if (fase === null) this.#pendentes.delete(id);
      else this.#pendentes.set(id, { ...pendente, fase });
      this.#atualizarEnvio();
    };
    // A sessão não estava confirmada: nada saiu do aplicativo.
    if (resultado === null) {
      voltar(repeticao ? "incerto" : null);
      return { tipo: "indisponivel" };
    }
    if (resultado.ok && resultado.mensagem.author.id === conta) {
      voltar(null);
      this.#aceitarConfirmada(serverId, channelId, resultado.mensagem);
      return { tipo: "enviada", mensagem: resultado.mensagem };
    }
    const falha = resultado.ok ? "resposta-inesperada" : resultado.falha.tipo;
    switch (falha) {
      case "nao-encontrado": {
        this.#pendentes.delete(id);
        const atual = this.#estado;
        if (atual.fase !== "vazio" && atual.serverId === serverId && atual.channelId === channelId)
          this.#perderAcesso();
        else this.#atualizarEnvio();
        return { tipo: "nao-encontrado" };
      }
      case "conflito":
        voltar("conflito");
        return { tipo: "conflito" };
      case "limite": {
        const segundos = !resultado.ok && resultado.falha.tipo === "limite" ? resultado.falha.segundos : null;
        const ate = segundos === null ? null : this.#porta.agora() + segundos * 1000;
        if (ate !== null && conta !== null) this.#bloqueios.set(conta, ate);
        voltar(repeticao ? "incerto" : null);
        return { tipo: "limite", ate };
      }
      case "dados-invalidos":
      case "grande-demais":
      case "formato-recusado":
        // Recusa certa: nada gravado agora. Numa repetição o texto continua guardado.
        voltar(repeticao ? "incerto" : null);
        return { tipo: "recusado" };
      default:
        // Sem resposta confiável (rede, prazo, 5xx, resposta fora do formato
        // ou de outra conta): pode ter sido gravada.
        voltar("incerto");
        return { tipo: "incerto" };
    }
  }

  #aceitarConfirmada(serverId: string, channelId: string, mensagem: Mensagem): void {
    const atual = this.#estado;
    if (atual.fase === "vazio" || atual.serverId !== serverId || atual.channelId !== channelId) return;
    if (!this.#confirmadas.some((c) => c.mensagem.id === mensagem.id)) {
      this.#confirmadas = [...this.#confirmadas, { mensagem, marca: this.#leituras }];
    }
    this.#mudar({ ...atual });
    // Uma leitura nova traz a posição real e o que outras pessoas enviaram antes.
    void this.#ler("recentes", atual.fase !== "pronta");
  }

  async #ler(tipo: "recentes" | "anteriores", substituir: boolean): Promise<void> {
    const atual = this.#estado;
    if (atual.fase === "vazio") return;
    this.#cancelarLeitura();
    const controlador = new AbortController();
    this.#leitura = controlador;
    const versao = this.#versao;
    const marca = ++this.#leituras;
    const { serverId, channelId } = atual;
    const antes = tipo === "anteriores" ? atual.cursor : null;
    this.#mudar({ ...atual, fase: atual.fase === "pronta" ? "pronta" : "carregando", lendo: tipo, falhaLeitura: null });

    const resultado = await this.#porta
      .listar(serverId, channelId, antes, controlador.signal)
      .catch((): ResultadoMensagens => ({ ok: false, falha: { tipo: "sem-conexao" } }));
    if (versao !== this.#versao || controlador.signal.aborted) return;
    this.#leitura = null;
    const agora = this.#estado;
    if (agora.fase === "vazio") return;

    // null: a sessão não estava confirmada e nada foi pedido.
    if (resultado === null || !resultado.ok) {
      if (resultado !== null && resultado.falha.tipo === "nao-encontrado") {
        this.#perderAcesso();
        return;
      }
      if (agora.fase !== "pronta") {
        this.#mudar({ ...agora, fase: "falha", lendo: null });
        return;
      }
      const cursorVencido = tipo === "anteriores" && resultado?.falha.tipo === "dados-invalidos";
      this.#mudar({ ...agora, lendo: null, falhaLeitura: cursorVencido ? "cursor" : tipo });
      return;
    }

    const pagina = resultado.pagina;
    let janela: { mensagens: Mensagem[]; cursor: string | null };
    if (tipo === "anteriores")
      janela = { mensagens: juntarAnteriores(agora.mensagens, pagina), cursor: pagina.nextCursor };
    else if (substituir || agora.fase !== "pronta") janela = { mensagens: pagina.messages, cursor: pagina.nextCursor };
    else janela = juntarRecentes(agora.mensagens, agora.cursor, pagina);
    if (tipo === "recentes") this.#confirmadas = this.#confirmadas.filter((c) => c.marca >= marca);
    this.#mudar({ ...agora, ...janela, fase: "pronta", lendo: null, falhaLeitura: null });
  }

  // 404: a conta perdeu o acesso, ou o canal ou servidor sumiu.
  #perderAcesso(): void {
    const atual = this.#estado;
    if (atual.fase === "vazio") return;
    this.#cancelarLeitura();
    this.#confirmadas = [];
    this.#pendentes.delete(chave(atual.serverId, atual.channelId));
    this.#mudar({ ...atual, fase: "sem-acesso", mensagens: [], cursor: null, lendo: null, falhaLeitura: null });
    this.#porta.semAcesso(atual.serverId);
  }

  #bloqueadoAte(): number | null {
    const ate = this.bloqueio();
    return ate !== null && ate > this.#porta.agora() ? ate : null;
  }

  #cancelarLeitura(): void {
    this.#versao++;
    this.#leitura?.abort();
    this.#leitura = null;
  }

  #atualizarEnvio(): void {
    const atual = this.#estado;
    if (atual.fase === "vazio")
      this.#porta.avisar(); // bloqueio de outra conversa
    else this.#mudar({ ...atual });
  }

  // Recalcula o que vem da memória (pendente e confirmadas) para o canal aberto.
  #mudar(estado: EstadoConversa): void {
    if (estado.fase === "vazio") {
      this.#estado = VAZIO;
    } else {
      const ids = new Set(estado.mensagens.map((m) => m.id));
      this.#estado = {
        ...estado,
        confirmadas: this.#confirmadas.map((c) => c.mensagem).filter((m) => !ids.has(m.id)),
        envio: this.#pendentes.get(chave(estado.serverId, estado.channelId)) ?? null,
      };
    }
    this.#porta.avisar();
  }
}

function chave(serverId: string, channelId: string): string {
  return `${serverId}/${channelId}`;
}
