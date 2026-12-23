// Cópia dos dados da própria conta (GET /auth/me/data), para a pessoa guardar.
// Só o que é dela: das conversas, apenas o que ela mesma escreveu.
import { and, asc, eq, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { semCache } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";
import { channelMessages, channelReactions, directMessages, directReactions, friendships, serverChannels, serverMembers, servers, userBlocks, users } from "./db/schema.ts";

export function registrarMeusDados(app: FastifyInstance, db: Banco): void {
  const contaDaSessao = consultarSessao(app, db);
  // shortcut: monta tudo na memória; passar a transmitir em partes se alguém guardar dezenas de milhares de mensagens.
  app.get("/auth/me/data", { onRequest: semCache, config: limitePorConta(app, "cópia dos dados", 5) }, async (requisicao, resposta) => {
    const id = await contaDaSessao(requisicao.headers.authorization);
    if (id === null) return sessaoInvalida(resposta);
    const outra = (coluna: typeof friendships.requesterId | typeof friendships.addresseeId) => eq(users.id, coluna);
    const amizade = { username: users.username, status: friendships.status, createdAt: friendships.createdAt, acceptedAt: friendships.acceptedAt };
    const [[conta], comunidades, pedi, recebi, bloqueados, canais, diretas, reacoes, reacoesDiretas] = await db.batch([
      db.select({ id: users.id, username: users.username, createdAt: users.createdAt, displayName: users.displayName, bio: users.bio }).from(users).where(eq(users.id, id)),
      db.select({ id: servers.id, name: servers.name, ownerId: servers.ownerId, createdAt: servers.createdAt, admin: serverMembers.admin })
        .from(serverMembers).innerJoin(servers, eq(servers.id, serverMembers.serverId)).where(eq(serverMembers.userId, id)),
      db.select(amizade).from(friendships).innerJoin(users, outra(friendships.addresseeId)).where(eq(friendships.requesterId, id)),
      db.select(amizade).from(friendships).innerJoin(users, outra(friendships.requesterId)).where(eq(friendships.addresseeId, id)),
      db.select({ username: users.username }).from(userBlocks).innerJoin(users, eq(users.id, userBlocks.blockedId)).where(eq(userBlocks.blockerId, id)),
      db.select({ server: servers.name, channel: serverChannels.name, text: channelMessages.text, media: channelMessages.media, createdAt: channelMessages.createdAt })
        .from(channelMessages).innerJoin(serverChannels, eq(serverChannels.id, channelMessages.channelId)).innerJoin(servers, eq(servers.id, serverChannels.serverId))
        .where(eq(channelMessages.authorId, id)).orderBy(asc(channelMessages.seq)),
      db.select({ with: users.username, text: directMessages.text, media: directMessages.media, createdAt: directMessages.createdAt })
        .from(directMessages).innerJoin(friendships, eq(friendships.id, directMessages.channelId))
        .innerJoin(users, or(and(eq(friendships.requesterId, id), eq(users.id, friendships.addresseeId)), and(eq(friendships.addresseeId, id), eq(users.id, friendships.requesterId))))
        .where(eq(directMessages.authorId, id)).orderBy(asc(directMessages.seq)),
      db.select({ messageId: channelReactions.messageId, emoji: channelReactions.emoji }).from(channelReactions).where(eq(channelReactions.userId, id)),
      db.select({ messageId: directReactions.messageId, emoji: directReactions.emoji }).from(directReactions).where(eq(directReactions.userId, id)),
    ]);
    const comMidia = <M extends { media: string | null }>(m: M) => ({ ...m, media: m.media === null ? null : (JSON.parse(m.media) as unknown) });
    return {
      account: conta,
      servers: comunidades.map(({ ownerId, ...s }) => ({ ...s, isOwner: ownerId === id })),
      friendships: [...pedi.map((a) => ({ ...a, requestedByMe: true })), ...recebi.map((a) => ({ ...a, requestedByMe: false }))],
      blocked: bloqueados.map((b) => b.username),
      channelMessages: canais.map(comMidia),
      directMessages: diretas.map(comMidia),
      reactions: [...reacoes, ...reacoesDiretas],
    };
  });
}
