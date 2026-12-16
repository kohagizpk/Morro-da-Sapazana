// Configuração do drizzle-kit, usada só para GERAR migrações a partir de
// src/db/schema.ts. Ele não conecta em nenhum banco.
// Comando: npm run db:generate -w @sapazana/server
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
