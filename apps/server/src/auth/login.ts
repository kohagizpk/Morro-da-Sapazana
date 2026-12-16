// Rota POST /auth/login: confere nome e senha e devolve um token de acesso.
import { nomeCanonico } from "@sapazana/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Banco } from "../db/banco.ts";
import { users } from "../db/schema.ts";
import {
  erroDeLimite,
  ESQUEMA_ERRO,
  ESQUEMA_USUARIO,
  lerCredenciais,
  LIMITE_CORPO_BYTES,
  semCache,
  type LimiteTentativas,
} from "./credenciais.ts";
import { senhaConfere } from "./senha.ts";
import { DURACAO_TOKEN_SEGUNDOS, emitirToken } from "./token.ts";

// A mesma resposta para nome inexistente e senha errada: assim ninguém
// descobre pelo login quais nomes estão cadastrados.
const ERRO_CREDENCIAIS = { erro: "Usuário ou senha inválidos." };

export function registrarRotaLogin(
  app: FastifyInstance,
  opcoes: { db: Banco; limite: LimiteTentativas; hashFicticio: string },
): void {
  const { db, limite, hashFicticio } = opcoes;

  app.post(
    "/auth/login",
    {
      bodyLimit: LIMITE_CORPO_BYTES,
      onRequest: semCache,
      config: {
        // Contador próprio do login, separado do cadastro. Conta por IP
        // ANTES de ler o corpo e de conferir o hash.
        rateLimit: {
          max: limite.maximo,
          timeWindow: limite.janelaMs,
          errorResponseBuilder: erroDeLimite("login"),
        },
      },
      schema: {
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["accessToken", "tokenType", "expiresIn", "user"],
            properties: {
              accessToken: { type: "string" },
              tokenType: { type: "string", enum: ["Bearer"] },
              expiresIn: { type: "integer" },
              user: ESQUEMA_USUARIO,
            },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const dados = lerCredenciais(requisicao.body);
      if (!dados.ok) {
        return resposta.code(400).send({ erro: dados.mensagem });
      }

      // Um nome fora do formato não pode existir: nem consulta o banco.
      // nomeCanonico confere o formato ASCII ANTES de passar para minúsculas.
      // Consulta com parâmetros pelo Drizzle (sem montar SQL com texto).
      const username = nomeCanonico(dados.username);
      const conta = username !== null
        ? await db
            .select({
              id: users.id,
              username: users.username,
              passwordHash: users.passwordHash,
              createdAt: users.createdAt,
            })
            .from(users)
            .where(eq(users.username, username))
            .get()
        : undefined;

      // Sempre confere um hash, mesmo sem conta, para o tempo de resposta
      // não revelar se o nome existe. O hash fictício nunca autentica.
      const confere = await senhaConfere(conta?.passwordHash ?? hashFicticio, dados.password);
      if (conta === undefined || !confere) {
        return resposta.code(401).send(ERRO_CREDENCIAIS);
      }

      return resposta.code(200).send({
        accessToken: emitirToken(app, conta.id),
        tokenType: "Bearer",
        expiresIn: DURACAO_TOKEN_SEGUNDOS,
        user: { id: conta.id, username: conta.username, createdAt: conta.createdAt },
      });
    },
  );
}
