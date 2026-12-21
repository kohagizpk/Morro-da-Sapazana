// Exclusão voluntária. A identidade vem exclusivamente da sessão.
import { textoBemFormado } from "@sapazana/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { contatosDaConta } from "../amizades.ts";
import type { Banco } from "../db/banco.ts";
import { serverMembers, servers, users } from "../db/schema.ts";
import { limitePorConta, sessaoInvalida } from "./conta.ts";
import { LIMITE_CORPO_BYTES, semCache } from "./credenciais.ts";
import { senhaConfere } from "./senha.ts";
import { idDaSessao } from "./token.ts";

// aoHerdar: contas que viraram donas, para a lista delas mostrar a coroa (servers.changed).
// aoApagarSons: ids dos sons que saíram junto (servidores sem mais ninguém e sons da conta), para apagar os arquivos.
export function registrarExclusao(
  app: FastifyInstance,
  db: Banco,
  aoMudar: (ids: string[]) => void,
  aoHerdar: (ids: string[]) => void,
  aoApagarSons: (ids: string[]) => Promise<void> = async () => {},
) {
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

    // Um único lote (uma transação): comunidades com outras pessoas passam ao
    // membro mais antigo (menor rowid em server_members = quem entrou primeiro),
    // já sem silêncio nem ensurdecimento: ninguém poderia tirar os do dono;
    // as que só têm a dona são apagadas; depois, a conta. Se a senha mudou no
    // meio, nada acontece. A FK sem ON DELETE ainda impede apagar uma dona.
    const atual = sql`EXISTS (SELECT 1 FROM users WHERE id = ${id} AND password_hash = ${conta.hash})`;
    const herdeiro = sql`(SELECT m.user_id FROM server_members m
      WHERE m.server_id = ${servers.id} AND m.user_id <> ${id} ORDER BY m.rowid LIMIT 1)`;
    const contatos = await contatosDaConta(db, id);
    const sons = ((await db.all(sql`SELECT id FROM server_sounds WHERE created_by = ${id} OR server_id IN (
      SELECT s.id FROM servers s WHERE s.owner_id = ${id}
        AND NOT EXISTS (SELECT 1 FROM server_members m WHERE m.server_id = s.id AND m.user_id <> ${id}))`)) as [string][]).map(([sid]) => sid);
    const [herdadas, , , removidos] = await db.batch([
      db.update(servers).set({ ownerId: herdeiro })
        .where(and(eq(servers.ownerId, id), atual, sql`${herdeiro} IS NOT NULL`))
        .returning({ ownerId: servers.ownerId }),
      db.update(serverMembers).set({ muted: false, deafened: false }).where(and(atual,
        eq(serverMembers.userId, sql`(SELECT owner_id FROM servers WHERE id = ${serverMembers.serverId})`),
        inArray(serverMembers.serverId, db.select({ id: serverMembers.serverId }).from(serverMembers).where(eq(serverMembers.userId, id))))),
      db.delete(servers).where(and(eq(servers.ownerId, id), atual)),
      db.delete(users).where(and(eq(users.id, id), eq(users.passwordHash, conta.hash),
        sql`NOT EXISTS (SELECT 1 FROM servers WHERE owner_id = ${id})`)).returning({ id: users.id }),
    ]);
    if (!removidos.length) return res.code(409).send({ erro: "Sua senha mudou durante a exclusão. Entre de novo e tente outra vez." });
    await aoApagarSons(sons);
    aoMudar(contatos);
    aoHerdar([...new Set(herdadas.map((h) => h.ownerId))]);
    return res.code(204).send();
  });
}
