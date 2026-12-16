// Rota POST /auth/register: cadastra um usuário novo.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Banco } from "../db/banco.ts";
import { users } from "../db/schema.ts";
import { gerarHashSenha } from "./senha.ts";

// Letras ASCII sem acento, dígitos e sublinhado, de 3 a 32 caracteres.
const FORMATO_USERNAME = /^[A-Za-z0-9_]{3,32}$/;
const SENHA_MINIMO = 15;
const SENHA_MAXIMO = 128;

// Maior corpo válido: nome de 32 + senha de 128 emojis escritos como
// "🐸" (12 caracteres cada) ≈ 1,6 KB. 4 KB dá folga sem abrir brecha.
const LIMITE_CORPO_BYTES = 4 * 1024;

// Código do SQLite para violação de UNIQUE (SQLITE_CONSTRAINT_UNIQUE).
const SQLITE_CONSTRAINT_UNIQUE = 2067;

export interface LimiteTentativas {
  maximo: number;
  janelaMs: number;
}

type ResultadoValidacao =
  | { ok: true; username: string; password: string }
  | { ok: false; mensagem: string };

function invalido(mensagem: string): ResultadoValidacao {
  return { ok: false, mensagem };
}

export function validarCadastro(corpo: unknown): ResultadoValidacao {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
    return invalido("Envie um objeto JSON com os campos username e password.");
  }
  if (Object.keys(corpo).some((chave) => chave !== "username" && chave !== "password")) {
    return invalido("Envie somente os campos username e password.");
  }

  const { username, password } = corpo as { username?: unknown; password?: unknown };
  if (typeof username !== "string") {
    return invalido("O campo username é obrigatório e deve ser um texto.");
  }
  if (typeof password !== "string") {
    return invalido("O campo password é obrigatório e deve ser um texto.");
  }

  const nome = username.trim();
  if (!FORMATO_USERNAME.test(nome)) {
    return invalido(
      "O nome de usuário deve ter de 3 a 32 caracteres, usando só letras sem acento (a-z), números e sublinhado (_).",
    );
  }

  // A senha é usada exatamente como chegou: sem remover espaços e sem cortar.
  // Unicode quebrado (metade de um emoji, por exemplo) não pode ser guardado
  // de forma fiel, então é recusado.
  if (!password.isWellFormed()) {
    return invalido("A senha contém caracteres inválidos.");
  }
  // Conta caracteres de verdade (um emoji = 1), não bytes.
  const tamanhoSenha = [...password].length;
  if (tamanhoSenha < SENHA_MINIMO || tamanhoSenha > SENHA_MAXIMO) {
    return invalido(`A senha deve ter de ${SENHA_MINIMO} a ${SENHA_MAXIMO} caracteres.`);
  }

  return { ok: true, username: nome.toLowerCase(), password };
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
      config: {
        // Conta as tentativas por IP ANTES de ler o corpo e calcular o hash.
        rateLimit: { max: limite.maximo, timeWindow: limite.janelaMs },
      },
      schema: {
        // Garante que as respostas só tenham os campos listados aqui.
        response: {
          "4xx": {
            type: "object",
            additionalProperties: false,
            required: ["erro"],
            properties: { erro: { type: "string" } },
          },
          201: {
            type: "object",
            additionalProperties: false,
            required: ["user"],
            properties: {
              user: {
                type: "object",
                additionalProperties: false,
                required: ["id", "username", "createdAt"],
                properties: {
                  id: { type: "string" },
                  username: { type: "string" },
                  createdAt: { type: "string" },
                },
              },
            },
          },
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
