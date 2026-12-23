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
// - Tempo real (1.3.4b): com o /ws disponível, a primeira leitura espera a
//   inscrição confirmada. Avisos viram uma leitura da página recente (agrupados);
//   aviso durante qualquer leitura agenda outra quando ela acabar. Nunca há
//   duas leituras da mesma conversa ao mesmo tempo, nem polling. Leitura
//   automática que não se encaixa na janela não apaga o trecho em leitura:
//   marca "lacuna" e a tela oferece ir às novas.
// - Reconexão (1.3.5): cada inscrição confirmada sincroniza pelo GET, mesmo sem
//   aviso. Uma lacuna maior que a página se recupera com "Ver mensagens novas"
//   e "Carregar anteriores", sem buracos nem cópias.
// - Nada vai para o disco ou para o terminal.
import { problemaNoTextoDaMensagem, type ProblemaTextoMensagem } from "@sapazana/shared";
import type { AcaoMensagem, Falha, Mensagem, NovaMensagem, NovaMidia, PaginaMensagens, ResultadoAcaoMensagem, ResultadoEnvioMensagem, ResultadoFixadas, ResultadoMensagens } from "./api";

export interface EnvioPendente {
  texto: string;
  clientMessageId: string;
  // GIF ou anexo que vai junto (repetir manda o mesmo).
  midia?: NovaMidia;
  // Id da mensagem respondida.
  resposta?: string;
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
  // Chegaram mais mensagens do que cabem junto da janela atual (tempo real).
  lacuna: boolean;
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
  agir?(serverId: string, channelId: string, id: string, acao: AcaoMensagem): Promise<ResultadoAcaoMensagem | null>;
  fixadas?(serverId: string, channelId: string, sinal: AbortSignal): Promise<ResultadoFixadas | null>;
  conta(): string | null;
  agora(): number;
  // 404 na conversa aberta: a lista de canais do servidor deve ser lida de novo.
  semAcesso(serverId: string): void;
  avisar(): void;
  // Tempo real: pede a inscrição do canal (null: nenhum). true: a confirmação
  // (inscrito ou indisponivel) virá. Sem ela, tudo segue só pelo HTTP.
  inscrever?(alvo: { serverId: string; channelId: string } | null): boolean;
  agendar?(acao: () => void, ms: number): unknown;
  cancelar?(id: unknown): void;
  // Só para os testes.
  novoId?: () => string;
}

// Avisos em sequência viram uma leitura só.
export const AGRUPAR_AVISOS_MS = 150;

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
  const inicio = janela.findIndex((m) => m.id === primeira?.id);
  if (inicio >= 0) return { mensagens: [...janela.slice(0, inicio), ...pagina.messages], cursor };
  return { mensagens: pagina.messages, cursor: pagina.nextCursor };
}

// A página recente continua a janela (ou é o histórico todo)? Qualquer mensagem
// em comum serve: depois de uma apagada, a página começa antes da janela.
function encaixa(janela: Mensagem[], pagina: PaginaMensagens): boolean {
  const ids = new Set(pagina.messages.map((m) => m.id));
  return pagina.nextCursor === null || janela.some((m) => ids.has(m.id));
}

function textoDaFalha(falha: Falha, acao: AcaoMensagem): string {
  if (falha.tipo === "nao-encontrado") return "Esta mensagem não existe mais.";
  if (falha.tipo === "limite") return "Muitas ações em pouco tempo. Espere um pouco.";
  if (falha.tipo === "cota")
    return acao.tipo === "fixar" ? "Esta conversa já tem 50 mensagens fixadas. Desafixe alguma antes." : "Esta mensagem já tem 20 emojis diferentes.";
  return "Não foi possível fazer isso agora. Tente de novo.";
}

// Página anterior acima da janela, sem repetir IDs.
export function juntarAnteriores(janela: Mensagem[], pagina: PaginaMensagens): Mensagem[] {
  const ids = new Set(janela.map((m) => m.id));
  return [...pagina.messages.filter((m) => !ids.has(m.id)), ...janela];
}

// O que ficou escrito e não enviado em cada conversa, só na memória. Some ao
// sair da conta (sessao.ts).
export const rascunhos = new Map<string, string>();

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
  // Tempo real: esperando a inscrição antes do primeiro GET; aviso chegou
  // durante uma leitura; leitura agrupada agendada.
  #aguardando = false;
  #novidade = false;
  #agrupando: unknown = null;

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
      lacuna: false,
    });
    this.#novidade = false;
    if (this.#porta.inscrever?.({ serverId, channelId })) {
      this.#aguardando = true;
      return;
    }
    this.#aguardando = false;
    void this.#ler("recentes", true);
  }

  // Nenhum canal aberto. Ao voltar a ele, tudo é lido de novo.
  fechar(): void {
    this.#cancelarLeitura();
    this.#pararTempoReal();
    this.#porta.inscrever?.(null);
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
    this.#pararTempoReal();
    this.#confirmadas = [];
    this.#pendentes.clear();
    this.#estado = VAZIO;
  }

  // ── Tempo real (chamado pelo gerenciador da sessão) ──

  // Inscrição confirmada: a primeira leitura, ou sincronizar depois de reconectar.
  inscrito(serverId: string, channelId: string): void {
    if (!this.#deste(serverId, channelId)) return;
    if (this.#aguardando) {
      this.#aguardando = false;
      void this.#ler("recentes", true);
    } else this.#pedirRecentes();
  }

  // Mensagem nova no canal aberto: o conteúdo vem do GET.
  novidade(serverId: string, channelId: string): void {
    if (this.#deste(serverId, channelId) && !this.#aguardando) this.#pedirRecentes();
  }

  // Tempo real fora do ar: quem esperava a inscrição lê pelo HTTP.
  indisponivel(): void {
    if (!this.#aguardando || this.#estado.fase === "vazio") return;
    this.#aguardando = false;
    void this.#ler("recentes", true);
  }

  // subscribe.error ou subscription.ended: igual ao 404 do HTTP. Já sem acesso
  // (404 antes, recusa repetida ao reconectar), não relê a lista de canais.
  perdeuAcesso(serverId: string, channelId: string): void {
    if (this.#deste(serverId, channelId) && this.#estado.fase !== "sem-acesso") this.#perderAcesso();
  }

  #deste(serverId: string, channelId: string): boolean {
    const atual = this.#estado;
    return atual.fase !== "vazio" && atual.serverId === serverId && atual.channelId === channelId;
  }

  // Uma leitura recente agrupada; com leitura em curso, outra depois dela.
  #pedirRecentes(): void {
    const atual = this.#estado;
    if (atual.fase === "vazio" || atual.fase === "sem-acesso") return;
    if (this.#leitura !== null) {
      this.#novidade = true;
      return;
    }
    if (this.#agrupando !== null) return;
    const versao = this.#versao;
    const agendar = this.#porta.agendar ?? ((acao: () => void, ms: number) => setTimeout(acao, ms));
    this.#agrupando = agendar(() => {
      this.#agrupando = null;
      if (versao !== this.#versao) return;
      if (this.#leitura !== null) this.#novidade = true;
      else void this.#ler("recentes", false, true);
    }, AGRUPAR_AVISOS_MS);
  }

  #pararTempoReal(): void {
    this.#aguardando = false;
    this.#novidade = false;
    if (this.#agrupando !== null) {
      const cancelar = this.#porta.cancelar ?? ((id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>));
      cancelar(this.#agrupando);
    }
    this.#agrupando = null;
  }

  // Envio novo com o texto exatamente como digitado (com mídia, pode ser "").
  async enviar(texto: string, midia?: NovaMidia, resposta?: string): Promise<ResultadoEnviarMensagem> {
    const atual = this.#estado;
    if (atual.fase === "vazio" || atual.fase === "sem-acesso") return { tipo: "indisponivel" };
    const problema = midia && texto === "" ? null : problemaNoTextoDaMensagem(texto);
    if (problema !== null) return { tipo: "invalido", problema };
    const pendente = this.#pendentes.get(chave(atual.serverId, atual.channelId));
    if (pendente !== undefined) return { tipo: pendente.fase === "enviando" ? "ocupado" : "pendente" };
    const ate = this.#bloqueadoAte();
    if (ate !== null) return { tipo: "limite", ate };
    const clientMessageId = (this.#porta.novoId ?? (() => crypto.randomUUID()))().toLowerCase();
    return this.#enviar(atual.serverId, atual.channelId, { texto, clientMessageId, fase: "enviando", ...(midia && { midia }), ...(resposta && { resposta }) }, false);
  }

  // Fixar, reagir ou apagar. null: feito; senão, o aviso para a pessoa.
  // shortcut: a mudança de outra pessoa numa mensagem fora da página recente só
  // aparece ao reabrir a conversa; mandar a mensagem no aviso do /ws se incomodar.
  async agir(id: string, acao: AcaoMensagem): Promise<string | null> {
    const atual = this.#estado;
    if (atual.fase !== "pronta" || !this.#porta.agir) return "Não foi possível fazer isso agora. Tente de novo.";
    const { serverId, channelId } = atual;
    const resultado = await this.#porta.agir(serverId, channelId, id, acao);
    if (resultado === null) return null; // a sessão acabou: a tela de login assume
    if (!resultado.ok) return textoDaFalha(resultado.falha, acao);
    const nova = resultado.mensagem;
    const trocar = (m: Mensagem): Mensagem =>
      m.id === id && nova !== null ? nova : nova === null && m.reply?.id === id ? { ...m, reply: { id, author: null, text: "" } } : m;
    const fica = (m: Mensagem) => nova !== null || m.id !== id;
    const agora = this.#estado;
    if (agora.fase === "vazio" || agora.serverId !== serverId || agora.channelId !== channelId) return null;
    this.#confirmadas = this.#confirmadas.filter((c) => fica(c.mensagem)).map((c) => ({ ...c, mensagem: trocar(c.mensagem) }));
    // O cursor é o id da mais antiga da janela: apagada ela, vale a seguinte.
    const cursor = nova === null && agora.cursor === id ? (agora.mensagens.filter(fica)[0]?.id ?? null) : agora.cursor;
    this.#mudar({ ...agora, cursor, mensagens: agora.mensagens.filter(fica).map(trocar) });
    // Uma leitura que já estava em curso pode trazer a versão antiga.
    if (this.#leitura !== null) this.#novidade = true;
    return null;
  }

  // Fixadas do canal aberto. null: não deu para ler.
  async fixadas(sinal: AbortSignal): Promise<Mensagem[] | null> {
    const atual = this.#estado;
    if (atual.fase === "vazio" || !this.#porta.fixadas) return null;
    const r = await this.#porta.fixadas(atual.serverId, atual.channelId, sinal);
    return r?.ok ? r.mensagens : null;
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
      .enviar(serverId, channelId, { text: pendente.texto, clientMessageId: pendente.clientMessageId, ...(pendente.midia && { media: pendente.midia }), ...(pendente.resposta && { replyTo: pendente.resposta }) })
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
    // O aviso do /ws pode ter trazido a mensagem antes desta resposta.
    if (atual.mensagens.some((m) => m.id === mensagem.id)) return;
    // Uma leitura nova traz a posição real e o que outras pessoas enviaram antes.
    // Ela substitui uma leitura recente em curso; "anteriores" termina primeiro.
    if (atual.lendo === "anteriores") this.#novidade = true;
    else void this.#ler("recentes", atual.fase !== "pronta", true);
  }

  // automatica: não foi pedida pela pessoa (aviso, envio, reconexão).
  async #ler(tipo: "recentes" | "anteriores", substituir: boolean, automatica = false): Promise<void> {
    const atual = this.#estado;
    if (atual.fase === "vazio") return;
    this.#cancelarLeitura();
    this.#aguardando = false;
    if (tipo === "recentes") {
      // Esta leitura já cobre os avisos anteriores a ela.
      this.#pararTempoReal();
    }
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
      // Sem repetição automática depois de falha (nem 429): só Atualizar.
      this.#novidade = false;
      if (agora.fase !== "pronta") {
        this.#mudar({ ...agora, fase: "falha", lendo: null });
        return;
      }
      const cursorVencido = tipo === "anteriores" && resultado?.falha.tipo === "dados-invalidos";
      this.#mudar({ ...agora, lendo: null, falhaLeitura: cursorVencido ? "cursor" : tipo });
      return;
    }

    const pagina = resultado.pagina;
    let janela: { mensagens: Mensagem[]; cursor: string | null; lacuna: boolean };
    if (tipo === "anteriores")
      janela = { mensagens: juntarAnteriores(agora.mensagens, pagina), cursor: pagina.nextCursor, lacuna: agora.lacuna };
    else if (substituir || agora.fase !== "pronta")
      janela = { mensagens: pagina.messages, cursor: pagina.nextCursor, lacuna: false };
    else if (automatica && !encaixa(agora.mensagens, pagina))
      // Mantém o trecho na tela; "Ver mensagens novas" recarrega.
      janela = { mensagens: agora.mensagens, cursor: agora.cursor, lacuna: true };
    else janela = { ...juntarRecentes(agora.mensagens, agora.cursor, pagina), lacuna: false };
    // Confirmadas saem só quando a ordem real delas está na janela.
    if (tipo === "recentes" && !janela.lacuna) this.#confirmadas = this.#confirmadas.filter((c) => c.marca >= marca);
    this.#mudar({ ...agora, ...janela, fase: "pronta", lendo: null, falhaLeitura: null });
    if (this.#novidade) {
      this.#novidade = false;
      this.#pedirRecentes();
    }
  }

  // 404: a conta perdeu o acesso, ou o canal ou servidor sumiu.
  #perderAcesso(): void {
    const atual = this.#estado;
    if (atual.fase === "vazio") return;
    this.#cancelarLeitura();
    this.#pararTempoReal();
    this.#confirmadas = [];
    this.#pendentes.delete(chave(atual.serverId, atual.channelId));
    this.#mudar({
      ...atual,
      fase: "sem-acesso",
      mensagens: [],
      cursor: null,
      lendo: null,
      falhaLeitura: null,
      lacuna: false,
    });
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

const JANELA_AGRUPAMENTO_MS = 5 * 60 * 1000;

// Duas mensagens seguidas do mesmo autor, no mesmo dia e em até 5 min, podem
// omitir avatar e cabeçalho repetido — exceto respostas e mensagens fixadas.
export function mensagensAgrupadas(anterior: Mensagem | undefined, atual: Mensagem): boolean {
  if (!anterior || atual.reply || atual.pinnedAt) return false;
  if (anterior.author.id !== atual.author.id) return false;
  const antes = new Date(anterior.createdAt);
  const agora = new Date(atual.createdAt);
  if (antes.toDateString() !== agora.toDateString()) return false;
  const diferenca = agora.getTime() - antes.getTime();
  return diferenca >= 0 && diferenca <= JANELA_AGRUPAMENTO_MS;
}
