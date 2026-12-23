import { consultarTurn, aceitarConviteDireto, listarConvitesDiretos, gerarConviteDireto, listarAmigos as buscarAmigos } from "./api.ts";
import type { Presenca } from "@sapazana/shared";
import { agirNaMensagem, listarFixadas, silenciar, trocarSenha, alterarContato, alterarMembro, expulsarMembro, apagarCanal, apagarServidor, baixarMeusDados, listarBanidos, mudarBanimento, lerModeracao, consultarPerfilDe, desfavoritarGif, DIRETA, baixarAnexo, enviarAnexo, enviarImagem, favoritarGif, listarBloqueados, listarFavoritosGif, listarMembros, listarSons, enviarSom, apagarSom, baixarSom, buscarNoYoutube, lerFilaJuntos, mudarFilaJuntos, salvarProgressoJuntos, type AcaoDaFila, pesquisarGifs, removerImagem, type AcaoContato, type AlvoImagem, type Gif, type MudancaDeMembro } from "./api.ts";
// Sessão do aplicativo (1.1c.5), só na memória.
//
// - O token do login fica num campo privado deste objeto: nunca vai para o
//   estado do React, localStorage, sessionStorage, cookies, arquivos, URL ou log.
//   Fechar ou recarregar a janela apaga o token. A renovação pode restaurar o login.
// - Antes de mostrar qualquer dado da conta, o servidor confirma o token em
//   GET /auth/me (a assinatura só pode ser conferida lá). O app não decodifica
//   o JWT.
// - O prazo do token vem do expiresIn e nunca é estendido pelas consultas.
//   1.8: com código de renovação, um minuto antes do fim o gerenciador troca o
//   código por um token novo (POST /auth/renovar). Sem código, ou com a
//   renovação recusada, a sessão acaba e o app volta ao login. O código fica
//   no "cofre": no armazenamento local do app e da versão Web
//   (cofre.ts), única exceção à regra acima.
// - Cada nova sessão (ou saída) muda a "geração": respostas atrasadas de uma
//   geração antiga são ignoradas.
// - Perfil (1.1d.2): lido em GET /auth/me/profile depois da confirmação e
//   alterado em PATCH pelo próprio gerenciador, que é quem guarda o token. Um
//   PATCH cancela e ignora a leitura pendente; nenhuma alteração é reenviada
//   sozinha. Nada do perfil ou do rascunho vai para o disco.
//
// Este arquivo não depende do React nem da rede: quem cria o gerenciador
// entrega a função de consulta (no app, consultarConta de api.ts). Assim ele
// pode ser testado com um servidor simulado e um relógio controlado.
import type {
  AcaoAmizade,
  AlteracaoPerfil,
  Canal,
  TipoCanal,
  Convite,
  ConviteCriado,
  Falha,
  Perfil,
  ResultadoCanais,
  ResultadoCanal,
  ResultadoConta,
  ResultadoConviteCriado,
  ResultadoConvites,
  ResultadoLogin,
  ResultadoEnvioMensagem,
  ResultadoMensagens,
  NovaMensagem,
  ResultadoPerfil,
  ResultadoRevogacao,
  ResultadoServidor,
  ResultadoServidores,
  ResultadoAmigos,
  ResultadoSolicitacaoCriada,
  ResultadoSolicitacoes,
  Servidor,
  SessaoDoLogin,
  Usuario,
} from "./api";
import { GerenciadorAmizades } from "./amizades.ts";
import { GerenciadorConversa, rascunhos, type PortaConversa } from "./conversa.ts";
import { tocarSom } from "./sons.ts";
import { avisarNoSistema } from "./avisos.ts";
import { ClienteTempoReal, type EstadoTempoReal, type SocketTempoReal } from "./tempoReal.ts";
import { Chamada } from "./chamada.ts";
import { lerPreferencias } from "./preferenciasChamada.ts";
import { tocarArquivoDeSom } from "./soundboard.ts";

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

export type EstadoPerfil =
  // Sessão ainda não confirmada (ou nenhuma).
  | { fase: "vazio" }
  | { fase: "carregando" }
  // Último perfil confirmado pelo servidor.
  | { fase: "pronto"; perfil: Perfil }
  // A leitura falhou: dá para tentar de novo.
  | { fase: "falha" };

// Resultado de "Salvar". "incerto": a resposta se perdeu e a alteração pode
// ter sido aplicada; a tela pede para consultar antes de repetir.
export type ResultadoSalvar =
  | { tipo: "restricao"; mensagem: string }
  | { tipo: "salvo"; perfil: Perfil }
  | { tipo: "sem-alteracao" }
  | { tipo: "ocupado" }
  | { tipo: "conflito" }
  | { tipo: "recusado" }
  | { tipo: "incerto" }
  | { tipo: "encerrada" };

// Lista de servidores da conta (1.2.2). "carregando" só aparece sem lista
// pronta: um recarregamento mantém a lista atual na tela.
export type EstadoServidores =
  | { fase: "vazio" }
  | { fase: "carregando" }
  | { fase: "pronto"; servidores: Servidor[] }
  | { fase: "falha" };

// "incerto": a resposta se perdeu e o servidor pode ter sido criado. Nunca
// se repete o envio sozinho: a tela oferece atualizar a lista antes.
export type ResultadoCriarServidor =
  | { tipo: "restricao"; mensagem: string }
  | { tipo: "criado"; servidor: Servidor }
  | { tipo: "recusado" }
  | { tipo: "incerto" }
  | { tipo: "ocupado" }
  | { tipo: "encerrada" };

// Convites (1.2.4). "incerto": a resposta se perdeu; nada é repetido sozinho.
// "limite": 429; "ate" é o fim do bloqueio (ms do relógio local) quando o
// servidor informou Retry-After.
export type ResultadoListarConvites =
  | { tipo: "lista"; convites: Convite[] }
  | { tipo: "nao-encontrado" }
  | { tipo: "falha" }
  | { tipo: "encerrada" };

export type ResultadoGerarConvite =
  | { tipo: "gerado"; convite: ConviteCriado }
  | { tipo: "nao-encontrado" }
  | { tipo: "limite"; ate: number | null }
  | { tipo: "recusado" }
  | { tipo: "incerto" }
  | { tipo: "ocupado" }
  | { tipo: "encerrada" };

export type ResultadoRevogarConvite =
  | { tipo: "revogado" }
  | { tipo: "nao-encontrado" }
  | { tipo: "limite"; ate: number | null }
  | { tipo: "recusado" }
  | { tipo: "incerto" }
  | { tipo: "ocupado" }
  | { tipo: "encerrada" };

// "invalido": a mesma resposta para código desconhecido, vencido ou revogado.
export type ResultadoEntrarComConvite =
  | { tipo: "entrou"; servidor: Servidor; jaParticipava: boolean }
  | { tipo: "invalido" }
  | { tipo: "limite"; ate: number | null }
  | { tipo: "recusado" }
  | { tipo: "incerto" }
  | { tipo: "ocupado" }
  | { tipo: "encerrada" };

// Fim de cada bloqueio por 429 da conta atual (ms do relógio local). Só
// orienta a tela: quem autoriza é o servidor.
export interface BloqueiosConvite {
  geracao: number | null;
  entrada: number | null;
}

// Canais de texto do servidor aberto (1.3.2): um estado só, sempre de um
// servidor. "sem-acesso": 404, a conta não participa mais ou o servidor sumiu.
// "incerto": uma criação ficou sem resposta; outra só depois de uma leitura
// bem-sucedida da lista deste servidor. "lendo": atualização com a lista na tela.
export type EstadoCanais =
  | { fase: "vazio" }
  | { fase: "carregando" | "falha" | "sem-acesso"; serverId: string; incerto: boolean }
  | { fase: "pronto"; serverId: string; canais: Canal[]; lendo: boolean; incerto: boolean };

export type ResultadoCriarCanal =
  | { tipo: "restricao"; mensagem: string }
  | { tipo: "criado"; canal: Canal }
  | { tipo: "conflito" }
  | { tipo: "nao-encontrado" }
  | { tipo: "recusado" }
  | { tipo: "incerto" }
  | { tipo: "ocupado" }
  | { tipo: "encerrada" };

// Por que a sessão acabou (para o aviso na tela de login).
export type MotivoFim =
  | "excluida"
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
  listarSilenciados?: (token: string, opcoes: { sinal: AbortSignal }) => Promise<{ ok: true; ids: string[] } | { ok: false; falha: Falha }>;
  excluirConta?: (token: string, senha: string, opcoes: { sinal: AbortSignal }) => Promise<RespostaApi>;
  // GET /auth/me com o token (no app: consultarConta).
  consultar: (token: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoConta>;
  // GET e PATCH /auth/me/profile (no app: consultarPerfil e alterarPerfil).
  consultarPerfil: (token: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoPerfil>;
  alterarPerfil: (token: string, campos: AlteracaoPerfil, opcoes: { sinal: AbortSignal }) => Promise<ResultadoPerfil>;
  // GET e POST /servers (no app: listarServidores e criarServidor). Sem elas
  // (testes antigos), a lista nunca é lida e a criação é recusada.
  listarServidores?: (token: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoServidores>;
  criarServidor?: (token: string, nome: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoServidor>;
  // Convites (no app: as funções de mesmo nome em api.ts). Sem elas, recusadas.
  listarConvites?: (token: string, serverId: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoConvites>;
  gerarConvite?: (token: string, serverId: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoConviteCriado>;
  revogarConvite?: (token: string, serverId: string, inviteId: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoRevogacao>;
  aceitarConvite?: (token: string, codigo: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoServidor>;
  // Canais (no app: listarCanais e criarCanal). Sem elas, nada é lido e a criação é recusada.
  listarCanais?: (token: string, serverId: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoCanais>;
  criarCanal?: (token: string, serverId: string, nome: string, opcoes: { sinal: AbortSignal }, tipo?: TipoCanal) => Promise<ResultadoCanal>;
  renomearCanal?: (token: string, serverId: string, channelId: string, nome: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoCanal>;
  // Mensagens (no app: listarMensagens e enviarMensagem). Sem elas, nada é lido nem enviado.
  listarMensagens?: (
    token: string,
    serverId: string,
    channelId: string,
    antes: string | null,
    opcoes: { sinal: AbortSignal },
  ) => Promise<ResultadoMensagens>;
  enviarMensagem?: (
    token: string,
    serverId: string,
    channelId: string,
    nova: NovaMensagem,
    opcoes: { sinal: AbortSignal },
  ) => Promise<ResultadoEnvioMensagem>;
  // Amizades (no app: as funções de mesmo nome em api.ts). Sem elas, nada é lido nem enviado.
  listarAmigos?: (token: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoAmigos>;
  listarSolicitacoesAmizade?: (token: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoSolicitacoes>;
  enviarSolicitacaoAmizade?: (token: string, username: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoSolicitacaoCriada>;
  responderSolicitacaoAmizade?: (
    token: string,
    requestId: string,
    acao: AcaoAmizade,
    opcoes: { sinal: AbortSignal },
  ) => Promise<ResultadoRevogacao>;
  // Tempo real (no app: new WebSocket(url) em URL_TEMPO_REAL). Sem ela, a
  // conversa segue só pelo HTTP.
  abrirSocket?: (url: string) => SocketTempoReal;
  urlTempoReal?: string;
  relogio?: Relogio;
  // Variação da espera entre reconexões (testes). Padrão: Math.random.
  aleatorio?: () => number;
  aoEncerrar?: (motivo: MotivoFim) => void;
  // 1.8: POST /auth/renovar e /auth/sair (no app: renovarSessao e
  // sairDaSessao). Sem renovar, o prazo do login é absoluto, como antes.
  renovar?: (codigo: string, opcoes: { sinal: AbortSignal }) => Promise<ResultadoLogin>;
  sairNoServidor?: (codigo: string) => Promise<unknown>;
  // Onde o código de renovação fica. Padrão: só na memória desta janela. Web:
  // no navegador, para o login sobreviver ao F5 e a fechar o navegador.
  cofre?: Cofre;
  // Uma renovação por vez entre janelas que dividem o cofre (Web: Web Locks).
  exclusivo?: <T>(acao: () => Promise<T>) => Promise<T>;
}

// Identificador local estável durante a rotação, diferente a cada login.
export interface LoginGuardado { login: string; codigo: string }
export interface Cofre {
  ler(): LoginGuardado | null;
  gravar(codigo: LoginGuardado | null): void;
}

function cofreNaMemoria(): Cofre {
  let guardado: LoginGuardado | null = null;
  return { ler: () => guardado, gravar: (codigo) => { guardado = codigo; } };
}

// Renova este tempo antes do fim do token (15 min), para nunca chegar a vencer.
export const ANTECEDENCIA_RENOVACAO_MS = 60_000;
// Sem rede na renovação: tenta de novo depois disto, enquanto o token valer.
export const ESPERA_NOVA_RENOVACAO_MS = 15_000;

// Mesma ordem da API (servidores e canais): criação e depois ID. A criação
// confirmada entra no lugar certo.
export function compararServidores(a: { id: string; createdAt: string }, b: { id: string; createdAt: string }): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

// Não duplica: um ID já presente devolve a lista como estava.
export function inserirServidor<T extends { id: string; createdAt: string }>(lista: T[], servidor: T): T[] {
  if (lista.some((item) => item.id === servidor.id)) return lista;
  return [...lista, servidor].sort(compararServidores);
}

// setTimeout aceita no máximo ~24,8 dias; o prazo real é bem menor, mas a
// espera é dividida por segurança.
const ESPERA_MAXIMA_MS = 2 ** 31 - 1;

const INTERVALO_REVALIDACAO_MS = 30_000;

const FORA: EstadoSessao = { fase: "fora" };
const PERFIL_VAZIO: EstadoPerfil = { fase: "vazio" };
const SERVIDORES_VAZIO: EstadoServidores = { fase: "vazio" };
const SEM_CONEXAO = { ok: false, falha: { tipo: "sem-conexao" } } as const;
const SEM_BLOQUEIO: BloqueiosConvite = { geracao: null, entrada: null };
const CANAIS_VAZIO: EstadoCanais = { fase: "vazio" };
const DESLIGADO: EstadoTempoReal = { fase: "desligado" };

type Envio = "exclusao" | "senha" | "geracao" | "revogacao" | "entrada" | "canal";
type RespostaApi = { ok: true } | { ok: false; falha: Falha };

export class GerenciadorSessao {
  readonly #consultar: OpcoesSessao["consultar"];
  readonly #excluir: OpcoesSessao["excluirConta"];
  readonly #consultarPerfil: OpcoesSessao["consultarPerfil"];
  readonly #alterarPerfil: OpcoesSessao["alterarPerfil"];
  readonly #listar: NonNullable<OpcoesSessao["listarServidores"]> | null;
  readonly #criar: NonNullable<OpcoesSessao["criarServidor"]> | null;
  readonly #listarConvites: NonNullable<OpcoesSessao["listarConvites"]> | null;
  readonly #gerarConvite: NonNullable<OpcoesSessao["gerarConvite"]> | null;
  readonly #revogarConvite: NonNullable<OpcoesSessao["revogarConvite"]> | null;
  readonly #aceitarConvite: NonNullable<OpcoesSessao["aceitarConvite"]> | null;
  readonly #listarCanais: NonNullable<OpcoesSessao["listarCanais"]> | null;
  readonly #criarCanal: NonNullable<OpcoesSessao["criarCanal"]> | null;
  readonly #renomearCanal: NonNullable<OpcoesSessao["renomearCanal"]> | null;
  readonly #relogio: Relogio;
  readonly #aoEncerrar: (motivo: MotivoFim) => void;
  readonly #ouvintes = new Set<() => void>();
  readonly #renovarApi: NonNullable<OpcoesSessao["renovar"]> | null;
  readonly #sairNoServidor: OpcoesSessao["sairNoServidor"];
  readonly #cofre: Cofre;
  readonly #exclusivo: NonNullable<OpcoesSessao["exclusivo"]>;

  // 1.8: último código de renovação que esta janela conhece, a renovação em
  // andamento e quando a última deu certo.
  #codigo: string | null = null;
  #login: string | null = null;
  #loginPersistido = false;
  #renovacao: { descartar: boolean; controlador: AbortController } | null = null;
  #ultimaRenovacao = -Infinity;

  #estado: EstadoSessao = FORA;
  #token: string | null = null;
  #idDaConta: string | null = null;
  #expiraEm = 0;
  #ultimaConfirmacao = 0;
  #temporizador: unknown = null;
  #requisicao: AbortController | null = null;
  #geracao = 0;
  #perfil: EstadoPerfil = PERFIL_VAZIO;
  #leituraPerfil: AbortController | null = null;
  #envioPerfil: AbortController | null = null;
  // Muda a cada leitura e a cada envio: respostas de leituras antigas
  // (inclusive um GET que ainda chegaria depois de um PATCH) são ignoradas.
  #versaoPerfil = 0;
  // Muda a cada envio: um /auth/me enviado antes dele pode trazer o @ antigo.
  #envios = 0;
  #servidores: EstadoServidores = SERVIDORES_VAZIO;
  #leituraServidores: AbortController | null = null;
  #envioServidor: AbortController | null = null;
  // Muda a cada leitura e a cada criação confirmada: um GET antigo, que não
  // tem o servidor recém-criado, não pode apagá-lo da lista.
  #versaoServidores = 0;
  #revisaoConvitesDiretos = 0;
  // Muda a cada aviso invites.changed e a cada reconexão (1.4.8c).
  #revisaoConvites = 0;
  // Muda a cada "channels.changed" de qualquer servidor: admins, silêncios e cargos podem ter mudado.
  #revisaoModeracao = 0;
  // Pedidos de convite em andamento (cancelados ao sair) e envios em curso.
  readonly #pedidosConvite = new Set<AbortController>();
  readonly #enviando = new Set<Envio>();
  // Bloqueios por conta: trocar de conta não leva nem apaga o bloqueio da outra.
  readonly #bloqueiosPorConta = new Map<string, BloqueiosConvite>();
  #bloqueios: BloqueiosConvite = SEM_BLOQUEIO;
  #canais: EstadoCanais = CANAIS_VAZIO;
  // Muda a cada leitura, a cada troca de servidor e a cada criação confirmada:
  // respostas antigas (inclusive na sequência A, B, A) são ignoradas.
  #versaoCanais = 0;
  // Servidores com criação de canal sem resposta, até uma leitura bem-sucedida.
  readonly #canaisIncertos = new Set<string>();
  // Conversa do canal aberto (1.3.3b). Não guarda o token: pede cada chamada
  // a este gerenciador, que confere sessão, prazo, geração e 401.
  readonly conversas: GerenciadorConversa;
  // Chat do canal de voz da chamada, aberto ao lado do canal de texto. Sem
  // inscrição: os avisos chegam por estar na chamada ("call.message").
  readonly conversaDaChamada: GerenciadorConversa;
  // Mensagens não lidas por conversa ("<serverId ou dm>/<channelId>"), desde
  // que o app abriu: só na memória. Uma nova cópia a cada mudança (React).
  #naoLidas: ReadonlyMap<string, number> = new Map();
  // Servidores, canais e amizades sem som nem contador. Fica no servidor, por conta.
  readonly #listarSilenciados: OpcoesSessao["listarSilenciados"];
  #silenciados: ReadonlySet<string> = new Set();
  // Avisos do /ws (1.3.4b). Também não guarda o token: o auth sai daqui.
  readonly #tempoReal: ClienteTempoReal | null;
  // Amigos e solicitações (1.4.2). Também não guarda o token.
  readonly amizades: GerenciadorAmizades;
  // Chamada de voz (2.1), pelo mesmo /ws. null sem tempo real (testes).
  readonly chamada: Chamada | null;

  constructor(opcoes: OpcoesSessao) {
    this.#consultar = opcoes.consultar;
    this.#excluir = opcoes.excluirConta;
    this.#listarSilenciados = opcoes.listarSilenciados;
    this.#consultarPerfil = opcoes.consultarPerfil;
    this.#alterarPerfil = opcoes.alterarPerfil;
    this.#listar = opcoes.listarServidores ?? null;
    this.#criar = opcoes.criarServidor ?? null;
    this.#listarConvites = opcoes.listarConvites ?? null;
    this.#gerarConvite = opcoes.gerarConvite ?? null;
    this.#revogarConvite = opcoes.revogarConvite ?? null;
    this.#aceitarConvite = opcoes.aceitarConvite ?? null;
    this.#listarCanais = opcoes.listarCanais ?? null;
    this.#criarCanal = opcoes.criarCanal ?? null;
    this.#renomearCanal = opcoes.renomearCanal ?? null;
    this.#relogio = opcoes.relogio ?? RELOGIO_DO_SISTEMA;
    this.#aoEncerrar = opcoes.aoEncerrar ?? (() => {});
    this.#renovarApi = opcoes.renovar ?? null;
    this.#sairNoServidor = opcoes.sairNoServidor;
    this.#cofre = opcoes.cofre ?? cofreNaMemoria();
    this.#exclusivo = opcoes.exclusivo ?? ((acao) => acao());
    const listarMensagens = opcoes.listarMensagens ?? null;
    const enviarMensagem = opcoes.enviarMensagem ?? null;
    const portaConversa: PortaConversa = {
      listar: (serverId, channelId, antes, sinal) =>
        listarMensagens === null
          ? Promise.resolve(null)
          : this.#comToken((token, s) => listarMensagens(token, serverId, channelId, antes, { sinal: s }), sinal),
      enviar: (serverId, channelId, nova) =>
        enviarMensagem === null
          ? Promise.resolve(null)
          : this.#comToken((token, s) => enviarMensagem(token, serverId, channelId, nova, { sinal: s })),
      agir: (serverId, channelId, id, acao) => this.#comToken((token, s) => agirNaMensagem(token, serverId, channelId, id, acao, { sinal: s })),
      fixadas: (serverId, channelId, sinal) => this.#comToken((token, s) => listarFixadas(token, serverId, channelId, { sinal: s }), sinal),
      conta: () => this.#idDaConta,
      agora: () => this.#relogio.agora(),
      semAcesso: (serverId) => serverId === DIRETA ? this.amizades.novidade() : this.carregarCanais(serverId),
      avisar: () => this.#avisar(),
      inscrever: (alvo) => {
        const tempoReal = this.#tempoReal;
        if (tempoReal === null) return false;
        if (alvo?.serverId === DIRETA) {
          tempoReal.inscrever(null);
          return false;
        }
        return tempoReal.inscrever(alvo);
      },
      agendar: (acao, ms) => this.#relogio.agendar(acao, ms),
      cancelar: (id) => this.#relogio.cancelar(id),
    };
    this.conversas = new GerenciadorConversa(portaConversa);
    this.conversaDaChamada = new GerenciadorConversa({ ...portaConversa, inscrever: () => false });
    const listarAmigos = opcoes.listarAmigos ?? null;
    const listarSolicitacoes = opcoes.listarSolicitacoesAmizade ?? null;
    const enviarSolicitacao = opcoes.enviarSolicitacaoAmizade ?? null;
    const responderSolicitacao = opcoes.responderSolicitacaoAmizade ?? null;
    this.amizades = new GerenciadorAmizades({
      listarAmigos: (sinal) =>
        listarAmigos === null ? Promise.resolve(null) : this.#comToken((token, s) => listarAmigos(token, { sinal: s }), sinal),
      listarSolicitacoes: (sinal) =>
        listarSolicitacoes === null
          ? Promise.resolve(null)
          : this.#comToken((token, s) => listarSolicitacoes(token, { sinal: s }), sinal),
      enviar: (username) =>
        enviarSolicitacao === null
          ? Promise.resolve(null)
          : this.#comToken((token, s) => enviarSolicitacao(token, username, { sinal: s })),
      responder: (requestId, acao) =>
        responderSolicitacao === null
          ? Promise.resolve(null)
          : this.#comToken((token, s) => responderSolicitacao(token, requestId, acao, { sinal: s })),
      conta: () => {
        const estado = this.#estado;
        const usuario = estado.fase === "ativa" || estado.fase === "verificando" ? estado.usuario : null;
        return usuario === null || this.#idDaConta === null ? null : { id: this.#idDaConta, username: usuario.username };
      },
      agora: () => this.#relogio.agora(),
      avisar: () => this.#avisar(),
    });
    const abrirSocket = opcoes.abrirSocket ?? null;
    this.#tempoReal =
      abrirSocket === null
        ? null
        : new ClienteTempoReal({
            url: opcoes.urlTempoReal ?? "",
            abrirSocket,
            relogio: this.#relogio,
            aleatorio: opcoes.aleatorio,
            // Uma vez por conexão, só com a sessão confirmada e no prazo.
            autenticar: (enviar) => {
              const token = this.#token;
              if (token === null || !this.#confirmada() || this.#venceu()) return false;
              enviar(JSON.stringify({ type: "auth", token }));
              return true;
            },
            sincronizarConvitesDiretos: () => {
              this.#revisaoConvitesDiretos++;
              this.#avisar();
            },
            // 1.4.8c: relê só o que já foi carregado. Uma leitura em curso é
            // trocada por outra, que já enxerga a mudança avisada.
            sincronizarServidores: () => {
              if (this.#servidores.fase !== "vazio") this.carregarServidores();
            },
            sincronizarCanais: (serverId) => {
              this.#revisaoModeracao++;
              this.#avisar();
              const atual = this.#canais;
              if (atual.fase !== "vazio" && (serverId === undefined || atual.serverId === serverId)) {
                this.carregarCanais(atual.serverId);
              }
            },
            sincronizarConvites: () => {
              this.#revisaoConvites++;
              this.#avisar();
            },
            sincronizarDireta: (id) => {
              const atual = this.conversas.estado();
              if (atual.fase !== "vazio" && atual.serverId === DIRETA && (!id || atual.channelId === id)) {
                this.conversas.novidade(DIRETA, atual.channelId);
              }
            },
            sincronizarAmigos: () => this.amizades.novidade(),
            inscrito: ({ serverId, channelId }) => this.conversas.inscrito(serverId, channelId),
            novidade: ({ serverId, channelId }) => this.conversas.novidade(serverId, channelId),
            novidadeDaChamada: ({ serverId, channelId }) => this.conversaDaChamada.novidade(serverId, channelId),
            chatNovo: (aviso) => this.#chatNovo(aviso),
            marcado: (aviso) => this.#chatNovo(aviso, true),
            semAcesso: ({ serverId, channelId }) => this.conversas.perdeuAcesso(serverId, channelId),
            indisponivel: () => this.conversas.indisponivel(),
            // 4003 chega quando o prazo antigo da conexão acaba antes da
            // renovação (computador dormindo). Renova; se acabou de renovar,
            // a recusa é real.
            sessaoRecusada: () => {
              if (this.#podeRenovar() && this.#relogio.agora() - this.#ultimaRenovacao > 30_000) this.#renovar();
              else this.#encerrar("recusada");
            },
            chamada: (evento) => this.chamada?.receber(evento),
            avisar: () => this.#avisar(),
          });
    const tempoReal = this.#tempoReal;
    this.chamada =
      tempoReal === null
        ? null
        : new Chamada({
            enviar: (comando) => tempoReal.enviarChamada(comando),
            turn: async (serverId, channelId) => this.#token ? consultarTurn(this.#token, serverId, channelId) : null,
            criarConexao: (config) => new RTCPeerConnection(config),
            temWebrtc: () => typeof RTCPeerConnection !== "undefined",
            microfone: async (id, ruido) => {
              const fluxo = await navigator.mediaDevices.getUserMedia({
                audio: {
                  ...(id === null ? {} : { deviceId: { exact: id } }),
                  echoCancellation: true,
                  noiseSuppression: ruido !== "desligada",
                  // Sem ganho automático: ele abaixava o microfone quando a pessoa falava alto.
                  autoGainControl: false,
                },
                video: false,
              });
              if (ruido !== "media" && ruido !== "alta") return fluxo;
              try {
                const { filtrarMicrofone } = await import("./filtroDoMicrofone.ts");
                return await filtrarMicrofone(fluxo, ruido);
              } catch (erro) {
                for (const trilha of fluxo.getTracks()) trilha.stop();
                throw erro;
              }
            },
            camera: () =>
              navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
              }),
            // O seletor do sistema deixa a pessoa escolher; "displaySurface" só indica o que mostrar primeiro.
            tela: ({ superficie, som, altura, fps }) =>
              navigator.mediaDevices.getDisplayMedia({
                video: {
                  displaySurface: superficie,
                  frameRate: { ideal: fps ?? 30 },
                  // 16:9 como base; tela de outra proporção encolhe até caber nos dois limites.
                  ...(altura ? { height: { ideal: altura, max: altura }, width: { ideal: Math.round((altura * 16) / 9), max: Math.round((altura * 16) / 9) } } : {}),
                },
                // 2.5b: restrictOwnAudio tira do som capturado o que esta página
                // toca (as vozes da chamada), para quem assiste não se ouvir de volta.
                audio: som
                  ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, restrictOwnAudio: true }
                  : false,
                // Extras do Chromium; os outros navegadores ignoram.
                selfBrowserSurface: "exclude",
                systemAudio: som ? "include" : "exclude",
                monitorTypeSurfaces: superficie === "monitor" ? "include" : "exclude",
              } as DisplayMediaStreamOptions),
            sons: {
              listar: async (serverId) => {
                const r = await this.listarSons(serverId);
                return r?.ok ? r.sons : null;
              },
              baixar: async (serverId, soundId) => {
                const token = this.#token;
                const r = token === null ? null : await baixarSom(token, serverId, soundId);
                return r?.ok ? r.arquivo : null;
              },
              tocar: tocarArquivoDeSom,
            },
            agendar: (acao, ms) => this.#relogio.agendar(acao, ms),
            cancelar: (id) => this.#relogio.cancelar(id),
            avisar: () => this.#avisar(),
          });
    // 2.2d: lembra o microfone, a saída e a supressão de ruído deste computador.
    const preferencias = lerPreferencias();
    void this.chamada?.trocarMicrofone(preferencias.microfone, preferencias.ruido);
    this.chamada?.definirSaida(preferencias.saida);
    this.chamada?.definirVolumeSons(preferencias.volumeSons);
  }

  // Para o React (useSyncExternalStore): funções fixas, sem "this" solto.
  readonly estado = (): EstadoSessao => this.#estado;
  readonly perfil = (): EstadoPerfil => this.#perfil;
  readonly servidores = (): EstadoServidores => this.#servidores;
  readonly bloqueiosConvite = (): BloqueiosConvite => this.#bloqueios;
  readonly canais = (): EstadoCanais => this.#canais;
  readonly naoLidas = (): ReadonlyMap<string, number> => this.#naoLidas;

  readonly silenciados = (): ReadonlySet<string> => this.#silenciados;

  // id: servidor, canal ou amizade. false: não deu para mudar.
  readonly silenciar = async (id: string, ligar: boolean): Promise<boolean> => {
    const r = await this.#comToken((token, s) => silenciar(token, id, ligar, { sinal: s }));
    if (!r?.ok) return false;
    const copia = new Set(this.#silenciados);
    if (ligar) copia.add(id);
    else copia.delete(id);
    this.#silenciados = copia;
    // O que já estava contado some junto.
    if (ligar) this.#naoLidas = new Map([...this.#naoLidas].filter(([chave]) => !chave.replace("@", "").split("/").includes(id)));
    this.#avisar();
    return true;
  };

  #lerSilenciados(): void {
    const listar = this.#listarSilenciados;
    if (!listar) return;
    void this.#comToken((token, s) => listar(token, { sinal: s })).then((r) => {
      if (!r?.ok) return;
      this.#silenciados = new Set(r.ids);
      this.#avisar();
    });
  }

  // Abriu a conversa (ou voltou para a janela com ela aberta).
  readonly marcarLido = (serverId: string | null, channelId: string): void => {
    const chave = `${serverId ?? DIRETA}/${channelId}`;
    if (!this.#naoLidas.has(chave)) return;
    const copia = new Map(this.#naoLidas);
    copia.delete(chave);
    copia.delete(`@${chave}`);
    this.#naoLidas = copia;
    this.#avisar();
  };

  // Mensagem de outra pessoa numa conversa que não está à vista: conta e toca o som.
  // marcado: veio de "chat.mention". Fura o silêncio; sem silêncio, o "chat.new" já contou e tocou.
  #chatNovo({ serverId, channelId, from }: { serverId: string | null; channelId: string; from: string }, marcado = false): void {
    if (from === this.#idDaConta) return;
    const silenciado = this.#silenciados.has(channelId) || (serverId !== null && this.#silenciados.has(serverId));
    if (silenciado && !marcado) return;
    const servidor = serverId ?? DIRETA;
    // Chat de uma chamada aberto por fora dela: não chega "call.message", então este aviso atualiza.
    if (this.chamada?.fase.fase !== "dentro") this.conversaDaChamada.novidade(servidor, channelId);
    const aberta = [this.conversas.estado(), this.conversaDaChamada.estado()].some(
      (e) => e.fase !== "vazio" && e.serverId === servidor && e.channelId === channelId,
    );
    if (aberta && typeof document !== "undefined" && document.visibilityState === "visible") return;
    const chave = `${servidor}/${channelId}`;
    const copia = new Map(this.#naoLidas);
    // "@chave" é o sinal de marcação; a contagem fica na chave normal.
    if (marcado) copia.set(`@${chave}`, 1);
    const contar = !marcado || silenciado;
    if (contar) copia.set(chave, (copia.get(chave) ?? 0) + 1);
    this.#naoLidas = copia;
    this.#avisar();
    if (this.#presenca !== "dnd") {
      const nome = this.#servidores.fase === "pronto" ? this.#servidores.servidores.find((s) => s.id === serverId)?.name : undefined;
      avisarNoSistema(chave, marcado, serverId === null ? null : (nome ?? ""));
    }
    if (!contar) return;
    if (!this.chamada?.surdo) tocarSom("mensagem");
  }
  readonly listarBloqueados = (sinal: AbortSignal) => this.#comToken((token, s) => listarBloqueados(token, { sinal: s }), sinal);

  // Fotos, banner e ícone (1.6b/1.6c) e pessoas do servidor (2.1). null: a
  // sessão acabou no caminho; a tela de login assume.
  readonly enviarImagem = (alvo: AlvoImagem, imagem: Blob, sinal?: AbortSignal) =>
    this.#comToken((token, s) => enviarImagem(token, alvo, imagem, { sinal: s }), sinal);
  readonly removerImagem = (alvo: AlvoImagem, sinal?: AbortSignal) =>
    this.#comToken((token, s) => removerImagem(token, alvo, { sinal: s }), sinal);
  readonly lerPerfilDe = (id: string, sinal?: AbortSignal) =>
    this.#comToken((token, s) => consultarPerfilDe(token, id, { sinal: s }), sinal);
  readonly listarMembros = (serverId: string, sinal?: AbortSignal) =>
    this.#comToken((token, s) => listarMembros(token, serverId, { sinal: s }), sinal);
  // Soundboard: sons do servidor (dono e admin enviam; dono, admin e autor apagam).
  readonly listarSons = (serverId: string, sinal?: AbortSignal) =>
    this.#comToken((token, s) => listarSons(token, serverId, { sinal: s }), sinal);
  readonly enviarSom = (serverId: string, arquivo: Blob, nome: string, emoji: string) =>
    this.#comToken((token, sinal) => enviarSom(token, serverId, arquivo, nome, emoji, { sinal }));
  readonly apagarSom = (serverId: string, soundId: string) =>
    this.#comToken((token, sinal) => apagarSom(token, serverId, soundId, { sinal }));
  // Juntos: busca, fila e histórico.
  readonly buscarNoYoutube = (serverId: string, q: string, musica: boolean) =>
    this.#comToken((token, sinal) => buscarNoYoutube(token, serverId, q, musica, { sinal }));
  readonly lerFilaJuntos = (serverId: string, channelId: string) =>
    this.#comToken((token, sinal) => lerFilaJuntos(token, serverId, channelId, { sinal }));
  readonly mudarFilaJuntos = (serverId: string, channelId: string, acao: AcaoDaFila) =>
    this.#comToken((token, sinal) => mudarFilaJuntos(token, serverId, channelId, acao, { sinal }));
  readonly salvarProgressoJuntos = (serverId: string, video: Parameters<typeof salvarProgressoJuntos>[2]) =>
    this.#comToken((token, sinal) => salvarProgressoJuntos(token, serverId, video, { sinal }));
  // Administração do servidor (admin e dono).
  readonly lerModeracao = (serverId: string, sinal?: AbortSignal) =>
    this.#comToken((token, s) => lerModeracao(token, serverId, { sinal: s }), sinal);
  readonly alterarMembro = (serverId: string, userId: string, mudanca: MudancaDeMembro) =>
    this.#comToken((token, sinal) => alterarMembro(token, serverId, userId, mudanca, { sinal }));
  readonly expulsarMembro = (serverId: string, userId: string) =>
    this.#comToken((token, sinal) => expulsarMembro(token, serverId, userId, { sinal }));
  readonly listarBanidos = (serverId: string, sinal?: AbortSignal) =>
    this.#comToken((token, s) => listarBanidos(token, serverId, { sinal: s }), sinal);
  readonly mudarBanimento = (serverId: string, userId: string, banir: boolean) =>
    this.#comToken((token, sinal) => mudarBanimento(token, serverId, userId, banir, { sinal }));
  // Apagar e sair: a lista é relida mesmo se a resposta se perdeu.
  readonly apagarCanal = async (serverId: string, channelId: string) => {
    const r = await this.#comToken((token, sinal) => apagarCanal(token, serverId, channelId, { sinal }));
    if (this.#canais.fase !== "vazio" && this.#canais.serverId === serverId) this.carregarCanais(serverId);
    return r;
  };
  readonly apagarServidor = async (serverId: string) => {
    const r = await this.#comToken((token, sinal) => apagarServidor(token, serverId, { sinal }));
    this.carregarServidores();
    return r;
  };
  readonly sairDoServidor = async (serverId: string) => {
    const eu = this.#idDaConta;
    if (eu === null) return null;
    const r = await this.#comToken((token, sinal) => expulsarMembro(token, serverId, eu, { sinal }));
    this.carregarServidores();
    return r;
  };
  readonly baixarMeusDados = () => this.#comToken((token, sinal) => baixarMeusDados(token, { sinal }));
  // GIFs e anexos do chat.
  readonly pesquisarGifs = (q: string, sinal?: AbortSignal) => this.#comToken((token, s) => pesquisarGifs(token, q, { sinal: s }), sinal);
  readonly favoritosGif = (sinal?: AbortSignal) => this.#comToken((token, s) => listarFavoritosGif(token, { sinal: s }), sinal);
  readonly favoritarGif = (gif: Gif) => this.#comToken((token, s) => favoritarGif(token, gif, { sinal: s }));
  readonly desfavoritarGif = (id: string) => this.#comToken((token, s) => desfavoritarGif(token, id, { sinal: s }));
  readonly baixarAnexo = (anexo: Parameters<typeof baixarAnexo>[1], sinal: AbortSignal) =>
    this.#comToken((token, s) => baixarAnexo(token, anexo, { sinal: s }), sinal);
  readonly enviarAnexo = (arquivo: File, sinal?: AbortSignal) => this.#comToken((token, s) => enviarAnexo(token, arquivo, { sinal: s }), sinal);
  // Muda a cada novidade da chamada (snapshot do React).
  readonly versaoDaChamada = (): number => this.chamada?.versao() ?? 0;

  readonly alterarContato = async (id: string, acao: AcaoContato) => {
    const resultado = await this.#comToken((token, sinal) => alterarContato(token, id, acao, { sinal }));
    this.amizades.novidade();
    return resultado;
  };

  #presenca: Presenca = "online";
  readonly definirPresenca = (estado: Presenca): void => {
    this.#presenca = estado;
    if (this.#token !== null) this.#tempoReal?.definirPresenca(estado);
  };

  readonly tempoReal = (): EstadoTempoReal => this.#tempoReal?.estado() ?? DESLIGADO;

  // "Reconectar": tenta agora, cancelando a espera da tentativa automática.
  reconectarTempoReal(): void {
    if (this.#token !== null && this.#confirmada() && !this.#venceu()) this.#tempoReal?.reconectar();
  }

  readonly assinar = (ouvinte: () => void): (() => void) => {
    this.#ouvintes.add(ouvinte);
    return () => this.#ouvintes.delete(ouvinte);
  };

  // Só para os testes e para o relatório: o prazo nunca muda depois do login.
  get expiraEm(): number | null {
    return this.#token === null ? null : this.#expiraEm;
  }

  // Login aceito: guarda o token na memória, marca o prazo e confirma no servidor.
  iniciar(sessao: SessaoDoLogin, restaurado?: string): void {
    this.#limpar(); // uma sessão anterior (outra conta) deixa de valer aqui
    this.#token = sessao.token;
    this.#idDaConta = sessao.usuario.id;
    this.#expiraEm = sessao.expiraEm;
    this.#codigo = sessao.renovacao ?? null;
    this.#login = restaurado ?? crypto.randomUUID();
    if (!restaurado && this.#codigo) this.#cofre.gravar({ codigo: this.#codigo, login: this.#login });
    this.#loginPersistido = this.#cofre.ler()?.login === this.#login;
    this.#bloqueios = this.#bloqueiosPorConta.get(sessao.usuario.id) ?? SEM_BLOQUEIO;
    this.#agendarFim();
    if (this.#venceu()) {
      this.#vencido();
      return;
    }
    this.#confirmar(null);
  }

  // Botão "Tentar novamente" depois de uma falha temporária.
  tentarNovamente(): void {
    if (this.#estado.fase !== "falha") return;
    if (this.#token === null) this.restaurar();
    else this.retomar();
  }

  // 1.8: ao abrir o app, entra sozinho se o cofre guardou um código.
  // false: nada a restaurar (o login aparece).
  restaurar(): boolean {
    if (this.#token !== null || this.#renovacao !== null || !this.#podeRenovar()) return false;
    this.#mudar({ fase: "verificando", usuario: null });
    this.#renovar();
    return true;
  }

  // A janela voltou a ter foco ou ficou visível (inclusive depois de o
  // computador dormir): o prazo local sempre tem prioridade sobre o intervalo.
  retomar(): void {
    if (this.#token === null) return;
    if (this.#venceu()) {
      this.#vencido();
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

  // Lê o perfil de novo: "Tentar novamente" ou "Consultar situação" depois de
  // um envio sem resposta. Só com a sessão confirmada e sem envio pendente.
  carregarPerfil(): void {
    const token = this.#token;
    const estado = this.#estado;
    const confirmada = estado.fase === "ativa" || (estado.fase === "verificando" && estado.usuario !== null);
    if (token === null || !confirmada) return;
    if (this.#venceu()) {
      this.#vencido();
      return;
    }
    if (this.#leituraPerfil !== null || this.#envioPerfil !== null) return;

    const geracao = this.#geracao;
    const versao = ++this.#versaoPerfil;
    const controlador = new AbortController();
    this.#leituraPerfil = controlador;
    this.#mudarPerfil({ fase: "carregando" });

    this.#consultarPerfil(token, { sinal: controlador.signal })
      .catch((): ResultadoPerfil => SEM_CONEXAO)
      .then((resultado) => {
        if (geracao !== this.#geracao || versao !== this.#versaoPerfil || controlador.signal.aborted) return;
        this.#leituraPerfil = null;
        if (this.#venceu()) {
          this.#vencido();
          return;
        }
        if (resultado.ok) {
          this.#aceitarPerfil(resultado.perfil);
          return;
        }
        if (resultado.falha.tipo === "sessao-invalida") {
          this.#encerrar("recusada");
          return;
        }
        this.#mudarPerfil({ fase: "falha" });
      });
  }

  // Lê a lista de servidores da conta confirmada. Uma leitura nova cancela a
  // anterior; respostas antigas são ignoradas. Sem polling.
  carregarServidores(): void {
    const token = this.#token;
    const listar = this.#listar;
    if (token === null || listar === null || !this.#confirmada()) return;
    if (this.#venceu()) {
      this.#vencido();
      return;
    }
    this.#leituraServidores?.abort();
    const geracao = this.#geracao;
    const versao = ++this.#versaoServidores;
    const controlador = new AbortController();
    this.#leituraServidores = controlador;
    // Com lista pronta, ela continua na tela até a nova chegar.
    if (this.#servidores.fase !== "pronto") this.#mudarServidores({ fase: "carregando" });

    listar(token, { sinal: controlador.signal })
      .catch((): ResultadoServidores => SEM_CONEXAO)
      .then((resultado) => {
        if (geracao !== this.#geracao || versao !== this.#versaoServidores || controlador.signal.aborted) return;
        this.#leituraServidores = null;
        if (this.#venceu()) {
          this.#vencido();
          return;
        }
        if (resultado.ok) {
          this.#mudarServidores({ fase: "pronto", servidores: resultado.servidores });
          return;
        }
        if (resultado.falha.tipo === "sessao-invalida") {
          this.#encerrar("recusada");
          return;
        }
        this.#mudarServidores({ fase: "falha" });
      });
  }

  // Cria um servidor com o nome já validado pela tela. Nunca repete o envio.
  // Em sucesso, o servidor entra na lista e cancela leituras antigas.
  async criarServidor(nome: string): Promise<ResultadoCriarServidor> {
    const token = this.#token;
    const criar = this.#criar;
    if (token === null) return { tipo: "encerrada" };
    if (criar === null) return { tipo: "recusado" };
    if (this.#venceu()) {
      this.#vencido();
      return { tipo: "encerrada" };
    }
    if (this.#envioServidor !== null) return { tipo: "ocupado" };

    const geracao = this.#geracao;
    const controlador = new AbortController();
    this.#envioServidor = controlador;
    const resultado = await criar(token, nome, { sinal: controlador.signal }).catch((): ResultadoServidor => SEM_CONEXAO);
    // Saída, prazo ou outra conta durante o envio: nada é mostrado.
    if (geracao !== this.#geracao) return { tipo: "encerrada" };
    this.#envioServidor = null;
    if (this.#venceu()) {
      this.#vencido();
      return { tipo: "encerrada" };
    }
    if (resultado.ok) {
      this.#versaoServidores++;
      this.#leituraServidores?.abort();
      this.#leituraServidores = null;
      const atual = this.#servidores.fase === "pronto" ? this.#servidores.servidores : null;
      this.#mudarServidores({ fase: "pronto", servidores: inserirServidor(atual ?? [], resultado.servidor) });
      // Sem lista carregada, a lista completa vem numa leitura nova.
      if (atual === null) this.carregarServidores();
      return { tipo: "criado", servidor: resultado.servidor };
    }
    switch (resultado.falha.tipo) {
      case "cota":
        return { tipo: "restricao", mensagem: "Limite de 50 servidores por dono atingido." };
      case "sessao-invalida":
        this.#encerrar("recusada");
        return { tipo: "encerrada" };
      case "dados-invalidos":
      case "grande-demais":
      case "formato-recusado":
        return { tipo: "recusado" };
      case "limite":
        return { tipo: "restricao", mensagem: resultado.falha.segundos
          ? `Muitas tentativas. Aguarde ${resultado.falha.segundos} segundos.`
          : "Muitas tentativas. Tente mais tarde." };
      case "cancelado":
        return { tipo: "encerrada" };
      default:
        // Sem resposta confiável: o servidor pode ter criado a comunidade.
        return { tipo: "incerto" };
    }
  }

  // ── Convites (1.2.4) ───────────────────────────────────────────────────
  // A tela ignora leituras antigas (cada painel numera as suas).
  async listarConvites(serverId: string): Promise<ResultadoListarConvites> {
    const listar = this.#listarConvites;
    if (listar === null) return { tipo: "falha" };
    const resultado = await this.#comToken((token, sinal) => listar(token, serverId, { sinal }));
    if (resultado === null) return { tipo: "encerrada" };
    if (resultado.ok) return { tipo: "lista", convites: resultado.convites };
    return resultado.falha.tipo === "nao-encontrado" ? { tipo: "nao-encontrado" } : { tipo: "falha" };
  }

  async gerarConvite(serverId: string): Promise<ResultadoGerarConvite> {
    const gerar = this.#gerarConvite;
    if (gerar === null) return { tipo: "recusado" };
    const resultado = await this.#enviar("geracao", (token, sinal) => gerar(token, serverId, { sinal }));
    if (resultado === "bloqueado") return { tipo: "limite", ate: this.#bloqueios.geracao };
    if (typeof resultado === "string") return { tipo: resultado };
    if (resultado.ok) return { tipo: "gerado", convite: resultado.convite };
    if (resultado.falha.tipo === "nao-encontrado") return { tipo: "nao-encontrado" };
    return this.#falhaDeEnvio("geracao", resultado.falha);
  }

  async convidarAmigo(serverId: string, recipientId: string): Promise<
    Exclude<ResultadoGerarConvite, { tipo: "gerado" }> | { tipo: "criado" }
  > {
    const resultado = await this.#enviar("geracao", (token, sinal) => gerarConviteDireto(token, serverId, recipientId, { sinal }));
    if (resultado === "bloqueado") return { tipo: "limite", ate: this.#bloqueios.geracao };
    if (typeof resultado === "string") return { tipo: resultado };
    if (resultado.ok) return { tipo: "criado" };
    if (resultado.falha.tipo === "nao-encontrado") return { tipo: "nao-encontrado" };
    return this.#falhaDeEnvio("geracao", resultado.falha);
  }

  listarAmigosParaConvite(sinal: AbortSignal) {
    return this.#comToken((token, s) => buscarAmigos(token, { sinal: s }), sinal);
  }

  async revogarConvite(serverId: string, inviteId: string): Promise<ResultadoRevogarConvite> {
    const revogar = this.#revogarConvite;
    if (revogar === null) return { tipo: "recusado" };
    const resultado = await this.#enviar("revogacao", (token, sinal) => revogar(token, serverId, inviteId, { sinal }));
    if (resultado === "bloqueado") return { tipo: "ocupado" }; // revogar nunca fica bloqueado aqui
    if (typeof resultado === "string") return { tipo: resultado };
    if (resultado.ok) return { tipo: "revogado" };
    if (resultado.falha.tipo === "nao-encontrado") return { tipo: "nao-encontrado" };
    return this.#falhaDeEnvio(null, resultado.falha);
  }

  // Entra com um código colado pela pessoa. Em sucesso, o servidor entra na
  // lista (uma vez por UUID) e leituras antigas da lista são ignoradas.
  async entrarComConvite(codigo: string): Promise<ResultadoEntrarComConvite> {
    const aceitar = this.#aceitarConvite;
    if (aceitar === null) return { tipo: "recusado" };
    return this.#entrarPorConvite((token, sinal) => aceitar(token, codigo, { sinal }));
  }

  readonly revisaoConvitesDiretos = () => this.#revisaoConvitesDiretos;
  readonly revisaoConvites = () => this.#revisaoConvites;
  readonly revisaoModeracao = () => this.#revisaoModeracao;

  readonly listarConvitesDaDm = (amizade: string, sinal: AbortSignal) =>
    this.#comToken((token, s) => listarConvitesDiretos(token, amizade, { sinal: s }), sinal);

  readonly entrarComConviteDireto = (id: string) =>
    this.#entrarPorConvite((token, sinal) => aceitarConviteDireto(token, id, { sinal }));

  async #entrarPorConvite(chamar: (token: string, sinal: AbortSignal) => Promise<ResultadoServidor>): Promise<ResultadoEntrarComConvite> {
    const resultado = await this.#enviar("entrada", chamar);
    if (resultado === "bloqueado") return { tipo: "limite", ate: this.#bloqueios.entrada };
    if (typeof resultado === "string") return { tipo: resultado };
    if (resultado.ok) {
      const atual = this.#servidores.fase === "pronto" ? this.#servidores.servidores : null;
      const jaParticipava = atual?.some((servidor) => servidor.id === resultado.servidor.id) ?? false;
      this.#versaoServidores++;
      this.#leituraServidores?.abort();
      this.#leituraServidores = null;
      this.#mudarServidores({ fase: "pronto", servidores: inserirServidor(atual ?? [], resultado.servidor) });
      if (atual === null) this.carregarServidores();
      return { tipo: "entrou", servidor: resultado.servidor, jaParticipava };
    }
    if (resultado.falha.tipo === "nao-encontrado") return { tipo: "invalido" };
    return this.#falhaDeEnvio("entrada", resultado.falha);
  }

  // ── Canais de texto (1.3.2) ────────────────────────────────────────────
  // Abrir um servidor: uma leitura só, se a lista atual não for dele.
  abrirCanais(serverId: string): void {
    if (this.#canais.fase !== "vazio" && this.#canais.serverId === serverId) return;
    this.carregarCanais(serverId);
  }

  // Nenhum servidor aberto: apaga a lista e ignora leituras pendentes.
  fecharCanais(): void {
    this.#versaoCanais++;
    if (this.#canais.fase !== "vazio") this.#mudarCanais(CANAIS_VAZIO);
  }

  // Lê (ou atualiza, com o botão) os canais do servidor. Sem polling.
  carregarCanais(serverId: string): void {
    const listar = this.#listarCanais;
    if (listar === null || this.#token === null || !this.#confirmada()) return;
    const versao = ++this.#versaoCanais;
    const atual = this.#canais;
    const incerto = this.#canaisIncertos.has(serverId);
    // Atualizar o mesmo servidor mantém a lista na tela; trocar apaga a anterior.
    if (atual.fase === "pronto" && atual.serverId === serverId) this.#mudarCanais({ ...atual, lendo: true });
    else this.#mudarCanais({ fase: "carregando", serverId, incerto });

    void this.#comToken((token, sinal) => listar(token, serverId, { sinal })).then((resultado) => {
      if (resultado === null || versao !== this.#versaoCanais) return;
      if (resultado.ok) {
        this.#canaisIncertos.delete(serverId);
        this.#mudarCanais({ fase: "pronto", serverId, canais: resultado.canais, lendo: false, incerto: false });
      } else if (resultado.falha.tipo === "nao-encontrado") {
        this.#mudarCanais({ fase: "sem-acesso", serverId, incerto });
      } else {
        this.#mudarCanais({ fase: "falha", serverId, incerto });
      }
    });
  }

  // Cria um canal com o nome já validado pela tela. Nunca repete o envio. Em
  // sucesso o canal entra uma vez na lista e leituras antigas são ignoradas.
  async criarCanal(serverId: string, nome: string, tipo: TipoCanal = "text"): Promise<ResultadoCriarCanal> {
    const criar = this.#criarCanal;
    if (criar === null) return { tipo: "recusado" };
    if (this.#canaisIncertos.has(serverId)) return { tipo: "incerto" };
    const resultado = await this.#enviar("canal", (token, sinal) => tipo === "text" ? criar(token, serverId, nome, { sinal }) : criar(token, serverId, nome, { sinal }, tipo));
    if (resultado === "bloqueado") return { tipo: "ocupado" }; // criar canal nunca fica bloqueado aqui
    if (typeof resultado === "string") return { tipo: resultado };
    const atual = this.#canais;
    const aberto = atual.fase !== "vazio" && atual.serverId === serverId;
    if (resultado.ok) {
      if (aberto) {
        this.#versaoCanais++;
        const lista = atual.fase === "pronto" ? atual.canais : [];
        this.#mudarCanais({ fase: "pronto", serverId, canais: inserirServidor(lista, resultado.canal), lendo: false, incerto: false });
        // Sem lista carregada, a lista completa vem numa leitura nova.
        if (atual.fase !== "pronto") this.carregarCanais(serverId);
      }
      return { tipo: "criado", canal: resultado.canal };
    }
    switch (resultado.falha.tipo) {
      case "cota":
        return { tipo: "restricao", mensagem: "Limite de 200 canais por servidor atingido." };
      case "nome-indisponivel":
        return { tipo: "conflito" };
      case "nao-encontrado":
        if (aberto) {
          this.#versaoCanais++;
          this.#mudarCanais({ fase: "sem-acesso", serverId, incerto: false });
        }
        return { tipo: "nao-encontrado" };
      case "dados-invalidos":
      case "grande-demais":
      case "formato-recusado":
        return { tipo: "recusado" };
      case "limite":
        return { tipo: "restricao", mensagem: resultado.falha.segundos
          ? `Muitas tentativas. Aguarde ${resultado.falha.segundos} segundos.`
          : "Muitas tentativas. Tente mais tarde." };
      default:
        // Sem resposta confiável: o canal pode ter sido criado.
        this.#canaisIncertos.add(serverId);
        if (aberto) this.#mudarCanais({ ...atual, incerto: true });
        return { tipo: "incerto" };
    }
  }

  // Troca o nome de um canal (só o dono). Devolve null em sucesso ou o aviso
  // para a pessoa. Em sucesso, o canal muda na lista aberta na hora.
  async renomearCanal(serverId: string, channelId: string, nome: string): Promise<string | null> {
    const renomear = this.#renomearCanal;
    if (renomear === null) return "Não foi possível renomear agora.";
    const resultado = await this.#enviar("canal", (token, sinal) => renomear(token, serverId, channelId, nome, { sinal }));
    if (resultado === "ocupado" || resultado === "bloqueado") return "Aguarde a alteração anterior terminar.";
    if (resultado === "encerrada") return null; // a tela de login assume
    if (typeof resultado === "string") return "Não foi possível renomear agora.";
    if (resultado.ok) {
      const atual = this.#canais;
      if (atual.fase === "pronto" && atual.serverId === serverId) {
        this.#versaoCanais++;
        const canais = atual.canais.map((canal) => (canal.id === channelId ? resultado.canal : canal));
        this.#mudarCanais({ ...atual, canais });
      }
      return null;
    }
    switch (resultado.falha.tipo) {
      case "nome-indisponivel":
        return "Já existe um canal com esse nome neste servidor.";
      case "nao-encontrado":
        this.carregarCanais(serverId);
        return "Canal indisponível ou sem permissão. A lista foi atualizada.";
      case "limite":
        return "Muitas tentativas. Aguarde um pouco.";
      case "dados-invalidos":
      case "formato-recusado":
        return "O servidor não aceitou este nome. Confira o texto e tente de novo.";
      default:
        // Sem resposta confiável: a lista nova diz se o nome mudou.
        this.carregarCanais(serverId);
        return "Não foi possível confirmar a troca do nome. A lista foi atualizada.";
    }
  }

  async excluirConta(senha: string): Promise<string> {
    const excluir = this.#excluir;
    if (!excluir) return "Exclusão indisponível.";
    const geracao = this.#geracao;
    const r = await this.#enviar("exclusao", (token, sinal) => excluir(token, senha, { sinal }));
    if (geracao !== this.#geracao || typeof r === "string") return "Operação indisponível.";
    if (r.ok) {
      this.#encerrar("excluida");
      return "";
    }
    if (r.falha.tipo === "credenciais") return "Senha incorreta.";
    if (r.falha.tipo === "propriedade") return "Sua senha mudou durante a exclusão. Entre de novo e tente outra vez. Nada foi apagado.";
    if (r.falha.tipo === "limite") return "Muitas tentativas. Aguarde 15 minutos.";
    return "Exclusão não confirmada. Verifique se ainda consegue entrar antes de tentar de novo.";
  }

  // Troca a senha. "" deu certo; senão, o aviso para a pessoa. Espera uma
  // renovação em curso e segura as próximas: a troca apaga todos os códigos.
  async trocarSenha(atual: string, nova: string): Promise<string> {
    const geracao = this.#geracao;
    const login = this.#login;
    return this.#exclusivo(async () => {
      const r = await this.#enviar("senha", (token, sinal) => trocarSenha(token, atual, nova, { sinal }));
      if (geracao !== this.#geracao || typeof r === "string") return "Não foi possível trocar a senha agora. Tente de novo.";
      if (r.ok) {
        const { token, expiraEm, renovacao, usuario } = r.sessao;
        if (usuario.id !== this.#idDaConta) return "Não foi possível trocar a senha agora. Tente de novo.";
        this.#token = token;
        this.#expiraEm = expiraEm;
        this.#codigo = renovacao ?? null;
        this.#ultimaRenovacao = this.#relogio.agora();
        if (renovacao && login !== null && this.#cofre.ler()?.login === login) this.#cofre.gravar({ codigo: renovacao, login });
        if (this.#temporizador !== null) this.#relogio.cancelar(this.#temporizador);
        this.#agendarFim();
        this.#tempoReal?.renovar(token);
        return "";
      }
      switch (r.falha.tipo) {
        case "credenciais":
          return "A senha atual está incorreta.";
        case "dados-invalidos":
          return "A senha nova deve ter de 8 a 128 caracteres.";
        case "limite":
          return "Muitas tentativas. Aguarde 15 minutos.";
        default:
          return "Não foi possível confirmar a troca. Saia e entre com a senha nova; se não der, use a antiga.";
      }
    });
  }

  // Um envio de cada tipo por vez, sem repetir, e nada durante um bloqueio 429.
  async #enviar<R extends RespostaApi>(
    tipo: Envio,
    chamar: (token: string, sinal: AbortSignal) => Promise<R>,
  ): Promise<R | "ocupado" | "encerrada" | "bloqueado"> {
    if (this.#enviando.has(tipo)) return "ocupado";
    const bloqueio = tipo === "geracao" || tipo === "entrada" ? this.#bloqueios[tipo] : null;
    if (bloqueio !== null && bloqueio > this.#relogio.agora()) return "bloqueado";
    this.#enviando.add(tipo);
    const geracao = this.#geracao;
    try {
      return (await this.#comToken(chamar)) ?? "encerrada";
    } finally {
      // Depois de sair ou trocar de conta, #limpar já esvaziou a lista.
      if (geracao === this.#geracao) this.#enviando.delete(tipo);
    }
  }

  // Chama a API com o token atual. null: a sessão acabou, mudou ou foi recusada
  // no caminho, ou "externo" cancelou o pedido (leitura obsoleta).
  async #comToken<R extends RespostaApi>(
    chamar: (token: string, sinal: AbortSignal) => Promise<R>,
    externo?: AbortSignal,
  ): Promise<R | null> {
    const token = this.#token;
    if (token === null || !this.#confirmada()) return null;
    if (this.#venceu()) {
      this.#vencido();
      return null;
    }
    const geracao = this.#geracao;
    const controlador = new AbortController();
    const cancelar = () => controlador.abort();
    externo?.addEventListener("abort", cancelar, { once: true });
    this.#pedidosConvite.add(controlador);
    const resultado = await chamar(token, controlador.signal).catch((): R => SEM_CONEXAO as unknown as R);
    this.#pedidosConvite.delete(controlador);
    externo?.removeEventListener("abort", cancelar);
    if (geracao !== this.#geracao) return null;
    if (this.#venceu()) {
      this.#vencido();
      return null;
    }
    if (!resultado.ok && resultado.falha.tipo === "sessao-invalida") {
      this.#encerrar("recusada");
      return null;
    }
    if (!resultado.ok && resultado.falha.tipo === "cancelado") return null;
    return resultado;
  }

  // 429 vira bloqueio da operação (se houver Retry-After); 4xx de dados, recusa;
  // o resto não tem resposta confiável: pode ter sido aplicado.
  #falhaDeEnvio(tipo: Exclude<Envio, "revogacao"> | null, falha: Falha): { tipo: "limite"; ate: number | null } | { tipo: "recusado" } | { tipo: "incerto" } {
    switch (falha.tipo) {
      case "limite": {
        const ate = falha.segundos === null ? null : this.#relogio.agora() + falha.segundos * 1000;
        if (tipo !== null && ate !== null && this.#idDaConta !== null) {
          this.#bloqueios = { ...this.#bloqueios, [tipo]: ate };
          this.#bloqueiosPorConta.set(this.#idDaConta, this.#bloqueios);
          this.#avisar();
        }
        return { tipo: "limite", ate };
      }
      case "dados-invalidos":
      case "grande-demais":
      case "formato-recusado":
        return { tipo: "recusado" };
      default:
        return { tipo: "incerto" };
    }
  }

  // Envia só os campos recebidos. Um envio por vez; nada é repetido sozinho.
  async salvarPerfil(campos: AlteracaoPerfil): Promise<ResultadoSalvar> {
    const token = this.#token;
    if (token === null) return { tipo: "encerrada" };
    if (this.#venceu()) {
      this.#vencido();
      return { tipo: "encerrada" };
    }
    if (this.#envioPerfil !== null) return { tipo: "ocupado" };
    const enviar = Object.fromEntries(Object.entries(campos).filter(([, valor]) => valor !== undefined));
    if (Object.keys(enviar).length === 0) return { tipo: "sem-alteracao" };

    // Uma leitura pendente traria dados de antes deste envio: cancela e ignora.
    this.#versaoPerfil++;
    this.#envios++;
    this.#leituraPerfil?.abort();
    this.#leituraPerfil = null;
    const geracao = this.#geracao;
    const controlador = new AbortController();
    this.#envioPerfil = controlador;

    const resultado = await this.#alterarPerfil(token, enviar, { sinal: controlador.signal }).catch(
      (): ResultadoPerfil => SEM_CONEXAO,
    );
    // Saída, prazo ou outra conta durante o envio: nada é mostrado.
    if (geracao !== this.#geracao) return { tipo: "encerrada" };
    this.#envioPerfil = null;
    if (this.#venceu()) {
      this.#vencido();
      return { tipo: "encerrada" };
    }
    if (resultado.ok) {
      this.#versaoPerfil++;
      this.#aceitarPerfil(resultado.perfil);
      return { tipo: "salvo", perfil: resultado.perfil };
    }
    switch (resultado.falha.tipo) {
      case "sessao-invalida":
        this.#encerrar("recusada");
        return { tipo: "encerrada" };
      case "nome-indisponivel":
        return { tipo: "conflito" };
      case "dados-invalidos":
      case "grande-demais":
      case "formato-recusado":
        return { tipo: "recusado" };
      case "limite":
        return { tipo: "restricao", mensagem: resultado.falha.segundos
          ? `Muitas tentativas. Aguarde ${resultado.falha.segundos} segundos.`
          : "Muitas tentativas. Tente mais tarde." };
      default:
        // Sem resposta confiável: o servidor pode ter aplicado a alteração.
        return { tipo: "incerto" };
    }
  }

  // "Sair da conta": a saída local não depende do servidor. Se houver código,
  // a sessão também é apagada lá (sem esperar nem repetir).
  sair(): void {
    if (this.#token === null && this.#estado.fase === "fora") return;
    const salvo = this.#cofre.ler();
    const codigo = salvo && salvo.login === this.#login ? salvo.codigo : this.#codigo;
    if (codigo !== null) this.#sairNoServidor?.(codigo).catch(() => {});
    this.#encerrar("saiu");
  }

  // Uma troca de conta ou saída em outra aba invalida só a sessão local antiga.
  conferirLoginCompartilhado(): void {
    if (this.#loginPersistido && this.#cofre.ler()?.login !== this.#login) this.#encerrar("invalida");
  }

  #podeRenovar(): boolean {
    return this.#renovarApi !== null && (this.#cofre.ler() ?? this.#codigo) !== null;
  }

  // Prazo vencido (ou quase): renova se der; senão, a sessão acaba.
  #vencido(): void {
    if (this.#podeRenovar()) this.#renovar();
    else this.#encerrar("expirou");
  }

  // Troca o código por um token novo. Uma por vez; entre abas, o exclusivo
  // garante que cada uma use o código mais novo do cofre (outra aba pode ter
  // acabado de trocar). Sair durante a troca descarta o resultado.
  #renovar(): void {
    const renovar = this.#renovarApi;
    if (renovar === null || this.#renovacao !== null) return;
    const geracao = this.#geracao;
    const conhecido = this.#codigo;
    const persistido = this.#loginPersistido;
    const login = this.#login ?? this.#cofre.ler()?.login;
    if (!login) return;
    const destino = login === "legado" ? crypto.randomUUID() : login;
    const atual = { descartar: false, controlador: new AbortController() };
    this.#renovacao = atual;
    if (this.#token !== null && this.#venceu() && this.#estado.fase === "ativa") {
      this.#mudar({ fase: "verificando", usuario: this.#estado.usuario });
    }
    void this.#exclusivo(async (): Promise<ResultadoLogin | null> => {
      const salvo = this.#cofre.ler();
      if (salvo ? salvo.login !== login : persistido) return null;
      const codigo = salvo?.codigo ?? conhecido;
      if (codigo === null || atual.descartar) return null;
      const resultado = await renovar(codigo, { sinal: atual.controlador.signal }).catch((): ResultadoLogin => SEM_CONEXAO);
      if (atual.descartar) return resultado;
      // Um login ou uma saída em outra aba durante o pedido tem prioridade.
      const presente = this.#cofre.ler();
      if (presente?.login !== salvo?.login || presente?.codigo !== salvo?.codigo) return null;
      if (resultado.ok) {
        const novo = resultado.sessao.renovacao;
        this.#cofre.gravar(novo ? { login: destino, codigo: novo } : null);
      } else if (resultado.falha.tipo === "sessao-invalida") this.#cofre.gravar(null);
      return resultado;
    })
      .catch((): ResultadoLogin => SEM_CONEXAO)
      .then((resultado) => {
        if (this.#renovacao === atual) this.#renovacao = null;
        if (geracao !== this.#geracao || atual.descartar) return;
        this.#aposRenovar(resultado, destino);
      });
  }

  #aposRenovar(resultado: ResultadoLogin | null, login: string): void {
    if (resultado === null) {
      this.#encerrar("expirou"); // outra aba saiu: o cofre ficou vazio
      return;
    }
    if (resultado.ok) {
      const { sessao } = resultado;
      // Ao abrir o app (restaurar), entra como num login.
      if (this.#idDaConta === null) {
        if (this.#cofre.ler()?.login !== login) {
          this.#encerrar("expirou");
          return;
        }
        this.iniciar(sessao, login);
        return;
      }
      if (sessao.usuario.id !== this.#idDaConta) {
        this.#encerrar("invalida"); // outra aba entrou com outra conta
        return;
      }
      this.#token = sessao.token;
      this.#expiraEm = sessao.expiraEm;
      this.#codigo = sessao.renovacao ?? null;
      this.#ultimaRenovacao = this.#relogio.agora();
      if (this.#temporizador !== null) this.#relogio.cancelar(this.#temporizador);
      this.#agendarFim();
      this.#tempoReal?.renovar(sessao.token);
      if (this.#estado.fase === "ativa") this.#tempoReal?.ligar();
      else this.#confirmar(this.#estado.fase === "verificando" ? this.#estado.usuario : null);
      return;
    }
    if (resultado.falha.tipo === "cancelado") return;
    if (resultado.falha.tipo === "sessao-invalida") {
      this.#encerrar("recusada");
      return;
    }
    // Sem resposta confiável: tenta de novo enquanto o token vale; depois,
    // a tela mostra "Tentar novamente" (e o foco na janela também tenta).
    if (this.#token !== null && !this.#venceu()) {
      if (this.#temporizador !== null) this.#relogio.cancelar(this.#temporizador);
      this.#temporizador = this.#relogio.agendar(() => {
        this.#temporizador = null;
        this.#renovar();
      }, ESPERA_NOVA_RENOVACAO_MS);
      return;
    }
    this.#mudar({ fase: "falha", falha: falhaTemporaria(resultado.falha) ?? "erro-servidor" });
  }

  #confirmar(usuarioAtual: Usuario | null): void {
    const token = this.#token;
    if (token === null || this.#requisicao !== null) return;

    const geracao = this.#geracao;
    const envios = this.#envios;
    const controlador = new AbortController();
    this.#requisicao = controlador;
    this.#mudar({ fase: "verificando", usuario: usuarioAtual });

    this.#consultar(token, { sinal: controlador.signal })
      .catch((): ResultadoConta => ({ ok: false, falha: { tipo: "sem-conexao" } }))
      .then((resultado) => {
        // Resposta de uma sessão que já acabou (saída, prazo, outra conta): ignora.
        if (geracao !== this.#geracao || controlador.signal.aborted) return;
        this.#requisicao = null;
        this.#tratar(resultado, envios !== this.#envios);
      });
  }

  #tratar(resultado: ResultadoConta, perfilMudouDepois: boolean): void {
    // O prazo venceu enquanto esperava: não mostra nada.
    if (this.#venceu()) {
      this.#vencido();
      return;
    }
    if (resultado.ok) {
      // Só aceita a MESMA conta do login.
      if (resultado.usuario.id !== this.#idDaConta) {
        this.#encerrar("invalida");
        return;
      }
      this.#ultimaConfirmacao = this.#relogio.agora();
      const atual = this.#perfil.fase === "pronto" ? this.#perfil.perfil : null;
      // Um envio começou depois desta consulta: o @ dela pode ser o antigo.
      const username = perfilMudouDepois && atual !== null ? atual.username : resultado.usuario.username;
      this.#mudar({ fase: "ativa", usuario: { ...resultado.usuario, username } });
      // Primeira confirmação, leitura que falhou ou @ trocado em outro lugar.
      if (this.#perfil.fase === "vazio" || this.#perfil.fase === "falha" || (atual !== null && atual.username !== username)) {
        this.carregarPerfil();
      }
      if (this.#servidores.fase === "vazio" || this.#servidores.fase === "falha") {
        this.carregarServidores();
        this.#lerSilenciados();
      }
      // Uma conexão por sessão. Só liga se estiver desligado: foco e retomada
      // não criam tentativas além das agendadas pela reconexão.
      this.#tempoReal?.ligar();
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

  // Com código de renovação, o alvo é um pouco antes do fim do token.
  #agendarFim(): void {
    const antecedencia = this.#podeRenovar() ? ANTECEDENCIA_RENOVACAO_MS : 0;
    const restante = this.#expiraEm - antecedencia - this.#relogio.agora();
    this.#temporizador = this.#relogio.agendar(
      () => {
        this.#temporizador = null;
        // Um temporizador pode disparar um pouco antes (ou ter sido dividido):
        // confere de novo no relógio antes de encerrar.
        if (this.#relogio.agora() >= this.#expiraEm - antecedencia) this.#vencido();
        else this.#agendarFim();
      },
      Math.min(Math.max(restante, 0), ESPERA_MAXIMA_MS),
    );
  }

  // Perfil confirmado pelo servidor. O @ da sessão acompanha, sem novo login.
  #aceitarPerfil(perfil: Perfil): void {
    this.#perfil = { fase: "pronto", perfil };
    const estado = this.#estado;
    if ((estado.fase === "ativa" || estado.fase === "verificando") && estado.usuario !== null && estado.usuario.username !== perfil.username) {
      this.#mudar({ ...estado, usuario: { ...estado.usuario, username: perfil.username } });
      return;
    }
    this.#avisar();
  }

  #mudarPerfil(perfil: EstadoPerfil): void {
    this.#perfil = perfil;
    this.#avisar();
  }

  #mudarCanais(canais: EstadoCanais): void {
    this.#canais = canais;
    this.#avisar();
  }

  #mudarServidores(servidores: EstadoServidores): void {
    this.#servidores = servidores;
    this.#avisar();
  }

  #confirmada(): boolean {
    const estado = this.#estado;
    return estado.fase === "ativa" || (estado.fase === "verificando" && estado.usuario !== null);
  }

  #venceu(): boolean {
    return this.#relogio.agora() >= this.#expiraEm;
  }

  #encerrar(motivo: MotivoFim): void {
    // Sair e excluir esquecem o login de vez. Nos outros motivos, só o código
    // desta janela: outra aba pode ter acabado de entrar com um novo.
    const guardado = this.#cofre.ler();
    if (guardado && guardado.login === this.#login &&
      (motivo === "saiu" || motivo === "excluida" || guardado.codigo === this.#codigo)) this.#cofre.gravar(null);
    // Solta o microfone e as conexões antes de fechar o /ws.
    this.chamada?.sair();
    if (this.#renovacao !== null) {
      this.#renovacao.descartar = true;
      this.#renovacao.controlador.abort();
    }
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
    this.#leituraPerfil?.abort();
    this.#leituraPerfil = null;
    this.#envioPerfil?.abort();
    this.#envioPerfil = null;
    this.#perfil = PERFIL_VAZIO;
    this.#leituraServidores?.abort();
    this.#leituraServidores = null;
    this.#envioServidor?.abort();
    this.#envioServidor = null;
    this.#servidores = SERVIDORES_VAZIO;
    for (const pedido of this.#pedidosConvite) pedido.abort();
    this.#pedidosConvite.clear();
    this.#enviando.clear();
    this.#bloqueios = SEM_BLOQUEIO;
    this.#versaoCanais++;
    this.#canais = CANAIS_VAZIO;
    this.#canaisIncertos.clear();
    this.conversas.limpar();
    this.conversaDaChamada.limpar();
    rascunhos.clear();
    this.#naoLidas = new Map();
    this.#silenciados = new Set();
    this.amizades.limpar();
    this.#tempoReal?.desligar();
    if (this.#temporizador !== null) this.#relogio.cancelar(this.#temporizador);
    this.#temporizador = null;
    this.#token = null;
    this.#idDaConta = null;
    this.#expiraEm = 0;
    this.#ultimaConfirmacao = 0;
    // Uma renovação em andamento termina sozinha e grava o código novo no
    // cofre (o servidor já trocou), mas a geração nova ignora a resposta.
    this.#renovacao = null;
    this.#codigo = null;
    this.#login = null;
    this.#loginPersistido = false;
    this.#ultimaRenovacao = -Infinity;
  }

  #mudar(estado: EstadoSessao): void {
    this.#estado = estado;
    this.#avisar();
  }

  #avisar(): void {
    for (const ouvinte of [...this.#ouvintes]) ouvinte();
  }
}

function falhaTemporaria(falha: Falha): FalhaTemporaria | null {
  if (falha.tipo === "sem-conexao" || falha.tipo === "tempo-esgotado" || falha.tipo === "erro-servidor") {
    return falha.tipo;
  }
  return null;
}
