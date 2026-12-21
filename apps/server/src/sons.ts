// Soundboard: sons curtos de cada servidor, tocados na chamada (o tempo real avisa;
// o áudio nunca entra no microfone). Os arquivos ficam em disco (pasta "sounds"),
// o corpo do envio vai direto para lá em pedaços, sem passar do limite.
// GET /servers/:id/sounds → { sounds }. POST ?name=&emoji= (corpo = bytes) → 201 { sound }.
// DELETE /servers/:id/sounds/:soundId → 204. GET /servers/:id/sounds/:soundId → o áudio.
// Quem não é do servidor recebe 404, como nas demais rotas. Sobe: dono e admin.
// Apaga: dono, admin e quem enviou.
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { FORMATO_UUID, limparNomeDoSom, SOM_DURACAO_MAXIMA_MS, SOM_MAXIMO_BYTES, SONS_POR_SERVIDOR, type SomDoServidor } from "@sapazana/shared";
import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { medidor, tipoDoArquivo } from "./anexos.ts";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, semCache } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";
import { duracaoDoAudio } from "./duracaoAudio.ts";
import { papelDe } from "./moderacao.ts";

const TIPOS_ACEITOS = new Set(["audio/ogg", "audio/mpeg", "audio/mp4"]);
const UMA_HORA_MS = 60 * 60 * 1000;
const UM_DIA_MS = 24 * 60 * 60 * 1000;

const paraSom = ([id, name, emoji, type, size, durationMs, createdBy, createdAt]: [
  string, string, string | null, string, number, number, string, string,
]): SomDoServidor => ({ id, name, emoji, type, size, durationMs, createdBy, createdAt });

// Emoji opcional: sem caracteres de controle, até 16 letras. Vazio vira null.
const limparEmoji = (valor: unknown): string | null => {
  if (typeof valor !== "string") return null;
  const limpo = [...valor.replace(/\p{Cc}/gu, "").trim()].slice(0, 16).join("");
  return limpo === "" ? null : limpo;
};

export function registrarRotasSons(
  app: FastifyInstance,
  opcoes: { db: Banco; pasta: string; agora: () => number },
): { limpar: () => Promise<void> } {
  const { db, pasta, agora } = opcoes;
  const contaDaSessao = consultarSessao(app, db);
  const arquivo = (id: string) => path.join(pasta, id);

  // Arquivos sem linha no banco (servidor ou conta apagados, envio interrompido) somem.
  const limpar = async () => {
    const ids = new Set(((await db.all(sql`SELECT id FROM server_sounds`)) as [string][]).map(([id]) => id));
    for (const nome of await readdir(pasta).catch(() => [] as string[])) {
      if (ids.has(nome)) continue;
      // Um envio em andamento tem prazo curto; uma hora dá folga.
      const { mtimeMs } = await stat(arquivo(nome)).catch(() => ({ mtimeMs: Date.now() }));
      if (Date.now() - mtimeMs > UMA_HORA_MS) await rm(arquivo(nome), { force: true });
    }
  };
  app.addHook("onReady", limpar);
  const rotina = setInterval(() => {
    void limpar().catch(() => console.error("Falha ao apagar sons sem uso."));
  }, UM_DIA_MS);
  rotina.unref();
  app.addHook("onClose", async () => {
    clearInterval(rotina);
  });

  const soComSessao = async (requisicao: FastifyRequest, resposta: FastifyReply) => {
    if ((await contaDaSessao(requisicao.headers.authorization)) === null) return sessaoInvalida(resposta);
  };
  const ERRO_SERVIDOR = { erro: "Servidor não encontrado." };

  // Leitor que entrega o corpo como fluxo, só neste grupo de rotas.
  void app.register(async (sons) => {
    sons.removeAllContentTypeParsers();
    sons.addContentTypeParser("*", (_req, corpo, pronto) => pronto(null, corpo));

    sons.get<{ Params: { serverId: string } }>(
      "/servers/:serverId/sounds",
      { onRequest: [semCache, soComSessao], schema: { response: { "4xx": ESQUEMA_ERRO } } },
      async (requisicao, resposta) => {
        const conta = (await contaDaSessao(requisicao.headers.authorization)) as string;
        const { serverId } = requisicao.params;
        if (!FORMATO_UUID.test(serverId) || (await papelDe(db, serverId, conta)) === null) return resposta.code(404).send(ERRO_SERVIDOR);
        const linhas = (await db.all(sql`SELECT id, name, emoji, type, size, duration_ms, created_by, created_at
          FROM server_sounds WHERE server_id = ${serverId} ORDER BY created_at, id`)) as Parameters<typeof paraSom>[0][];
        return { sounds: linhas.map(paraSom) };
      },
    );

    sons.post<{ Params: { serverId: string }; Querystring: { name?: unknown; emoji?: unknown } }>(
      "/servers/:serverId/sounds",
      {
        onRequest: [semCache, soComSessao],
        config: limitePorConta(app, "envio de sons", 30),
        schema: { response: { "4xx": ESQUEMA_ERRO, "5xx": ESQUEMA_ERRO } },
      },
      async (requisicao, resposta) => {
        const conta = (await contaDaSessao(requisicao.headers.authorization)) as string;
        const { serverId } = requisicao.params;
        const papel = FORMATO_UUID.test(serverId) ? await papelDe(db, serverId, conta) : null;
        if (papel === null) return resposta.code(404).send(ERRO_SERVIDOR);
        if (papel < 1) return resposta.code(403).send({ erro: "Só o dono e os admins adicionam sons." });
        const nome = limparNomeDoSom(typeof requisicao.query.name === "string" ? requisicao.query.name : "");
        if (nome === null) return resposta.code(400).send({ erro: "Dê um nome ao som (até 32 letras)." });
        const corpo = requisicao.body as NodeJS.ReadableStream | undefined;
        if (corpo === undefined || typeof corpo.pipe !== "function") return resposta.code(400).send({ erro: "Envie o áudio no corpo." });
        const declarado = Number(requisicao.headers["content-length"]);
        if (!Number.isSafeInteger(declarado) || declarado <= 0)
          return resposta.code(411).header("connection", "close").send({ erro: "Envie o tamanho do arquivo (Content-Length)." });
        if (declarado > SOM_MAXIMO_BYTES)
          return resposta.code(413).header("connection", "close").send({ erro: "O som pode ter no máximo 256 KB." });
        // Confere o limite antes de gravar; o INSERT confere de novo (envios ao mesmo tempo).
        const [quantos] = (await db.get(sql`SELECT COUNT(*) FROM server_sounds WHERE server_id = ${serverId}`)) as [number];
        if (quantos >= SONS_POR_SERVIDOR) return resposta.code(409).send({ erro: "Este servidor já tem 24 sons. Apague um para adicionar outro." });

        const id = randomUUID();
        const parte = arquivo(`${id}.parte`);
        const { fluxo, estado } = medidor(SOM_MAXIMO_BYTES);
        try {
          await mkdir(pasta, { recursive: true });
          await pipeline(corpo, fluxo, createWriteStream(parte, { flags: "wx" }));
        } catch (erro) {
          await rm(parte, { force: true });
          if ((erro as Error).message === "grande-demais") {
            resposta.header("connection", "close");
            return resposta.code(413).send({ erro: "O som pode ter no máximo 256 KB." });
          }
          throw erro;
        }
        // Apaga o ".parte" antes de responder: quem recebe o erro já vê a pasta limpa.
        let falha: [number, string] | null = null;
        let linha: Parameters<typeof paraSom>[0] | undefined;
        try {
          const bytes = await readFile(parte);
          const tipo = tipoDoArquivo(estado.cabeca);
          const duracao = tipo !== null && TIPOS_ACEITOS.has(tipo) ? duracaoDoAudio(bytes, tipo) : null;
          if (tipo === null || !TIPOS_ACEITOS.has(tipo)) falha = [415, "Envie um áudio OGG, MP3 ou M4A."];
          else if (duracao === null || duracao <= 0) falha = [400, "Não deu para ler a duração desse áudio. Tente outro arquivo."];
          else if (duracao > SOM_DURACAO_MAXIMA_MS) falha = [400, "O som pode ter no máximo 7 segundos."];
          else {
            await rename(parte, arquivo(id));
            linha = (await db.get(sql`INSERT INTO server_sounds (id, server_id, name, emoji, type, size, duration_ms, created_by, created_at)
              SELECT ${id}, ${serverId}, ${nome}, ${limparEmoji(requisicao.query.emoji)}, ${tipo}, ${estado.total}, ${duracao}, ${conta}, ${new Date(agora()).toISOString()}
              WHERE (SELECT COUNT(*) FROM server_sounds WHERE server_id = ${serverId}) < ${SONS_POR_SERVIDOR}
              RETURNING id, name, emoji, type, size, duration_ms, created_by, created_at`)) as typeof linha;
            if (linha === undefined) {
              await rm(arquivo(id), { force: true });
              falha = [409, "Este servidor já tem 24 sons. Apague um para adicionar outro."];
            }
          }
        } finally {
          await rm(parte, { force: true });
        }
        if (falha !== null || linha === undefined) return resposta.code(falha?.[0] ?? 500).send({ erro: falha?.[1] ?? "Falha ao guardar o som." });
        return resposta.code(201).send({ sound: paraSom(linha) });
      },
    );

    sons.delete<{ Params: { serverId: string; soundId: string } }>(
      "/servers/:serverId/sounds/:soundId",
      {
        onRequest: [semCache, soComSessao],
        config: limitePorConta(app, "apagar sons", 30),
        schema: { response: { "4xx": ESQUEMA_ERRO } },
      },
      async (requisicao, resposta) => {
        const conta = (await contaDaSessao(requisicao.headers.authorization)) as string;
        const { serverId, soundId } = requisicao.params;
        const papel = FORMATO_UUID.test(serverId) ? await papelDe(db, serverId, conta) : null;
        if (papel === null) return resposta.code(404).send(ERRO_SERVIDOR);
        if (!FORMATO_UUID.test(soundId)) return resposta.code(404).send({ erro: "Som não encontrado." });
        const apagado = await db.get(sql`DELETE FROM server_sounds WHERE id = ${soundId} AND server_id = ${serverId}
          AND (${papel} >= 1 OR created_by = ${conta}) RETURNING id`);
        if (apagado === undefined) {
          const existe = await db.get(sql`SELECT 1 FROM server_sounds WHERE id = ${soundId} AND server_id = ${serverId}`);
          return existe === undefined
            ? resposta.code(404).send({ erro: "Som não encontrado." })
            : resposta.code(403).send({ erro: "Você não pode apagar o som de outra pessoa." });
        }
        await rm(arquivo(soundId), { force: true });
        return resposta.code(204).send();
      },
    );

    sons.get<{ Params: { serverId: string; soundId: string } }>(
      "/servers/:serverId/sounds/:soundId",
      { onRequest: [semCache, soComSessao] },
      async (requisicao, resposta) => {
        const conta = (await contaDaSessao(requisicao.headers.authorization)) as string;
        const { serverId, soundId } = requisicao.params;
        if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(soundId) || (await papelDe(db, serverId, conta)) === null)
          return resposta.code(404).send({ erro: "Som não encontrado." });
        const linha = (await db.get(sql`SELECT type, size FROM server_sounds WHERE id = ${soundId} AND server_id = ${serverId}`)) as
          | [string, number]
          | undefined;
        const existe = linha !== undefined && (await stat(arquivo(soundId)).then(() => true, () => false));
        if (linha === undefined || !existe) return resposta.code(404).send({ erro: "Som não encontrado." });
        const etag = `"${soundId}"`;
        resposta
          .header("cache-control", "private, max-age=86400")
          .header("etag", etag)
          .header("cross-origin-resource-policy", "cross-origin")
          .header("content-security-policy", "default-src 'none'; sandbox")
          .type(linha[0]);
        if (requisicao.headers["if-none-match"] === etag) return resposta.code(304).send();
        resposta.header("content-length", linha[1]);
        return resposta.code(200).send(createReadStream(arquivo(soundId)));
      },
    );
  });

  return { limpar };
}
