// GIFs: pesquisa no Tenor e no Klipy e favoritos da conta.
// GET /gifs/search?q=<texto> → { tenor, klipy }: cada um uma lista de GIFs ou
//   null (fonte sem chave configurada ou fora do ar). As chaves ficam só aqui
//   (SAPAZANA_TENOR e SAPAZANA_KLIPY) e nunca vão para o app.
// GET /gifs/favorites → { favorites }, do mais novo ao mais antigo.
// PUT /gifs/favorites com um GIF → 204. DELETE /gifs/favorites/:id → 204.
// Só GIFs com endereço https do Tenor ou do Klipy passam (o app carrega de lá).
import { createHash } from "node:crypto";
import { FAVORITOS_GIF_MAXIMO, FORMATO_ID_GIF, type Gif, gifValido, PESQUISA_GIF_MAXIMO } from "@sapazana/shared";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, semCache } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";

export interface OpcoesGifs {
  tenor?: string;
  klipy?: string;
  // Só os testes trocam.
  buscar?: typeof fetch;
}

const POR_FONTE = 24;
const PRAZO_MS = 5_000;
const CACHE_MS = 10 * 60 * 1000;
const CACHE_MAXIMO = 500;

type Bruto = Record<string, unknown>;
const objeto = (v: unknown): Bruto | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Bruto) : null;

// Resposta v2 do Tenor: results[].media_formats.{gif,tinygif}.{url,dims}.
export function lerTenor(corpo: unknown): Gif[] {
  const lista = objeto(corpo)?.results;
  if (!Array.isArray(lista)) return [];
  return lista.flatMap((item) => {
    const formatos = objeto(objeto(item)?.media_formats);
    const gif = objeto(formatos?.gif);
    const dims = gif?.dims;
    const candidato = {
      id: `tenor:${String(objeto(item)?.id)}`,
      url: gif?.url,
      preview: objeto(formatos?.tinygif)?.url ?? gif?.url,
      width: Array.isArray(dims) ? dims[0] : undefined,
      height: Array.isArray(dims) ? dims[1] : undefined,
    };
    return gifValido(candidato) ?? [];
  });
}

// Resposta do Klipy: data.data[].file.{md,sm}.gif.{url,width,height}.
export function lerKlipy(corpo: unknown): Gif[] {
  const lista = objeto(objeto(corpo)?.data)?.data;
  if (!Array.isArray(lista)) return [];
  return lista.flatMap((item) => {
    const arquivo = objeto(objeto(item)?.file);
    const gif = objeto(objeto(arquivo?.md)?.gif) ?? objeto(objeto(arquivo?.hd)?.gif);
    const candidato = {
      id: `klipy:${String(objeto(item)?.slug ?? objeto(item)?.id)}`,
      url: gif?.url,
      preview: objeto(objeto(arquivo?.sm)?.gif)?.url ?? gif?.url,
      width: gif?.width,
      height: gif?.height,
    };
    return gifValido(candidato) ?? [];
  });
}

const ESQUEMA_GIF = {
  type: "object",
  additionalProperties: false,
  required: ["id", "url", "preview", "width", "height"],
  properties: {
    id: { type: "string" },
    url: { type: "string" },
    preview: { type: "string" },
    width: { type: "integer" },
    height: { type: "integer" },
  },
} as const;
const LISTA = { type: ["array", "null"], items: ESQUEMA_GIF } as const;

export function registrarRotasGifs(
  app: FastifyInstance,
  opcoes: { db: Banco; agora: () => number } & OpcoesGifs,
): void {
  const { db, agora } = opcoes;
  const buscar = opcoes.buscar ?? globalThis.fetch.bind(globalThis);
  const contaDaSessao = consultarSessao(app, db);
  // Pesquisas repetidas não gastam a cota das chaves (compartilhadas por todos).
  const cache = new Map<string, { em: number; resultado: { tenor: Gif[] | null; klipy: Gif[] | null } }>();

  // null: a fonte não respondeu como esperado. Nada da resposta vai para o terminal.
  async function pedir(url: string, ler: (corpo: unknown) => Gif[]): Promise<Gif[] | null> {
    try {
      const resposta = await buscar(url, { redirect: "error", signal: AbortSignal.timeout(PRAZO_MS) });
      if (!resposta.ok) return null;
      return ler(await resposta.json());
    } catch {
      return null;
    }
  }

  app.get<{ Querystring: { q?: unknown } }>(
    "/gifs/search",
    {
      onRequest: semCache,
      config: limitePorConta(app, "pesquisa de GIFs", 150),
      schema: {
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["tenor", "klipy"],
            properties: { tenor: LISTA, klipy: LISTA },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const q = typeof requisicao.query.q === "string" ? requisicao.query.q.trim() : "";
      if (q === "" || [...q].length > PESQUISA_GIF_MAXIMO)
        return resposta.code(400).send({ erro: `Pesquise com 1 a ${PESQUISA_GIF_MAXIMO} caracteres.` });
      const chave = q.toLowerCase();
      const guardada = cache.get(chave);
      if (guardada && agora() - guardada.em < CACHE_MS) return resposta.code(200).send(guardada.resultado);
      const busca = encodeURIComponent(q);
      // O Klipy pede um id estável por pessoa: um resumo do id, sem nada que a identifique.
      const cliente = createHash("sha256").update(`sapazana:${idConta}`).digest("hex").slice(0, 32);
      const [tenor, klipy] = await Promise.all([
        opcoes.tenor
          ? pedir(
              `https://tenor.googleapis.com/v2/search?q=${busca}&key=${encodeURIComponent(opcoes.tenor)}&client_key=morro-da-sapazana&limit=${POR_FONTE}&media_filter=gif,tinygif&contentfilter=medium&locale=pt_BR`,
              lerTenor,
            )
          : null,
        opcoes.klipy
          ? pedir(
              `https://api.klipy.com/api/v1/${encodeURIComponent(opcoes.klipy)}/gifs/search?q=${busca}&per_page=${POR_FONTE}&page=1&customer_id=${cliente}&locale=br&content_filter=medium&format_filter=gif`,
              lerKlipy,
            )
          : null,
      ]);
      // Só guarda resposta completa: uma fonte fora do ar é tentada de novo na próxima.
      if ((tenor !== null || !opcoes.tenor) && (klipy !== null || !opcoes.klipy)) {
        if (cache.size >= CACHE_MAXIMO) cache.delete(cache.keys().next().value as string);
        cache.set(chave, { em: agora(), resultado: { tenor, klipy } });
      }
      return resposta.code(200).send({ tenor, klipy });
    },
  );

  app.get(
    "/gifs/favorites",
    {
      onRequest: semCache,
      schema: {
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["favorites"],
            properties: { favorites: { type: "array", items: ESQUEMA_GIF } },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const linhas = (await db.all(sql`SELECT gif_id, url, preview, width, height FROM gif_favorites
        WHERE user_id = ${idConta} ORDER BY created_at DESC, gif_id`)) as [string, string, string, number, number][];
      const favorites = linhas.map(([id, url, preview, width, height]) => ({ id, url, preview, width, height }));
      return resposta.code(200).send({ favorites });
    },
  );

  app.put(
    "/gifs/favorites",
    {
      onRequest: semCache,
      bodyLimit: 8 * 1024,
      config: limitePorConta(app, "favoritos de GIF", 200),
      schema: { response: { "4xx": ESQUEMA_ERRO } },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      const gif = gifValido(requisicao.body);
      if (gif === null) return resposta.code(400).send({ erro: "Envie um GIF do Tenor ou do Klipy." });
      // Inclusão e teto num comando só: com 100 favoritos, nenhum novo entra.
      await db.run(sql`INSERT INTO gif_favorites (user_id, gif_id, url, preview, width, height, created_at)
        SELECT ${idConta}, ${gif.id}, ${gif.url}, ${gif.preview}, ${gif.width}, ${gif.height}, ${new Date(agora()).toISOString()}
        WHERE (SELECT COUNT(*) FROM gif_favorites WHERE user_id = ${idConta}) < ${FAVORITOS_GIF_MAXIMO}
        ON CONFLICT (user_id, gif_id) DO NOTHING`);
      const [existe] = (await db.get(
        sql`SELECT COUNT(*) FROM gif_favorites WHERE user_id = ${idConta} AND gif_id = ${gif.id}`,
      )) as [number];
      if (existe === 0)
        return resposta.code(409).send({ erro: `Você já tem ${FAVORITOS_GIF_MAXIMO} favoritos. Tire algum antes.` });
      return resposta.code(204).send();
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/gifs/favorites/:id",
    {
      onRequest: semCache,
      config: limitePorConta(app, "favoritos de GIF", 200),
      schema: { response: { "4xx": ESQUEMA_ERRO } },
    },
    async (requisicao, resposta) => {
      const idConta = await contaDaSessao(requisicao.headers.authorization);
      if (idConta === null) return sessaoInvalida(resposta);
      if (!FORMATO_ID_GIF.test(requisicao.params.id))
        return resposta.code(400).send({ erro: "Identificador inválido." });
      await db.run(sql`DELETE FROM gif_favorites WHERE user_id = ${idConta} AND gif_id = ${requisicao.params.id}`);
      return resposta.code(204).send();
    },
  );
}
