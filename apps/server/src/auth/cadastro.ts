// Rota POST /auth/register: cadastra um usuário novo.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Banco } from "../db/banco.ts";
import { users } from "../db/schema.ts";
import {
  erroDeLimite,
  ESQUEMA_ERRO,
  ESQUEMA_USUARIO,
  FORMATO_USERNAME,
  invalido,
  lerCredenciais,
  LIMITE_CORPO_BYTES,
  semCache,
  type LimiteTentativas,
  type ResultadoLeitura,
} from "./credenciais.ts";
import { gerarHashSenha } from "./senha.ts";

const SENHA_MINIMO = 15;
const SENHA_MAXIMO = 128;

// Código do SQLite para violação de UNIQUE (SQLITE_CONSTRAINT_UNIQUE).
const SQLITE_CONSTRAINT_UNIQUE = 2067;

export function validarCadastro(corpo: unknown): ResultadoLeitura {
  const dados = lerCredenciais(corpo);
  if (!dados.ok) {
    return dados;
  }
  if (!FORMATO_USERNAME.test(dados.username)) {
    return invalido(
      "O nome de usuário deve ter de 3 a 32 caracteres, usando só letras sem acento (a-z), números e sublinhado (_).",
    );
  }
  // Conta caracteres de verdade (um emoji = 1), não bytes. Sem cortar nada.
  const tamanhoSenha = [...dados.password].length;
  if (tamanhoSenha < SENHA_MINIMO || tamanhoSenha > SENHA_MAXIMO) {
    return invalido(`A senha deve ter de ${SENHA_MINIMO} a ${SENHA_MAXIMO} caracteres.`);
  }
  // Só agora, com o formato ASCII já conferido, passa para minúsculas.
  return { ok: true, username: dados.username.toLowerCase(), password: dados.password };
}

// Só considera "nome repetido" o conflito da coluna users.username.
// Qualquer outro erro do banco vira 500.
function ehNomeRepetido(erro: unknown): boolean {
  const causa = erro instanceof Error && erro.cause !== undefined ? erro.cause : erro;
  if (!(causa instanceof Error)) {
    return false;
  }
  const { errcode } = causa as { errcode?: unknown };
  return errcode === SQLITE_CONSTRAINT_UNIQUE && causa.message.includes("users.username");
}

export function registrarRotaCadastro(
  app: FastifyInstance,
  opcoes: { db: Banco; limite: LimiteTentativas },
): void {
  const { db, limite } = opcoes;

  app.post(
    "/auth/register",
    {
      bodyLimit: LIMITE_CORPO_BYTES,
      onRequest: semCache,
      config: {
        // Conta as tentativas por IP ANTES de ler o corpo e calcular o hash.
        rateLimit: {
          max: limite.maximo,
          timeWindow: limite.janelaMs,
          errorResponseBuilder: erroDeLimite("cadastro"),
        },
      },
      schema: {
        // Garante que as respostas só tenham os campos listados aqui.
        response: {
          201: {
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
      const dados = validarCadastro(requisicao.body);
      if (!dados.ok) {
        return resposta.code(400).send({ erro: dados.mensagem });
      }

      const passwordHash = await gerarHashSenha(dados.password);
      const usuario = {
        id: randomUUID(),
        username: dados.username,
        createdAt: new Date().toISOString(),
      };

      try {
        await db.insert(users).values({ ...usuario, passwordHash });
      } catch (erro) {
        if (ehNomeRepetido(erro)) {
          return resposta
            .code(409)
            .send({ erro: "Cadastro indisponível. Escolha outro nome de usuário." });
        }
        throw erro; // vira 500 genérico no tratador de erros do app
      }

      return resposta.code(201).send({ user: usuario });
    },
  );
}
