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
  type TipoCanal,
  FORMATO_UUID,
  limparNomeDoCanal,
  NOME_CANAL_MAXIMO,
  problemaNoNomeDoCanal,
  type Presenca,
} from "@sapazana/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, invalido, LIMITE_CORPO_BYTES, semCache } from "./auth/credenciais.ts";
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
  required: ["id", "serverId", "name", "kind", "createdAt"],
  properties: {
    id: { type: "string" },
    serverId: { type: "string" },
    name: { type: "string" },
    kind: { type: "string", enum: ["text", "voice"] },
    createdAt: { type: "string" },
  },
} as const;

const PARAMS_CANAL = {
  type: "object",
  required: ["serverId", "channelId"],
  properties: { serverId: { type: "string" }, channelId: { type: "string" } },
} as const;

const PARAMS_SERVIDOR = {
  type: "object",
  required: ["serverId"],
  properties: { serverId: { type: "string" } },
} as const;

// Corpo de POST /servers/:serverId/channels: { name } e, opcional, { kind }
// ("text" se faltar). Com comTipo false (renomear), só { name }.
export function lerNovoCanal(
  corpo: unknown,
  comTipo = true,
): { ok: true; name: string; kind: TipoCanal } | { ok: false; mensagem: string } {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
    return invalido("Envie um objeto JSON com o campo name.");
  }
  const chaves = Object.keys(corpo);
  const permitidas = comTipo ? ["name", "kind"] : ["name"];
  if (!chaves.includes("name") || chaves.some((chave) => !permitidas.includes(chave))) {
    return invalido(comTipo ? "Envie o campo name e, se quiser, o campo kind." : "Envie somente o campo name.");
  }
  const { name, kind = "text" } = corpo as { name: unknown; kind?: unknown };
  if (typeof name !== "string") {
    return invalido("O campo name deve ser um texto.");
  }
  if (kind !== "text" && kind !== "voice") {
    return invalido('O campo kind deve ser "text" ou "voice".');
  }
  if (problemaNoNomeDoCanal(name) !== null) {
    return invalido(
      `O nome do canal deve ter de 1 a ${NOME_CANAL_MAXIMO} caracteres numa linha só, sem caracteres invisíveis de controle.`,
    );
  }
  return { ok: true, name: limparNomeDoCanal(name), kind };
}

// O Drizzle pode embrulhar o erro do node:sqlite; o código fica no próprio erro ou na causa.
function ehNomeRepetido(erro: unknown): boolean {
  for (let atual = erro; typeof atual === "object" && atual !== null; atual = (atual as { cause?: unknown }).cause) {
    if ((atual as { errcode?: unknown }).errcode === SQLITE_UNIQUE && atual instanceof Error &&
      atual.message.includes("server_channels.server_id, server_channels.kind, server_channels.name")) return true;
  }
  return false;
}

// aoMudar: depois de gravar um canal, avisa os membros do servidor (1.4.8c).
// aoApagar: fecha a chamada e a conversa abertas no canal apagado.
export function registrarRotasCanais(app: FastifyInstance, opcoes: { db: Banco; aoMudar: (serverId: string) => void; aoApagar: (serverId: string, channelId: string) => void; presenca: (id: string) => Presenca | undefined }): void {
  const { db } = opcoes;

  const contaDaSessao = consultarSessao(app, db);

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

      // Uma única leitura, sem reservar a trava de escrita. Uma linha
      // com canal nulo distingue comunidade vazia de acesso não autorizado.
      const linhas = await db.select({ canal: serverChannels })
        .from(serverMembers)
        .leftJoin(serverChannels, eq(serverChannels.serverId, serverMembers.serverId))
        .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, idConta)))
        .orderBy(asc(serverChannels.createdAt), asc(serverChannels.id));
      if (!linhas.length) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      const canais = linhas.flatMap(({ canal }) => canal ? [canal] : []);
      return resposta.code(200).send({ channels: canais satisfies Canal[] });
    },
  );

  // 2.1: quem participa do servidor, para a tela da chamada mostrar nomes.
  // Só membros leem (os outros recebem 404). Só os campos públicos do perfil.
  // shortcut: sem paginação, no máximo 500 pessoas; paginar se um servidor passar disso.
  app.get<{ Params: { serverId: string } }>(
    "/servers/:serverId/members",
    {
      onRequest: semCache,
      schema: {
        params: PARAMS_SERVIDOR,
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["members"],
            properties: {
              members: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["id", "username", "displayName"],
                  properties: { id: { type: "string" }, username: { type: "string" }, displayName: { type: "string" }, presence: { type: "string" } },
                },
              },
            },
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
      const sou = await db
        .select({ id: serverMembers.userId })
        .from(serverMembers)
        .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, idConta)))
        .get();
      if (sou === undefined) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      const membros = await db
        .select({ id: users.id, username: users.username, displayName: users.displayName })
        .from(serverMembers)
        .innerJoin(users, eq(users.id, serverMembers.userId))
        .where(eq(serverMembers.serverId, serverId))
        .orderBy(asc(users.username))
        .limit(500);
      return resposta.code(200).send({ members: membros.map((m) => ({ ...m, presence: opcoes.presenca(m.id) })) });
    },
  );

  // Cartão de perfil: nome, @ e bio de uma pessoa. Quem lê é a própria conta,
  // alguém que divide um servidor com ela ou um amigo (ou com pedido pendente);
  // para qualquer outra pessoa, ou ID inexistente, a resposta é a mesma: 404.
  // Foto e banner já são públicos em /users/:id/avatar|banner.
  app.get<{ Params: { userId: string } }>(
    "/users/:userId/profile",
    {
      onRequest: semCache,
      schema: {
        params: { type: "object", required: ["userId"], properties: { userId: { type: "string" } } },
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["profile"],
            properties: {
              profile: {
                type: "object",
                additionalProperties: false,
                required: ["id", "username", "displayName", "bio"],
                properties: {
                  id: { type: "string" },
                  username: { type: "string" },
                  displayName: { type: "string" },
                  bio: { type: "string" },
                },
              },
            },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const { userId } = requisicao.params;
      if (!FORMATO_UUID.test(userId)) return resposta.code(400).send(ERRO_ID);
      const [pode] = (await db.get(sql`
        SELECT (
          ${userId} = ${idConta}
          OR EXISTS (
            SELECT 1 FROM server_members a JOIN server_members b ON a.server_id = b.server_id
            WHERE a.user_id = ${idConta} AND b.user_id = ${userId})
          OR EXISTS (
            SELECT 1 FROM friendships
            WHERE (requester_id = ${idConta} AND addressee_id = ${userId})
               OR (requester_id = ${userId} AND addressee_id = ${idConta}))
        )`)) as [number];
      if (pode !== 1) return resposta.code(404).send({ erro: "Pessoa não encontrada." });
      const perfil = await db
        .select({ id: users.id, username: users.username, displayName: users.displayName, bio: users.bio })
        .from(users)
        .where(eq(users.id, userId))
        .get();
      if (perfil === undefined) return resposta.code(404).send({ erro: "Pessoa não encontrada." });
      return resposta.code(200).send({ profile: perfil });
    },
  );

  app.post<{ Params: { serverId: string } }>(
    "/servers/:serverId/channels",
    {
      config: limitePorConta(app, "criação de canais", 60),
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

      const canal: Canal = { id: randomUUID(), serverId, name: leitura.name, kind: leitura.kind, createdAt: new Date().toISOString() };
      // Permissão e escrita num único comando: só grava se a conta for dona
      // neste instante. Sem linha devolvida, não é dono (ou o servidor não existe).
      // O nome repetido só pode aparecer depois de a permissão passar.
      let gravado: unknown;
      try {
        gravado = await db.get(sql`
          INSERT INTO server_channels (id, server_id, name, kind, created_at)
          SELECT ${canal.id}, id, ${canal.name}, ${canal.kind}, ${canal.createdAt} FROM servers
          WHERE id = ${serverId} AND owner_id = ${idConta}
          AND (SELECT count(*) FROM server_channels WHERE server_id = ${serverId}) < 200
          RETURNING id`);
      } catch (erro) {
        if (ehNomeRepetido(erro)) return resposta.code(409).send(ERRO_NOME_REPETIDO);
        throw erro; // qualquer outra falha do banco vira 500
      }
      if (gravado === undefined) {
        const dono = await db.get(sql`SELECT id FROM servers WHERE id = ${serverId} AND owner_id = ${idConta}`);
        if (!dono) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
        return resposta.code(403).send({ erro: "Limite de 200 canais por servidor." });
      }
      opcoes.aoMudar(serverId);
      return resposta.code(201).send({ channel: canal });
    },
  );

  // Renomear um canal: só o dono do servidor, corpo só { name }. Para quem não é
  // dono, canal ou servidor inexistente: 404, sem revelar nada.
  app.patch<{ Params: { serverId: string; channelId: string } }>(
    "/servers/:serverId/channels/:channelId",
    {
      config: limitePorConta(app, "renomear canais", 60),
      bodyLimit: LIMITE_CORPO_BYTES,
      onRequest: semCache,
      schema: {
        params: PARAMS_CANAL,
        response: {
          200: {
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
      const { serverId, channelId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(channelId)) return resposta.code(400).send(ERRO_ID);
      const leitura = lerNovoCanal(requisicao.body, false);
      if (!leitura.ok) return resposta.code(400).send({ erro: leitura.mensagem });

      // Permissão e escrita num comando só, como na criação.
      let gravado: unknown;
      try {
        gravado = await db.get(sql`
          UPDATE server_channels SET name = ${leitura.name}
          WHERE id = ${channelId} AND server_id = ${serverId}
          AND EXISTS (SELECT 1 FROM servers WHERE id = ${serverId} AND owner_id = ${idConta})
          RETURNING id, server_id, name, kind, created_at`);
      } catch (erro) {
        if (ehNomeRepetido(erro)) return resposta.code(409).send(ERRO_NOME_REPETIDO);
        throw erro;
      }
      if (gravado === undefined) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      const [id, server, name, kind, createdAt] = gravado as [string, string, string, TipoCanal, string];
      opcoes.aoMudar(serverId);
      return resposta.code(200).send({ channel: { id, serverId: server, name, kind, createdAt } satisfies Canal });
    },
  );

  // Apagar um canal: só o dono, com as mensagens dele (cascata). Os anexos sem uso
  // saem na limpeza diária.
  app.delete<{ Params: { serverId: string; channelId: string } }>(
    "/servers/:serverId/channels/:channelId",
    {
      config: limitePorConta(app, "apagar canais", 60),
      onRequest: semCache,
      schema: { params: PARAMS_CANAL, response: { "4xx": ESQUEMA_ERRO } },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const { serverId, channelId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(channelId)) return resposta.code(400).send(ERRO_ID);
      const apagado = await db.get(sql`DELETE FROM server_channels WHERE id = ${channelId} AND server_id = ${serverId}
        AND EXISTS (SELECT 1 FROM servers WHERE id = ${serverId} AND owner_id = ${idConta}) RETURNING id`);
      if (apagado === undefined) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      opcoes.aoApagar(serverId, channelId);
      opcoes.aoMudar(serverId);
      return resposta.code(204).send();
    },
  );
}
