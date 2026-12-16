// Cliente da API local. Fala só com POST /auth/register, POST /auth/login e
// GET /auth/me do servidor deste computador.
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
// Este arquivo não importa nada, para poder ser testado sozinho pelo Node.

export const BASE_API = "http://127.0.0.1:3000";
export const PRAZO_MS = 10_000;

export interface Credenciais {
  username: string;
  password: string;
}

// Dados da conta como o servidor devolve. O id é interno: nunca vai para a tela.
export interface Usuario {
  id: string;
  username: string;
  createdAt: string;
}

// O que o login deixa para a sessão: o token, o prazo ABSOLUTO (em ms do
// relógio local, contado a partir do momento do envio) e a conta.
export interface SessaoDoLogin {
  token: string;
  expiraEm: number;
  usuario: Usuario;
}

export type Falha =
  | { tipo: "credenciais" } // 401 no login
  | { tipo: "sessao-invalida" } // 401 no /auth/me
  | { tipo: "nome-indisponivel" } // 409 no cadastro
  | { tipo: "dados-invalidos" } // 400
  | { tipo: "grande-demais" } // 413
  | { tipo: "formato-recusado" } // 415
  | { tipo: "limite"; segundos: number | null } // 429 (+ Retry-After, se válido)
  | { tipo: "erro-servidor" } // 5xx
  | { tipo: "resposta-inesperada" }
  | { tipo: "tempo-esgotado" }
  | { tipo: "sem-conexao" }
  | { tipo: "cancelado" };

export type Resultado = { ok: true; username: string } | { ok: false; falha: Falha };
export type ResultadoLogin = { ok: true; sessao: SessaoDoLogin } | { ok: false; falha: Falha };
export type ResultadoConta = { ok: true; usuario: Usuario } | { ok: false; falha: Falha };

export interface Opcoes {
  // Cancela a requisição (por exemplo, quando a tela é fechada).
  sinal?: AbortSignal;
  // Só para os testes: troca o fetch, o prazo e o relógio.
  buscar?: typeof fetch;
  prazoMs?: number;
  agora?: () => number;
}

// Usernames que o servidor devolve: já em minúsculas.
const FORMATO_USERNAME_SERVIDOR = /^[a-z0-9_]{3,32}$/;
const FORMATO_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
// ids criados com randomUUID() no servidor.
const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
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

// Lê o Retry-After só quando ele vem em segundos inteiros e razoáveis.
export function lerRetryAfter(valor: string | null): number | null {
  if (valor === null || !SO_SEGUNDOS.test(valor.trim())) return null;
  const segundos = Number(valor.trim());
  return segundos > 0 && segundos <= UM_DIA_EM_SEGUNDOS ? segundos : null;
}

type Pedido =
  | { metodo: "POST"; caminho: "/auth/register" | "/auth/login"; credenciais: Credenciais }
  | { metodo: "GET"; caminho: "/auth/me"; token: string };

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
      ...(pedido.metodo === "POST"
        ? {
            headers: { "Content-Type": "application/json" },
            // Só os dois campos que a API aceita. A senha vai exatamente como digitada.
            body: JSON.stringify({ username: pedido.credenciais.username, password: pedido.credenciais.password }),
          }
        : { headers: { Authorization: `Bearer ${pedido.token}` } }),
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
  if (typeof username !== "string" || !FORMATO_USERNAME_SERVIDOR.test(username)) return null;
  if (!dataValida(createdAt)) return null;
  return { id, username, createdAt };
}

function dataValida(valor: unknown): valor is string {
  if (typeof valor !== "string" || !FORMATO_DATA.test(valor)) return false;
  const data = new Date(valor);
  // Recusa datas impossíveis (ex.: 31 de fevereiro), que o Date "corrigiria".
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 19) === valor.slice(0, 19);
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
  return { token: accessToken, expiraEm: enviadoEm + expiresIn * 1000, usuario };
}
