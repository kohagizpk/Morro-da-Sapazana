// Rota GET /auth/me: devolve os dados da conta dona do token.
import { eq } from "drizzle-orm";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Banco } from "../db/banco.ts";
import { users } from "../db/schema.ts";
import { ESQUEMA_ERRO, ESQUEMA_USUARIO, semCache } from "./credenciais.ts";
import { idDaSessao } from "./token.ts";

export function sessaoInvalida(resposta: FastifyReply) {
  return resposta
    .code(401)
    .header("www-authenticate", "Bearer")
    .send({ erro: "Sessão inválida ou expirada." });
}

export function registrarRotaConta(app: FastifyInstance, opcoes: { db: Banco }): void {
  const { db } = opcoes;

  app.get(
    "/auth/me",
    {
      onRequest: semCache,
      schema: {
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["user"],
            properties: { user: ESQUEMA_USUARIO },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      // O token só é aceito no cabeçalho Authorization (nunca na URL ou cookie)
      // e é verificado ANTES de qualquer consulta ao banco.
      const idConta = idDaSessao(app, requisicao.headers.authorization);
      if (idConta === null) {
        return sessaoInvalida(resposta);
      }

      // Dados atuais do banco. Um erro aqui NÃO vira 401: segue para o 500.
      const conta = await db
        .select({ id: users.id, username: users.username, createdAt: users.createdAt })
        .from(users)
        .where(eq(users.id, idConta))
        .get();
      if (conta === undefined) {
        return sessaoInvalida(resposta); // conta apagada ou inexistente
      }

      return resposta.code(200).send({ user: conta });
    },
  );
}
