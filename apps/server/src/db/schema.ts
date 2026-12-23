// Estrutura das tabelas do banco. Depois de mudar este arquivo, gere uma
// migração nova com: npm run db:generate -w @sapazana/server
import { sql } from "drizzle-orm";
import { blob, check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  // Identificador aleatório (UUID) criado pelo servidor.
  id: text("id").primaryKey(),
  // Nome de login, sempre gravado em minúsculas. UNIQUE impede nomes repetidos.
  username: text("username").notNull().unique(),
  // Hash Argon2id da senha. A senha em si nunca é gravada.
  passwordHash: text("password_hash").notNull(),
  // Data de criação em UTC no formato ISO 8601 (ex.: 2026-12-15T23:59:59.000Z).
  createdAt: text("created_at").notNull(),
  // Perfil (1.1d.1). Nome livre para exibição, começa igual ao username.
  // Sem padrão aqui: o cadastro precisa informar (o TypeScript cobra).
  displayName: text("display_name").notNull(),
  // Texto simples, pode ficar vazio.
  bio: text("bio").notNull().default(""),
});

// Sessões renováveis (1.8). O código de renovação nunca é gravado: só o
// SHA-256 dele. Cada renovação troca o código (token_hash) e guarda o anterior
// (previous_hash): se o anterior voltar, alguém copiou o código, e a sessão é
// apagada. Sair, ficar 90 dias sem uso ou apagar a conta apaga a linha.
export const userSessions = sqliteTable(
  "user_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    previousHash: text("previous_hash").unique(),
    // UTC em ISO 8601, gerados pelo backend.
    createdAt: text("created_at").notNull(),
    lastUsedAt: text("last_used_at").notNull(),
  },
  (tabela) => [index("user_sessions_user_id_idx").on(tabela.userId)],
);

// Fotos de perfil e banners (1.6a.2). Só a versão refeita pelo servidor
// (imagens.ts: WebP, tamanho fixo, sem metadados). Uma de cada tipo por conta;
// version muda a cada troca (ETag). Apagar a conta apaga as fotos.
// shortcut: as fotos ficam no SQLite e entram nos 7 backups; trocar por armazenamento de arquivos se o disco (10 GB) apertar.
export const userImages = sqliteTable(
  "user_images",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["avatar", "banner"] }).notNull(),
    data: blob("data", { mode: "buffer" }).notNull(),
    version: text("version").notNull(),
  },
  (tabela) => [
    primaryKey({ columns: [tabela.userId, tabela.kind] }),
    check("user_images_kind", sql`kind IN ('avatar', 'banner')`),
  ],
);

// Servidores (1.2.1): o espaço de uma comunidade. owner_id é a única fonte
// de verdade sobre quem é dono. Sem ON DELETE: a exclusão da conta passa a
// comunidade ao membro mais antigo ou a apaga antes (auth/exclusao.ts).
export const servers = sqliteTable(
  "servers",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id),
    // UTC em ISO 8601, gerado pelo backend.
    createdAt: text("created_at").notNull(),
  },
  (tabela) => [index("servers_owner_id_idx").on(tabela.ownerId)],
);

// Soundboard: sons curtos (até 7 s) de cada servidor. O áudio fica em disco
// (pasta sounds/, nome = id); aqui só os dados. Sai junto com o servidor.
export const serverSounds = sqliteTable(
  "server_sounds",
  {
    id: text("id").primaryKey(),
    serverId: text("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    emoji: text("emoji"),
    type: text("type").notNull(),
    size: integer("size").notNull(),
    durationMs: integer("duration_ms").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull(),
  },
  (tabela) => [index("server_sounds_server_id_idx").on(tabela.serverId)],
);

// Ícone do servidor (1.6c). Mesmas regras das fotos de perfil (user_images).
// Só o dono troca; apagar o servidor apaga o ícone.
export const serverImages = sqliteTable("server_images", {
  serverId: text("server_id")
    .primaryKey()
    .references(() => servers.id, { onDelete: "cascade" }),
  data: blob("data", { mode: "buffer" }).notNull(),
  version: text("version").notNull(),
});

// Quem participa de cada servidor. O par servidor/conta é a chave primária,
// então a mesma conta não entra duas vezes no mesmo servidor.
export const serverMembers = sqliteTable(
  "server_members",
  {
    serverId: text("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Administração: admin (declarado pelo dono ou por outro admin), silenciado e
    // ensurdecido no servidor inteiro. O dono é servers.owner_id.
    admin: integer("admin", { mode: "boolean" }).notNull().default(false),
    muted: integer("muted", { mode: "boolean" }).notNull().default(false),
    deafened: integer("deafened", { mode: "boolean" }).notNull().default(false),
  },
  (tabela) => [
    primaryKey({ columns: [tabela.serverId, tabela.userId] }),
    index("server_members_user_id_idx").on(tabela.userId),
  ],
);

// Banidos de cada servidor: nenhum convite funciona para eles até alguém desbanir.
export const serverBans = sqliteTable(
  "server_bans",
  {
    serverId: text("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull(),
  },
  (tabela) => [primaryKey({ columns: [tabela.serverId, tabela.userId] }), index("server_bans_user_id_idx").on(tabela.userId)],
);

// Amizades (1.4.1). Uma linha por par de contas, nas duas direções: o índice
// único usa o menor e o maior id, então A→B e B→A não convivem. requester_id
// é sempre quem pediu primeiro. 'pending' vira 'accepted' só pelo aceite do
// destinatário; recusa e cancelamento apagam a linha. Apagar qualquer uma das
// contas apaga o vínculo. A identidade é o UUID, nunca o @.
export const friendships = sqliteTable(
  "friendships",
  {
    id: text("id").primaryKey(),
    requesterId: text("requester_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addresseeId: text("addressee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["pending", "accepted"] }).notNull(),
    // UTC em ISO 8601, gerados pelo backend. accepted_at só existe no aceite.
    createdAt: text("created_at").notNull(),
    acceptedAt: text("accepted_at"),
  },
  (tabela) => [
    uniqueIndex("friendships_pair_unique").on(sql`min(requester_id, addressee_id)`, sql`max(requester_id, addressee_id)`),
    index("friendships_requester_id_idx").on(tabela.requesterId),
    index("friendships_addressee_id_idx").on(tabela.addresseeId),
    check("friendships_not_self", sql`requester_id <> addressee_id`),
    check(
      "friendships_status",
      sql`(status = 'pending' AND accepted_at IS NULL) OR (status = 'accepted' AND accepted_at IS NOT NULL)`,
    ),
  ],
);

// Convites (1.2.3). O código nunca é gravado: só o SHA-256 dele, único. O id
// é o identificador administrativo (para listar e revogar), distinto do código.
// Apagar o servidor apaga os convites dele.
export const serverInvites = sqliteTable(
  "server_invites",
  {
    id: text("id").primaryKey(),
    serverId: text("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull().unique(),
    recipientId: text("recipient_id").references(() => users.id, { onDelete: "cascade" }),
    friendshipId: text("friendship_id").references(() => friendships.id, { onDelete: "cascade" }),
    // UTC em ISO 8601, gerados pelo backend. Vencido a partir de expires_at.
    createdAt: text("created_at").notNull(),
    expiresAt: text("expires_at").notNull(),
    // Preenchido ao revogar; nulo enquanto o convite não foi revogado.
    revokedAt: text("revoked_at"),
  },
  (tabela) => [
    index("server_invites_server_id_created_at_idx").on(tabela.serverId, tabela.createdAt),
    index("server_invites_friendship_idx").on(tabela.friendshipId),
    index("server_invites_recipient_idx").on(tabela.serverId, tabela.recipientId),
    check("server_invites_direct_pair", sql`(recipient_id IS NULL) = (friendship_id IS NULL)`),
  ],
);

// Canais de texto (1.3.1). O nome não repete dentro do mesmo servidor
// (comparação exata). Apagar o servidor apaga os canais dele.
export const serverChannels = sqliteTable(
  "server_channels",
  {
    id: text("id").primaryKey(),
    serverId: text("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Canal de texto (mensagens) ou de voz (chamadas).
    kind: text("kind", { enum: ["text", "voice"] }).notNull().default("text"),
    // UTC em ISO 8601, gerado pelo backend.
    createdAt: text("created_at").notNull(),
  },
  (tabela) => [
    // O nome só não repete entre canais do mesmo tipo (texto e voz podem ter o mesmo nome).
    uniqueIndex("server_channels_server_id_kind_name_unique").on(tabela.serverId, tabela.kind, tabela.name),
    index("server_channels_server_id_created_at_id_idx").on(tabela.serverId, tabela.createdAt, tabela.id),
  ],
);

// Mensagens de texto (1.3.3a). seq é a ordem de inserção: AUTOINCREMENT nunca
// reaproveita números, então a ordem e a paginação ficam estáveis mesmo com
// várias mensagens no mesmo milissegundo. seq não sai da API; o id (UUID) é o
// identificador público. Apagar o canal (ou o servidor) ou a conta do autor
// apaga as mensagens. O par conta/canal/clientMessageId é único: um reenvio
// nunca grava duas vezes.
export const channelMessages = sqliteTable(
  "channel_messages",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    id: text("id").notNull().unique(),
    channelId: text("channel_id")
      .notNull()
      .references(() => serverChannels.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientMessageId: text("client_message_id").notNull(),
    text: text("text").notNull(),
    // GIF ou anexo, em JSON montado pelo servidor (mensagens.ts). Nulo: só texto.
    media: text("media"),
    // UTC em ISO 8601, gerado pelo backend. Base da retenção de 30 dias.
    createdAt: text("created_at").notNull(),
    // Id da mensagem respondida, do mesmo canal. Sem FK: apagada a original, a resposta fica.
    replyTo: text("reply_to"),
    // Preenchido enquanto fixada. Mensagem fixada não vence aos 30 dias.
    pinnedAt: text("pinned_at"),
  },
  (tabela) => [
    uniqueIndex("channel_messages_author_channel_client_unique").on(tabela.authorId, tabela.channelId, tabela.clientMessageId),
    index("channel_messages_channel_id_seq_idx").on(tabela.channelId, tabela.seq),
    index("channel_messages_created_at_idx").on(tabela.createdAt),
    // Migração 0016 revisada à mão. O gerador separa os argumentos de json_extract na vírgula.
    index("channel_attachment_idx").on(sql`json_extract(${tabela.media}, '$.id')`, tabela.createdAt),
  ],
);

// O canal privado é a amizade. Apagar o vínculo apaga a conversa dos dois.
export const directMessages = sqliteTable(
  "direct_messages",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    id: text("id").notNull().unique(),
    channelId: text("channel_id")
      .notNull()
      .references(() => friendships.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientMessageId: text("client_message_id").notNull(),
    text: text("text").notNull(),
    // GIF ou anexo, em JSON montado pelo servidor (mensagens.ts). Nulo: só texto.
    media: text("media"),
    // UTC em ISO 8601, gerado pelo backend. Base da retenção de 30 dias.
    createdAt: text("created_at").notNull(),
    // Id da mensagem respondida, do mesmo canal. Sem FK: apagada a original, a resposta fica.
    replyTo: text("reply_to"),
    // Preenchido enquanto fixada. Mensagem fixada não vence aos 30 dias.
    pinnedAt: text("pinned_at"),
  },
  (tabela) => [
    uniqueIndex("direct_messages_author_channel_client_unique").on(tabela.authorId, tabela.channelId, tabela.clientMessageId),
    index("direct_messages_channel_id_seq_idx").on(tabela.channelId, tabela.seq),
    index("direct_messages_created_at_idx").on(tabela.createdAt),
    index("direct_attachment_idx").on(sql`json_extract(${tabela.media}, '$.id')`, tabela.createdAt),
  ],
);

// Reações com emoji: cada conta usa cada emoji uma vez por mensagem.
export const channelReactions = sqliteTable(
  "channel_reactions",
  {
    messageId: text("message_id").notNull().references(() => channelMessages.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
  },
  (tabela) => [primaryKey({ columns: [tabela.messageId, tabela.emoji, tabela.userId] }), index("channel_reactions_user_id_idx").on(tabela.userId)],
);

export const directReactions = sqliteTable(
  "direct_reactions",
  {
    messageId: text("message_id").notNull().references(() => directMessages.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
  },
  (tabela) => [primaryKey({ columns: [tabela.messageId, tabela.emoji, tabela.userId] }), index("direct_reactions_user_id_idx").on(tabela.userId)],
);

// O que cada conta silenciou (sem som nem contador). target_id: servidor,
// canal ou amizade, por isso sem FK; sobras são apagadas na limpeza diária.
export const mutes = sqliteTable(
  "mutes",
  {
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    targetId: text("target_id").notNull(),
  },
  (tabela) => [primaryKey({ columns: [tabela.userId, tabela.targetId] })],
);

// Bloqueio direcional. Cada conta pode desfazer apenas os próprios bloqueios.
export const userBlocks = sqliteTable(
  "user_blocks",
  {
    blockerId: text("blocker_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  },
  (tabela) => [
    uniqueIndex("user_blocks_pair_unique").on(tabela.blockerId, tabela.blockedId),
    index("user_blocks_blocked_idx").on(tabela.blockedId),
    check("user_blocks_not_self", sql`blocker_id <> blocked_id`),
  ],
);

// Anexos das mensagens (anexos.ts). Os bytes ficam num arquivo com o nome do
// id na pasta de anexos; aqui só o tipo conferido pelos bytes, o nome e o tamanho.
// Anexo sem mensagem que o use some depois de um dia (e com a mensagem, aos 30).
export const attachments = sqliteTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (tabela) => [index("attachments_owner_id_idx").on(tabela.ownerId)],
);

// GIFs favoritos de cada conta (gifs.ts), do mais novo ao mais antigo.
export const gifFavorites = sqliteTable(
  "gif_favorites",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    gifId: text("gif_id").notNull(),
    url: text("url").notNull(),
    preview: text("preview").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (tabela) => [primaryKey({ columns: [tabela.userId, tabela.gifId] })],
);

// Juntos: o que já tocou em cada servidor e onde parou. Sai junto com o servidor.
export const juntosHistory = sqliteTable(
  "juntos_history",
  {
    serverId: text("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    videoId: text("video_id").notNull(),
    title: text("title").notNull(),
    duration: integer("duration").notNull(),
    position: integer("position").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (tabela) => [primaryKey({ columns: [tabela.serverId, tabela.videoId] })],
);
