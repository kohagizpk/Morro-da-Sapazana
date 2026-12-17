// Exclusão voluntária. A identidade vem exclusivamente da sessão.
import { textoBemFormado } from "@sapazana/shared";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { contatosDaConta } from "../amizades.ts";
import type { Banco } from "../db/banco.ts";
import { servers, users } from "../db/schema.ts";
import { limitePorConta, sessaoInvalida } from "./conta.ts";
import { LIMITE_CORPO_BYTES, semCache } from "./credenciais.ts";
import { senhaConfere } from "./senha.ts";
import { idDaSessao } from "./token.ts";

export function registrarExclusao(app: FastifyInstance, db: Banco, aoMudar: (ids: string[]) => void) {
  app.post("/auth/me/delete", {
    bodyLimit: LIMITE_CORPO_BYTES,
    onRequest: semCache,
    config: limitePorConta(app, "exclusão da conta", 5),
  }, async (req, res) => {
    const id = idDaSessao(app, req.headers.authorization);
    if (!id) return sessaoInvalida(res);
    const conta = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, id)).get();
    if (!conta) return sessaoInvalida(res);
    const dados = req.body as { password?: unknown; confirmation?: unknown } | null;
    if (!dados || Object.keys(dados).length !== 2 || dados.confirmation !== "EXCLUIR" ||
      typeof dados.password !== "string" || !dados.password || !textoBemFormado(dados.password)) {
      return res.code(400).send({ erro: "Confirme a exclusão e informe sua senha." });
    }
    if (!(await senhaConfere(conta.hash, dados.password))) return res.code(403).send({ erro: "Senha incorreta." });
    if (idDaSessao(app, req.headers.authorization) !== id) return sessaoInvalida(res);

    // O lote reserva a escrita antes da primeira verificação. Se uma comunidade
    // tiver outra pessoa, nenhuma comunidade será apagada. A FK preserva o dono.
    const compartilhada = sql`EXISTS (
      SELECT 1 FROM servers s JOIN server_members m ON m.server_id = s.id
      WHERE s.owner_id = ${id} AND m.user_id <> ${id}
    )`;
    const atual = sql`EXISTS (SELECT 1 FROM users WHERE id = ${id} AND password_hash = ${conta.hash})`;
    const contatos = await contatosDaConta(db, id);
    const [, removidos] = await db.batch([
      db.delete(servers).where(and(eq(servers.ownerId, id), atual, sql`NOT ${compartilhada}`)),
      db.delete(users).where(and(eq(users.id, id), eq(users.passwordHash, conta.hash),
        sql`NOT EXISTS (SELECT 1 FROM servers WHERE owner_id = ${id})`)).returning({ id: users.id }),
    ]);
    if (!removidos.length) return res.code(409).send({ erro: "Exclusão bloqueada. Verifique a propriedade dos servidores." });
    aoMudar(contatos);
    return res.code(204).send();
  });
}
