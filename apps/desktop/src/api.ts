/// <reference types="vite/client" />
// Cliente da API local. Fala só com as rotas de conta (/auth/...), de
// servidores (/servers), de convites (1.2.4), de canais de texto (1.3.2), de
// mensagens (1.3.3b) e de amizades (1.4.2) do servidor deste computador.
//
// Proteções:
// - credenciais só no corpo JSON e o token só no cabeçalho Authorization
//   (nunca na URL); sem cookies, sem cache, sem seguir redirecionamentos e
//   com prazo de 10 segundos;
// - nenhuma nova tentativa automática;
// - nada é registrado em log nem guardado: o token fica só na memória de
//   quem chamou (o gerenciador da sessão);
// - a resposta só é aceita depois de conferido o status e o formato.
//
// Este arquivo só importa as regras puras de @sapazana/shared, para poder ser
// testado sozinho pelo Node.
import {
  FORMATO_USERNAME_CANONICO,
  urlsTurnValidas,
  FORMATO_UUID,
  limparNomeDeExibicao,
  limparNomeDoCanal,
  limparNomeDoServidor,
  problemaNaBio,
  problemaNoNomeDeExibicao,
  problemaNoNomeDoCanal,
  problemaNoNomeDoServidor,
  problemaNoTextoDaMensagem,
  WS_CAMINHO,
  SOM_MAXIMO_BYTES,
  type SomDoServidor,
  gifValido,
  midiaValida,
  type Anexo,
  type Gif,
  type NovaMidia,
  presencaValida,
  type Presenca,
  type Amizade,
  type PessoaAmizade,
  type Reacao,
  type SolicitacaoAmizade,
  type SolicitacoesAmizade,
  type Canal,
  type TipoCanal,
  type Mensagem,
  type NovaMensagem,
  type PaginaMensagens,
  type Credenciais,
  type Perfil,
  type Servidor,
  type Usuario, videoJuntosValido, type ItemDaFila, type VideoJuntos, type VideoTocado } from "@sapazana/shared";

// Credenciais, dados da conta (o id é interno: nunca vai para a tela) e
// perfil têm o mesmo formato no servidor e no app.
export type {
  Amizade,
  Canal,
  TipoCanal,
  Credenciais,
  Anexo,
  Gif,
  Mensagem,
  NovaMidia,
  NovaMensagem,
  PaginaMensagens,
  Perfil,
  PessoaAmizade,
  Reacao,
  Servidor,
  SolicitacaoAmizade,
  SolicitacoesAmizade,
  Usuario,
};

const API_LOCAL = "http://127.0.0.1:3000";

// Endereço da API publicado (VITE_API_URL na hora do build). Só aceita uma
// origem https exata; qualquer outro valor mantém a API local.
export function baseDaApi(configurado: string | undefined): string {
  try {
    if (configurado !== undefined) {
      const url = new URL(configurado);
      if (url.protocol === "https:" && url.origin === configurado) return configurado;
    }
  } catch {
    // valor inválido: usa a API local
  }
  return API_LOCAL;
}

// O optional chaining existe porque os testes rodam no Node, sem Vite.
export const BASE_API = baseDaApi(import.meta.env?.VITE_API_URL);
export const PRAZO_MS = 10_000;
// Avisos em tempo real (1.3.4b): mesmo endereço, sem nada na URL além do caminho.
export const URL_TEMPO_REAL = `${BASE_API.replace(/^http/, "ws")}${WS_CAMINHO}`;

// O que o login deixa para a sessão: o token, o prazo ABSOLUTO (em ms do
// relógio local, contado a partir do momento do envio) e a conta.
export interface SessaoDoLogin {
  token: string;
  expiraEm: number;
  usuario: Usuario;
  // 1.8: código de renovação (troca por um token novo antes do prazo).
  renovacao?: string;
}

export type Falha =
  | { tipo: "propriedade" }
  | { tipo: "cota" }
  | { tipo: "credenciais" } // 401 no login
  | { tipo: "sessao-invalida" } // 401 no /auth/me
  | { tipo: "nome-indisponivel" } // 409 no cadastro, na troca do @ ou no nome do canal
  | { tipo: "conflito" } // 409 no envio de mensagem: clientMessageId já usado com outro texto
  | { tipo: "dados-invalidos" } // 400
  | { tipo: "grande-demais" } // 413
  | { tipo: "formato-recusado" } // 415
  | { tipo: "limite"; segundos: number | null } // 429 (+ Retry-After, se válido)
  | { tipo: "nao-encontrado" } // 404 nas rotas de convite e de canais
  | { tipo: "erro-servidor" } // 5xx
  | { tipo: "resposta-inesperada" }
  | { tipo: "tempo-esgotado" }
  | { tipo: "sem-conexao" }
  | { tipo: "cancelado" };

export type Resultado = { ok: true; username: string } | { ok: false; falha: Falha };
export type ResultadoLogin = { ok: true; sessao: SessaoDoLogin } | { ok: false; falha: Falha };
export type ResultadoConta = { ok: true; usuario: Usuario } | { ok: false; falha: Falha };
export type ResultadoPerfil = { ok: true; perfil: Perfil } | { ok: false; falha: Falha };
export type ResultadoServidores = { ok: true; servidores: Servidor[] } | { ok: false; falha: Falha };
export type ResultadoServidor = { ok: true; servidor: Servidor } | { ok: false; falha: Falha };

// Convite ativo, como a lista devolve: nunca traz o código.
export interface Convite {
  recipientId?: string;
  id: string;
  createdAt: string;
  expiresAt: string;
}
// Só a criação devolve o código, e só uma vez.
export interface ConviteCriado extends Convite {
  code: string;
}
export type ResultadoConvites = { ok: true; convites: Convite[] } | { ok: false; falha: Falha };
export type ResultadoConviteCriado = { ok: true; convite: ConviteCriado } | { ok: false; falha: Falha };
export type ResultadoRevogacao = { ok: true } | { ok: false; falha: Falha };
export type ResultadoCanais = { ok: true; canais: Canal[] } | { ok: false; falha: Falha };
export type ResultadoCanal = { ok: true; canal: Canal } | { ok: false; falha: Falha };
export type ResultadoMensagens = { ok: true; pagina: PaginaMensagens } | { ok: false; falha: Falha };
// criada: 201 (primeira gravação) ou 200 (repetição do mesmo clientMessageId).
// Marcador interno de conversa privada. Nunca integra uma URL ou um evento.
export const DIRETA = "dm";
export type ResultadoEnvioMensagem = { ok: true; mensagem: Mensagem; criada: boolean } | { ok: false; falha: Falha };
export type ResultadoAmigos = { ok: true; amigos: Amizade[] } | { ok: false; falha: Falha };
export type ResultadoSolicitacoes = { ok: true; solicitacoes: SolicitacoesAmizade } | { ok: false; falha: Falha };
export type ResultadoSolicitacaoCriada = { ok: true; solicitacao: SolicitacaoAmizade } | { ok: false; falha: Falha };
export type AcaoAmizade = "accept" | "decline" | "cancel";

// Só os campos que mudaram. Nunca vai vazio nem com o id da conta.
export type AlteracaoPerfil = Partial<Perfil>;

export interface Opcoes {
  // Cancela a requisição (por exemplo, quando a tela é fechada).
  sinal?: AbortSignal;
  // Só para os testes: troca o fetch, o prazo e o relógio.
  buscar?: typeof fetch;
  prazoMs?: number;
  agora?: () => number;
}

// randomBytes(24) em base64url, como o servidor gera.
export const FORMATO_CODIGO_CONVITE = /^[A-Za-z0-9_-]{32}$/;

const FORMATO_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
// randomBytes(32) em base64url, como o servidor gera.
export const FORMATO_RENOVACAO = /^[A-Za-z0-9_-]{43}$/;
// Data em ISO 8601 com fuso UTC, como o servidor grava (toISOString).
const FORMATO_DATA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const SO_SEGUNDOS = /^\d{1,6}$/;
const UM_DIA_EM_SEGUNDOS = 86_400;

const INESPERADA = { ok: false, falha: { tipo: "resposta-inesperada" } } as const;

export function cadastrarConta(credenciais: Credenciais, opcoes: Opcoes = {}): Promise<Resultado> {
  return requisitar({ metodo: "POST", caminho: "/auth/register", credenciais }, opcoes, (status, corpo) => {
    if (status === 201) {
      const usuario = ehObjeto(corpo) ? usuarioValido(corpo.user) : null;
      return usuario === null ? INESPERADA : { ok: true, username: usuario.username };
    }
    if (status === 409) return { ok: false, falha: { tipo: "nome-indisponivel" } };
    return null;
  });
}

export function entrarNaConta(credenciais: Credenciais, opcoes: Opcoes = {}): Promise<ResultadoLogin> {
  // O prazo conta a partir do ENVIO: assim o app nunca acha que o token vale
  // por mais tempo do que o servidor.
  const enviadoEm = (opcoes.agora ?? Date.now)();
  return requisitar({ metodo: "POST", caminho: "/auth/login", credenciais }, opcoes, (status, corpo) => {
    if (status === 200) {
      const sessao = loginConfirmado(corpo, enviadoEm);
      return sessao === null ? INESPERADA : { ok: true, sessao };
    }
    if (status === 401) return { ok: false, falha: { tipo: "credenciais" } };
    return null;
  });
}

// 1.8: troca o código de renovação por um token e um código novos. 401: a
// sessão acabou (saiu, ficou parada demais ou o código foi copiado).
export function renovarSessao(renovacao: string, opcoes: Opcoes = {}): Promise<ResultadoLogin> {
  const enviadoEm = (opcoes.agora ?? Date.now)();
  return requisitar({ metodo: "POST", caminho: "/auth/renovar", renovacao }, opcoes, (status, corpo) => {
    if (status === 200) {
      const sessao = loginConfirmado(corpo, enviadoEm);
      return sessao?.renovacao === undefined ? INESPERADA : { ok: true, sessao };
    }
    if (status === 401) return { ok: false, falha: { tipo: "sessao-invalida" } };
    return null;
  });
}

// 1.8: apaga a sessão no servidor. Sempre 204; a saída local não depende dela.
export function sairDaSessao(renovacao: string, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  return requisitar({ metodo: "POST", caminho: "/auth/sair", renovacao }, opcoes, (status) =>
    status === 204 ? { ok: true } : null,
  );
}

export async function consultarTurn(token: string, serverId: string, channelId: string, opcoes: Opcoes = {}): Promise<RTCIceServer | null> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(channelId)) return null;
  const r = await requisitar<{ ok: true; servidor: RTCIceServer }>(
    { metodo: "GET", caminho: `/servers/${serverId}/channels/${channelId}/turn`, token },
    { prazoMs: 2500, ...opcoes },
    (status, corpo) => {
      if (status !== 200 || !ehObjeto(corpo) || !urlsTurnValidas(corpo.urls)) return INESPERADA;
      const { urls, username, credential } = corpo;
      if (typeof username !== "string" || !username || typeof credential !== "string" || !credential) return INESPERADA;
      return { ok: true, servidor: { urls, username, credential } };
    },
  );
  return r.ok ? r.servidor : null;
}

// GET /auth/me: o servidor confere a assinatura e o prazo do token e devolve
// os dados atuais da conta. Sem corpo; o token vai só no cabeçalho.
export function consultarConta(token: string, opcoes: Opcoes = {}): Promise<ResultadoConta> {
  return requisitar({ metodo: "GET", caminho: "/auth/me", token }, opcoes, (status, corpo) => {
    if (status === 200) {
      const usuario = ehObjeto(corpo) ? usuarioValido(corpo.user) : null;
      return usuario === null ? INESPERADA : { ok: true, usuario };
    }
    if (status === 401) return { ok: false, falha: { tipo: "sessao-invalida" } };
    return null;
  });
}

// GET /auth/me/profile: nome de exibição, @ e bio atuais da conta do token.
export function consultarPerfil(token: string, opcoes: Opcoes = {}): Promise<ResultadoPerfil> {
  return requisitar({ metodo: "GET", caminho: "/auth/me/profile", token }, opcoes, tratarPerfil);
}

// PATCH /auth/me/profile: envia só os campos recebidos. Devolve o perfil que
// o servidor confirmou (é ele que a tela deve mostrar depois).
export function alterarPerfil(token: string, campos: AlteracaoPerfil, opcoes: Opcoes = {}): Promise<ResultadoPerfil> {
  return requisitar({ metodo: "PATCH", caminho: "/auth/me/profile", token, campos }, opcoes, (status, corpo) => {
    if (status === 409) return { ok: false, falha: { tipo: "nome-indisponivel" } };
    return tratarPerfil(status, corpo);
  });
}

// GET /servers (1.2.1): só as comunidades da conta, na ordem que a API devolve.
export function listarServidores(token: string, opcoes: Opcoes = {}): Promise<ResultadoServidores> {
  return requisitar({ metodo: "GET", caminho: "/servers", token }, opcoes, (status, corpo) => {
    if (status === 200) {
      const lista = ehObjeto(corpo) && Array.isArray(corpo.servers) ? corpo.servers.map(servidorValido) : null;
      if (lista === null || lista.some((servidor) => servidor === null)) return INESPERADA;
      return { ok: true, servidores: lista as Servidor[] };
    }
    if (status === 401) return { ok: false, falha: { tipo: "sessao-invalida" } };
    return null;
  });
}

// POST /servers: envia somente { name }. Não repete sozinho: quem chama decide
// o que fazer quando a resposta se perde (ver sessao.ts).
export function criarServidor(token: string, nome: string, opcoes: Opcoes = {}): Promise<ResultadoServidor> {
  return requisitar({ metodo: "POST", caminho: "/servers", token, nome }, opcoes, (status, corpo) => {
    if (status === 403) return { ok: false, falha: { tipo: "cota" } };
    if (status === 201) {
      const servidor = ehObjeto(corpo) ? servidorValido(corpo.server) : null;
      return servidor === null ? INESPERADA : { ok: true, servidor };
    }
    if (status === 401) return { ok: false, falha: { tipo: "sessao-invalida" } };
    return null;
  });
}

// ── Convites (1.2.4) ─────────────────────────────────────────────────────
// IDs só entram na URL se forem UUIDs; o código vai só no corpo, nunca na URL.
const ID_INVALIDO = { ok: false, falha: { tipo: "dados-invalidos" } } as const;
const NAO_ENCONTRADO = { ok: false, falha: { tipo: "nao-encontrado" } } as const;
const SESSAO_INVALIDA = { ok: false, falha: { tipo: "sessao-invalida" } } as const;

// GET /servers/:id/invites: só o dono recebe. 404 também para quem não é dono.
export function listarConvites(token: string, serverId: string, opcoes: Opcoes = {}): Promise<ResultadoConvites> {
  if (!FORMATO_UUID.test(serverId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "GET", caminho: `/servers/${serverId}/invites`, token }, opcoes, (status, corpo) => {
    if (status === 200) {
      const lista = ehObjeto(corpo) && Array.isArray(corpo.invites) ? corpo.invites.map(conviteValido) : null;
      if (lista === null || lista.some((convite) => convite === null)) return INESPERADA;
      return { ok: true, convites: lista as Convite[] };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

// POST /servers/:id/invites com corpo {}. Não repete sozinho: se a resposta se
// perder, o código não pode ser recuperado.
export function gerarConvite(token: string, serverId: string, opcoes: Opcoes = {}): Promise<ResultadoConviteCriado> {
  if (!FORMATO_UUID.test(serverId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "POST", caminho: `/servers/${serverId}/invites`, token, corpo: {} }, opcoes, (status, corpo) => {
    if (status === 201) {
      const convite = ehObjeto(corpo) ? conviteCriadoValido(corpo.invite) : null;
      return convite === null ? INESPERADA : { ok: true, convite };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

export function gerarConviteDireto(token: string, serverId: string, recipientId: string, opcoes: Opcoes = {}) {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(recipientId)) return Promise.resolve(ID_INVALIDO);
  return requisitar<{ ok: true; convite: Convite }>({
    metodo: "POST", caminho: `/servers/${serverId}/invites`, token, corpo: { recipientId },
  }, opcoes, (status, corpo) => {
    if (status === 201) {
      const convite = ehObjeto(corpo) ? conviteValido(corpo.invite) : null;
      return convite?.recipientId === recipientId ? { ok: true, convite } : INESPERADA;
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

// POST /servers/:id/invites/:inviteId/revoke com corpo {}: 204 sem corpo.
export function revogarConvite(token: string, serverId: string, inviteId: string, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(inviteId)) return Promise.resolve(ID_INVALIDO);
  const caminho = `/servers/${serverId}/invites/${inviteId}/revoke` as const;
  return requisitar({ metodo: "POST", caminho, token, corpo: {} }, opcoes, (status) => {
    if (status === 204) return { ok: true };
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

export interface ConviteRecebido {
  id: string;
  serverId: string;
  serverName: string;
  expiresAt: string;
  joined: boolean;
}

export function listarConvitesDiretos(token: string, amizadeId: string, opcoes: Opcoes = {}) {
  if (!FORMATO_UUID.test(amizadeId)) return Promise.resolve(ID_INVALIDO);
  return requisitar<{ ok: true; convites: ConviteRecebido[] }>({
    metodo: "GET", caminho: `/friends/${amizadeId}/invites`, token,
  }, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status !== 200) return null;
    const convites = ehObjeto(corpo) ? listaValida(corpo.invites, conviteRecebidoValido) : null;
    return convites === null ? INESPERADA : { ok: true, convites };
  });
}

function conviteRecebidoValido(valor: unknown): ConviteRecebido | null {
  if (!ehObjeto(valor)) return null;
  const { id, serverId, serverName, expiresAt, joined } = valor;
  if (typeof id !== "string" || !FORMATO_UUID.test(id) || typeof serverId !== "string" || !FORMATO_UUID.test(serverId)) return null;
  if (typeof serverName !== "string" || problemaNoNomeDoServidor(serverName) !== null || limparNomeDoServidor(serverName) !== serverName || !dataValida(expiresAt) || typeof joined !== "boolean") return null;
  return { id, serverId, serverName, expiresAt, joined };
}

export function aceitarConviteDireto(token: string, inviteId: string, opcoes: Opcoes = {}): Promise<ResultadoServidor> {
  if (!FORMATO_UUID.test(inviteId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "POST", caminho: "/invites/direct/accept", token, corpo: { inviteId } }, opcoes, tratarEntradaPorConvite);
}

// POST /invites/accept com somente { code }. A conta é a do token.
export function aceitarConvite(token: string, codigo: string, opcoes: Opcoes = {}): Promise<ResultadoServidor> {
  return requisitar({ metodo: "POST", caminho: "/invites/accept", token, corpo: { code: codigo } }, opcoes, tratarEntradaPorConvite);
}

function tratarEntradaPorConvite(status: number, corpo: unknown): ResultadoServidor | null {
  if (status === 200) {
    const servidor = ehObjeto(corpo) ? servidorValido(corpo.server) : null;
    return servidor === null ? INESPERADA : { ok: true, servidor };
  }
  if (status === 401) return SESSAO_INVALIDA;
  if (status === 404) return NAO_ENCONTRADO;
  return null;
}

// ── Canais de texto (1.3.2) ──────────────────────────────────────────────
// GET /servers/:id/channels: dono e membros. Cada canal precisa ser deste
// servidor e ter ID único; qualquer desvio recusa a lista inteira.
export function listarCanais(token: string, serverId: string, opcoes: Opcoes = {}): Promise<ResultadoCanais> {
  if (!FORMATO_UUID.test(serverId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "GET", caminho: `/servers/${serverId}/channels`, token }, opcoes, (status, corpo) => {
    if (status === 200) {
      const lista = ehObjeto(corpo) && Array.isArray(corpo.channels) ? corpo.channels.map((c) => canalValido(c, serverId)) : null;
      if (lista === null || lista.some((canal) => canal === null)) return INESPERADA;
      const canais = lista as Canal[];
      if (new Set(canais.map((canal) => canal.id)).size !== canais.length) return INESPERADA;
      return { ok: true, canais };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

// POST /servers/:id/channels com somente { name }, sem "#" acrescentado. Só o
// dono cria; para os outros a API responde 404. Não repete sozinho.
export function criarCanal(token: string, serverId: string, nome: string, opcoes: Opcoes = {}, tipo: TipoCanal = "text"): Promise<ResultadoCanal> {
  if (!FORMATO_UUID.test(serverId)) return Promise.resolve(ID_INVALIDO);
  const corpo = tipo === "text" ? { name: limparNomeDoCanal(nome) } : { name: limparNomeDoCanal(nome), kind: tipo };
  return requisitar({ metodo: "POST", caminho: `/servers/${serverId}/channels`, token, corpo }, opcoes, (status, resposta) => {
    if (status === 403) return { ok: false, falha: { tipo: "cota" } };
    if (status === 201) {
      const canal = ehObjeto(resposta) ? canalValido(resposta.channel, serverId) : null;
      return canal === null ? INESPERADA : { ok: true, canal };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    if (status === 409) return { ok: false, falha: { tipo: "nome-indisponivel" } };
    return null;
  });
}

// PATCH /servers/:id/channels/:channelId com somente { name }. Só o dono
// renomeia; para os outros a API responde 404.
export function renomearCanal(token: string, serverId: string, channelId: string, nome: string, opcoes: Opcoes = {}): Promise<ResultadoCanal> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(channelId)) return Promise.resolve(ID_INVALIDO);
  const corpo = { name: limparNomeDoCanal(nome) };
  return requisitar({ metodo: "PATCH", caminho: `/servers/${serverId}/channels/${channelId}`, token, corpo }, opcoes, (status, resposta) => {
    if (status === 200) {
      const canal = ehObjeto(resposta) ? canalValido(resposta.channel, serverId) : null;
      return canal === null || canal.id !== channelId ? INESPERADA : { ok: true, canal };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    if (status === 409) return { ok: false, falha: { tipo: "nome-indisponivel" } };
    return null;
  });
}

// ── Mensagens (1.3.3b) ───────────────────────────────────────────────────
// GET .../messages: a página na ordem recebida (da mais antiga à mais recente).
// "antes": nextCursor de uma página anterior; só entra na URL se for UUID.
// 400 (cursor vencido ou de fora) chega como "dados-invalidos".
export function listarMensagens(
  token: string,
  serverId: string,
  channelId: string,
  antes: string | null,
  opcoes: Opcoes = {},
): Promise<ResultadoMensagens> {
  if ((serverId !== DIRETA && !FORMATO_UUID.test(serverId)) || !FORMATO_UUID.test(channelId)) return Promise.resolve(ID_INVALIDO);
  if (antes !== null && !FORMATO_UUID.test(antes)) return Promise.resolve(ID_INVALIDO);
  const consulta = antes === null ? "" : `?before=${antes}`;
  const caminho = serverId === DIRETA ? `/friends/${channelId}/messages${consulta}` as const : `/servers/${serverId}/channels/${channelId}/messages${consulta}` as const;
  return requisitar({ metodo: "GET", caminho, token }, opcoes, (status, corpo) => {
    if (status === 200) {
      const pagina = paginaValida(corpo, channelId);
      return pagina === null ? INESPERADA : { ok: true, pagina };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

// POST .../messages com { text, clientMessageId } e, se houver, media e replyTo. A resposta só é
// aceita se for deste canal e trouxer o mesmo texto. Não repete sozinho.
export function enviarMensagem(
  token: string,
  serverId: string,
  channelId: string,
  nova: NovaMensagem,
  opcoes: Opcoes = {},
): Promise<ResultadoEnvioMensagem> {
  if ((serverId !== DIRETA && !FORMATO_UUID.test(serverId)) || !FORMATO_UUID.test(channelId) || !FORMATO_UUID.test(nova.clientMessageId)) {
    return Promise.resolve(ID_INVALIDO);
  }
  const corpo: NovaMensagem = { text: nova.text, clientMessageId: nova.clientMessageId };
  if (nova.media) corpo.media = nova.media;
  if (nova.replyTo) corpo.replyTo = nova.replyTo;
  const caminho = serverId === DIRETA ? `/friends/${channelId}/messages` as const : `/servers/${serverId}/channels/${channelId}/messages` as const;
  return requisitar({ metodo: "POST", caminho, token, corpo }, opcoes, (status, resposta) => {
    if (status === 201 || status === 200) {
      const mensagem = ehObjeto(resposta) ? mensagemValida(resposta.message, channelId) : null;
      if (mensagem === null || mensagem.text !== nova.text) return INESPERADA;
      return { ok: true, mensagem, criada: status === 201 };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    if (status === 409) return { ok: false, falha: { tipo: "conflito" } };
    return null;
  });
}

// ── Fixar, reagir, apagar e silenciar ────────────────────────────────────
export type AcaoMensagem = { tipo: "apagar" } | { tipo: "fixar"; ligar: boolean } | { tipo: "reagir"; emoji: string; ligar: boolean };
// mensagem null: foi apagada.
export type ResultadoAcaoMensagem = { ok: true; mensagem: Mensagem | null } | Falhou;
export type ResultadoFixadas = { ok: true; mensagens: Mensagem[] } | Falhou;

const caminhoDaConversa = (serverId: string, channelId: string) =>
  serverId === DIRETA ? (`/friends/${channelId}` as const) : (`/servers/${serverId}/channels/${channelId}` as const);
const conversaValida = (serverId: string, channelId: string) => (serverId === DIRETA || FORMATO_UUID.test(serverId)) && FORMATO_UUID.test(channelId);

export function agirNaMensagem(token: string, serverId: string, channelId: string, messageId: string, acao: AcaoMensagem, opcoes: Opcoes = {}): Promise<ResultadoAcaoMensagem> {
  if (!conversaValida(serverId, channelId) || !FORMATO_UUID.test(messageId)) return Promise.resolve(ID_INVALIDO);
  const base = `${caminhoDaConversa(serverId, channelId)}/messages/${messageId}` as const;
  const caminho = acao.tipo === "apagar" ? base : acao.tipo === "fixar" ? (`${base}/pin` as const) : (`${base}/reactions/${encodeURIComponent(acao.emoji)}` as const);
  const metodo = acao.tipo !== "apagar" && acao.ligar ? "PUT" : "DELETE";
  return requisitar<{ ok: true; mensagem: Mensagem | null }>({ metodo, caminho, token }, opcoes, (status, corpo) => {
    if (status === 204 && acao.tipo === "apagar") return { ok: true, mensagem: null };
    if (status === 200) {
      const mensagem = ehObjeto(corpo) ? mensagemValida(corpo.message, channelId) : null;
      return mensagem?.id === messageId ? { ok: true, mensagem } : INESPERADA;
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    if (status === 409) return { ok: false, falha: { tipo: "cota" } };
    return null;
  });
}

export function listarFixadas(token: string, serverId: string, channelId: string, opcoes: Opcoes = {}): Promise<ResultadoFixadas> {
  if (!conversaValida(serverId, channelId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "GET", caminho: `${caminhoDaConversa(serverId, channelId)}/pins`, token }, opcoes, (status, corpo) => {
    if (status === 200) {
      const mensagens = ehObjeto(corpo) ? listaValida(corpo.messages, (m) => mensagemValida(m, channelId)) : null;
      return mensagens === null ? INESPERADA : { ok: true, mensagens };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

// Ids dos servidores, canais e amizades que a conta silenciou.
export function listarSilenciados(token: string, opcoes: Opcoes = {}): Promise<{ ok: true; ids: string[] } | Falhou> {
  return requisitar({ metodo: "GET", caminho: "/mutes", token }, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status !== 200) return null;
    const ids = ehObjeto(corpo) && Array.isArray(corpo.muted) ? corpo.muted : null;
    return ids?.every((id): id is string => typeof id === "string" && FORMATO_UUID.test(id)) ? { ok: true, ids } : INESPERADA;
  });
}

export function silenciar(token: string, id: string, ligar: boolean, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  if (!FORMATO_UUID.test(id)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: ligar ? "PUT" : "DELETE", caminho: `/mutes/${id}`, token }, opcoes, (status) => {
    if (status === 204) return { ok: true };
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

// ── Amizades (1.4.2) ─────────────────────────────────────────────────────
// Contrato da 1.4.1. O @ vai só no corpo; na URL só entra o UUID do pedido.

// GET /friends: amizades aceitas. Qualquer desvio recusa a lista inteira.
export function listarAmigos(token: string, opcoes: Opcoes = {}): Promise<ResultadoAmigos> {
  return requisitar({ metodo: "GET", caminho: "/friends", token }, opcoes, (status, corpo) => {
    if (status === 200) {
      const amigos = ehObjeto(corpo) ? listaValida(corpo.friends, amizadeValida) : null;
      return amigos === null ? INESPERADA : { ok: true, amigos };
    }
    if (status === 401) return SESSAO_INVALIDA;
    return null;
  });
}

// GET /friends/requests: pendentes recebidas e enviadas, sem id repetido entre elas.
export function listarSolicitacoesAmizade(token: string, opcoes: Opcoes = {}): Promise<ResultadoSolicitacoes> {
  return requisitar({ metodo: "GET", caminho: "/friends/requests", token }, opcoes, (status, corpo) => {
    if (status === 200) {
      if (!ehObjeto(corpo)) return INESPERADA;
      const incoming = listaValida(corpo.incoming, solicitacaoValida);
      const outgoing = listaValida(corpo.outgoing, solicitacaoValida);
      if (incoming === null || outgoing === null) return INESPERADA;
      if (new Set([...incoming, ...outgoing].map((s) => s.id)).size !== incoming.length + outgoing.length) return INESPERADA;
      return { ok: true, solicitacoes: { incoming, outgoing } };
    }
    if (status === 401) return SESSAO_INVALIDA;
    return null;
  });
}

// POST /friends/requests com somente { username } canônico (sem "@"). 404: @
// inexistente; 409: pedido repetido, inverso ou amizade; 403: teto de pendentes.
// A resposta precisa ser da pessoa pedida. Não repete sozinho.
export function enviarSolicitacaoAmizade(token: string, username: string, opcoes: Opcoes = {}): Promise<ResultadoSolicitacaoCriada> {
  if (!FORMATO_USERNAME_CANONICO.test(username)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "POST", caminho: "/friends/requests", token, corpo: { username } }, opcoes, (status, resposta) => {
    if (status === 201) {
      const solicitacao = ehObjeto(resposta) ? solicitacaoValida(resposta.request) : null;
      if (solicitacao === null || solicitacao.user.username !== username) return INESPERADA;
      return { ok: true, solicitacao };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 403) return { ok: false, falha: { tipo: "cota" } };
    if (status === 404) return NAO_ENCONTRADO;
    if (status === 409) return { ok: false, falha: { tipo: "conflito" } };
    return null;
  });
}

// POST /friends/requests/:id/accept | decline | cancel com corpo {}: 204 sem
// corpo. 404: pedido ausente, já resolvido ou de outra pessoa.
export function responderSolicitacaoAmizade(
  token: string,
  requestId: string,
  acao: AcaoAmizade,
  opcoes: Opcoes = {},
): Promise<ResultadoRevogacao> {
  if (!FORMATO_UUID.test(requestId) || !["accept", "decline", "cancel"].includes(acao)) return Promise.resolve(ID_INVALIDO);
  const caminho = `/friends/requests/${requestId}/${acao}` as const;
  return requisitar({ metodo: "POST", caminho, token, corpo: {} }, opcoes, (status) => {
    if (status === 204) return { ok: true };
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

export type AcaoContato = "remove" | "block" | "unblock";
export type ResultadoBloqueados = { ok: true; pessoas: PessoaAmizade[] } | Falhou;

export function listarBloqueados(token: string, opcoes: Opcoes = {}): Promise<ResultadoBloqueados> {
  return requisitar({ metodo: "GET", caminho: "/friends/blocks", token }, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status !== 200) return null;
    const pessoas = ehObjeto(corpo) ? listaValida(corpo.blocked, pessoaValida) : null;
    return pessoas === null ? INESPERADA : { ok: true, pessoas };
  });
}

export function alterarContato(token: string, id: string, acao: AcaoContato, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  if (!FORMATO_UUID.test(id)) return Promise.resolve(ID_INVALIDO);
  const caminho = acao === "unblock" ? `/friends/blocks/${id}/unblock` as const : `/friends/${id}/${acao}` as const;
  return requisitar({ metodo: "POST", caminho, token, corpo: {} }, opcoes, (status) => {
    if (status === 204) return { ok: true };
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

// ── Fotos (1.6b/1.6c) e pessoas do servidor (2.1) ────────────────────────

export type AlvoImagem = { tipo: "avatar" | "banner" } | { tipo: "icone"; serverId: string };
type CaminhoImagem = "/auth/me/avatar" | "/auth/me/banner" | `/servers/${string}/icon`;
export type ResultadoImagem = { ok: true; version: string } | Falhou;
export type Membro = PessoaAmizade & { presence?: Presenca };
export type ResultadoMembros = { ok: true; membros: Membro[] } | Falhou;
// Cartão de perfil de outra pessoa: o que as telas mostram além do nome.
export type PerfilPublico = PessoaAmizade & { bio: string };
export type ResultadoPerfilPublico = { ok: true; perfil: PerfilPublico } | Falhou;
// Imagens enviadas demoram mais que um JSON; 20 s cobrem uma rede lenta.
const PRAZO_IMAGEM_MS = 20_000;

function caminhoDaImagem(alvo: AlvoImagem): CaminhoImagem | null {
  if (alvo.tipo !== "icone") return `/auth/me/${alvo.tipo}`;
  return FORMATO_UUID.test(alvo.serverId) ? `/servers/${alvo.serverId}/icon` : null;
}

// Endereço público da foto ou do ícone, para um <img>. versao (devolvida pelo
// envio) força a troca imediata; sem ela vale o cache curto do servidor.
export function urlDaImagem(alvo: { tipo: "avatar" | "banner" | "icone"; id: string }, versao?: string): string | null {
  if (!FORMATO_UUID.test(alvo.id)) return null;
  const caminho = alvo.tipo === "icone" ? `/servers/${alvo.id}/icon` : `/users/${alvo.id}/${alvo.tipo}`;
  return `${BASE_API}${caminho}${versao !== undefined && FORMATO_UUID.test(versao) ? `?v=${versao}` : ""}`;
}

// PUT: troca a foto, o banner ou o ícone (só o dono do servidor).
export function enviarImagem(token: string, alvo: AlvoImagem, imagem: Blob, opcoes: Opcoes = {}): Promise<ResultadoImagem> {
  const caminho = caminhoDaImagem(alvo);
  if (caminho === null) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "PUT", caminho, token, imagem }, { prazoMs: PRAZO_IMAGEM_MS, ...opcoes }, (status, corpo) => {
    if (status === 200) {
      const version = ehObjeto(corpo) && typeof corpo.version === "string" && FORMATO_UUID.test(corpo.version) ? corpo.version : null;
      return version === null ? INESPERADA : { ok: true, version };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

// DELETE: tira a foto, o banner ou o ícone. Tirar o que não existe também dá certo.
export function removerImagem(token: string, alvo: AlvoImagem, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  const caminho = caminhoDaImagem(alvo);
  if (caminho === null) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "DELETE", caminho, token }, opcoes, (status) => {
    if (status === 204) return { ok: true };
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

// ── GIFs e anexos ────────────────────────────────────────────────────────
// null numa fonte: o servidor não tem a chave dela ou ela não respondeu.
export type ResultadoPesquisaGif = { ok: true; tenor: Gif[] | null; klipy: Gif[] | null } | { ok: false; falha: Falha };
export type ResultadoFavoritosGif = { ok: true; favoritos: Gif[] } | { ok: false; falha: Falha };
export type ResultadoAnexo = { ok: true; anexo: Anexo } | { ok: false; falha: Falha };

const listaDeGifs = (valor: unknown): Gif[] | null => listaValida(valor, gifValido);

export function pesquisarGifs(token: string, q: string, opcoes: Opcoes = {}): Promise<ResultadoPesquisaGif> {
  return requisitar({ metodo: "GET", caminho: `/gifs/search?q=${encodeURIComponent(q.trim())}`, token }, opcoes, (status, corpo) => {
    if (status === 200 && ehObjeto(corpo)) {
      const tenor = corpo.tenor === null ? null : listaDeGifs(corpo.tenor);
      const klipy = corpo.klipy === null ? null : listaDeGifs(corpo.klipy);
      if ((corpo.tenor !== null && tenor === null) || (corpo.klipy !== null && klipy === null)) return INESPERADA;
      return { ok: true, tenor, klipy };
    }
    if (status === 401) return SESSAO_INVALIDA;
    return null;
  });
}

export function listarFavoritosGif(token: string, opcoes: Opcoes = {}): Promise<ResultadoFavoritosGif> {
  return requisitar({ metodo: "GET", caminho: "/gifs/favorites", token }, opcoes, (status, corpo) => {
    if (status === 200) {
      const favoritos = ehObjeto(corpo) ? listaDeGifs(corpo.favorites) : null;
      return favoritos === null ? INESPERADA : { ok: true, favoritos };
    }
    if (status === 401) return SESSAO_INVALIDA;
    return null;
  });
}

// 409: já tem o máximo de favoritos.
export function favoritarGif(token: string, gif: Gif, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  return requisitar({ metodo: "PUT", caminho: "/gifs/favorites", token, corpo: gif }, opcoes, (status) => {
    if (status === 204) return { ok: true };
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 409) return { ok: false, falha: { tipo: "cota" } };
    return null;
  });
}

export function desfavoritarGif(token: string, id: string, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  return requisitar({ metodo: "DELETE", caminho: `/gifs/favorites/${encodeURIComponent(id)}`, token }, opcoes, (status) => {
    if (status === 204) return { ok: true };
    if (status === 401) return SESSAO_INVALIDA;
    return null;
  });
}

// O arquivo vai como está; o servidor confere o tipo pelos bytes. 413: grande demais ou cota.
export function enviarAnexo(token: string, arquivo: File, opcoes: Opcoes = {}): Promise<ResultadoAnexo> {
  const caminho = `/attachments?name=${encodeURIComponent(arquivo.name.slice(0, 200))}` as const;
  return requisitar({ metodo: "POST", caminho, token, arquivo }, { prazoMs: PRAZO_ANEXO_MS, ...opcoes }, (status, corpo) => {
    if (status === 201) {
      const bruto = ehObjeto(corpo) && ehObjeto(corpo.attachment) ? corpo.attachment : null;
      const midia = bruto === null ? null : midiaValida({ kind: "file", ...bruto });
      return midia?.kind === "file" ? { ok: true, anexo: { id: midia.id, type: midia.type, name: midia.name, size: midia.size } } : INESPERADA;
    }
    if (status === 401) return SESSAO_INVALIDA;
    return null;
  });
}
// O servidor aceita até cinco minutos para receber o arquivo.
const PRAZO_ANEXO_MS = 310_000;

export async function baixarAnexo(token: string, anexo: Anexo, opcoes: Opcoes = {}): Promise<{ ok: true; arquivo: Blob } | { ok: false; falha: Falha }> {
  const url = urlDoAnexo(anexo.id);
  if (!url) return ID_INVALIDO;
  const prazo = AbortSignal.timeout(opcoes.prazoMs ?? PRAZO_ANEXO_MS);
  try {
    const resposta = await (opcoes.buscar ?? fetch)(url, {
      headers: { Authorization: `Bearer ${token}` }, credentials: "omit", cache: "no-store",
      redirect: "error", referrerPolicy: "no-referrer", signal: opcoes.sinal ? AbortSignal.any([prazo, opcoes.sinal]) : prazo,
    });
    if (resposta.status === 401) return SESSAO_INVALIDA;
    if (resposta.status !== 200 || resposta.headers.get("content-type") !== anexo.type) return INESPERADA;
    const arquivo = await resposta.blob();
    return arquivo.size === anexo.size ? { ok: true, arquivo } : INESPERADA;
  } catch {
    return { ok: false, falha: { tipo: opcoes.sinal?.aborted ? "cancelado" : prazo.aborted ? "tempo-esgotado" : "sem-conexao" } };
  }
}

// Soundboard. Lista (membros leem), envio (dono e admin) e exclusão (dono, admin e autor).
export type ResultadoSons = { ok: true; sons: SomDoServidor[] } | Falhou;

const somValido = (v: unknown): SomDoServidor | null =>
  ehObjeto(v) && typeof v.id === "string" && FORMATO_UUID.test(v.id) && typeof v.name === "string" && (v.emoji === null || typeof v.emoji === "string") &&
  typeof v.type === "string" && typeof v.size === "number" && typeof v.durationMs === "number" && typeof v.createdBy === "string" && typeof v.createdAt === "string"
    ? { id: v.id, name: v.name, emoji: v.emoji, type: v.type, size: v.size, durationMs: v.durationMs, createdBy: v.createdBy, createdAt: v.createdAt }
    : null;

export function listarSons(token: string, serverId: string, opcoes: Opcoes = {}): Promise<ResultadoSons> {
  if (!FORMATO_UUID.test(serverId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "GET", caminho: `/servers/${serverId}/sounds`, token }, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    if (status !== 200) return null;
    const sons = ehObjeto(corpo) ? listaValida(corpo.sounds, somValido) : null;
    return sons === null ? INESPERADA : { ok: true, sons };
  });
}

// 403: sem permissão (propriedade); 409: já tem 24 sons (cota).
export function enviarSom(token: string, serverId: string, arquivo: Blob, nome: string, emoji: string, opcoes: Opcoes = {}): Promise<{ ok: true; som: SomDoServidor } | Falhou> {
  if (!FORMATO_UUID.test(serverId)) return Promise.resolve(ID_INVALIDO);
  const caminho = `/servers/${serverId}/sounds?name=${encodeURIComponent(nome)}${emoji === "" ? "" : `&emoji=${encodeURIComponent(emoji)}`}` as const;
  return requisitar({ metodo: "POST", caminho, token, arquivo }, opcoes, (status, corpo) => {
    if (status === 201) {
      const som = ehObjeto(corpo) ? somValido(corpo.sound) : null;
      return som === null ? INESPERADA : { ok: true, som };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 403) return { ok: false, falha: { tipo: "propriedade" } };
    if (status === 404) return NAO_ENCONTRADO;
    if (status === 409) return { ok: false, falha: { tipo: "cota" } };
    return null;
  });
}

export function apagarSom(token: string, serverId: string, soundId: string, opcoes: Opcoes = {}): Promise<{ ok: true } | Falhou> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(soundId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "DELETE", caminho: `/servers/${serverId}/sounds/${soundId}`, token }, opcoes, (status) => {
    if (status === 204) return { ok: true };
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 403) return { ok: false, falha: { tipo: "propriedade" } };
    if (status === 404) return NAO_ENCONTRADO;
    return null;
  });
}

// O áudio do som (a resposta traz Cache-Control de um dia, mas o app guarda só na memória).
export async function baixarSom(token: string, serverId: string, soundId: string, opcoes: Opcoes = {}): Promise<{ ok: true; arquivo: Blob } | Falhou> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(soundId)) return ID_INVALIDO;
  const prazo = AbortSignal.timeout(opcoes.prazoMs ?? PRAZO_MS);
  try {
    const resposta = await (opcoes.buscar ?? fetch)(`${BASE_API}/servers/${serverId}/sounds/${soundId}`, {
      headers: { Authorization: `Bearer ${token}` }, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      signal: opcoes.sinal ? AbortSignal.any([prazo, opcoes.sinal]) : prazo,
    });
    if (resposta.status === 401) return SESSAO_INVALIDA;
    if (resposta.status === 404) return NAO_ENCONTRADO;
    if (resposta.status !== 200) return INESPERADA;
    const arquivo = await resposta.blob();
    return arquivo.size > 0 && arquivo.size <= SOM_MAXIMO_BYTES ? { ok: true, arquivo } : INESPERADA;
  } catch {
    return { ok: false, falha: { tipo: opcoes.sinal?.aborted ? "cancelado" : prazo.aborted ? "tempo-esgotado" : "sem-conexao" } };
  }
}

export function urlDoAnexo(id: string): string | null {
  return FORMATO_UUID.test(id) ? `${BASE_API}/attachments/${id}` : null;
}

// GET /servers/:id/members: só membros leem.
export function listarMembros(token: string, serverId: string, opcoes: Opcoes = {}): Promise<ResultadoMembros> {
  if (!FORMATO_UUID.test(serverId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "GET", caminho: `/servers/${serverId}/members`, token }, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    if (status !== 200) return null;
    const membros = ehObjeto(corpo) ? listaValida(corpo.members, membroValido) : null;
    return membros === null ? INESPERADA : { ok: true, membros };
  });
}

// Administração do servidor. O dono é quem criou; admin e dono expulsam, silenciam,
// ensurdecem e movem quem está abaixo; admin e dono declaram novos admins.
export interface Moderacao {
  owner: string;
  admins: ReadonlySet<string>;
  muted: ReadonlySet<string>;
  deafened: ReadonlySet<string>;
}
export type MudancaDeMembro = { admin?: boolean; muted?: boolean; deafened?: boolean };
export type ResultadoModeracao = { ok: true; moderacao: Moderacao } | Falhou;

const idsValidos = (valor: unknown): string[] | null =>
  Array.isArray(valor) && valor.every((id) => typeof id === "string" && FORMATO_UUID.test(id)) ? (valor as string[]) : null;

// GET /servers/:id/moderation: só membros leem.
export function lerModeracao(token: string, serverId: string, opcoes: Opcoes = {}): Promise<ResultadoModeracao> {
  if (!FORMATO_UUID.test(serverId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "GET", caminho: `/servers/${serverId}/moderation`, token }, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    if (status !== 200 || !ehObjeto(corpo)) return null;
    const [admins, muted, deafened] = [idsValidos(corpo.admins), idsValidos(corpo.muted), idsValidos(corpo.deafened)];
    if (typeof corpo.owner !== "string" || admins === null || muted === null || deafened === null) return INESPERADA;
    return { ok: true, moderacao: { owner: corpo.owner, admins: new Set(admins), muted: new Set(muted), deafened: new Set(deafened) } };
  });
}

// PATCH /servers/:id/members/:userId (cargo, silêncio, ensurdecimento) e DELETE (expulsar).
// 403: sem permissão sobre essa pessoa; 404: ela já não está no servidor.
export function alterarMembro(token: string, serverId: string, userId: string, mudanca: MudancaDeMembro, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(userId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "PATCH", caminho: `/servers/${serverId}/members/${userId}`, token, mudanca }, opcoes, resultadoDeMembro);
}
export function expulsarMembro(token: string, serverId: string, userId: string, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(userId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "DELETE", caminho: `/servers/${serverId}/members/${userId}`, token }, opcoes, resultadoDeMembro);
}
// Banidos (admin e dono): quem está na lista não volta nem com convite.
export function listarBanidos(token: string, serverId: string, opcoes: Opcoes = {}): Promise<ResultadoBloqueados> {
  if (!FORMATO_UUID.test(serverId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "GET", caminho: `/servers/${serverId}/bans`, token }, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    if (status !== 200) return null;
    const pessoas = ehObjeto(corpo) ? listaValida(corpo.bans, pessoaValida) : null;
    return pessoas === null ? INESPERADA : { ok: true, pessoas };
  });
}
export function mudarBanimento(token: string, serverId: string, userId: string, banir: boolean, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(userId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: banir ? "PUT" : "DELETE", caminho: `/servers/${serverId}/bans/${userId}`, token }, opcoes, resultadoDeMembro);
}
// Só o dono apaga, e não dá para desfazer.
export function apagarCanal(token: string, serverId: string, channelId: string, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(channelId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "DELETE", caminho: `/servers/${serverId}/channels/${channelId}`, token }, opcoes, resultadoDeMembro);
}
export function apagarServidor(token: string, serverId: string, opcoes: Opcoes = {}): Promise<ResultadoRevogacao> {
  if (!FORMATO_UUID.test(serverId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "DELETE", caminho: `/servers/${serverId}`, token }, opcoes, resultadoDeMembro);
}
function resultadoDeMembro(status: number): ResultadoRevogacao | Falhou | null {
  if (status === 204) return { ok: true };
  if (status === 401) return SESSAO_INVALIDA;
  if (status === 403) return { ok: false, falha: { tipo: "propriedade" } };
  if (status === 404) return NAO_ENCONTRADO;
  return null;
}

// GET /users/:id/profile: a própria conta, quem divide servidor ou amizade.
export function consultarPerfilDe(token: string, userId: string, opcoes: Opcoes = {}): Promise<ResultadoPerfilPublico> {
  if (!FORMATO_UUID.test(userId)) return Promise.resolve(ID_INVALIDO);
  return requisitar({ metodo: "GET", caminho: `/users/${userId}/profile`, token }, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 404) return NAO_ENCONTRADO;
    if (status !== 200) return null;
    const bruto = ehObjeto(corpo) ? corpo.profile : null;
    const pessoa = pessoaValida(bruto);
    const bio = ehObjeto(bruto) ? bruto.bio : null;
    if (pessoa === null || pessoa.id !== userId || typeof bio !== "string" || problemaNaBio(bio) !== null) return INESPERADA;
    return { ok: true, perfil: { ...pessoa, bio } };
  });
}

function tratarPerfil(status: number, corpo: unknown): ResultadoPerfil | null {
  if (status === 200) {
    const perfil = ehObjeto(corpo) ? perfilValido(corpo.profile) : null;
    return perfil === null ? INESPERADA : { ok: true, perfil };
  }
  if (status === 401) return { ok: false, falha: { tipo: "sessao-invalida" } };
  return null;
}

// Lê o Retry-After só quando ele vem em segundos inteiros e razoáveis.
export function lerRetryAfter(valor: string | null): number | null {
  if (valor === null || !SO_SEGUNDOS.test(valor.trim())) return null;
  const segundos = Number(valor.trim());
  return segundos > 0 && segundos <= UM_DIA_EM_SEGUNDOS ? segundos : null;
}

// Cópia dos dados da conta: perfil, servidores, amizades, mensagens enviadas e reações.
export function baixarMeusDados(token: string, opcoes: Opcoes = {}): Promise<{ ok: true; dados: object } | Falhou> {
  return requisitar({ metodo: "GET", caminho: "/auth/me/data", token }, { prazoMs: 60_000, ...opcoes }, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status !== 200) return null;
    return ehObjeto(corpo) ? { ok: true, dados: corpo } : INESPERADA;
  });
}

export function excluirConta(token: string, password: string, opcoes: Opcoes = {}) {
  return requisitar<{ ok: true }>({
    metodo: "POST", caminho: "/auth/me/delete", token, corpo: { password, confirmation: "EXCLUIR" },
  }, opcoes, (status) => {
    if (status === 204) return { ok: true };
    if (status === 401) return { ok: false, falha: { tipo: "sessao-invalida" } };
    if (status === 403) return { ok: false, falha: { tipo: "credenciais" } };
    if (status === 409) return { ok: false, falha: { tipo: "propriedade" } };
    return null;
  });
}

// Troca a senha e encerra os outros logins. Devolve a sessão nova deste aparelho.
export function trocarSenha(token: string, currentPassword: string, newPassword: string, opcoes: Opcoes = {}): Promise<ResultadoLogin> {
  const enviadoEm = Date.now();
  return requisitar({ metodo: "POST", caminho: "/auth/me/password", token, corpo: { currentPassword, newPassword } }, opcoes, (status, corpo) => {
    if (status === 200) {
      const sessao = loginConfirmado(corpo, enviadoEm);
      return sessao === null ? INESPERADA : { ok: true, sessao };
    }
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 403) return { ok: false, falha: { tipo: "credenciais" } };
    if (status === 409) return { ok: false, falha: { tipo: "conflito" } };
    return null;
  });
}

type Pedido =
  | { metodo: "POST"; caminho: "/auth/me/password"; token: string; corpo: { currentPassword: string; newPassword: string } }
  | { metodo: "POST"; caminho: "/auth/me/delete"; token: string; corpo: { password: string; confirmation: "EXCLUIR" } }
  | { metodo: "POST"; caminho: "/auth/register" | "/auth/login"; credenciais: Credenciais }
  | { metodo: "POST"; caminho: "/auth/renovar" | "/auth/sair"; renovacao: string }
  | { metodo: "POST"; caminho: "/servers"; token: string; nome: string }
  | {
      metodo: "POST";
      caminho:
        | `/servers/${string}/invites`
        | `/servers/${string}/invites/${string}/revoke`
        | "/invites/accept"
        | "/invites/direct/accept"
        | `/servers/${string}/channels`
        | `/friends/${string}/messages`
        | `/servers/${string}/channels/${string}/messages`
        | "/friends/requests"
        | `/friends/requests/${string}/${AcaoAmizade}`
        | `/friends/${string}/${"remove" | "block"}`
        | `/friends/blocks/${string}/unblock`;
      token: string;
      corpo: { code?: string; name?: string; kind?: TipoCanal; username?: string; recipientId?: string; inviteId?: string } | NovaMensagem;
    }
  | {
      metodo: "GET";
      caminho:
        | "/friends"
        | "/friends/blocks"
        | `/friends/${string}/invites`
        | "/friends/requests"
        | "/auth/me"
        | `/servers/${string}/channels/${string}/turn`
        | "/auth/me/profile"
        | "/servers"
        | `/servers/${string}/invites`
        | `/servers/${string}/channels`
        | `/servers/${string}/members`
        | `/servers/${string}/moderation`
        | `/servers/${string}/bans`
        | "/auth/me/data"
        | `/users/${string}/profile`
        | `/friends/${string}/messages${string}`
        | `/servers/${string}/channels/${string}/messages${string}`
        | `/gifs/search?q=${string}`
        | "/gifs/favorites"
        | "/mutes"
        | `/servers/${string}/juntos/search?q=${string}`
        | `/servers/${string}/channels/${string}/juntos`
        | `/friends/${string}/pins`
        | `/servers/${string}/channels/${string}/pins`
        | `/servers/${string}/sounds`;
      token: string;
    }
  // Sem corpo: fixar, reagir, apagar, silenciar e banir.
  | {
      metodo: "PUT" | "DELETE";
      caminho: `/friends/${string}/messages/${string}` | `/servers/${string}/channels/${string}/messages/${string}` | `/mutes/${string}` | `/servers/${string}/bans/${string}` | `/servers/${string}/sounds/${string}` | `/servers/${string}/channels/${string}/juntos/queue/${string}`;
      token: string;
    }
  | { metodo: "POST"; caminho: `/servers/${string}/channels/${string}/juntos/${"queue" | "next"}` | `/servers/${string}/juntos/history`; token: string; corpo: Partial<VideoTocado> }
  | { metodo: "PUT"; caminho: "/gifs/favorites"; token: string; corpo: Gif }
  | { metodo: "DELETE"; caminho: `/gifs/favorites/${string}`; token: string }
  | { metodo: "POST"; caminho: `/attachments?name=${string}` | `/servers/${string}/sounds?name=${string}`; token: string; arquivo: Blob }
  | { metodo: "PATCH"; caminho: "/auth/me/profile"; token: string; campos: AlteracaoPerfil }
  | { metodo: "PATCH"; caminho: `/servers/${string}/channels/${string}`; token: string; corpo: { name: string } }
  | { metodo: "PATCH"; caminho: `/servers/${string}/members/${string}`; token: string; mudanca: MudancaDeMembro }
  | { metodo: "DELETE"; caminho: `/servers/${string}` | `/servers/${string}/channels/${string}` | `/servers/${string}/members/${string}`; token: string }
  | { metodo: "PUT"; caminho: CaminhoImagem; token: string; imagem: Blob }
  | { metodo: "DELETE"; caminho: CaminhoImagem; token: string };

type Falhou = { ok: false; falha: Falha };

async function requisitar<R extends { ok: boolean }>(
  pedido: Pedido,
  opcoes: Opcoes,
  tratar: (status: number, corpo: unknown) => R | Falhou | null,
): Promise<R | Falhou> {
  const buscar = opcoes.buscar ?? globalThis.fetch.bind(globalThis);
  const controlador = new AbortController();
  let esgotou = false;
  const cancelar = (): void => controlador.abort();
  const temporizador = setTimeout(() => {
    esgotou = true;
    controlador.abort();
  }, opcoes.prazoMs ?? PRAZO_MS);
  opcoes.sinal?.addEventListener("abort", cancelar, { once: true });

  try {
    if (opcoes.sinal?.aborted) return { ok: false, falha: { tipo: "cancelado" } };

    const resposta = await buscar(`${BASE_API}${pedido.caminho}`, {
      method: pedido.metodo,
      ...montarCorpo(pedido),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: controlador.signal,
    });
    // O corpo também é lido dentro do prazo.
    const texto = await resposta.text();
    const corpo = lerJson(texto);

    const especifico = tratar(resposta.status, corpo);
    if (especifico !== null) return especifico;
    return { ok: false, falha: falhaPorStatus(resposta.status, resposta.headers.get("Retry-After")) };
  } catch {
    // Sem detalhes técnicos: só o tipo do problema.
    if (esgotou) return { ok: false, falha: { tipo: "tempo-esgotado" } };
    if (opcoes.sinal?.aborted) return { ok: false, falha: { tipo: "cancelado" } };
    return { ok: false, falha: { tipo: "sem-conexao" } };
  } finally {
    clearTimeout(temporizador);
    opcoes.sinal?.removeEventListener("abort", cancelar);
  }
}

function montarCorpo(pedido: Pedido): { headers: Record<string, string>; body?: BodyInit } {
  switch (pedido.metodo) {
    case "POST":
      if ("arquivo" in pedido) {
        return { headers: { Authorization: `Bearer ${pedido.token}`, "Content-Type": pedido.arquivo.type || "application/octet-stream" }, body: pedido.arquivo };
      }
      if ("corpo" in pedido) {
        // Convites: {} para gerar e revogar, { code } para entrar; canais: { name };
        // mensagens: { text, clientMessageId }.
        return {
          headers: { Authorization: `Bearer ${pedido.token}`, "Content-Type": "application/json" },
          body: JSON.stringify(pedido.corpo),
        };
      }
      if ("renovacao" in pedido) {
        return { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: pedido.renovacao }) };
      }
      if (pedido.caminho === "/servers") {
        // Só o nome, sem espaços externos (a API confere de novo).
        return {
          headers: { Authorization: `Bearer ${pedido.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ name: limparNomeDoServidor(pedido.nome) }),
        };
      }
      return {
        headers: { "Content-Type": "application/json" },
        // Só os dois campos que a API aceita. A senha vai exatamente como digitada.
        body: JSON.stringify({ username: pedido.credenciais.username, password: pedido.credenciais.password }),
      };
    case "GET":
    case "DELETE":
      return { headers: { Authorization: `Bearer ${pedido.token}` } };
    case "PUT":
      if ("corpo" in pedido) {
        const { id, url, preview, width, height } = pedido.corpo;
        return {
          headers: { Authorization: `Bearer ${pedido.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ id, url, preview, width, height }),
        };
      }
      if (!("imagem" in pedido)) return { headers: { Authorization: `Bearer ${pedido.token}` } };
      // Os bytes da imagem como estão; o servidor refaz e confere tudo.
      return { headers: { Authorization: `Bearer ${pedido.token}`, "Content-Type": pedido.imagem.type }, body: pedido.imagem };
    case "PATCH": {
      // Administração: só as chaves conhecidas que vieram.
      if ("mudanca" in pedido) {
        const { admin, muted, deafened } = pedido.mudanca;
        return {
          headers: { Authorization: `Bearer ${pedido.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ admin, muted, deafened }),
        };
      }
      // Renomear canal: só { name }.
      if ("corpo" in pedido) {
        return {
          headers: { Authorization: `Bearer ${pedido.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ name: pedido.corpo.name }),
        };
      }
      // Copia só os três campos conhecidos que vieram (nada de id ou extras).
      const { username, displayName, bio } = pedido.campos;
      return {
        headers: { Authorization: `Bearer ${pedido.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ username, displayName, bio }),
      };
    }
  }
}

function falhaPorStatus(status: number, retryAfter: string | null): Falha {
  if (status === 400) return { tipo: "dados-invalidos" };
  if (status === 413) return { tipo: "grande-demais" };
  if (status === 415) return { tipo: "formato-recusado" };
  if (status === 429) return { tipo: "limite", segundos: lerRetryAfter(retryAfter) };
  if (status >= 500 && status <= 599) return { tipo: "erro-servidor" };
  return { tipo: "resposta-inesperada" };
}

function lerJson(texto: string): unknown {
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    return undefined;
  }
}

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

// { id, username, createdAt }: id no formato UUID, username no formato do
// servidor e data ISO que existe de verdade. Campos a mais não são copiados.
function usuarioValido(valor: unknown): Usuario | null {
  if (!ehObjeto(valor)) return null;
  const { id, username, createdAt } = valor;
  if (typeof id !== "string" || !FORMATO_UUID.test(id)) return null;
  // Usernames que o servidor devolve: já em minúsculas.
  if (typeof username !== "string" || !FORMATO_USERNAME_CANONICO.test(username)) return null;
  if (!dataValida(createdAt)) return null;
  return { id, username, createdAt };
}

// { username, displayName, bio } nas regras de @sapazana/shared. O nome de
// exibição já chega sem espaços nas pontas. Campos a mais não são copiados.
function perfilValido(valor: unknown): Perfil | null {
  if (!ehObjeto(valor)) return null;
  const { username, displayName, bio } = valor;
  if (typeof username !== "string" || !FORMATO_USERNAME_CANONICO.test(username)) return null;
  if (typeof displayName !== "string" || problemaNoNomeDeExibicao(displayName) !== null) return null;
  if (limparNomeDeExibicao(displayName) !== displayName) return null;
  if (typeof bio !== "string" || problemaNaBio(bio) !== null) return null;
  return { username, displayName, bio };
}

function dataValida(valor: unknown): valor is string {
  if (typeof valor !== "string" || !FORMATO_DATA.test(valor)) return false;
  const data = new Date(valor);
  // Recusa datas impossíveis (ex.: 31 de fevereiro), que o Date "corrigiria".
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 19) === valor.slice(0, 19);
}

// { id, name, createdAt, isOwner }: mesmas regras do nome de exibição e a
// data ISO real. Campos a mais não são copiados.
function servidorValido(valor: unknown): Servidor | null {
  if (!ehObjeto(valor)) return null;
  const { id, name, createdAt, isOwner } = valor;
  if (typeof id !== "string" || !FORMATO_UUID.test(id)) return null;
  if (typeof name !== "string" || problemaNoNomeDoServidor(name) !== null) return null;
  if (limparNomeDoServidor(name) !== name) return null;
  if (!dataValida(createdAt)) return null;
  if (typeof isOwner !== "boolean") return null;
  return { id, name, createdAt, isOwner };
}

// { id, serverId, name, createdAt }: UUIDs, o servidor pedido, o nome nas
// regras de @sapazana/shared (já sem espaços nas pontas) e a data ISO real.
// Campos a mais não são copiados.
function canalValido(valor: unknown, serverIdPedido: string): Canal | null {
  if (!ehObjeto(valor)) return null;
  // kind ausente: servidor de antes dos canais de voz, em que todo canal era de texto.
  const { id, serverId, name, kind = "text", createdAt } = valor;
  if (typeof id !== "string" || !FORMATO_UUID.test(id)) return null;
  if (serverId !== serverIdPedido) return null;
  if (typeof name !== "string" || problemaNoNomeDoCanal(name) !== null) return null;
  if (limparNomeDoCanal(name) !== name) return null;
  if (kind !== "text" && kind !== "voice") return null;
  if (!dataValida(createdAt)) return null;
  return { id, serverId: serverIdPedido, name, kind, createdAt };
}

// { id, channelId, createdAt, text, author: { id, username, displayName } }:
// UUIDs, o canal pedido, data ISO real, texto nas regras de @sapazana/shared
// (sem aparar nada) e o autor público. Campos a mais não são copiados.
function mensagemValida(valor: unknown, channelIdPedido: string): Mensagem | null {
  if (!ehObjeto(valor)) return null;
  const { id, channelId, createdAt, text, author } = valor;
  if (typeof id !== "string" || !FORMATO_UUID.test(id)) return null;
  if (channelId !== channelIdPedido) return null;
  if (!dataValida(createdAt)) return null;
  const media = valor.media === undefined ? undefined : midiaValida(valor.media);
  if (media === null) return null;
  if (typeof text !== "string" || (!(media && text === "") && problemaNoTextoDaMensagem(text) !== null)) return null;
  if (!ehObjeto(author)) return null;
  const { id: autorId, username, displayName } = author;
  if (typeof autorId !== "string" || !FORMATO_UUID.test(autorId)) return null;
  if (typeof username !== "string" || !FORMATO_USERNAME_CANONICO.test(username)) return null;
  if (typeof displayName !== "string" || problemaNoNomeDeExibicao(displayName) !== null) return null;
  if (limparNomeDeExibicao(displayName) !== displayName) return null;
  const mensagem: Mensagem = { id, channelId: channelIdPedido, createdAt, text, author: { id: autorId, username, displayName } };
  if (media) mensagem.media = media;
  if (valor.pinnedAt !== undefined) {
    if (!dataValida(valor.pinnedAt)) return null;
    mensagem.pinnedAt = valor.pinnedAt;
  }
  if (valor.reply !== undefined) {
    const { reply } = valor;
    if (!ehObjeto(reply) || typeof reply.id !== "string" || !FORMATO_UUID.test(reply.id) || typeof reply.text !== "string") return null;
    const citado = reply.author === null ? null : pessoaValida(reply.author);
    if (citado === null && reply.author !== null) return null;
    mensagem.reply = { id: reply.id, author: citado, text: reply.text };
  }
  if (valor.reactions !== undefined) {
    if (!Array.isArray(valor.reactions)) return null;
    const reacoes = valor.reactions.map(reacaoValida);
    if (reacoes.some((r) => r === null)) return null;
    mensagem.reactions = reacoes as Reacao[];
  }
  return mensagem;
}

function reacaoValida(valor: unknown): Reacao | null {
  if (!ehObjeto(valor)) return null;
  const { emoji, count, me } = valor;
  if (typeof emoji !== "string" || emoji === "" || emoji.length > 40 || typeof me !== "boolean") return null;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1) return null;
  return { emoji, count, me };
}

// { messages, nextCursor }: todas válidas, IDs únicos e o cursor igual ao id
// da mais antiga (ou null no fim). Qualquer desvio recusa a página inteira.
function paginaValida(corpo: unknown, channelId: string): PaginaMensagens | null {
  if (!ehObjeto(corpo) || !Array.isArray(corpo.messages)) return null;
  const mensagens = corpo.messages.map((m) => mensagemValida(m, channelId));
  if (mensagens.some((m) => m === null)) return null;
  const lista = mensagens as Mensagem[];
  if (new Set(lista.map((m) => m.id)).size !== lista.length) return null;
  const { nextCursor } = corpo;
  if (nextCursor !== null && (lista.length === 0 || nextCursor !== lista[0].id)) return null;
  return { messages: lista, nextCursor };
}

// Array em que todo item é válido e os ids não se repetem; senão null.
function listaValida<T extends { id: string }>(valor: unknown, item: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(valor)) return null;
  const lista = valor.map(item);
  if (lista.some((v) => v === null)) return null;
  const validos = lista as T[];
  return new Set(validos.map((v) => v.id)).size === validos.length ? validos : null;
}

// { id, username, displayName }: a outra pessoa, com o @ e o nome atuais.
function pessoaValida(valor: unknown): PessoaAmizade | null {
  if (!ehObjeto(valor)) return null;
  const { id, username, displayName } = valor;
  if (typeof id !== "string" || !FORMATO_UUID.test(id)) return null;
  if (typeof username !== "string" || !FORMATO_USERNAME_CANONICO.test(username)) return null;
  if (typeof displayName !== "string" || problemaNoNomeDeExibicao(displayName) !== null) return null;
  if (limparNomeDeExibicao(displayName) !== displayName) return null;
  return { id, username, displayName };
}

function membroValido(valor: unknown): Membro | null {
  const pessoa = pessoaValida(valor);
  if (pessoa === null) return null;
  const { presence } = valor as Record<string, unknown>;
  if (presence === undefined) return pessoa;
  return presencaValida(presence) ? { ...pessoa, presence } : null;
}

// { id, createdAt, user }. Campos a mais não são copiados.
function solicitacaoValida(valor: unknown): SolicitacaoAmizade | null {
  if (!ehObjeto(valor)) return null;
  const { id, createdAt } = valor;
  const user = pessoaValida(valor.user);
  if (typeof id !== "string" || !FORMATO_UUID.test(id) || !dataValida(createdAt) || user === null) return null;
  return { id, createdAt, user };
}

// { id, since, user }. Campos a mais não são copiados.
function amizadeValida(valor: unknown): Amizade | null {
  if (!ehObjeto(valor)) return null;
  const { id, since } = valor;
  const user = pessoaValida(valor.user);
  if (typeof id !== "string" || !FORMATO_UUID.test(id) || !dataValida(since) || user === null) return null;
  if (valor.presence === undefined) return { id, since, user };
  return presencaValida(valor.presence) ? { id, since, user, presence: valor.presence } : null;
}

// { id, createdAt, expiresAt }: UUID e datas ISO reais. Campos a mais não são copiados.
function conviteValido(valor: unknown): Convite | null {
  if (!ehObjeto(valor)) return null;
  const { id, createdAt, expiresAt, recipientId } = valor;
  if (typeof id !== "string" || !FORMATO_UUID.test(id)) return null;
  if (!dataValida(createdAt) || !dataValida(expiresAt)) return null;
  if (recipientId === undefined) return { id, createdAt, expiresAt };
  if (typeof recipientId !== "string" || !FORMATO_UUID.test(recipientId)) return null;
  return { id, createdAt, expiresAt, recipientId };
}

function conviteCriadoValido(valor: unknown): ConviteCriado | null {
  const convite = conviteValido(valor);
  if (convite === null || !ehObjeto(valor)) return null;
  const { code } = valor;
  if (typeof code !== "string" || !FORMATO_CODIGO_CONVITE.test(code)) return null;
  return { ...convite, code };
}

// Confere o formato completo da resposta do login. O token é guardado só no
// objeto devolvido, que vai direto para o gerenciador da sessão (memória).
function loginConfirmado(corpo: unknown, enviadoEm: number): SessaoDoLogin | null {
  if (!ehObjeto(corpo)) return null;
  const { accessToken, tokenType, expiresIn } = corpo;
  if (tokenType !== "Bearer") return null;
  if (typeof accessToken !== "string" || !FORMATO_JWT.test(accessToken)) return null;
  if (typeof expiresIn !== "number" || !Number.isInteger(expiresIn)) return null;
  if (expiresIn <= 0 || expiresIn > UM_DIA_EM_SEGUNDOS) return null;
  const usuario = usuarioValido(corpo.user);
  if (usuario === null) return null;
  const sessao: SessaoDoLogin = { token: accessToken, expiraEm: enviadoEm + expiresIn * 1000, usuario };
  // Opcional: um servidor anterior à 1.8 não manda; aí o prazo volta a ser absoluto.
  const { refreshToken } = corpo;
  if (refreshToken === undefined) return sessao;
  if (typeof refreshToken !== "string" || !FORMATO_RENOVACAO.test(refreshToken)) return null;
  return { ...sessao, renovacao: refreshToken };
}

// Juntos: busca no YouTube, fila do canal de voz e histórico do servidor.
export interface FilaEHistorico { queue: ItemDaFila[]; history: VideoTocado[] }
export type AcaoDaFila = { tipo: "por"; video: VideoJuntos } | { tipo: "tirar"; key: string } | { tipo: "proximo"; acabou: string };

const itemDaFila = (v: unknown): ItemDaFila | null => {
  const video = videoJuntosValido(v);
  const key = ehObjeto(v) ? v.key : undefined;
  return video === null || typeof key !== "string" || !FORMATO_UUID.test(key) ? null : { ...video, key };
};

// { ok: false, aviso } traz o motivo que o servidor deu (sem chave, sem cota).
export async function buscarNoYoutube(token: string, serverId: string, q: string, musica: boolean, opcoes: Opcoes = {}): Promise<{ ok: true; videos: VideoJuntos[]; aviso?: string } | Falhou> {
  if (!FORMATO_UUID.test(serverId)) return ID_INVALIDO;
  const caminho = `/servers/${serverId}/juntos/search?q=${encodeURIComponent(q)}${musica ? "&music=1" : ""}` as const;
  return requisitar({ metodo: "GET", caminho, token }, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if ((status === 502 || status === 503) && ehObjeto(corpo) && typeof corpo.erro === "string") return { ok: true, videos: [], aviso: corpo.erro };
    if (status !== 200) return null;
    const videos = ehObjeto(corpo) && Array.isArray(corpo.results) ? corpo.results.flatMap((v) => videoJuntosValido(v) ?? []) : null;
    return videos === null ? INESPERADA : { ok: true, videos };
  });
}

export async function lerFilaJuntos(token: string, serverId: string, channelId: string, opcoes: Opcoes = {}): Promise<({ ok: true } & FilaEHistorico) | Falhou> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(channelId)) return ID_INVALIDO;
  return requisitar({ metodo: "GET", caminho: `/servers/${serverId}/channels/${channelId}/juntos`, token }, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status !== 200) return null;
    if (!ehObjeto(corpo) || !Array.isArray(corpo.queue) || !Array.isArray(corpo.history)) return INESPERADA;
    const history = corpo.history.flatMap((v) => {
      const video = videoJuntosValido(v);
      return video !== null && ehObjeto(v) && typeof v.position === "number" ? { ...video, position: v.position } : [];
    });
    return { ok: true, queue: corpo.queue.flatMap((v) => itemDaFila(v) ?? []), history };
  });
}

export async function mudarFilaJuntos(token: string, serverId: string, channelId: string, acao: AcaoDaFila, opcoes: Opcoes = {}): Promise<{ ok: true; item: ItemDaFila | null } | Falhou> {
  if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(channelId) || (acao.tipo === "tirar" && !FORMATO_UUID.test(acao.key))) return ID_INVALIDO;
  const base = `/servers/${serverId}/channels/${channelId}/juntos` as const;
  const pedido: Pedido =
    acao.tipo === "tirar"
      ? { metodo: "DELETE", caminho: `${base}/queue/${acao.key}`, token }
      : { metodo: "POST", caminho: `${base}/${acao.tipo === "por" ? "queue" : "next"}`, token, corpo: acao.tipo === "por" ? acao.video : { id: acao.acabou } };
  return requisitar(pedido, opcoes, (status, corpo) => {
    if (status === 401) return SESSAO_INVALIDA;
    if (status === 204) return { ok: true, item: null };
    if (status === 200) return { ok: true, item: ehObjeto(corpo) ? itemDaFila(corpo.item) : null };
    return null;
  });
}

export async function salvarProgressoJuntos(token: string, serverId: string, video: VideoTocado, opcoes: Opcoes = {}): Promise<{ ok: true } | Falhou> {
  if (!FORMATO_UUID.test(serverId)) return ID_INVALIDO;
  return requisitar({ metodo: "POST", caminho: `/servers/${serverId}/juntos/history`, token, corpo: video }, opcoes, (status) =>
    status === 204 ? { ok: true } : status === 401 ? SESSAO_INVALIDA : null,
  );
}
