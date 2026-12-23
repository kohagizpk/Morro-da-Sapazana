// Mensagens de texto (1.3.3a): GET e POST /servers/:serverId/channels/:channelId/messages.
//
// - Só quem participa do servidor lê e envia. Servidor ou canal inexistente,
//   canal de outro servidor, conta que não participa (ou deixou de participar):
//   o mesmo 404, sem revelar qual foi o caso.
// - A conta é sempre a do token. O corpo traz só { text, clientMessageId };
//   autor, data e permissões nunca vêm do cliente.
// - Reenvio seguro: mesma conta, canal e clientMessageId com o mesmo texto
//   devolve a mensagem já gravada (200); com outro texto, 409. O índice único
//   do banco garante isso mesmo com envios simultâneos.
// - Retenção local de 30 dias: vencidas somem das leituras e são apagadas ao
//   iniciar e a cada 24 horas. As fixadas ficam (na aba de fixadas) até serem desafixadas.
// - Em .../messages/:messageId: DELETE apaga (autor, ou admin e dono no servidor);
//   PUT/DELETE .../pin fixa (admin e dono no servidor; os dois na conversa privada);
//   PUT/DELETE .../reactions/:emoji reage. As fixadas saem em GET .../pins.
// - Nada de texto, token ou corpo vai para o terminal.
import { randomUUID } from "node:crypto";
import {
  CITACAO_MAXIMO,
  FIXADAS_MAXIMO,
  FORMATO_UUID,
  MENSAGEM_MAXIMO,
  MENSAGENS_POR_PAGINA,
  MENSAGENS_POR_PAGINA_MAXIMO,
  type Mensagem,
  type MidiaMensagem,
  type NovaMensagem,
  type NovaMidia,
  problemaNoTextoDaMensagem,
  REACOES_MAXIMO,
  urlDeGifValida,
} from "@sapazana/shared";
import { type SQL, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { chaveDaConta, consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, erroDeLimite, invalido, type LimiteTentativas, semCache } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";
import { papelDe } from "./moderacao.ts";

export const RETENCAO_MENSAGENS_MS = 30 * 24 * 60 * 60 * 1000;
const UM_DIA_MS = 24 * 60 * 60 * 1000;

// Maior corpo válido: 2.000 emojis escritos como "🐸" (12 bytes por
// ponto de código) dão 24.000 bytes, mais o UUID e as chaves. 32 KiB dá folga.
export const LIMITE_CORPO_MENSAGEM_BYTES = 32 * 1024;

const ERRO_NAO_ENCONTRADO = { erro: "Canal não encontrado." };
const ERRO_MENSAGEM = { erro: "Mensagem não encontrada." };
const ERRO_SEM_PERMISSAO = { erro: "Você não tem permissão para isso." };
const UM_EMOJI = /^\p{RGI_Emoji}$/v;
const ERRO_ID = { erro: "Identificador inválido." };
const ERRO_CURSOR = { erro: "Cursor inválido. Busque a página mais recente de novo." };
const ERRO_REPETIDO = { erro: "Este clientMessageId já foi usado com outro texto." };

const ESQUEMA_AUTOR = {
  type: "object",
  additionalProperties: false,
  required: ["id", "username", "displayName"],
  properties: { id: { type: "string" }, username: { type: "string" }, displayName: { type: "string" } },
} as const;

const ESQUEMA_MENSAGEM = {
  type: "object",
  additionalProperties: false,
  required: ["id", "channelId", "createdAt", "text", "author"],
  properties: {
    id: { type: "string" },
    channelId: { type: "string" },
    createdAt: { type: "string" },
    text: { type: "string" },
    author: ESQUEMA_AUTOR,
    reply: {
      type: "object",
      additionalProperties: false,
      required: ["id", "author", "text"],
      properties: { id: { type: "string" }, author: { ...ESQUEMA_AUTOR, nullable: true }, text: { type: "string" } },
    },
    reactions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["emoji", "count", "me"],
        properties: { emoji: { type: "string" }, count: { type: "integer" }, me: { type: "boolean" } },
      },
    },
    pinnedAt: { type: "string" },
    media: {
      type: "object",
      additionalProperties: false,
      required: ["kind"],
      properties: {
        kind: { type: "string" },
        url: { type: "string" },
        width: { type: "integer" },
        height: { type: "integer" },
        id: { type: "string" },
        type: { type: "string" },
        name: { type: "string" },
        size: { type: "integer" },
      },
    },
  },
} as const;

const RESPOSTA_MENSAGEM = {
  type: "object",
  additionalProperties: false,
  required: ["message"],
  properties: { message: ESQUEMA_MENSAGEM },
} as const;

const PARAMS = {
  type: "object",
  required: ["serverId", "channelId"],
  properties: { serverId: { type: "string" }, channelId: { type: "string" } },
} as const;

type Params = { serverId?: string; channelId: string };

export interface OpcoesMensagens {
  db: Banco;
  agora: () => number;
  // Envios por conta (padrão: 30 por minuto).
  limiteEnvio: LimiteTentativas;
  // Chamado só depois de uma gravação nova (201), para os avisos em tempo real.
  // autor: para o aviso de não lida ("chat.new") não voltar para quem escreveu.
  aoGravarDireta?: (channelId: string, autor: string) => void;
  aoGravar?: (aviso: { serverId: string; channelId: string; messageId: string }, autor: string, texto: string) => void;
  // Apagada, fixada ou com reação nova: quem está com a conversa aberta lê de novo.
  aoAlterar?: (aviso: { serverId: string; channelId: string; messageId: string }) => void;
  aoAlterarDireta?: (channelId: string) => void;
  // O anexo da mensagem apagada saiu do banco: apaga o arquivo.
  aoApagarAnexo?: (id: string) => Promise<void>;
}

// { kind: "gif", url, width, height } ou { kind: "file", id }. null: fora do formato.
function lerNovaMidia(valor: unknown): NovaMidia | null {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return null;
  const o = valor as Record<string, unknown>;
  const chaves = Object.keys(o).sort().join(",");
  const lado = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 4096;
  if (o.kind === "gif" && chaves === "height,kind,url,width" && urlDeGifValida(o.url) && lado(o.width) && lado(o.height))
    return { kind: "gif", url: o.url, width: o.width, height: o.height };
  if (o.kind === "file" && chaves === "id,kind" && typeof o.id === "string" && FORMATO_UUID.test(o.id)) return { kind: "file", id: o.id };
  return null;
}

// Corpo de POST: { text, clientMessageId } e, opcionais, media e replyTo. Com media o texto pode ser "".
export function lerNovaMensagem(corpo: unknown): ({ ok: true } & NovaMensagem) | { ok: false; mensagem: string } {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
    return invalido("Envie um objeto JSON com os campos text e clientMessageId.");
  }
  const chaves = Object.keys(corpo).filter((c) => c !== "media" && c !== "replyTo").sort();
  if (chaves.length !== 2 || chaves[0] !== "clientMessageId" || chaves[1] !== "text") {
    return invalido("Envie somente os campos text, clientMessageId, media e replyTo.");
  }
  const { text, clientMessageId, media, replyTo } = corpo as Record<string, unknown>;
  if (typeof clientMessageId !== "string" || !FORMATO_UUID.test(clientMessageId)) {
    return invalido("O campo clientMessageId deve ser um UUID em minúsculas.");
  }
  if (replyTo !== undefined && (typeof replyTo !== "string" || !FORMATO_UUID.test(replyTo))) {
    return invalido("O campo replyTo deve ser o id de uma mensagem.");
  }
  const midia = "media" in corpo ? lerNovaMidia(media) : undefined;
  if (midia === null) return invalido("O campo media deve ser um GIF do Tenor ou do Klipy ou o id de um anexo.");
  if (typeof text !== "string" || (!(midia && text === "") && problemaNoTextoDaMensagem(text) !== null)) {
    return invalido(
      `A mensagem deve ter de 1 a ${MENSAGEM_MAXIMO} caracteres, sem ser só espaços e sem caracteres invisíveis de controle.`,
    );
  }
  return { ok: true, text, clientMessageId, ...(midia && { media: midia }), ...(replyTo !== undefined && { replyTo }) };
}

// Query de GET: só limit (1 a 50) e before (id de uma mensagem deste canal).
function lerConsulta(query: unknown): { ok: true; limite: number; antes: string | null } | { ok: false } {
  const dados = (query ?? {}) as Record<string, unknown>;
  if (Object.keys(dados).some((chave) => chave !== "limit" && chave !== "before")) return { ok: false };
  const { limit, before } = dados;
  let limite = MENSAGENS_POR_PAGINA;
  if (limit !== undefined) {
    if (typeof limit !== "string" || !/^[1-9][0-9]?$/.test(limit)) return { ok: false };
    limite = Number(limit);
    if (limite > MENSAGENS_POR_PAGINA_MAXIMO) return { ok: false };
  }
  if (before !== undefined && (typeof before !== "string" || !FORMATO_UUID.test(before))) return { ok: false };
  return { ok: true, limite, antes: (before as string | undefined) ?? null };
}

// Linha da consulta (em lista, como o driver devolve) para o formato público.
type Linha = [
  number, string, string, string, string, string, string, string, string | null,
  string | null, string | null, string | null, string | null, string | null, string | null, string,
];
function paraMensagem([
  , id, channelId, text, createdAt, autorId, username, displayName, media,
  pinnedAt, replyTo, citadoId, citadoUsername, citadoNome, citadoTexto, reacoes,
]: Linha): Mensagem {
  const mensagem: Mensagem = { id, channelId, createdAt, text, author: { id: autorId, username, displayName } };
  if (media !== null) mensagem.media = JSON.parse(media) as MidiaMensagem;
  if (pinnedAt !== null) mensagem.pinnedAt = pinnedAt;
  if (replyTo !== null) {
    mensagem.reply = {
      id: replyTo,
      author: citadoId === null ? null : { id: citadoId, username: citadoUsername as string, displayName: citadoNome as string },
      text: citadoTexto ?? "",
    };
  }
  const lista = JSON.parse(reacoes) as [string, number, number][];
  if (lista.length > 0) mensagem.reactions = lista.map(([emoji, count, me]) => ({ emoji, count, me: me === 1 }));
  return mensagem;
}

// Não venceu, ou está fixada.
const viva = (mensagem: SQL, corte: string) => sql`(${mensagem}.created_at > ${corte} OR ${mensagem}.pinned_at IS NOT NULL)`;

// SELECT ... FROM ... na ordem de Linha: só os campos públicos (nunca a linha inteira do
// usuário), a mensagem citada (se ainda existir) e as reações vistas por idConta.
const selecionar = (tabela: ReturnType<typeof sql.identifier>, reacoes: ReturnType<typeof sql.identifier>, idConta: string, corte: string) => sql`
  SELECT m.seq, m.id, m.channel_id, m.text, m.created_at, u.id, u.username, u.display_name, m.media,
    m.pinned_at, m.reply_to, ru.id, ru.username, ru.display_name, substr(r.text, 1, ${CITACAO_MAXIMO}),
    (SELECT json_group_array(json_array(e.emoji, e.total, e.eu)) FROM (
      SELECT emoji, COUNT(*) AS total, MAX(user_id = ${idConta}) AS eu FROM ${reacoes}
      WHERE message_id = m.id GROUP BY emoji ORDER BY MIN(rowid)) e)
  FROM ${tabela} m JOIN users u ON u.id = m.author_id
  LEFT JOIN ${tabela} r ON r.id = m.reply_to AND ${viva(sql`r`, corte)}
  LEFT JOIN users ru ON ru.id = r.author_id`;

export function registrarRotasMensagens(app: FastifyInstance, opcoes: OpcoesMensagens): void {
  const { db, agora } = opcoes;
  const corte = () => new Date(agora() - RETENCAO_MENSAGENS_MS).toISOString();

  const limpar = async () => {
    const prazo = corte();
    await db.run(sql`DELETE FROM channel_messages WHERE created_at <= ${prazo} AND pinned_at IS NULL`);
    await db.run(sql`DELETE FROM direct_messages WHERE created_at <= ${prazo} AND pinned_at IS NULL`);
    await db.run(sql`DELETE FROM mutes WHERE NOT EXISTS (SELECT 1 FROM servers WHERE id = target_id)
      AND NOT EXISTS (SELECT 1 FROM server_channels WHERE id = target_id)
      AND NOT EXISTS (SELECT 1 FROM friendships WHERE id = target_id)`);
  };
  app.addHook("onReady", async () => {
    await limpar();
  });
  const rotina = setInterval(() => {
    void limpar().catch(() => console.error("Falha ao apagar mensagens vencidas."));
  }, UM_DIA_MS);
  rotina.unref();
  app.addHook("onClose", async () => {
    clearInterval(rotina);
  });

  registrarConversa(app, opcoes, corte, "canal");
  registrarConversa(app, opcoes, corte, "direta");
}

function registrarConversa(app: FastifyInstance, opcoes: OpcoesMensagens, corte: () => string, tipo: "canal" | "direta") {
  const { db, agora, limiteEnvio } = opcoes;
  const contaDaSessao = consultarSessao(app, db);
  const direta = tipo === "direta";
  const tabela = sql.identifier(direta ? "direct_messages" : "channel_messages");
  const reacoes = sql.identifier(direta ? "direct_reactions" : "channel_reactions");
  const caminho = direta ? "/friends/:channelId/messages" : "/servers/:serverId/channels/:channelId/messages";
  const params = direta ? { type: "object", required: ["channelId"], properties: { channelId: { type: "string" } } } : PARAMS;
  // Vínculo, canal e servidor conferidos juntos. Usado dentro de cada consulta.
  const autorizado = (serverId: string, channelId: string, idConta: string) => direta
    ? sql`EXISTS (SELECT 1 FROM friendships f WHERE f.id = ${channelId} AND f.status = 'accepted'
        AND (f.requester_id = ${idConta} OR f.addressee_id = ${idConta}))`
    : sql`EXISTS (
    SELECT 1 FROM server_channels c JOIN server_members sm ON sm.server_id = c.server_id
    WHERE c.id = ${channelId} AND c.server_id = ${serverId} AND c.kind IN ('text', 'voice') AND sm.user_id = ${idConta})`;

  app.get<{ Params: Params }>(
    caminho,
    {
      onRequest: semCache,
      schema: {
        params,
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["messages", "nextCursor"],
            properties: {
              messages: { type: "array", items: ESQUEMA_MENSAGEM },
              nextCursor: { type: ["string", "null"] },
            },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const { serverId = "", channelId } = requisicao.params;
      if ((!direta && !FORMATO_UUID.test(serverId)) || !FORMATO_UUID.test(channelId)) return resposta.code(400).send(ERRO_ID);
      const consulta = lerConsulta(requisicao.query);
      if (!consulta.ok)
        return resposta.code(400).send({ erro: "Use limit de 1 a 50 e before com o id de uma mensagem." });

      const [permitido] = (await db.get(sql`SELECT ${autorizado(serverId, channelId, idConta)}`)) as [number];
      if (permitido !== 1) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      const limiteCorte = corte();
      // O cursor só vale se for uma mensagem não vencida DESTE canal.
      let antes = Number.MAX_SAFE_INTEGER;
      if (consulta.antes !== null) {
        const linha = (await db.get(sql`SELECT seq FROM ${tabela}
          WHERE id = ${consulta.antes} AND channel_id = ${channelId} AND created_at > ${limiteCorte}`)) as
          | [number]
          | undefined;
        if (linha === undefined) return resposta.code(400).send(ERRO_CURSOR);
        antes = linha[0];
      }
      // Uma a mais que o limite só para saber se há páginas anteriores.
      const linhas = (await db.all(sql`${selecionar(tabela, reacoes, idConta, limiteCorte)}
        WHERE m.channel_id = ${channelId} AND m.seq < ${antes} AND m.created_at > ${limiteCorte}
        AND ${autorizado(serverId, channelId, idConta)}
        ORDER BY m.seq DESC LIMIT ${consulta.limite + 1}`)) as Linha[];
      const temMais = linhas.length > consulta.limite;
      const pagina = linhas.slice(0, consulta.limite).reverse().map(paraMensagem);
      return resposta.code(200).send({ messages: pagina, nextCursor: temMais ? pagina[0].id : null });
    },
  );

  app.post<{ Params: Params }>(
    caminho,
    {
      config: {
        rateLimit: {
          max: limiteEnvio.maximo,
          timeWindow: limiteEnvio.janelaMs,
          keyGenerator: chaveDaConta(app),
          errorResponseBuilder: erroDeLimite("envio de mensagens"),
        },
      },
      bodyLimit: LIMITE_CORPO_MENSAGEM_BYTES,
      onRequest: semCache,
      schema: { params, response: { 200: RESPOSTA_MENSAGEM, 201: RESPOSTA_MENSAGEM, "4xx": ESQUEMA_ERRO } },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const { serverId = "", channelId } = requisicao.params;
      if ((!direta && !FORMATO_UUID.test(serverId)) || !FORMATO_UUID.test(channelId)) return resposta.code(400).send(ERRO_ID);
      const leitura = lerNovaMensagem(requisicao.body);
      if (!leitura.ok) return resposta.code(400).send({ erro: leitura.mensagem });
      const { text, clientMessageId } = leitura;
      // A mídia gravada é sempre montada aqui: do anexo, só o que o banco diz (e só da própria conta).
      let midia: MidiaMensagem | null = null;
      if (leitura.media?.kind === "gif") midia = leitura.media;
      else if (leitura.media?.kind === "file") {
        const anexo = (await db.get(sql`SELECT id, type, name, size FROM attachments
          WHERE id = ${leitura.media.id} AND owner_id = ${idConta}`)) as [string, string, string, number] | undefined;
        if (anexo === undefined) return resposta.code(400).send({ erro: "Anexo não encontrado. Envie o arquivo de novo." });
        const [id, type, name, size] = anexo;
        midia = { kind: "file", id, type, name, size };
      }
      const media = midia === null ? null : JSON.stringify(midia);

      // Permissão e escrita num único comando. Sem linha devolvida: não
      // autorizado, ou o clientMessageId já existe (o índice único decide).
      const gravada = await db.get(sql`
        INSERT INTO ${tabela} (id, channel_id, author_id, client_message_id, text, media, created_at, reply_to)
        SELECT ${randomUUID()}, ${channelId}, ${idConta}, ${clientMessageId}, ${text}, ${media}, ${new Date(agora()).toISOString()},
          (SELECT r.id FROM ${tabela} r WHERE r.id = ${leitura.replyTo ?? null} AND r.channel_id = ${channelId} AND ${viva(sql`r`, corte())})
        WHERE ${autorizado(serverId, channelId, idConta)}
        ON CONFLICT (author_id, channel_id, client_message_id) DO NOTHING
        RETURNING seq`);

      // Lê a mensagem (nova ou repetida) com o autor atual, sob a mesma autorização.
      const linha = (await db.get(sql`${selecionar(tabela, reacoes, idConta, corte())}
        WHERE m.author_id = ${idConta} AND m.channel_id = ${channelId} AND m.client_message_id = ${clientMessageId}
        AND ${autorizado(serverId, channelId, idConta)}`)) as Linha | undefined;
      if (linha === undefined) return resposta.code(404).send(ERRO_NAO_ENCONTRADO);
      const mensagem = paraMensagem(linha);
      if (gravada !== undefined) {
        // Um aviso que falhe nunca transforma a gravação em erro de envio.
        try {
          if (direta) opcoes.aoGravarDireta?.(channelId, idConta);
          else opcoes.aoGravar?.({ serverId, channelId, messageId: mensagem.id }, idConta, mensagem.text);
        } catch {
          console.error("Falha ao avisar a mensagem nova.");
        }
        return resposta.code(201).send({ message: mensagem });
      }
      // Repetição: só devolve se for o mesmo texto e ainda estiver dentro da retenção.
      if (mensagem.text !== text || JSON.stringify(mensagem.media ?? null) !== (media ?? "null") || mensagem.createdAt <= corte())
        return resposta.code(409).send(ERRO_REPETIDO);
      return resposta.code(200).send({ message: mensagem });
    },
  );

  // ── Fixar, reagir e apagar ────────────────────────────────────────────────
  type ParamsMensagem = Params & { messageId: string; emoji?: string };

  // Quem pede, com acesso ao canal conferido; null já respondeu o erro.
  async function conferir(requisicao: FastifyRequest<{ Params: Params & { messageId?: string } }>, resposta: FastifyReply) {
    const idConta = await contaDaSessao(requisicao.headers.authorization);
    if (idConta === null) return void sessaoInvalida(resposta);
    const { serverId = "", channelId, messageId } = requisicao.params;
    if ((!direta && !FORMATO_UUID.test(serverId)) || !FORMATO_UUID.test(channelId) || (messageId !== undefined && !FORMATO_UUID.test(messageId)))
      return void resposta.code(400).send(ERRO_ID);
    const [permitido] = (await db.get(sql`SELECT ${autorizado(serverId, channelId, idConta)}`)) as [number];
    if (permitido !== 1) return void resposta.code(404).send(ERRO_NAO_ENCONTRADO);
    // No servidor, só admin e dono fixam e apagam mensagens dos outros.
    const administra = async () => ((await papelDe(db, serverId, idConta)) ?? 0) >= 1;
    return { idConta, serverId, channelId, administra };
  }

  const ler = async (idConta: string, channelId: string, messageId: string) => {
    const linha = (await db.get(sql`${selecionar(tabela, reacoes, idConta, corte())}
      WHERE m.id = ${messageId} AND m.channel_id = ${channelId} AND ${viva(sql`m`, corte())}`)) as Linha | undefined;
    return linha && paraMensagem(linha);
  };

  function avisarMudanca(serverId: string, channelId: string, messageId: string) {
    if (direta) opcoes.aoAlterarDireta?.(channelId);
    else opcoes.aoAlterar?.({ serverId, channelId, messageId });
  }

  app.get<{ Params: Params }>(
    caminho.replace(/messages$/, "pins"),
    {
      onRequest: semCache,
      schema: {
        params,
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["messages"],
            properties: { messages: { type: "array", items: ESQUEMA_MENSAGEM } },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const quem = await conferir(requisicao, resposta);
      if (!quem) return resposta;
      const linhas = (await db.all(sql`${selecionar(tabela, reacoes, quem.idConta, corte())}
        WHERE m.channel_id = ${quem.channelId} AND m.pinned_at IS NOT NULL
        ORDER BY m.pinned_at DESC, m.seq DESC LIMIT ${FIXADAS_MAXIMO}`)) as Linha[];
      return resposta.code(200).send({ messages: linhas.map(paraMensagem) });
    },
  );

  app.delete<{ Params: ParamsMensagem }>(
    `${caminho}/:messageId`,
    { config: limitePorConta(app, "mensagens apagadas", 300), onRequest: semCache, schema: { params, response: { "4xx": ESQUEMA_ERRO } } },
    async (requisicao, resposta) => {
      const quem = await conferir(requisicao, resposta);
      if (!quem) return resposta;
      const { idConta, serverId, channelId } = quem;
      const { messageId } = requisicao.params;
      const mensagem = await ler(idConta, channelId, messageId);
      if (mensagem === undefined) return resposta.code(404).send(ERRO_MENSAGEM);
      if (mensagem.author.id !== idConta && (direta || !(await quem.administra()))) return resposta.code(403).send(ERRO_SEM_PERMISSAO);
      await db.run(sql`DELETE FROM ${tabela} WHERE id = ${messageId}`);
      // Libera a cota na hora, se nenhuma outra mensagem usa o mesmo anexo.
      if (mensagem.media?.kind === "file") {
        const { id } = mensagem.media;
        const solto = await db.get(sql`DELETE FROM attachments WHERE id = ${id}
          AND NOT EXISTS (SELECT 1 FROM channel_messages WHERE json_extract(media, '$.id') = ${id})
          AND NOT EXISTS (SELECT 1 FROM direct_messages WHERE json_extract(media, '$.id') = ${id}) RETURNING id`);
        // Um arquivo que não saiu agora sai na limpeza diária.
        if (solto !== undefined) await opcoes.aoApagarAnexo?.(id).catch(() => console.error("Falha ao apagar um anexo."));
      }
      avisarMudanca(serverId, channelId, messageId);
      return resposta.code(204).send();
    },
  );

  for (const method of ["PUT", "DELETE"] as const) {
    const ligar = method === "PUT";
    app.route<{ Params: ParamsMensagem }>({
      method,
      url: `${caminho}/:messageId/pin`,
      config: limitePorConta(app, "mensagens fixadas", 100),
      onRequest: semCache,
      schema: { params, response: { 200: RESPOSTA_MENSAGEM, "4xx": ESQUEMA_ERRO } },
      handler: async (requisicao, resposta) => {
        const quem = await conferir(requisicao, resposta);
        if (!quem) return resposta;
        const { idConta, serverId, channelId } = quem;
        const { messageId } = requisicao.params;
        if (!direta && !(await quem.administra())) return resposta.code(403).send(ERRO_SEM_PERMISSAO);
        const antes = await ler(idConta, channelId, messageId);
        if (antes === undefined) return resposta.code(404).send(ERRO_MENSAGEM);
        if ((antes.pinnedAt !== undefined) === ligar) return resposta.code(200).send({ message: antes });
        // Limite conferido no mesmo comando: duas fixadas juntas não passam dele.
        const mudou = ligar
          ? await db.get(sql`UPDATE ${tabela} SET pinned_at = ${new Date(agora()).toISOString()} WHERE id = ${messageId}
              AND (SELECT COUNT(*) FROM ${tabela} WHERE channel_id = ${channelId} AND pinned_at IS NOT NULL) < ${FIXADAS_MAXIMO} RETURNING id`)
          : await db.get(sql`UPDATE ${tabela} SET pinned_at = NULL WHERE id = ${messageId} RETURNING id`);
        if (mudou === undefined) return resposta.code(409).send({ erro: `Esta conversa já tem ${FIXADAS_MAXIMO} mensagens fixadas.` });
        const { pinnedAt: _antiga, ...resto } = antes;
        avisarMudanca(serverId, channelId, messageId);
        // Desafixar uma mensagem com mais de 30 dias a faz vencer: responde com a cópia lida antes.
        return resposta.code(200).send({ message: (await ler(idConta, channelId, messageId)) ?? resto });
      },
    });

    app.route<{ Params: ParamsMensagem }>({
      method,
      url: `${caminho}/:messageId/reactions/:emoji`,
      config: limitePorConta(app, "reações", 300),
      onRequest: semCache,
      schema: { params, response: { 200: RESPOSTA_MENSAGEM, "4xx": ESQUEMA_ERRO } },
      handler: async (requisicao, resposta) => {
        const quem = await conferir(requisicao, resposta);
        if (!quem) return resposta;
        const { idConta, serverId, channelId } = quem;
        const { messageId, emoji = "" } = requisicao.params;
        if (!UM_EMOJI.test(emoji)) return resposta.code(400).send({ erro: "Escolha um emoji." });
        const antes = await ler(idConta, channelId, messageId);
        if (antes === undefined) return resposta.code(404).send(ERRO_MENSAGEM);
        if ((antes.reactions?.some((r) => r.emoji === emoji && r.me) ?? false) === ligar) return resposta.code(200).send({ message: antes });
        if (ligar) {
          const gravada = await db.get(sql`INSERT INTO ${reacoes} (message_id, user_id, emoji)
            SELECT ${messageId}, ${idConta}, ${emoji} WHERE EXISTS (SELECT 1 FROM ${tabela} WHERE id = ${messageId})
              AND (EXISTS (SELECT 1 FROM ${reacoes} WHERE message_id = ${messageId} AND emoji = ${emoji})
                OR (SELECT COUNT(DISTINCT emoji) FROM ${reacoes} WHERE message_id = ${messageId}) < ${REACOES_MAXIMO})
            ON CONFLICT DO UPDATE SET emoji = excluded.emoji RETURNING emoji`);
          if (gravada === undefined) return resposta.code(409).send({ erro: `Esta mensagem já tem ${REACOES_MAXIMO} emojis diferentes.` });
        } else {
          await db.run(sql`DELETE FROM ${reacoes} WHERE message_id = ${messageId} AND user_id = ${idConta} AND emoji = ${emoji}`);
        }
        const depois = await ler(idConta, channelId, messageId);
        if (depois === undefined) return resposta.code(404).send(ERRO_MENSAGEM);
        avisarMudanca(serverId, channelId, messageId);
        return resposta.code(200).send({ message: depois });
      },
    });
  }
}
