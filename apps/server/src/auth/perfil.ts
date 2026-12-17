// Rotas GET e PATCH /auth/me/profile (1.1d.1): o perfil de texto da conta
// dona do token. A conta é sempre a da sessão (UUID do token), nunca um id
// vindo do corpo. Trocar o username troca também o login.
import {
  BIO_MAXIMO,
  NOME_EXIBICAO_MAXIMO,
  NOME_MAXIMO,
  NOME_MINIMO,
  limparNomeDeExibicao,
  nomeCanonico,
  problemaNaBio,
  problemaNoNomeDeExibicao,
  type Perfil,
} from "@sapazana/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { contatosDaConta } from "../amizades.ts";
import type { Banco } from "../db/banco.ts";
import { users } from "../db/schema.ts";
import { ehNomeRepetido } from "./cadastro.ts";
import { limitePorConta, sessaoInvalida } from "./conta.ts";
import { ESQUEMA_ERRO, invalido, semCache } from "./credenciais.ts";
import { idDaSessao } from "./token.ts";

// Maior corpo válido: bio de 500 emojis escritos como "🐸"
// (12 caracteres cada) ≈ 6 KB, mais o nome de exibição. 16 KiB dá folga.
const LIMITE_CORPO_PERFIL_BYTES = 16 * 1024;

const CAMPOS = ["username", "displayName", "bio"] as const;

const ESQUEMA_PERFIL = {
  type: "object",
  additionalProperties: false,
  required: ["profile"],
  properties: {
    profile: {
      type: "object",
      additionalProperties: false,
      required: ["username", "displayName", "bio"],
      properties: {
        username: { type: "string" },
        displayName: { type: "string" },
        bio: { type: "string" },
      },
    },
  },
} as const;

const COLUNAS_PERFIL = { username: users.username, displayName: users.displayName, bio: users.bio };

export type LeituraPerfil = { ok: true; campos: Partial<Perfil> } | { ok: false; mensagem: string };

// Confere o corpo do PATCH: objeto com pelo menos um dos três campos, todos
// em texto. Nada é convertido nem ignorado em silêncio.
export function lerAlteracaoDePerfil(corpo: unknown): LeituraPerfil {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
    return invalido("Envie um objeto JSON com username, displayName ou bio.");
  }
  const chaves = Object.keys(corpo);
  if (chaves.length === 0) {
    return invalido("Envie pelo menos um dos campos username, displayName ou bio.");
  }
  if (chaves.some((chave) => !(CAMPOS as readonly string[]).includes(chave))) {
    return invalido("Envie somente os campos username, displayName ou bio.");
  }
  const dados = corpo as Record<string, unknown>;
  for (const chave of chaves) {
    if (typeof dados[chave] !== "string") {
      return invalido(`O campo ${chave} deve ser um texto.`);
    }
  }
  const { username, displayName, bio } = dados as Partial<Perfil>;

  const campos: Partial<Perfil> = {};
  if (username !== undefined) {
    // Mesma regra do cadastro: formato ASCII conferido antes das minúsculas.
    const canonico = nomeCanonico(username);
    if (canonico === null) {
      return invalido(
        `O @ deve ter de ${NOME_MINIMO} a ${NOME_MAXIMO} caracteres, usando só letras sem acento (a-z), números e sublinhado (_), sem o @.`,
      );
    }
    campos.username = canonico;
  }
  if (displayName !== undefined) {
    if (problemaNoNomeDeExibicao(displayName) !== null) {
      return invalido(
        `O nome de exibição deve ter de 1 a ${NOME_EXIBICAO_MAXIMO} caracteres numa linha só, sem caracteres invisíveis de controle.`,
      );
    }
    campos.displayName = limparNomeDeExibicao(displayName);
  }
  if (bio !== undefined) {
    if (problemaNaBio(bio) !== null) {
      return invalido(`A bio deve ter até ${BIO_MAXIMO} caracteres, sem caracteres invisíveis de controle.`);
    }
    campos.bio = bio;
  }
  return { ok: true, campos };
}

export function registrarRotasPerfil(app: FastifyInstance, opcoes: { db: Banco; aoMudar(ids: string[]): void }): void {
  const { db } = opcoes;
  const respostas = { 200: ESQUEMA_PERFIL, "4xx": ESQUEMA_ERRO };

  app.get("/auth/me/profile", { onRequest: semCache, schema: { response: respostas } }, async (requisicao, resposta) => {
    // Token conferido antes de qualquer consulta ao banco.
    const idConta = idDaSessao(app, requisicao.headers.authorization);
    if (idConta === null) {
      return sessaoInvalida(resposta);
    }
    const perfil = await db.select(COLUNAS_PERFIL).from(users).where(eq(users.id, idConta)).get();
    if (perfil === undefined) {
      return sessaoInvalida(resposta);
    }
    return resposta.code(200).send({ profile: perfil });
  });

  app.patch(
    "/auth/me/profile",
    { config: limitePorConta(app, "edição do perfil", 60), bodyLimit: LIMITE_CORPO_PERFIL_BYTES, onRequest: semCache, schema: { response: respostas } },
    async (requisicao, resposta) => {
      const idConta = idDaSessao(app, requisicao.headers.authorization);
      if (idConta === null) {
        return sessaoInvalida(resposta);
      }
      const leitura = lerAlteracaoDePerfil(requisicao.body);
      if (!leitura.ok) {
        return resposta.code(400).send({ erro: leitura.mensagem });
      }

      // Um único UPDATE: ou tudo muda, ou nada. O UNIQUE do banco decide o @
      // mesmo com pedidos simultâneos.
      const contatos = leitura.campos.username !== undefined || leitura.campos.displayName !== undefined
        ? await contatosDaConta(db, idConta)
        : [];
      let atualizado: Perfil | undefined;
      try {
        [atualizado] = await db.update(users).set(leitura.campos).where(eq(users.id, idConta)).returning(COLUNAS_PERFIL);
      } catch (erro) {
        if (ehNomeRepetido(erro)) {
          return resposta.code(409).send({ erro: "Esse @ já está em uso. Escolha outro." });
        }
        throw erro; // vira 500 genérico no tratador de erros do app
      }
      if (atualizado === undefined) {
        return sessaoInvalida(resposta); // conta apagada ou inexistente
      }
      if (contatos.length) opcoes.aoMudar(contatos);
      return resposta.code(200).send({ profile: atualizado });
    },
  );
}
