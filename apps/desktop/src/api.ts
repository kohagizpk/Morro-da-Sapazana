// Cliente da API local (1.1c.4). Fala só com POST /auth/register e
// POST /auth/login do servidor deste computador.
//
// Proteções:
// - credenciais só no corpo JSON (nunca na URL), sem cookies, sem cache,
//   sem seguir redirecionamentos e com prazo de 10 segundos;
// - nenhuma nova tentativa automática;
// - nada é registrado em log nem guardado;
// - a resposta só é aceita depois de conferido o status e o formato;
// - o token do login é conferido e descartado aqui mesmo (a sessão vem na 1.1c.5).
//
// Este arquivo não importa nada, para poder ser testado sozinho pelo Node.

export const BASE_API = "http://127.0.0.1:3000";
export const PRAZO_MS = 10_000;

export interface Credenciais {
  username: string;
  password: string;
}

export type Falha =
  | { tipo: "credenciais" } // 401 no login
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

export interface Opcoes {
  // Cancela a requisição (por exemplo, quando a tela é fechada).
  sinal?: AbortSignal;
  // Só para os testes: troca o fetch e o prazo.
  buscar?: typeof fetch;
  prazoMs?: number;
}

// Usernames que o servidor devolve: já em minúsculas.
const FORMATO_USERNAME_SERVIDOR = /^[a-z0-9_]{3,32}$/;
const FORMATO_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const SO_SEGUNDOS = /^\d{1,6}$/;
const UM_DIA_EM_SEGUNDOS = 86_400;

export function cadastrarConta(credenciais: Credenciais, opcoes: Opcoes = {}): Promise<Resultado> {
  return enviar("/auth/register", credenciais, opcoes, (status, corpo) => {
    if (status === 201) {
      const username = usernameDaResposta(corpo);
      return username === null ? { ok: false, falha: { tipo: "resposta-inesperada" } } : { ok: true, username };
    }
    if (status === 409) return { ok: false, falha: { tipo: "nome-indisponivel" } };
    return null;
  });
}

export function entrarNaConta(credenciais: Credenciais, opcoes: Opcoes = {}): Promise<Resultado> {
  return enviar("/auth/login", credenciais, opcoes, (status, corpo) => {
    if (status === 200) {
      const username = loginConfirmado(corpo);
      return username === null ? { ok: false, falha: { tipo: "resposta-inesperada" } } : { ok: true, username };
    }
    if (status === 401) return { ok: false, falha: { tipo: "credenciais" } };
    return null;
  });
}

// Lê o Retry-After só quando ele vem em segundos inteiros e razoáveis.
export function lerRetryAfter(valor: string | null): number | null {
  if (valor === null || !SO_SEGUNDOS.test(valor.trim())) return null;
  const segundos = Number(valor.trim());
  return segundos > 0 && segundos <= UM_DIA_EM_SEGUNDOS ? segundos : null;
}

type TratarStatus = (status: number, corpo: unknown) => Resultado | null;

async function enviar(
  caminho: "/auth/register" | "/auth/login",
  credenciais: Credenciais,
  opcoes: Opcoes,
  tratar: TratarStatus,
): Promise<Resultado> {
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

    const resposta = await buscar(`${BASE_API}${caminho}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Só os dois campos que a API aceita. A senha vai exatamente como digitada.
      body: JSON.stringify({ username: credenciais.username, password: credenciais.password }),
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

// { user: { id, username, createdAt } } com username no formato do servidor.
function usuarioValido(valor: unknown): string | null {
  if (!ehObjeto(valor)) return null;
  const { id, username, createdAt } = valor;
  if (typeof id !== "string" || id === "") return null;
  if (typeof createdAt !== "string" || createdAt === "") return null;
  if (typeof username !== "string" || !FORMATO_USERNAME_SERVIDOR.test(username)) return null;
  return username;
}

function usernameDaResposta(corpo: unknown): string | null {
  return ehObjeto(corpo) ? usuarioValido(corpo.user) : null;
}

// Confere o formato completo da resposta do login e devolve SÓ o username.
// O token não sai desta função: é verificado e descartado.
function loginConfirmado(corpo: unknown): string | null {
  if (!ehObjeto(corpo)) return null;
  const { accessToken, tokenType, expiresIn } = corpo;
  if (tokenType !== "Bearer") return null;
  if (typeof accessToken !== "string" || !FORMATO_JWT.test(accessToken)) return null;
  if (typeof expiresIn !== "number" || !Number.isInteger(expiresIn)) return null;
  if (expiresIn <= 0 || expiresIn > UM_DIA_EM_SEGUNDOS) return null;
  return usuarioValido(corpo.user);
}
