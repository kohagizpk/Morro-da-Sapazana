// Funções de apoio usadas pelos testes. Nada aqui roda no servidor de verdade.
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
