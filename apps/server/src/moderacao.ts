// Administração do servidor. Três níveis: dono (servers.owner_id) > admin > membro.
//
// - Admin e dono expulsam, silenciam e ensurdecem membros no servidor inteiro e
//   movem pessoas entre chamadas (esse último pelo tempo real). Só agem sobre quem
//   está abaixo: o admin não mexe em outro admin nem no dono; o dono mexe em todos
//   (menos nele mesmo).
// - Admin e dono declaram novos admins. Só o dono tira o cargo de admin.
// - Banir é expulsar e impedir a volta por qualquer convite. Admin e dono banem,
//   veem a lista e desbanem.
// - Qualquer membro sai sozinho (DELETE do próprio id). O dono não sai: apaga o servidor.
// - Para quem não é membro, o servidor "não existe" (404), sem revelar nada.
// - Silêncio e ensurdecimento são do servidor: a chamada é direta entre as pessoas,
//   então quem cumpre são os apps (o do silenciado fecha o microfone e os outros
//   deixam de tocar a voz dele).
import { FORMATO_UUID } from "@sapazana/shared";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, invalido, LIMITE_CORPO_BYTES, semCache } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";
import { serverBans, serverInvites, serverMembers, servers, users } from "./db/schema.ts";

// 0 membro, 1 admin, 2 dono. null: não participa do servidor.
export type Papel = 0 | 1 | 2;

export async function papelDe(db: Banco, serverId: string, conta: string): Promise<Papel | null> {
  const linha = (await db.get(sql`
    SELECT sm.admin, s.owner_id = sm.user_id FROM server_members sm
    JOIN servers s ON s.id = sm.server_id
    WHERE sm.server_id = ${serverId} AND sm.user_id = ${conta}`)) as [number, number] | undefined;
  if (linha === undefined) return null;
  return linha[1] === 1 ? 2 : linha[0] === 1 ? 1 : 0;
}

const ERRO_NAO_ENCONTRADO = { erro: "Servidor não encontrado." };
const ERRO_ID = { erro: "Identificador inválido." };
const ERRO_PESSOA = { erro: "Essa pessoa não está neste servidor." };
const ERRO_SEM_PERMISSAO = { erro: "Você não tem permissão para isso." };

const PARAMS_SERVIDOR = { type: "object", required: ["serverId"], properties: { serverId: { type: "string" } } } as const;

const PARAMS_MEMBRO = {
  type: "object",
  required: ["serverId", "userId"],
  properties: { serverId: { type: "string" }, userId: { type: "string" } },
} as const;

type Mudanca = { admin?: boolean; muted?: boolean; deafened?: boolean };

// Corpo do PATCH: de uma a três chaves, todas booleanas.
export function lerMudanca(corpo: unknown): { ok: true; mudanca: Mudanca } | { ok: false; mensagem: string } {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) return invalido("Envie um objeto JSON.");
  const chaves = Object.keys(corpo);
  if (chaves.length === 0 || chaves.some((c) => c !== "admin" && c !== "muted" && c !== "deafened")) {
    return invalido("Envie só admin, muted e/ou deafened.");
  }
  if (chaves.some((c) => typeof (corpo as Record<string, unknown>)[c] !== "boolean")) {
    return invalido("Os campos devem ser verdadeiro ou falso.");
  }
  return { ok: true, mudanca: corpo as Mudanca };
}

// aoMudar: avisa os membros que algo mudou; aoExpulsar: tira a pessoa da chamada e da conversa agora.
export function registrarRotasModeracao(
  app: FastifyInstance,
  opcoes: { db: Banco; agora: () => number; aoMudar: (serverId: string) => void; aoRevogar: (serverId: string) => void; aoExpulsar: (serverId: string, userId: string) => void },
): void {
  const { db } = opcoes;
  const contaDaSessao = consultarSessao(app, db);

  // Quem manda e quem é cada um; null já respondeu o erro.
  async function conferir(serverId: string, userId: string, conta: string, resposta: import("fastify").FastifyReply) {
    const eu = await papelDe(db, serverId, conta);
    if (eu === null) return void resposta.code(404).send(ERRO_NAO_ENCONTRADO);
    if (eu === 0 || userId === conta) return void resposta.code(403).send(ERRO_SEM_PERMISSAO);
    const alvo = await papelDe(db, serverId, userId);
    if (alvo === null) return void resposta.code(404).send(ERRO_PESSOA);
    return { eu, alvo };
  }

  // Quem é o dono, os admins, os silenciados e os ensurdecidos. Só membros leem.
  app.get<{ Params: { serverId: string } }>(
    "/servers/:serverId/moderation",
    {
      onRequest: semCache,
      schema: {
        params: PARAMS_SERVIDOR,
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["owner", "admins", "muted", "deafened"],
            properties: {
              owner: { type: "string" },
              admins: { type: "array", items: { type: "string" } },
              muted: { type: "array", items: { type: "string" } },
              deafened: { type: "array", items: { type: "string" } },
            },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const conta = await contaDaSessao(requisicao.headers.authorization);
      if (conta === null) return sessaoInvalida(resposta);
      const { serverId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId)) return resposta.code(400).send(ERRO_ID);
      if ((await papelDe(db, serverId, conta)) === null) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      const dono = await db.select({ id: servers.ownerId }).from(servers).where(eq(servers.id, serverId)).get();
      const linhas = await db
        .select({ id: serverMembers.userId, admin: serverMembers.admin, muted: serverMembers.muted, deafened: serverMembers.deafened })
        .from(serverMembers)
        .where(eq(serverMembers.serverId, serverId));
      const de = (campo: "admin" | "muted" | "deafened") => linhas.filter((l) => l[campo]).map((l) => l.id);
      return resposta.code(200).send({ owner: dono?.id ?? "", admins: de("admin"), muted: de("muted"), deafened: de("deafened") });
    },
  );

  app.patch<{ Params: { serverId: string; userId: string } }>(
    "/servers/:serverId/members/:userId",
    {
      config: limitePorConta(app, "administração do servidor", 120),
      bodyLimit: LIMITE_CORPO_BYTES,
      onRequest: semCache,
      schema: { params: PARAMS_MEMBRO, response: { "4xx": ESQUEMA_ERRO } },
    },
    async (requisicao, resposta) => {
      const conta = await contaDaSessao(requisicao.headers.authorization);
      if (conta === null) return sessaoInvalida(resposta);
      const { serverId, userId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(userId)) return resposta.code(400).send(ERRO_ID);
      const leitura = lerMudanca(requisicao.body);
      if (!leitura.ok) return resposta.code(400).send({ erro: leitura.mensagem });
      const { admin, muted, deafened } = leitura.mudanca;
      const papeis = await conferir(serverId, userId, conta, resposta);
      if (!papeis) return;
      const { eu, alvo } = papeis;
      // Ninguém mexe no dono; só o dono tira o cargo de admin; silenciar e
      // ensurdecer só quem está abaixo.
      const semPermissao =
        alvo === 2 ||
        (admin === false && eu < 2) ||
        ((muted !== undefined || deafened !== undefined) && eu <= alvo);
      if (semPermissao) return resposta.code(403).send(ERRO_SEM_PERMISSAO);
      // shortcut: confere e grava em dois passos; um cargo que mude entre eles vale até a próxima ação.
      // Quem vira admin deixa de estar silenciado ou ensurdecido. Quem já era não
      // ganha nada: senão um admin tiraria de outro o silêncio posto pelo dono.
      const virouAdmin = admin === true && alvo === 0 ? 1 : 0;
      await db.run(sql`UPDATE server_members SET
        admin = COALESCE(${admin === undefined ? null : Number(admin)}, admin),
        muted = CASE WHEN ${virouAdmin} = 1 THEN 0 ELSE COALESCE(${muted === undefined ? null : Number(muted)}, muted) END,
        deafened = CASE WHEN ${virouAdmin} = 1 THEN 0 ELSE COALESCE(${deafened === undefined ? null : Number(deafened)}, deafened) END
        WHERE server_id = ${serverId} AND user_id = ${userId}`);
      opcoes.aoMudar(serverId);
      return resposta.code(204).send();
    },
  );

  // Expulsar: sai do servidor na hora. Os convites ativos são revogados junto:
  // sem isso, a pessoa voltava com o mesmo código. Um convite novo ainda vale.
  // Com o próprio id, a pessoa sai sozinha, e os convites continuam.
  // shortcut: quem sai e volta por convite perde o silêncio; banir resolve, guardar o silêncio à parte se virar abuso.
  app.delete<{ Params: { serverId: string; userId: string } }>(
    "/servers/:serverId/members/:userId",
    {
      config: limitePorConta(app, "administração do servidor", 120),
      onRequest: semCache,
      schema: { params: PARAMS_MEMBRO, response: { "4xx": ESQUEMA_ERRO } },
    },
    async (requisicao, resposta) => {
      const conta = await contaDaSessao(requisicao.headers.authorization);
      if (conta === null) return sessaoInvalida(resposta);
      const { serverId, userId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(userId)) return resposta.code(400).send(ERRO_ID);
      if (userId === conta) {
        // Permissão e saída num comando só: quem virou dono no meio não sai.
        const saiu = await db.get(sql`DELETE FROM server_members WHERE server_id = ${serverId} AND user_id = ${conta}
          AND NOT EXISTS (SELECT 1 FROM servers WHERE id = ${serverId} AND owner_id = ${conta}) RETURNING user_id`);
        if (saiu === undefined) {
          if ((await papelDe(db, serverId, conta)) === null) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
          return resposta.code(403).send({ erro: "Quem é dono não sai do servidor. Você pode apagá-lo." });
        }
        opcoes.aoExpulsar(serverId, conta);
        opcoes.aoMudar(serverId);
        return resposta.code(204).send();
      }
      const papeis = await conferir(serverId, userId, conta, resposta);
      if (!papeis) return;
      if (papeis.alvo >= papeis.eu) return resposta.code(403).send(ERRO_SEM_PERMISSAO);
      await db.batch([
        db.delete(serverMembers).where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, userId))),
        db.update(serverInvites).set({ revokedAt: new Date(opcoes.agora()).toISOString() })
          .where(and(eq(serverInvites.serverId, serverId), isNull(serverInvites.revokedAt))),
      ]);
      opcoes.aoExpulsar(serverId, userId);
      opcoes.aoRevogar(serverId);
      opcoes.aoMudar(serverId);
      return resposta.code(204).send();
    },
  );

  // Banidos do servidor, do mais antigo ao mais novo. Só admin e dono leem.
  app.get<{ Params: { serverId: string } }>(
    "/servers/:serverId/bans",
    {
      onRequest: semCache,
      schema: {
        params: PARAMS_SERVIDOR,
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["bans"],
            properties: {
              bans: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["id", "username", "displayName"],
                  properties: { id: { type: "string" }, username: { type: "string" }, displayName: { type: "string" } },
                },
              },
            },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const conta = await contaDaSessao(requisicao.headers.authorization);
      if (conta === null) return sessaoInvalida(resposta);
      const { serverId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId)) return resposta.code(400).send(ERRO_ID);
      const eu = await papelDe(db, serverId, conta);
      if (eu === null) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      if (eu === 0) return resposta.code(403).send(ERRO_SEM_PERMISSAO);
      const bans = await db
        .select({ id: users.id, username: users.username, displayName: users.displayName })
        .from(serverBans)
        .innerJoin(users, eq(users.id, serverBans.userId))
        .where(eq(serverBans.serverId, serverId))
        .orderBy(asc(serverBans.createdAt), asc(users.id));
      return resposta.code(200).send({ bans });
    },
  );

  const rotaDeBan = {
    config: limitePorConta(app, "administração do servidor", 120),
    onRequest: semCache,
    schema: { params: PARAMS_MEMBRO, response: { "4xx": ESQUEMA_ERRO } },
  };

  // Banir quem está no servidor: sai agora e não volta. Os convites dos outros continuam.
  app.put<{ Params: { serverId: string; userId: string } }>("/servers/:serverId/bans/:userId", rotaDeBan, async (requisicao, resposta) => {
    const conta = await contaDaSessao(requisicao.headers.authorization);
    if (conta === null) return sessaoInvalida(resposta);
    const { serverId, userId } = requisicao.params;
    if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(userId)) return resposta.code(400).send(ERRO_ID);
    const papeis = await conferir(serverId, userId, conta, resposta);
    if (!papeis) return;
    if (papeis.alvo >= papeis.eu) return resposta.code(403).send(ERRO_SEM_PERMISSAO);
    await db.batch([
      db.insert(serverBans).values({ serverId, userId, createdAt: new Date(opcoes.agora()).toISOString() }).onConflictDoNothing(),
      db.delete(serverMembers).where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, userId))),
    ]);
    opcoes.aoExpulsar(serverId, userId);
    opcoes.aoMudar(serverId);
    return resposta.code(204).send();
  });

  app.delete<{ Params: { serverId: string; userId: string } }>("/servers/:serverId/bans/:userId", rotaDeBan, async (requisicao, resposta) => {
    const conta = await contaDaSessao(requisicao.headers.authorization);
    if (conta === null) return sessaoInvalida(resposta);
    const { serverId, userId } = requisicao.params;
    if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(userId)) return resposta.code(400).send(ERRO_ID);
    const eu = await papelDe(db, serverId, conta);
    if (eu === null) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
    if (eu === 0) return resposta.code(403).send(ERRO_SEM_PERMISSAO);
    await db.delete(serverBans).where(and(eq(serverBans.serverId, serverId), eq(serverBans.userId, userId)));
    return resposta.code(204).send();
  });
}
