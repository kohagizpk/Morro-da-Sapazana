// Rotas POST e GET /servers (1.2.1) e DELETE /servers/:serverId (só o dono). Um servidor é o espaço de uma
// comunidade. A conta é sempre a da sessão (UUID do token): o cliente nunca
// informa dono, membros ou permissões.
import { randomUUID } from "node:crypto";
import {
  FORMATO_UUID,
  NOME_SERVIDOR_MAXIMO,
  limparNomeDoServidor,
  problemaNoNomeDoServidor,
  type Servidor,
} from "@sapazana/shared";
import { asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, LIMITE_CORPO_BYTES, invalido, semCache } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";
import { serverMembers, servers } from "./db/schema.ts";

export const ESQUEMA_SERVIDOR = {
  type: "object",
  additionalProperties: false,
  required: ["id", "name", "createdAt", "isOwner"],
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    createdAt: { type: "string" },
    isOwner: { type: "boolean" },
  },
} as const;

// Corpo de POST /servers: só { name }, em texto. Nada é convertido nem
// ignorado em silêncio.
export function lerNovoServidor(corpo: unknown): { ok: true; name: string } | { ok: false; mensagem: string } {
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
  if (problemaNoNomeDoServidor(name) !== null) {
    return invalido(
      `O nome do servidor deve ter de 1 a ${NOME_SERVIDOR_MAXIMO} caracteres numa linha só, sem caracteres invisíveis de controle.`,
    );
  }
  return { ok: true, name: limparNomeDoServidor(name) };
}

// aoMudar: a lista de servidores destas contas mudou (1.4.8c).
// aoApagar: fecha chamadas e conversas abertas no servidor apagado e remove os arquivos dos sons dele.
export function registrarRotasServidores(
  app: FastifyInstance,
  opcoes: { db: Banco; aoMudar: (ids: string[]) => void; aoApagar: (serverId: string, sons: string[]) => Promise<void> },
): void {
  const { db } = opcoes;

  const contaDaSessao = consultarSessao(app, db);

  app.post(
    "/servers",
    {
      config: limitePorConta(app, "criação de servidores", 30),
      bodyLimit: LIMITE_CORPO_BYTES,
      onRequest: semCache,
      schema: {
        response: {
          201: { type: "object", additionalProperties: false, required: ["server"], properties: { server: ESQUEMA_SERVIDOR } },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) {
        return sessaoInvalida(resposta);
      }
      const leitura = lerNovoServidor(requisicao.body);
      if (!leitura.ok) {
        return resposta.code(400).send({ erro: leitura.mensagem });
      }

      const servidor: Servidor = { id: randomUUID(), name: leitura.name, createdAt: new Date().toISOString(), isOwner: true };
      // Comunidade e vínculo do dono numa única transação: ou os dois, ou nenhum.
      // Se a conta sumir entre a conferência e aqui, a chave estrangeira recusa (500).
      const [, inseridos] = (await db.batch([
        db.run(sql`INSERT INTO servers (id, name, owner_id, created_at)
          SELECT ${servidor.id}, ${servidor.name}, ${idConta}, ${servidor.createdAt}
          WHERE (SELECT count(*) FROM servers WHERE owner_id = ${idConta}) < 50`),
        db.all(sql`INSERT INTO server_members (server_id, user_id)
          SELECT id, owner_id FROM servers WHERE id = ${servidor.id} RETURNING server_id`),
      ])) as [unknown, unknown[]];
      if (!inseridos.length) return resposta.code(403).send({ erro: "Limite de 50 servidores por dono." });
      opcoes.aoMudar([idConta]);
      return resposta.code(201).send({ server: servidor });
    },
  );

  app.get(
    "/servers",
    {
      onRequest: semCache,
      schema: {
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["servers"],
            properties: { servers: { type: "array", items: ESQUEMA_SERVIDOR } },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) {
        return sessaoInvalida(resposta);
      }
      // Só os servidores dos quais a conta participa, do mais antigo ao mais novo.
      const linhas = await db
        .select({ id: servers.id, name: servers.name, createdAt: servers.createdAt, ownerId: servers.ownerId })
        .from(serverMembers)
        .innerJoin(servers, eq(serverMembers.serverId, servers.id))
        .where(eq(serverMembers.userId, idConta))
        .orderBy(asc(servers.createdAt), asc(servers.id));
      const lista: Servidor[] = linhas.map(({ ownerId, ...servidor }) => ({ ...servidor, isOwner: ownerId === idConta }));
      return resposta.code(200).send({ servers: lista });
    },
  );

  // Apaga o servidor com canais, mensagens, convites, ícone e sons (cascata).
  app.delete<{ Params: { serverId: string } }>(
    "/servers/:serverId",
    {
      config: limitePorConta(app, "apagar servidores", 30),
      onRequest: semCache,
      schema: { response: { "4xx": ESQUEMA_ERRO } },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const { serverId } = requisicao.params;
      if (!FORMATO_UUID.test(serverId)) return resposta.code(400).send({ erro: "Identificador inválido." });
      // Membros e sons lidos na mesma transação que apaga: depois não há de onde ler.
      const [membros, sons, apagados] = (await db.batch([
        db.all(sql`SELECT user_id FROM server_members WHERE server_id = ${serverId}`),
        db.all(sql`SELECT id FROM server_sounds WHERE server_id = ${serverId}`),
        db.all(sql`DELETE FROM servers WHERE id = ${serverId} AND owner_id = ${idConta} RETURNING id`),
      ])) as [string][][];
      if (!apagados?.length) return resposta.code(404).send({ erro: "Servidor não encontrado." });
      await opcoes.aoApagar(serverId, (sons ?? []).map(([id]) => id));
      opcoes.aoMudar((membros ?? []).map(([id]) => id));
      return resposta.code(204).send();
    },
  );
}
