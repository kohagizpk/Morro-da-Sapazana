// Funções de apoio usadas pelos testes. Nada aqui roda no servidor de verdade.
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";

// Dados fictícios: nunca use dados reais nos testes.
export const SENHA_FICTICIA = "Exemplo ficticio 123!";

export interface PastaTemporaria {
  pasta: string;
  caminhoBanco: string;
  remover(): Promise<void>;
}

// Cada teste ganha uma pasta própria no diretório temporário do sistema.
// remover() apaga somente essa pasta, criada pelo próprio teste.
export async function criarPastaTemporaria(): Promise<PastaTemporaria> {
  const pasta = await mkdtemp(path.join(os.tmpdir(), "sapazana-teste-"));
  return {
    pasta,
    caminhoBanco: path.join(pasta, "teste.sqlite"),
    remover: () => rm(pasta, { recursive: true, force: true }),
  };
}

export function cadastrar(
  app: FastifyInstance,
  corpo: unknown,
  extras: { remoteAddress?: string } = {},
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "POST",
    url: "/auth/register",
    payload: corpo as Record<string, unknown>,
    ...extras,
  });
}

export interface LinhaUsuario {
  id: string;
  username: string;
  password_hash: string;
  created_at: string;
}

// Lê a tabela users diretamente do arquivo, sem passar pela API.
export function lerUsuariosDoBanco(caminhoBanco: string): LinhaUsuario[] {
  const banco = new DatabaseSync(caminhoBanco);
  try {
    return banco
      .prepare("SELECT id, username, password_hash, created_at FROM users ORDER BY username")
      .all() as unknown as LinhaUsuario[];
  } finally {
    banco.close();
  }
}

export function contarMigracoesAplicadas(caminhoBanco: string): number {
  const banco = new DatabaseSync(caminhoBanco);
  try {
    const linha = banco.prepare("SELECT COUNT(*) AS total FROM __drizzle_migrations").get() as {
      total: number;
    };
    return linha.total;
  } finally {
    banco.close();
  }
}

export function entrar(
  app: FastifyInstance,
  corpo: unknown,
  extras: { remoteAddress?: string } = {},
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "POST",
    url: "/auth/login",
    payload: corpo as Record<string, unknown>,
    ...extras,
  });
}

export function consultarConta(app: FastifyInstance, authorization?: string): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "GET",
    url: "/auth/me",
    headers: authorization === undefined ? {} : { authorization },
  });
}

// Chave fixa usada só nos testes, para conseguirmos montar tokens à mão.
export const CHAVE_TESTE = Buffer.alloc(32, 7);

// Monta um JWT manualmente (só nos testes), para simular tokens vencidos,
// adulterados ou com claims erradas. O servidor usa a biblioteca @fastify/jwt.
export function montarToken(
  payload: Record<string, unknown>,
  opcoes: { chave?: Buffer; cabecalho?: Record<string, unknown>; hmac?: "sha256" | "sha384" | "sha512" | null } = {},
): string {
  const cabecalho = opcoes.cabecalho ?? { alg: "HS256", typ: "JWT" };
  const parte = (objeto: Record<string, unknown>): string =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  const conteudo = `${parte(cabecalho)}.${parte(payload)}`;
  const hmac = opcoes.hmac === undefined ? "sha256" : opcoes.hmac;
  const assinatura =
    hmac === null ? "" : createHmac(hmac, opcoes.chave ?? CHAVE_TESTE).update(conteudo).digest("base64url");
  return `${conteudo}.${assinatura}`;
}

export function lerPayloadDoToken(token: string): Record<string, unknown> {
  const partes = token.split(".");
  return JSON.parse(Buffer.from(partes[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
}

export function agoraEmSegundos(): number {
  return Math.floor(Date.now() / 1000);
}

export function consultarPerfil(app: FastifyInstance, authorization?: string): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "GET",
    url: "/auth/me/profile",
    headers: authorization === undefined ? {} : { authorization },
  });
}

// corpo em texto vai como veio (para JSON com Unicode quebrado, por exemplo).
export function alterarPerfil(
  app: FastifyInstance,
  authorization: string | undefined,
  corpo: unknown,
  extras: { origin?: string } = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = { "content-type": "application/json", ...extras };
  if (authorization !== undefined) headers.authorization = authorization;
  return app.inject({
    method: "PATCH",
    url: "/auth/me/profile",
    headers,
    payload: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}
