// Convites para servidores (1.2.3).
//
// - Só o dono gera, lista e revoga os convites do próprio servidor. Para quem
//   não é dono, o servidor "não existe" (404), sem revelar nada.
// - O código (24 bytes aleatórios em base64url) aparece só na resposta da
//   criação. O banco guarda apenas o SHA-256 dele. O código nunca vai para
//   URL, registros, mensagens de erro ou listas.
// - Vale 24 horas e pode ser usado por várias contas. Vencido a partir do
//   instante expiresAt. Revogar ou vencer impede novas entradas e preserva
//   quem já entrou. Entrar nunca torna ninguém dono.
// - A conta é sempre a do token (UUID), nunca informada pelo cliente.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { FORMATO_UUID } from "@sapazana/shared";
import { and, asc, eq, gt, isNull, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { consultarSessao, chaveDaConta, sessaoInvalida } from "./auth/conta.ts";
import { erroDeLimite, ESQUEMA_ERRO, LIMITE_CORPO_BYTES, semCache, type LimiteTentativas } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";
import { serverInvites, serverMembers, servers } from "./db/schema.ts";
import { ESQUEMA_SERVIDOR } from "./servidores.ts";

export const DURACAO_CONVITE_MS = 24 * 60 * 60 * 1000;

// randomBytes(24) em base64url: sempre 32 caracteres deste alfabeto.
const FORMATO_CODIGO = /^[A-Za-z0-9_-]{32}$/;

const ERRO_CONVITE = { erro: "Convite inválido, vencido ou revogado." };
const ERRO_NAO_ENCONTRADO = { erro: "Servidor ou convite não encontrado." };
const ERRO_ID = { erro: "Identificador inválido." };
const ERRO_CORPO_VAZIO = { erro: "Esta rota não recebe dados no corpo." };

const ESQUEMA_CONVITE_CRIADO = {
  type: "object",
  additionalProperties: false,
  required: ["id", "createdAt", "expiresAt"],
  properties: {
    id: { type: "string" },
    code: { type: "string" },
    recipientId: { type: "string" },
    createdAt: { type: "string" },
    expiresAt: { type: "string" },
  },
} as const;

// Na lista, nunca o código.
const ESQUEMA_CONVITE_LISTADO = {
  type: "object",
  additionalProperties: false,
  required: ["id", "createdAt", "expiresAt"],
  properties: {
    id: { type: "string" },
    recipientId: { type: "string" },
    createdAt: { type: "string" },
    expiresAt: { type: "string" },
  },
} as const;

export interface OpcoesConvites {
  db: Banco;
  // Relógio em ms. Só os testes trocam; o servidor usa Date.now.
  agora: () => number;
  // Criações de convite por conta.
  limiteGeracao: LimiteTentativas;
  // Tentativas de entrada por conta (válidas ou não).
  limiteEntrada: LimiteTentativas;
  avisarConviteDireto: (amizadeId: string) => void;
  // 1.4.8c: convites ativos do servidor mudaram (vai só para o dono).
  avisarConvites: (serverId: string) => void;
  // 1.4.8c: a lista de servidores da conta mudou (entrou por convite).
  avisarServidores: (ids: string[]) => void;
}

export function hashDoCodigo(codigo: string): string {
  return createHash("sha256").update(codigo).digest("hex");
}

// Corpo de POST /invites/accept: somente { code } em texto.
export function lerCodigo(corpo: unknown): { ok: true; code: string } | { ok: false; mensagem: string } {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
    return { ok: false, mensagem: "Envie um objeto JSON com o campo code." };
  }
  const chaves = Object.keys(corpo);
  if (chaves.length !== 1 || chaves[0] !== "code") {
    return { ok: false, mensagem: "Envie somente o campo code." };
  }
  const { code } = corpo as { code: unknown };
  if (typeof code !== "string") {
    return { ok: false, mensagem: "O campo code deve ser um texto." };
  }
  return { ok: true, code };
}

// Rotas administrativas não recebem dados: aceita corpo ausente ou {}.
export function corpoVazio(corpo: unknown): boolean {
  if (corpo === undefined || corpo === null) return true;
  return typeof corpo === "object" && !Array.isArray(corpo) && Object.keys(corpo).length === 0;
}

export function registrarRotasConvites(app: FastifyInstance, opcoes: OpcoesConvites): void {
  const { db, agora, limiteGeracao, limiteEntrada } = opcoes;

  // Limites contam por conta (UUID do token). Sem token válido, conta pelo IP.
  // O token não é registrado: vira só a chave do contador, na memória.
  const chavePorConta = chaveDaConta(app);

  // Descarta metadados inativos há pelo menos 7 dias. Não altera vínculos.
  const limpar = () => {
    const corte = new Date(agora() - 7 * DURACAO_CONVITE_MS).toISOString();
    return db.run(sql`DELETE FROM server_invites WHERE expires_at <= ${corte} OR revoked_at <= ${corte}`);
  };
  app.addHook("onReady", async () => { await limpar(); });
  const rotina = setInterval(() => {
    void limpar().catch(() => console.error("Falha ao limpar convites inativos."));
  }, DURACAO_CONVITE_MS);
  rotina.unref();
  app.addHook("onClose", async () => { clearInterval(rotina); });

  const contaDaSessao = consultarSessao(app, db);

  async function ehDono(serverId: string, idConta: string): Promise<boolean> {
    const linha = await db
      .select({ id: servers.id })
      .from(servers)
      .where(and(eq(servers.id, serverId), eq(servers.ownerId, idConta)))
      .get();
    return linha !== undefined;
  }

  const paramsServidor = {
    type: "object",
    required: ["serverId"],
    properties: { serverId: { type: "string" } },
  } as const;

  // Usado no envio e no aceite. Os UUIDs vêm da sessão e do banco.
  const parDeAmigos = (remetente: string | SQL, destinatario: string) => sql`
    f.status = 'accepted' AND ((f.requester_id = ${remetente} AND f.addressee_id = ${destinatario})
      OR (f.requester_id = ${destinatario} AND f.addressee_id = ${remetente}))`;
  const semBloqueio = (remetente: string | SQL, destinatario: string) => sql`
    NOT EXISTS (SELECT 1 FROM user_blocks b
      WHERE (b.blocker_id = ${remetente} AND b.blocked_id = ${destinatario})
        OR (b.blocker_id = ${destinatario} AND b.blocked_id = ${remetente}))`;

  app.post<{ Params: { serverId: string } }>(
    "/servers/:serverId/invites",
    {
      bodyLimit: LIMITE_CORPO_BYTES,
      onRequest: semCache,
      config: {
        rateLimit: {
          max: limiteGeracao.maximo,
          timeWindow: limiteGeracao.janelaMs,
          keyGenerator: chavePorConta,
          errorResponseBuilder: erroDeLimite("criação de convites"),
        },
      },
      schema: {
        params: paramsServidor,
        response: {
          201: { type: "object", additionalProperties: false, required: ["invite"], properties: { invite: ESQUEMA_CONVITE_CRIADO } },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const { serverId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId)) return resposta.code(400).send(ERRO_ID);
      let destinatario: string | null = null;
      const corpo = requisicao.body;
      if (!corpoVazio(corpo)) {
        if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)
          || Object.keys(corpo).length !== 1 || !("recipientId" in corpo)
          || typeof corpo.recipientId !== "string" || !FORMATO_UUID.test(corpo.recipientId)) {
          return resposta.code(400).send({ erro: "Informe somente recipientId com um UUID válido." });
        }
        destinatario = corpo.recipientId;
      }


      const codigo = randomBytes(24).toString("base64url");
      const momento = agora();
      const convite = {
        id: randomUUID(),
        createdAt: new Date(momento).toISOString(),
        expiresAt: new Date(momento + DURACAO_CONVITE_MS).toISOString(),
      };
      if (destinatario !== null) {
        const gravado = await db.get(sql`
          INSERT INTO server_invites (id, server_id, code_hash, recipient_id, friendship_id, created_at, expires_at)
          SELECT ${convite.id}, s.id, ${hashDoCodigo(codigo)}, ${destinatario}, f.id, ${convite.createdAt}, ${convite.expiresAt}
          FROM servers s JOIN friendships f ON ${parDeAmigos(idConta, destinatario)}
          WHERE s.id = ${serverId} AND s.owner_id = ${idConta} AND ${semBloqueio(idConta, destinatario)}
            AND NOT EXISTS (SELECT 1 FROM server_members WHERE server_id = s.id AND user_id = ${destinatario})
            AND NOT EXISTS (SELECT 1 FROM server_bans WHERE server_id = s.id AND user_id = ${destinatario})
            AND NOT EXISTS (SELECT 1 FROM server_invites
              WHERE server_id = s.id AND recipient_id = ${destinatario} AND friendship_id = f.id
                AND revoked_at IS NULL AND expires_at > ${convite.createdAt})
          RETURNING friendship_id`) as [string] | undefined;
        if (!gravado) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
        opcoes.avisarConviteDireto(gravado[0]);
        opcoes.avisarConvites(serverId);
        return resposta.code(201).send({ invite: { ...convite, recipientId: destinatario } });
      }

      const gravado = await db.get(sql`
        INSERT INTO server_invites (id, server_id, code_hash, created_at, expires_at)
        SELECT ${convite.id}, id, ${hashDoCodigo(codigo)}, ${convite.createdAt}, ${convite.expiresAt}
        FROM servers WHERE id = ${serverId} AND owner_id = ${idConta} RETURNING id`);
      if (!gravado) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      opcoes.avisarConvites(serverId);
      return resposta.code(201).send({ invite: { ...convite, code: codigo } });
    },
  );

  app.get<{ Params: { serverId: string } }>(
    "/servers/:serverId/invites",
    {
      onRequest: semCache,
      schema: {
        params: paramsServidor,
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["invites"],
            properties: { invites: { type: "array", items: ESQUEMA_CONVITE_LISTADO } },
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
      if (!(await ehDono(serverId, idConta))) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);

      // Só os ativos: não revogados e ainda dentro do prazo. Ordem estável.
      const agoraIso = new Date(agora()).toISOString();
      const convites = await db
        .select({ id: serverInvites.id, createdAt: serverInvites.createdAt, expiresAt: serverInvites.expiresAt, recipientId: serverInvites.recipientId })
        .from(serverInvites)
        .where(and(eq(serverInvites.serverId, serverId), isNull(serverInvites.revokedAt), gt(serverInvites.expiresAt, agoraIso)))
        .orderBy(asc(serverInvites.createdAt), asc(serverInvites.id));
      return resposta.code(200).send({ invites: convites.map((c) => ({ ...c, recipientId: c.recipientId ?? undefined })) });
    },
  );

  app.post<{ Params: { serverId: string; inviteId: string } }>(
    "/servers/:serverId/invites/:inviteId/revoke",
    {
      bodyLimit: LIMITE_CORPO_BYTES,
      onRequest: semCache,
      schema: {
        params: {
          type: "object",
          required: ["serverId", "inviteId"],
          properties: { serverId: { type: "string" }, inviteId: { type: "string" } },
        },
        response: { "4xx": ESQUEMA_ERRO },
      },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const { serverId, inviteId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(inviteId)) return resposta.code(400).send(ERRO_ID);
      if (!corpoVazio(requisicao.body)) return resposta.code(400).send(ERRO_CORPO_VAZIO);
      if (!(await ehDono(serverId, idConta))) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);

      // Só o convite indicado, e só se for deste servidor. Revogar de novo
      // mantém a primeira data (idempotente).
      const agoraIso = new Date(agora()).toISOString();
      const revogado = await db
        .update(serverInvites)
        .set({ revokedAt: sql`coalesce(${serverInvites.revokedAt}, ${agoraIso})` })
        .where(and(eq(serverInvites.id, inviteId), eq(serverInvites.serverId, serverId)))
        .returning({ id: serverInvites.id, friendshipId: serverInvites.friendshipId })
        .get();
      if (revogado === undefined) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      if (revogado.friendshipId !== null) opcoes.avisarConviteDireto(revogado.friendshipId);
      opcoes.avisarConvites(serverId);
      return resposta.code(204).send();
    },
  );

  app.get<{ Params: { friendshipId: string } }>("/friends/:friendshipId/invites", {
    onRequest: semCache,
    schema: {
      response: {
        200: { type: "object", required: ["invites"], properties: {
          invites: { type: "array", items: {
            type: "object", required: ["id", "serverId", "serverName", "expiresAt", "joined"],
            properties: {
              id: { type: "string" }, serverId: { type: "string" }, serverName: { type: "string" },
              expiresAt: { type: "string" }, joined: { type: "boolean" },
            },
          } },
        } },
        "4xx": ESQUEMA_ERRO,
      },
    },
  }, async (requisicao, resposta) => {
    const idConta = await contaDaSessao(requisicao.headers.authorization);
    if (idConta === null) return sessaoInvalida(resposta);
    const { friendshipId } = requisicao.params;
    if (!FORMATO_UUID.test(friendshipId)) return resposta.code(400).send(ERRO_ID);
    const momento = new Date(agora()).toISOString();
    const linhas = (await db.all(sql`
      SELECT i.id, s.id, s.name, i.expires_at, m.user_id IS NOT NULL
      FROM server_invites i JOIN servers s ON s.id = i.server_id
      JOIN friendships f ON f.id = i.friendship_id AND ${parDeAmigos(sql`s.owner_id`, idConta)}
      LEFT JOIN server_members m ON m.server_id = s.id AND m.user_id = ${idConta}
      WHERE i.friendship_id = ${friendshipId} AND i.recipient_id = ${idConta}
        AND ${semBloqueio(sql`s.owner_id`, idConta)}
        AND (m.user_id IS NOT NULL OR (i.revoked_at IS NULL AND i.expires_at > ${momento}))
      ORDER BY i.revoked_at IS NULL DESC, i.created_at DESC, i.id`)) as [string, string, string, string, number][];
    // Se houve vários convites ao mesmo servidor, basta o cartão mais recente.
    const porServidor = new Map<string, { id: string; serverId: string; serverName: string; expiresAt: string; joined: boolean }>();
    for (const [id, serverId, serverName, expiresAt, membro] of linhas) {
      if (!porServidor.has(serverId)) porServidor.set(serverId, { id, serverId, serverName, expiresAt, joined: membro === 1 });
    }
    return resposta.send({ invites: [...porServidor.values()] });
  });

  for (const direto of [false, true]) {
    app.post(
      direto ? "/invites/direct/accept" : "/invites/accept",
      {
        bodyLimit: LIMITE_CORPO_BYTES,
        onRequest: semCache,
        config: {
          rateLimit: {
            max: limiteEntrada.maximo,
            timeWindow: limiteEntrada.janelaMs,
            keyGenerator: chavePorConta,
            errorResponseBuilder: erroDeLimite("entrada por convite"),
          },
        },
        schema: {
          response: {
            200: { type: "object", additionalProperties: false, required: ["server"], properties: { server: ESQUEMA_SERVIDOR } },
            "4xx": ESQUEMA_ERRO,
          },
        },
      },
      async (requisicao, resposta) => {
        const idConta = await contaDaSessao(requisicao.headers.authorization);
        if (idConta === null) return sessaoInvalida(resposta);
        let alvo: SQL;
        if (direto) {
          const corpo = requisicao.body;
          if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)
            || Object.keys(corpo).length !== 1 || !("inviteId" in corpo)
            || typeof corpo.inviteId !== "string" || !FORMATO_UUID.test(corpo.inviteId)) {
            return resposta.code(400).send(ERRO_ID);
          }
          const dono = sql`(SELECT owner_id FROM servers WHERE id = server_invites.server_id)`;
          alvo = sql`server_invites.id = ${corpo.inviteId} AND recipient_id = ${idConta}
            AND EXISTS (SELECT 1 FROM friendships f WHERE f.id = server_invites.friendship_id AND ${parDeAmigos(dono, idConta)})
            AND ${semBloqueio(dono, idConta)}`;
        } else {
          const leitura = lerCodigo(requisicao.body);
          if (!leitura.ok) return resposta.code(400).send({ erro: leitura.mensagem });
          if (!FORMATO_CODIGO.test(leitura.code)) return resposta.code(404).send(ERRO_CONVITE);
          alvo = sql`code_hash = ${hashDoCodigo(leitura.code)} AND recipient_id IS NULL`;
        }

        const agoraIso = new Date(agora()).toISOString();
        // Numa única transação: entra se o convite estiver válido AGORA e lê o
        // servidor. Sem janela entre conferir e gravar. Só o par já existente é
        // ignorado (adesão repetida); qualquer outra falha do banco vira 500.
        const [, linhas] = await db.batch([
          db.run(sql`
            INSERT INTO server_members (server_id, user_id)
            SELECT server_id, ${idConta} FROM server_invites
            WHERE ${alvo} AND revoked_at IS NULL AND expires_at > ${agoraIso}
              AND (SELECT count(*) FROM server_members WHERE server_id = server_invites.server_id) < 500
              AND NOT EXISTS (SELECT 1 FROM server_bans b WHERE b.server_id = server_invites.server_id AND b.user_id = ${idConta})
            ON CONFLICT (server_id, user_id) DO NOTHING`),
          db
            .select({ id: servers.id, name: servers.name, createdAt: servers.createdAt, ownerId: servers.ownerId, friendshipId: serverInvites.friendshipId })
            .from(serverInvites)
            .innerJoin(servers, eq(servers.id, serverInvites.serverId))
            .innerJoin(serverMembers, and(eq(serverMembers.serverId, servers.id), eq(serverMembers.userId, idConta)))
            .where(and(alvo, isNull(serverInvites.revokedAt), gt(serverInvites.expiresAt, agoraIso))),
        ]);
        const servidor = linhas[0];
        if (servidor === undefined) return resposta.code(404).send(ERRO_CONVITE);
        const { ownerId, friendshipId, ...dados } = servidor;
        if (friendshipId !== null) opcoes.avisarConviteDireto(friendshipId);
        opcoes.avisarServidores([idConta]);
        return resposta.code(200).send({ server: { ...dados, isOwner: ownerId === idConta } });
      },
    );
  }
}
