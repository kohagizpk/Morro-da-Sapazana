// Anexos das mensagens: imagem, vídeo ou áudio.
// POST /attachments?name=<nome>: corpo com os bytes do arquivo (qualquer
// Content-Type). O corpo vai direto para o disco, em pedaços: nada de arquivo
// inteiro na memória (o piloto tem 512 MB). O tipo vem dos primeiros bytes,
// nunca da extensão ou do Content-Type. Responde 201 { attachment }.
// GET /attachments/:id: exige a sessão do autor ou de quem ainda pode ler a mensagem. Aceita Range (o Safari exige
// para vídeo e todos usam para pular no áudio).
// Limpeza diária: anexo que nenhuma mensagem usa some depois de um dia; arquivo
// sem linha no banco (conta apagada, envio interrompido) também.
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ANEXO_MAXIMO_BYTES, FORMATO_UUID, limparNomeDoAnexo } from "@sapazana/shared";
import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, semCache } from "./auth/credenciais.ts";
import { RETENCAO_MENSAGENS_MS } from "./mensagens.ts";
import type { Banco } from "./db/banco.ts";

// Soma dos anexos guardados de uma conta (os de mais de 30 dias já sumiram com as mensagens).
export const COTA_ANEXOS_BYTES = 50 * 1024 * 1024;
// Soma de todos os anexos do servidor: várias contas cheias não enchem o disco
// (disco cheio pode estragar o banco). shortcut: valor fixo, subir se a hospedagem tiver mais disco.
export const COTA_TOTAL_ANEXOS_BYTES = 1024 * 1024 * 1024;
const UM_DIA_MS = 24 * 60 * 60 * 1000;
const UMA_HORA_MS = 60 * 60 * 1000;

// Tipo pelo começo do arquivo (64 bytes bastam). null: formato não aceito.
export function tipoDoArquivo(b: Buffer): string | null {
  const ascii = (inicio: number, fim: number) => b.subarray(inicio, fim).toString("latin1");
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "audio/wav";
  if (ascii(0, 4) === "fLaC") return "audio/flac";
  if (ascii(0, 4) === "OggS") return "audio/ogg";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (ascii(4, 8) === "ftyp") {
    const marca = ascii(8, 12);
    if (marca === "avif" || marca === "avis") return "image/avif";
    if (["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"].includes(marca)) return "image/heic";
    if (marca === "M4A " || marca === "M4B ") return "audio/mp4";
    if (marca === "qt  ") return "video/quicktime";
    return "video/mp4";
  }
  if (ascii(0, 3) === "ID3") return "audio/mpeg";
  // Quadro de MP3 sem etiqueta: sincronismo de 11 bits e camada III.
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) === 0x02) return "audio/mpeg";
  return null;
}

// Conta os bytes, guarda o começo para o tipo e para no limite.
export function medidor(limite: number) {
  const estado = { total: 0, cabeca: Buffer.alloc(0) };
  const fluxo = new Transform({
    transform(pedaco: Buffer, _codificacao, pronto) {
      estado.total += pedaco.length;
      if (estado.total > limite) return pronto(new Error("grande-demais"));
      if (estado.cabeca.length < 64) estado.cabeca = Buffer.concat([estado.cabeca, pedaco.subarray(0, 64)]);
      pronto(null, pedaco);
    },
  });
  return { fluxo, estado };
}

// Range de um intervalo só ("bytes=a-b", "bytes=a-" ou "bytes=-n"). null: inválido.
export function lerIntervalo(valor: string, tamanho: number): { inicio: number; fim: number } | null {
  const partes = /^bytes=(\d*)-(\d*)$/.exec(valor.trim());
  if (partes === null || (partes[1] === "" && partes[2] === "")) return null;
  let inicio: number;
  let fim: number;
  if (partes[1] === "") {
    inicio = Math.max(0, tamanho - Number(partes[2]));
    fim = tamanho - 1;
  } else {
    inicio = Number(partes[1]);
    fim = partes[2] === "" ? tamanho - 1 : Math.min(Number(partes[2]), tamanho - 1);
  }
  return inicio <= fim && inicio < tamanho ? { inicio, fim } : null;
}

const ESQUEMA_ANEXO = {
  type: "object",
  additionalProperties: false,
  required: ["id", "type", "name", "size"],
  properties: { id: { type: "string" }, type: { type: "string" }, name: { type: "string" }, size: { type: "integer" } },
} as const;

export function registrarRotasAnexos(
  app: FastifyInstance,
  opcoes: { db: Banco; pasta: string; agora: () => number; cotaTotal?: number },
): void {
  const { db, pasta, agora } = opcoes;
  const cotaTotal = opcoes.cotaTotal ?? COTA_TOTAL_ANEXOS_BYTES;
  const contaDaSessao = consultarSessao(app, db);
  const arquivo = (id: string) => path.join(pasta, id);
  // Bytes de envios em andamento, por conta e no total (um processo só).
  const reservas = new Map<string, number>();
  let reservadoTotal = 0;
  // Uma foto refeita por vez, com fila limitada: o piloto tem 512 MB.
  const FILA_FOTOS_MAXIMA = 4;
  let fotosPendentes = 0;
  let filaFotos: Promise<unknown> = Promise.resolve();

  async function receberAnexo(
    requisicao: FastifyRequest<{ Querystring: { name?: unknown } }>,
    resposta: FastifyReply,
    corpo: NodeJS.ReadableStream,
    idConta: string,
    declarado: number,
  ) {
    const nomeBruto = requisicao.query.name;
    const nome = limparNomeDoAnexo(typeof nomeBruto === "string" ? nomeBruto : "");
    const id = randomUUID();
    const parte = arquivo(`${id}.parte`);
    const { fluxo, estado } = medidor(Math.min(declarado, ANEXO_MAXIMO_BYTES));
    try {
      await mkdir(pasta, { recursive: true });
      await pipeline(corpo, fluxo, createWriteStream(parte, { flags: "wx" }));
    } catch (erro) {
      await rm(parte, { force: true });
      if ((erro as Error).message === "grande-demais") {
        // O resto do corpo não é lido: fecha a conexão depois de responder.
        resposta.header("connection", "close");
        return resposta.code(413).send({ erro: "Envie um arquivo de até 25 MB." });
      }
      throw erro;
    }
    const tipo = tipoDoArquivo(estado.cabeca);
    if (tipo === null || estado.total === 0) {
      await rm(parte, { force: true });
      return resposta.code(415).send({ erro: "Envie uma imagem, um vídeo ou um áudio num formato comum." });
    }
    let tamanho = estado.total;
    if (tipo === "image/avif") {
      await rm(parte, { force: true });
      return resposta.code(415).send({ erro: "Fotos AVIF não são aceitas. Envie em JPG, PNG ou WebP." });
    }
    // Fotos trazem EXIF/textos com GPS ou câmera: guarda só a versão refeita, sem metadados.
    if (tipo === "image/jpeg" || tipo === "image/webp" || tipo === "image/png") {
      if (fotosPendentes >= FILA_FOTOS_MAXIMA) {
        await rm(parte, { force: true });
        return resposta.code(429).send({ erro: "Muitos envios de foto agora. Tente de novo em instantes." });
      }
      fotosPendentes++;
      const limpa = arquivo(`${id}.limpa`);
      const vez = filaFotos.then(async () => {
        try {
          const { semMetadados } = await import("./imagens.ts");
          return await semMetadados(parte, limpa, tipo);
        } catch {
          return null; // Sem a biblioteca, nunca publique o arquivo original.
        }
      });
      filaFotos = vez.catch(() => {});
      const refeita = await vez.finally(() => {
        fotosPendentes--;
      });
      if (!refeita) {
        await rm(parte, { force: true });
        await rm(limpa, { force: true });
        if (refeita === null) return resposta.code(503).send({ erro: "Processamento de fotos indisponível. Tente mais tarde." });
        return resposta.code(415).send({ erro: "Não deu para abrir essa imagem ou ela é grande demais. Tente outra." });
      }
      await rename(limpa, parte);
      tamanho = (await stat(parte)).size;
    }
    // A conversão pode aumentar a foto. Conte as demais reservas e o tamanho
    // final no próprio INSERT, sem janela de corrida.
    if (tamanho > ANEXO_MAXIMO_BYTES) {
      await rm(parte, { force: true });
      return resposta.code(413).send({ erro: "A foto convertida ultrapassou o limite de 25 MB." });
    }
    await rename(parte, arquivo(id));
    let salvo = false;
    const outros = reservadoTotal - declarado;
    const daConta = (reservas.get(idConta) ?? declarado) - declarado;
    try {
      const linha = await db.get(sql`INSERT INTO attachments (id, owner_id, type, name, size, created_at)
        SELECT ${id}, ${idConta}, ${tipo}, ${nome}, ${tamanho}, ${new Date(agora()).toISOString()}
        WHERE (SELECT COALESCE(SUM(size), 0) FROM attachments WHERE owner_id = ${idConta}) + ${daConta + tamanho} <= ${COTA_ANEXOS_BYTES}
          AND (SELECT COALESCE(SUM(size), 0) FROM attachments) + ${outros + tamanho} <= ${cotaTotal}
        RETURNING id`);
      salvo = linha !== undefined;
    } finally {
      if (!salvo) await rm(arquivo(id), { force: true });
    }
    if (!salvo) {
      const [usado] = await db.get(sql`SELECT COALESCE(SUM(size), 0) FROM attachments WHERE owner_id = ${idConta}`) as [number];
      if (usado + daConta + tamanho > COTA_ANEXOS_BYTES)
        return resposta.code(413).send({ erro: "Você chegou ao limite de 50 MB em anexos." });
      return resposta.code(507).send({ erro: "O espaço de anexos do servidor está cheio. Tente de novo mais tarde." });
    }
    return resposta.code(201).send({ attachment: { id, type: tipo, name: nome, size: tamanho } });
  }

  const limpar = async () => {
    const prazo = new Date(agora() - UM_DIA_MS).toISOString();
    // GIFs não têm $.id: sem o IS NOT NULL, um NULL na lista faria o NOT IN nunca valer.
    const vencidos = (await db.all(sql`DELETE FROM attachments WHERE created_at <= ${prazo} AND id NOT IN (
      SELECT json_extract(media, '$.id') FROM channel_messages WHERE json_extract(media, '$.id') IS NOT NULL
      UNION SELECT json_extract(media, '$.id') FROM direct_messages WHERE json_extract(media, '$.id') IS NOT NULL) RETURNING id`)) as [
      string,
    ][];
    for (const [id] of vencidos) await rm(arquivo(id), { force: true });
    const [total] = (await db.get(sql`SELECT COALESCE(SUM(size), 0) FROM attachments`)) as [number];
    if (total > cotaTotal * 0.8) console.warn(`Atenção: os anexos já ocupam ${Math.round((total / cotaTotal) * 100)}% do espaço reservado.`);
    const ids = new Set(((await db.all(sql`SELECT id FROM attachments`)) as [string][]).map(([id]) => id));
    // A pasta só nasce no primeiro envio.
    for (const nome of await readdir(pasta).catch(() => [] as string[])) {
      if (ids.has(nome)) continue;
      // Um envio em andamento tem no máximo o prazo da requisição; uma hora dá folga.
      const { mtimeMs } = await stat(arquivo(nome)).catch(() => ({ mtimeMs: Date.now() }));
      if (Date.now() - mtimeMs > UMA_HORA_MS) await rm(arquivo(nome), { force: true });
    }
  };
  app.addHook("onReady", async () => {
    await limpar();
  });
  const rotina = setInterval(() => {
    void limpar().catch(() => console.error("Falha ao apagar anexos sem uso."));
  }, UM_DIA_MS);
  rotina.unref();
  app.addHook("onClose", async () => {
    clearInterval(rotina);
  });

  const soComSessao = async (requisicao: FastifyRequest, resposta: FastifyReply) => {
    if ((await contaDaSessao(requisicao.headers.authorization)) === null) return sessaoInvalida(resposta);
  };

  // Leitor que entrega o corpo como fluxo, só nesta rota: o resto da API continua só JSON.
  void app.register(async (anexos) => {
    anexos.removeAllContentTypeParsers();
    anexos.addContentTypeParser("*", (_req, corpo, pronto) => pronto(null, corpo));

    anexos.post<{ Querystring: { name?: unknown } }>(
      "/attachments",
      {
        onRequest: [semCache, soComSessao],
        config: limitePorConta(app, "envio de anexos", 30),
        schema: {
          response: {
            201: {
              type: "object",
              additionalProperties: false,
              required: ["attachment"],
              properties: { attachment: ESQUEMA_ANEXO },
            },
            "4xx": ESQUEMA_ERRO,
            "5xx": ESQUEMA_ERRO,
          },
        },
      },
      async (requisicao, resposta) => {
        const idConta = await contaDaSessao(requisicao.headers.authorization);
        if (idConta === null) return sessaoInvalida(resposta);
        const corpo = requisicao.body as NodeJS.ReadableStream | undefined;
        if (corpo === undefined || typeof corpo.pipe !== "function")
          return resposta.code(400).send({ erro: "Envie o arquivo no corpo." });
        // Sem tamanho declarado não dá para reservar a cota: recusa.
        const declarado = Number(requisicao.headers["content-length"]);
        if (!Number.isSafeInteger(declarado) || declarado <= 0)
          return resposta.code(411).header("connection", "close").send({ erro: "Envie o tamanho do arquivo (Content-Length)." });
        if (declarado > ANEXO_MAXIMO_BYTES)
          return resposta.code(413).header("connection", "close").send({ erro: "Envie um arquivo de até 25 MB." });
        // Reserva o tamanho declarado logo depois de conferir (sem await entre os dois):
        // envios ao mesmo tempo não passam juntos da cota.
        const [usado] = (await db.get(
          sql`SELECT COALESCE(SUM(size), 0) FROM attachments WHERE owner_id = ${idConta}`,
        )) as [number];
        const [todos] = (await db.get(sql`SELECT COALESCE(SUM(size), 0) FROM attachments`)) as [number];
        const reservadoDaConta = reservas.get(idConta) ?? 0;
        if (usado + reservadoDaConta + declarado > COTA_ANEXOS_BYTES)
          return resposta.code(413).send({
            erro: "Você chegou ao limite de 50 MB em anexos. Apague mensagens com anexos para liberar espaço.",
          });
        if (todos + reservadoTotal + declarado > cotaTotal)
          return resposta.code(507).send({ erro: "O espaço de anexos do servidor está cheio. Tente de novo mais tarde." });
        reservas.set(idConta, reservadoDaConta + declarado);
        reservadoTotal += declarado;
        try {
          return await receberAnexo(requisicao, resposta, corpo, idConta, declarado);
        } finally {
          const resto = (reservas.get(idConta) ?? 0) - declarado;
          if (resto > 0) reservas.set(idConta, resto);
          else reservas.delete(idConta);
          reservadoTotal -= declarado;
        }
      },
    );

    anexos.get<{ Params: { id: string } }>("/attachments/:id", async (requisicao, resposta) => {
      const conta = await contaDaSessao(requisicao.headers.authorization);
      if (conta === null) return sessaoInvalida(resposta);
      const corte = new Date(agora() - RETENCAO_MENSAGENS_MS).toISOString();
      const { id } = requisicao.params;
      const linha = FORMATO_UUID.test(id)
        ? ((await db.get(sql`SELECT type, name, size FROM attachments WHERE id = ${id} AND (
            owner_id = ${conta}
            OR EXISTS (SELECT 1 FROM channel_messages m
              JOIN server_channels c ON c.id = m.channel_id
              JOIN server_members sm ON sm.server_id = c.server_id
              WHERE json_extract(m.media, '$.id') = ${id} AND (m.created_at > ${corte} OR m.pinned_at IS NOT NULL) AND sm.user_id = ${conta})
            OR EXISTS (SELECT 1 FROM direct_messages m JOIN friendships f ON f.id = m.channel_id
              WHERE json_extract(m.media, '$.id') = ${id} AND (m.created_at > ${corte} OR m.pinned_at IS NOT NULL) AND f.status = 'accepted'
              AND (f.requester_id = ${conta} OR f.addressee_id = ${conta})))`)) as
            | [string, string, number]
            | undefined)
        : undefined;
      // Linha sem arquivo (backup antigo restaurado, disco perdido): também 404.
      const existe = linha !== undefined && (await stat(arquivo(id)).then(() => true, () => false));
      if (linha === undefined || !existe) return resposta.code(404).send({ erro: "Anexo não encontrado." });
      const [tipo, nome, tamanho] = linha;
      resposta
        // private: proxies e CDNs não guardam arquivos de conversas privadas.
        .header("cache-control", "private, no-store")
        .header("cross-origin-resource-policy", "cross-origin")
        .header("content-security-policy", "default-src 'none'; sandbox")
        .header("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(nome)}`)
        .header("accept-ranges", "bytes")
        .type(tipo);
      const pedido = requisicao.headers.range;
      if (pedido === undefined) {
        resposta.header("content-length", tamanho);
        return resposta.code(200).send(createReadStream(arquivo(id)));
      }
      const intervalo = lerIntervalo(pedido, tamanho);
      if (intervalo === null) return resposta.code(416).header("content-range", `bytes */${tamanho}`).send();
      const { inicio, fim } = intervalo;
      resposta.header("content-range", `bytes ${inicio}-${fim}/${tamanho}`).header("content-length", fim - inicio + 1);
      return resposta.code(206).send(createReadStream(arquivo(id), { start: inicio, end: fim }));
    });
  });
}
