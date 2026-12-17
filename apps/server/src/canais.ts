// Canais de texto (1.3.1).
//
// - Donos e membros listam os canais do servidor. Só o dono cria.
// - Para servidor inexistente, quem não é membro ou o membro que tenta criar,
//   o servidor "não existe" (404), sem revelar nada. A permissão é conferida
//   antes da duplicidade: só o dono chega a receber 409.
// - A conta é sempre a do token (UUID). O corpo traz só { name }.
import { randomUUID } from "node:crypto";
import {
  type Canal,
  FORMATO_UUID,
  limparNomeDoCanal,
  NOME_CANAL_MAXIMO,
  problemaNoNomeDoCanal,
} from "@sapazana/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, invalido, LIMITE_CORPO_BYTES, semCache } from "./auth/credenciais.ts";
import { idDaSessao } from "./auth/token.ts";
import type { Banco } from "./db/banco.ts";
import { serverChannels, serverMembers, users } from "./db/schema.ts";

const ERRO_NAO_ENCONTRADO = { erro: "Servidor não encontrado." };
const ERRO_ID = { erro: "Identificador inválido." };
const ERRO_NOME_REPETIDO = { erro: "Já existe um canal com esse nome neste servidor." };

// SQLITE_CONSTRAINT_UNIQUE: só o índice (server_id, name) pode disparar no INSERT.
const SQLITE_UNIQUE = 2067;

const ESQUEMA_CANAL = {
  type: "object",
  additionalProperties: false,
  required: ["id", "serverId", "name", "createdAt"],
  properties: {
    id: { type: "string" },
    serverId: { type: "string" },
    name: { type: "string" },
    createdAt: { type: "string" },
  },
} as const;

const PARAMS_SERVIDOR = {
  type: "object",
  required: ["serverId"],
  properties: { serverId: { type: "string" } },
} as const;

// Corpo de POST /servers/:serverId/channels: só { name }, em texto.
export function lerNovoCanal(corpo: unknown): { ok: true; name: string } | { ok: false; mensagem: string } {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
    return invalido("Envie um objeto JSON com o campo name.");
  }
  const chaves = Object.keys(corpo);
  if (chaves.length !== 1 || chaves[0] !== "name") {
    return invalido("Envie somente o campo name.");
  }
  const { name } = corpo as { name: unknown };
  if (typeof name !== "string") {
    return invalido("O campo name deve ser um texto.");
  }
  if (problemaNoNomeDoCanal(name) !== null) {
    return invalido(
      `O nome do canal deve ter de 1 a ${NOME_CANAL_MAXIMO} caracteres numa linha só, sem caracteres invisíveis de controle.`,
    );
  }
  return { ok: true, name: limparNomeDoCanal(name) };
}

// O Drizzle pode embrulhar o erro do node:sqlite; o código fica no próprio erro ou na causa.
function ehNomeRepetido(erro: unknown): boolean {
  for (let atual = erro; typeof atual === "object" && atual !== null; atual = (atual as { cause?: unknown }).cause) {
    if ((atual as { errcode?: unknown }).errcode === SQLITE_UNIQUE) return true;
  }
  return false;
}

export function registrarRotasCanais(app: FastifyInstance, opcoes: { db: Banco }): void {
  const { db } = opcoes;

  // Token conferido antes de qualquer consulta; depois, a conta precisa existir.
  async function contaDaSessao(autorizacao: string | undefined): Promise<string | null> {
    const idConta = idDaSessao(app, autorizacao);
    if (idConta === null) return null;
    const conta = await db.select({ id: users.id }).from(users).where(eq(users.id, idConta)).get();
    return conta === undefined ? null : idConta;
  }

  app.get<{ Params: { serverId: string } }>(
    "/servers/:serverId/channels",
    {
      onRequest: semCache,
      schema: {
        params: PARAMS_SERVIDOR,
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["channels"],
            properties: { channels: { type: "array", items: ESQUEMA_CANAL } },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const { serverId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId)) return resposta.code(400).send(ERRO_ID);

      // Vínculo e lista na mesma transação. Só os canais deste servidor.
      const [vinculo, canais] = await db.batch([
        db
          .select({ serverId: serverMembers.serverId })
          .from(serverMembers)
          .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, idConta))),
        db
          .select({
            id: serverChannels.id,
            serverId: serverChannels.serverId,
            name: serverChannels.name,
            createdAt: serverChannels.createdAt,
          })
          .from(serverChannels)
          .where(eq(serverChannels.serverId, serverId))
          .orderBy(asc(serverChannels.createdAt), asc(serverChannels.id)),
      ]);
      if (vinculo.length === 0) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      return resposta.code(200).send({ channels: canais satisfies Canal[] });
    },
  );

  app.post<{ Params: { serverId: string } }>(
    "/servers/:serverId/channels",
    {
      bodyLimit: LIMITE_CORPO_BYTES,
      onRequest: semCache,
      schema: {
        params: PARAMS_SERVIDOR,
        response: {
          201: {
            type: "object",
            additionalProperties: false,
            required: ["channel"],
            properties: { channel: ESQUEMA_CANAL },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const { serverId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId)) return resposta.code(400).send(ERRO_ID);
      const leitura = lerNovoCanal(requisicao.body);
      if (!leitura.ok) return resposta.code(400).send({ erro: leitura.mensagem });

      const canal: Canal = { id: randomUUID(), serverId, name: leitura.name, createdAt: new Date().toISOString() };
      // Permissão e escrita num único comando: só grava se a conta for dona
      // neste instante. Sem linha devolvida, não é dono (ou o servidor não existe).
      // O nome repetido só pode aparecer depois de a permissão passar.
      let gravado: unknown;
      try {
        gravado = await db.get(sql`
          INSERT INTO server_channels (id, server_id, name, created_at)
          SELECT ${canal.id}, id, ${canal.name}, ${canal.createdAt} FROM servers
          WHERE id = ${serverId} AND owner_id = ${idConta}
          RETURNING id`);
      } catch (erro) {
        if (ehNomeRepetido(erro)) return resposta.code(409).send(ERRO_NOME_REPETIDO);
        throw erro; // qualquer outra falha do banco vira 500
      }
      if (gravado === undefined) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      return resposta.code(201).send({ channel: canal });
    },
  );
}
