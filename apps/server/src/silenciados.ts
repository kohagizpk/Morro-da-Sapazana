// O que cada conta silenciou: um servidor inteiro, um canal ou uma conversa
// privada. Fica no servidor para valer em todos os aparelhos. O app é quem deixa
// de tocar o som e de contar: as mensagens continuam chegando.
// GET /mutes → { muted: [ids] }. PUT e DELETE /mutes/:targetId → 204.
import { FORMATO_UUID } from "@sapazana/shared";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, semCache } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";

export function registrarRotasSilenciados(app: FastifyInstance, db: Banco): void {
  const contaDaSessao = consultarSessao(app, db);

  app.get("/mutes", { onRequest: semCache }, async (requisicao, resposta) => {
    const conta = await contaDaSessao(requisicao.headers.authorization);
    if (conta === null) return sessaoInvalida(resposta);
    const linhas = (await db.all(sql`SELECT target_id FROM mutes WHERE user_id = ${conta} ORDER BY target_id`)) as [string][];
    return { muted: linhas.map(([id]) => id) };
  });

  for (const method of ["PUT", "DELETE"] as const) {
    app.route<{ Params: { targetId: string } }>({
      method,
      url: "/mutes/:targetId",
      onRequest: semCache,
      config: limitePorConta(app, "silenciar", 100),
      schema: { response: { "4xx": ESQUEMA_ERRO } },
      handler: async (requisicao, resposta) => {
        const conta = await contaDaSessao(requisicao.headers.authorization);
        if (conta === null) return sessaoInvalida(resposta);
        const { targetId } = requisicao.params;
        if (!FORMATO_UUID.test(targetId)) return resposta.code(400).send({ erro: "Identificador inválido." });
        if (method === "DELETE") {
          await db.run(sql`DELETE FROM mutes WHERE user_id = ${conta} AND target_id = ${targetId}`);
          return resposta.code(204).send();
        }
        // Só o que a conta participa: a tabela não vira depósito de ids quaisquer.
        const gravado = await db.get(sql`INSERT INTO mutes (user_id, target_id) SELECT ${conta}, ${targetId}
          WHERE EXISTS (SELECT 1 FROM server_members WHERE server_id = ${targetId} AND user_id = ${conta})
            OR EXISTS (SELECT 1 FROM server_channels c JOIN server_members m ON m.server_id = c.server_id
              WHERE c.id = ${targetId} AND m.user_id = ${conta})
            OR EXISTS (SELECT 1 FROM friendships WHERE id = ${targetId} AND status = 'accepted'
              AND (requester_id = ${conta} OR addressee_id = ${conta}))
          ON CONFLICT DO UPDATE SET target_id = excluded.target_id RETURNING target_id`);
        return gravado === undefined ? resposta.code(404).send({ erro: "Conversa ou servidor não encontrado." }) : resposta.code(204).send();
      },
    });
  }
}
