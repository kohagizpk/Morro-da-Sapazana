// Estrutura das tabelas do banco. Depois de mudar este arquivo, gere uma
// migração nova com: npm run db:generate -w @sapazana/server
import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  // Identificador aleatório (UUID) criado pelo servidor.
  id: text("id").primaryKey(),
  // Nome de login, sempre gravado em minúsculas. UNIQUE impede nomes repetidos.
  username: text("username").notNull().unique(),
  // Hash Argon2id da senha. A senha em si nunca é gravada.
  passwordHash: text("password_hash").notNull(),
  // Data de criação em UTC no formato ISO 8601 (ex.: 2026-12-15T23:59:59.000Z).
  createdAt: text("created_at").notNull(),
  // Perfil (1.1d.1). Nome livre para exibição, começa igual ao username.
  // Sem padrão aqui: o cadastro precisa informar (o TypeScript cobra).
  displayName: text("display_name").notNull(),
  // Texto simples, pode ficar vazio.
  bio: text("bio").notNull().default(""),
});
