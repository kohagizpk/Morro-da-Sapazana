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
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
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
  required: ["id", "code", "createdAt", "expiresAt"],
  properties: {
    id: { type: "string" },
    code: { type: "string" },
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
      if (!corpoVazio(requisicao.body)) return resposta.code(400).send(ERRO_CORPO_VAZIO);


      const codigo = randomBytes(24).toString("base64url");
      const momento = agora();
      const convite = {
        id: randomUUID(),
        createdAt: new Date(momento).toISOString(),
        expiresAt: new Date(momento + DURACAO_CONVITE_MS).toISOString(),
      };
      const gravado = await db.get(sql`
        INSERT INTO server_invites (id, server_id, code_hash, created_at, expires_at)
        SELECT ${convite.id}, id, ${hashDoCodigo(codigo)}, ${convite.createdAt}, ${convite.expiresAt}
        FROM servers WHERE id = ${serverId} AND owner_id = ${idConta} RETURNING id`);
      if (!gravado) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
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
        .select({ id: serverInvites.id, createdAt: serverInvites.createdAt, expiresAt: serverInvites.expiresAt })
        .from(serverInvites)
        .where(and(eq(serverInvites.serverId, serverId), isNull(serverInvites.revokedAt), gt(serverInvites.expiresAt, agoraIso)))
        .orderBy(asc(serverInvites.createdAt), asc(serverInvites.id));
      return resposta.code(200).send({ invites: convites });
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
        .returning({ id: serverInvites.id })
        .get();
      if (revogado === undefined) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      return resposta.code(204).send();
    },
  );

  app.post(
    "/invites/accept",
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
      const leitura = lerCodigo(requisicao.body);
      if (!leitura.ok) return resposta.code(400).send({ erro: leitura.mensagem });
      // Fora do formato não pode existir: mesma resposta de código desconhecido.
      if (!FORMATO_CODIGO.test(leitura.code)) return resposta.code(404).send(ERRO_CONVITE);

      const codeHash = hashDoCodigo(leitura.code);
      const agoraIso = new Date(agora()).toISOString();
      // Numa única transação: entra se o convite estiver válido AGORA e lê o
      // servidor. Sem janela entre conferir e gravar. Só o par já existente é
      // ignorado (adesão repetida); qualquer outra falha do banco vira 500.
      const [, linhas] = await db.batch([
        db.run(sql`
          INSERT INTO server_members (server_id, user_id)
          SELECT server_id, ${idConta} FROM server_invites
          WHERE code_hash = ${codeHash} AND revoked_at IS NULL AND expires_at > ${agoraIso}
            AND (SELECT count(*) FROM server_members WHERE server_id = server_invites.server_id) < 500
          ON CONFLICT (server_id, user_id) DO NOTHING`),
        db
          .select({ id: servers.id, name: servers.name, createdAt: servers.createdAt, ownerId: servers.ownerId })
          .from(serverInvites)
          .innerJoin(servers, eq(servers.id, serverInvites.serverId))
          .innerJoin(serverMembers, and(eq(serverMembers.serverId, servers.id), eq(serverMembers.userId, idConta)))
          .where(and(eq(serverInvites.codeHash, codeHash), isNull(serverInvites.revokedAt), gt(serverInvites.expiresAt, agoraIso))),
      ]);
      const servidor = linhas[0];
      if (servidor === undefined) return resposta.code(404).send(ERRO_CONVITE);
      const { ownerId, ...dados } = servidor;
      return resposta.code(200).send({ server: { ...dados, isOwner: ownerId === idConta } });
    },
  );
}
