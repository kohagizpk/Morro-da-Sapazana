// Abre o banco SQLite com o driver node:sqlite que já vem no Node 26 e
// conecta o Drizzle ORM a ele.
//
// Por que "sqlite-proxy"? Na versão estável do Drizzle (0.45) ainda não existe
// um driver pronto para node:sqlite (ele só aparece na 1.0, ainda em teste).
// O sqlite-proxy é o adaptador oficial do Drizzle para ligar qualquer driver:
// aqui ele apenas repassa cada comando SQL para o node:sqlite.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import { migrate } from "drizzle-orm/sqlite-proxy/migrator";
import { PASTA_MIGRACOES } from "../caminhos.ts";
import * as schema from "./schema.ts";

export type Banco = SqliteRemoteDatabase<typeof schema>;

export interface ConexaoBanco {
  db: Banco;
  fechar(): void;
}

export async function abrirBanco(caminhoBanco: string): Promise<ConexaoBanco> {
  mkdirSync(path.dirname(caminhoBanco), { recursive: true });
  const sqlite = new DatabaseSync(caminhoBanco);

  try {
    sqlite.exec("PRAGMA foreign_keys = ON");
    // WAL: leituras não esperam escritas. Espera até 5 s se o arquivo estiver ocupado.
    sqlite.exec("PRAGMA journal_mode = WAL");
    sqlite.exec("PRAGMA busy_timeout = 5000");
    // Em WAL, NORMAL só arrisca as últimas escritas se o computador desligar de repente
    // (o arquivo não corrompe) e evita um fsync por escrita. Cache de 8 MB no máximo.
    sqlite.exec("PRAGMA synchronous = NORMAL");
    sqlite.exec("PRAGMA cache_size = -8000");

    function executar(comandoSql: string, parametros: unknown[], metodo: string): { rows: unknown[] } {
      const comando = sqlite.prepare(comandoSql);
      const valores = parametros as SQLInputValue[];
      if (metodo === "run") {
        comando.run(...valores);
        return { rows: [] };
      }
      // O Drizzle espera cada linha como lista de valores, na ordem das colunas.
      comando.setReturnArrays(true);
      if (metodo === "get") {
        return { rows: comando.get(...valores) as unknown as unknown[] };
      }
      return { rows: comando.all(...valores) };
    }

    const db = drizzle(
      async (comandoSql, parametros, metodo) => executar(comandoSql, parametros, metodo),
      // db.batch([...]) é uma transação de verdade: todos os comandos rodam
      // aqui de uma vez, sem await no meio, então nenhuma outra requisição
      // entra entre eles. Se um falhar, nada fica gravado. (O db.transaction
      // do sqlite-proxy não serve: ele espera entre os comandos.)
      async (lote) => {
        sqlite.exec("BEGIN IMMEDIATE");
        try {
          const resultados = lote.map((comando) => executar(comando.sql, comando.params, comando.method));
          sqlite.exec("COMMIT");
          return resultados;
        } catch (erro) {
          sqlite.exec("ROLLBACK");
          throw erro;
        }
      },
      { schema },
    );

    // Aplica só as migrações que faltam. Já aplicadas ficam registradas na
    // tabela __drizzle_migrations e não rodam de novo. Nada é apagado.
    await migrate(
      db,
      async (comandos) => {
        sqlite.exec("BEGIN IMMEDIATE");
        try {
          for (const comando of comandos) {
            sqlite.exec(comando);
          }
          sqlite.exec("COMMIT");
        } catch (erro) {
          sqlite.exec("ROLLBACK");
          throw erro;
        }
      },
      { migrationsFolder: PASTA_MIGRACOES },
    );

    return {
      db,
      fechar() {
        if (sqlite.isOpen) {
          sqlite.close();
        }
      },
    };
  } catch (erro) {
    sqlite.close();
    throw erro;
  }
}
