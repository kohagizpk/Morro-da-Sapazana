// Token de acesso (JWT) usado depois do login.
// Assinatura e verificação são feitas pela biblioteca @fastify/jwt (fast-jwt).
import fastifyJwt from "@fastify/jwt";
import { FORMATO_UUID } from "@sapazana/shared";
import type { FastifyInstance } from "fastify";

export const EMISSOR = "sapazana-server";
export const DESTINATARIO = "sapazana-desktop";
export const DURACAO_TOKEN_SEGUNDOS = 900; // 15 minutos

// Absorve pequenos recuos do relógio apenas na emissão. A verificação
// de exp e nbf pela biblioteca continua sem margem.
const MARGEM_EMISSAO_SEGUNDOS = 5;

// Só o esquema Bearer, um espaço e um JWT (três partes em base64url).
const FORMATO_AUTORIZACAO = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*)$/i;

export const TAMANHO_MINIMO_CHAVE = 32;

export async function registrarJwt(app: FastifyInstance, chave: Buffer): Promise<void> {
  await app.register(fastifyJwt, {
    secret: chave,
    sign: {
      algorithm: "HS256",
      iss: EMISSOR,
      aud: DESTINATARIO,
      expiresIn: `${DURACAO_TOKEN_SEGUNDOS}s`,
    },
    verify: {
      // Lista fechada: só HS256. "none", HS384, RS256 etc. são recusados.
      algorithms: ["HS256"],
      allowedIss: EMISSOR,
      allowedAud: DESTINATARIO,
      requiredClaims: ["sub", "iss", "aud", "iat", "exp"],
      maxAge: `${DURACAO_TOKEN_SEGUNDOS}s`,
    },
  });
}

// Cria o token de uma conta. Só o id vai dentro (sub); nada de nome ou senha.
export function emitirToken(app: FastifyInstance, idConta: string): string {
  return app.jwt.sign({ sub: idConta });
}

// Lê o cabeçalho Authorization e devolve o id da conta (sub) se o token for
// válido. Qualquer problema devolve null, sem dizer o motivo.
export function idDaSessao(app: FastifyInstance, autorizacao: string | undefined): string | null {
  const encontrado = autorizacao === undefined ? null : FORMATO_AUTORIZACAO.exec(autorizacao);
  const token = encontrado?.[1];
  if (token === undefined) {
    return null;
  }
  return sessaoDoToken(app, token)?.id ?? null;
}

// Mesmas conferências, com o token puro (WebSocket). Devolve também o fim do
// prazo (exp, em segundos), que a conexão respeita sem renovar.
export function sessaoDoToken(app: FastifyInstance, token: string): { id: string; exp: number } | null {
  let claims: Record<string, unknown>;
  try {
    // Confere assinatura, algoritmo, iss, aud, exp, nbf e claims obrigatórias.
    claims = app.jwt.verify<Record<string, unknown>>(token);
  } catch {
    return null;
  }

  // Conferências extras que a biblioteca não faz sozinha.
  const { sub, iat, exp } = claims;
  if (typeof sub !== "string" || !FORMATO_UUID.test(sub)) {
    return null;
  }
  if (!Number.isInteger(iat) || !Number.isInteger(exp)) {
    return null;
  }
  const agora = Math.floor(Date.now() / 1000);
  if ((iat as number) > agora + MARGEM_EMISSAO_SEGUNDOS) {
    return null; // emitido no futuro
  }
  if ((exp as number) - (iat as number) !== DURACAO_TOKEN_SEGUNDOS) {
    return null; // validade diferente da que este servidor emite
  }
  return { id: sub, exp: exp as number };
}
