import path from "node:path";
import { fileURLToPath } from "node:url";

// Este arquivo roda como src/caminhos.ts (npm run dev:server) ou como
// dist/caminhos.js (versão compilada). Nos dois casos, a pasta de cima é
// apps/server. Assim, desenvolvimento e compilado usam o mesmo banco,
// no Linux e no Windows, sem caminhos fixos.
const PASTA_SERVIDOR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Migrações geradas pelo drizzle-kit (versionadas no Git).
export const PASTA_MIGRACOES = path.join(PASTA_SERVIDOR, "drizzle");

// Dados locais de desenvolvimento (ignorados pelo Git).
export const PASTA_DADOS = path.join(PASTA_SERVIDOR, "data");
export const CAMINHO_BANCO_PADRAO = path.join(PASTA_DADOS, "sapazana.sqlite");
