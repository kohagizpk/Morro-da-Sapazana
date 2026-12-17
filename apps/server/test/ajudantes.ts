// Funções de apoio usadas pelos testes. Nada aqui roda no servidor de verdade.
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { gerarHashSenha } from "../src/auth/senha.ts";
import { PASTA_MIGRACOES } from "../src/caminhos.ts";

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

// Quantas migrações existem no diário do Drizzle (todas devem ser aplicadas).
export function totalDeMigracoes(): number {
  const diario = JSON.parse(readFileSync(path.join(PASTA_MIGRACOES, "meta/_journal.json"), "utf8")) as { entries: unknown[] };
  return diario.entries.length;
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

// Banco como uma versão anterior deixava: só as primeiras `quantas` migrações
// aplicadas, registradas do mesmo jeito que o Drizzle registra, e as contas
// informadas com a senha fictícia. Devolve o hash gravado.
export async function bancoComMigracoes(
  caminhoBanco: string,
  quantas: number,
  contas: { id: string; username: string; createdAt: string }[],
): Promise<string> {
  const diario = JSON.parse(readFileSync(path.join(PASTA_MIGRACOES, "meta/_journal.json"), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  const hash = await gerarHashSenha(SENHA_FICTICIA);
  const banco = new DatabaseSync(caminhoBanco);
  try {
    banco.exec('CREATE TABLE "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)');
    for (const entrada of diario.entries.slice(0, quantas)) {
      const sql = readFileSync(path.join(PASTA_MIGRACOES, `${entrada.tag}.sql`), "utf8");
      for (const comando of sql.split("--> statement-breakpoint")) banco.exec(comando);
      banco
        .prepare('INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES (?, ?)')
        .run(createHash("sha256").update(sql).digest("hex"), String(entrada.when));
    }
    const inserir = banco.prepare("INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)");
    for (const conta of contas) inserir.run(conta.id, conta.username, hash, conta.createdAt);
  } finally {
    banco.close();
  }
  return hash;
}

// corpo em texto vai como veio (para JSON com Unicode quebrado, por exemplo).
export function criarServidor(
  app: FastifyInstance,
  authorization: string | undefined,
  corpo: unknown,
  extras: { origin?: string } = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = { "content-type": "application/json", ...extras };
  if (authorization !== undefined) headers.authorization = authorization;
  return app.inject({
    method: "POST",
    url: "/servers",
    headers,
    payload: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

export function listarServidores(app: FastifyInstance, authorization?: string): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "GET",
    url: "/servers",
    headers: authorization === undefined ? {} : { authorization },
  });
}
