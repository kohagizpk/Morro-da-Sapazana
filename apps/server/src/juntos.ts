// Juntos: busca no YouTube, fila de cada canal de voz e histórico de cada servidor.
// GET  /servers/:serverId/juntos/search?q=&music=1 → { results }. Link do YouTube
//   não precisa de chave; busca por nome usa SAPAZANA_YOUTUBE, que fica só aqui.
// GET  /servers/:serverId/channels/:channelId/juntos → { queue, history }
// POST .../juntos/queue (um vídeo) → 204. DELETE .../juntos/queue/:key → 204.
// POST .../juntos/next ({ id } do vídeo que acabou) → { item } (tira o primeiro da
//   fila; null se vazia ou se outra janela já avisou). Mexer na fila: só na chamada.
// POST /servers/:serverId/juntos/history (vídeo + position) → 204.
import { randomUUID } from "node:crypto";
import { FILA_JUNTOS_MAXIMA, FORMATO_UUID, type ItemDaFila, lerLinkJuntos, type VideoJuntos, videoJuntosValido } from "@sapazana/shared";
import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, semCache } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";
import { papelDe } from "./moderacao.ts";

export interface OpcoesJuntos {
  youtube?: string;
  // Só os testes trocam.
  buscar?: typeof fetch;
}

const HISTORICO_MAXIMO = 30;
const CACHE_MS = 60 * 60 * 1000;
const CACHE_MAXIMO = 300;
const API = "https://www.googleapis.com/youtube/v3";

// biome-ignore lint/suspicious/noExplicitAny: resposta do YouTube; o que sai dela passa por videoJuntosValido.
type Bruto = Record<string, any>;

// "PT1H2M3S" → segundos.
export function segundosIso(texto: unknown): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(typeof texto === "string" ? texto : "");
  return m === null ? 0 : Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

// Quantas buscas novas (que gastam a cota do YouTube) cada conta faz por dia.
export const BUSCAS_POR_DIA = 25;
// Avisos de "acabou" do mesmo vídeo dentro deste prazo são de outras janelas da mesma chamada.
const MESMO_FIM_MS = 5_000;

export function registrarRotasJuntos(
  app: FastifyInstance,
  // naChamada: a conta está agora na chamada deste canal de voz.
  opcoes: { db: Banco; agora: () => number; naChamada: (conta: string, channelId: string) => boolean } & OpcoesJuntos,
): void {
  const { db, agora } = opcoes;
  const buscar = opcoes.buscar ?? globalThis.fetch.bind(globalThis);
  const contaDaSessao = consultarSessao(app, db);
  // shortcut: a fila vive na memória e some quando o servidor reinicia; grave no banco se incomodar.
  const filas = new Map<string, ItemDaFila[]>();
  // A cota da chave é de todo mundo (cerca de 100 buscas por dia): repetida não gasta.
  const cache = new Map<string, { em: number; results: VideoJuntos[] }>();
  // Buscas novas de cada conta no dia. Esvazia quando o dia muda.
  let diaDasBuscas = "";
  const buscas = new Map<string, number>();
  // O último fim de vídeo que já puxou a fila, por canal.
  const ultimoFim = new Map<string, { video: string; em: number }>();

  async function pedir(url: string): Promise<Bruto | null> {
    try {
      const resposta = await buscar(url, { redirect: "error", signal: AbortSignal.timeout(5_000) });
      return resposta.ok ? ((await resposta.json()) as Bruto) : null;
    } catch {
      return null;
    }
  }

  // null: o YouTube não respondeu como esperado.
  async function procurar(q: string, musica: boolean, chaveApi: string): Promise<VideoJuntos[] | null> {
    const k = encodeURIComponent(chaveApi);
    const achados = await pedir(`${API}/search?part=id&type=video&videoEmbeddable=true&maxResults=15${musica ? "&videoCategoryId=10" : ""}&q=${encodeURIComponent(q)}&key=${k}`);
    if (!Array.isArray(achados?.items)) return null;
    const ids = achados.items.map((i: Bruto) => i?.id?.videoId).filter((id: unknown) => typeof id === "string");
    if (ids.length === 0) return [];
    // Título sem escapes de HTML e duração: custa 1 unidade da cota.
    const detalhes = await pedir(`${API}/videos?part=snippet,contentDetails&id=${ids.map(encodeURIComponent).join(",")}&key=${k}`);
    if (!Array.isArray(detalhes?.items)) return null;
    return detalhes.items.flatMap((i: Bruto) => videoJuntosValido({ id: i?.id, title: i?.snippet?.title, duration: segundosIso(i?.contentDetails?.duration) }) ?? []);
  }

  const soMembro = async (requisicao: FastifyRequest, resposta: FastifyReply) => {
    const conta = await contaDaSessao(requisicao.headers.authorization);
    if (conta === null) return sessaoInvalida(resposta);
    const { serverId, channelId } = requisicao.params as { serverId: string; channelId?: string };
    if (!FORMATO_UUID.test(serverId) || (await papelDe(db, serverId, conta)) === null)
      return resposta.code(404).send({ erro: "Servidor não encontrado." });
    if (channelId !== undefined) {
      const voz = (await db.all(sql`SELECT id FROM server_channels WHERE id = ${channelId} AND server_id = ${serverId} AND kind = 'voice'`)) as unknown[];
      if (voz.length === 0) return resposta.code(404).send({ erro: "Canal não encontrado." });
    }
  };
  // Mexer na fila é só para quem está na chamada.
  const soNaChamada = async (requisicao: FastifyRequest, resposta: FastifyReply) => {
    const conta = await contaDaSessao(requisicao.headers.authorization);
    if (conta === null) return sessaoInvalida(resposta);
    if (!opcoes.naChamada(conta, (requisicao.params as { channelId: string }).channelId))
      return resposta.code(403).send({ erro: "Entre na chamada para mexer na fila." });
  };
  const rota = (acao: string, max: number, naChamada = false) => ({
    onRequest: naChamada ? [semCache, soMembro, soNaChamada] : [semCache, soMembro],
    config: limitePorConta(app, acao, max),
    bodyLimit: 4 * 1024,
    schema: { response: { "4xx": ESQUEMA_ERRO, "5xx": ESQUEMA_ERRO } },
  });
  type NoServidor = { Params: { serverId: string } };
  type NoCanal = { Params: { serverId: string; channelId: string; key?: string } };
  const BASE = "/servers/:serverId/channels/:channelId/juntos";

  app.get<NoServidor & { Querystring: { q?: unknown; music?: unknown } }>("/servers/:serverId/juntos/search", rota("busca no YouTube", 40), async (requisicao, resposta) => {
    const q = typeof requisicao.query.q === "string" ? requisicao.query.q.trim() : "";
    if (q === "" || q.length > 200) return resposta.code(400).send({ erro: "Escreva o que procurar." });
    const link = lerLinkJuntos(q);
    if (link?.tipo === "youtube") {
      const dados = await pedir(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${link.id}`)}`);
      const video = videoJuntosValido({ id: link.id, title: dados?.title, duration: 0 });
      return { results: [video ?? { id: link.id, title: "Vídeo do YouTube", duration: 0 }] };
    }
    if (!opcoes.youtube) return resposta.code(503).send({ erro: "A busca pelo nome ainda não foi ligada no servidor. Cole o link do vídeo." });
    const musica = requisicao.query.music === "1";
    const chaveCache = `${musica ? 1 : 0}:${q.toLowerCase()}`;
    const guardado = cache.get(chaveCache);
    if (guardado && agora() - guardado.em < CACHE_MS) return { results: guardado.results };
    const conta = (await contaDaSessao(requisicao.headers.authorization)) ?? "";
    const hoje = new Date(agora()).toISOString().slice(0, 10);
    if (hoje !== diaDasBuscas) {
      diaDasBuscas = hoje;
      buscas.clear();
    }
    const feitas = buscas.get(conta) ?? 0;
    // 503: o app já mostra o motivo que vem nesta resposta.
    if (feitas >= BUSCAS_POR_DIA) return resposta.code(503).send({ erro: "Você já fez muitas buscas hoje. Cole o link do vídeo ou tente amanhã." });
    buscas.set(conta, feitas + 1);
    const results = await procurar(q, musica, opcoes.youtube);
    if (results === null) return resposta.code(502).send({ erro: "O YouTube não respondeu (ou a cota de buscas de hoje acabou). Cole o link." });
    if (cache.size >= CACHE_MAXIMO) cache.delete(cache.keys().next().value as string);
    cache.set(chaveCache, { em: agora(), results });
    return { results };
  });

  app.get<NoCanal>(BASE, rota("fila do Juntos", 1000), async (requisicao) => {
    const { serverId, channelId } = requisicao.params;
    const linhas = (await db.all(sql`SELECT video_id, title, duration, position FROM juntos_history
      WHERE server_id = ${serverId} ORDER BY updated_at DESC LIMIT ${HISTORICO_MAXIMO}`)) as [string, string, number, number][];
    return { queue: filas.get(channelId) ?? [], history: linhas.map(([id, title, duration, position]) => ({ id, title, duration, position })) };
  });

  app.post<NoCanal>(`${BASE}/queue`, rota("fila do Juntos", 200, true), async (requisicao, resposta) => {
    const video = videoJuntosValido(requisicao.body);
    if (video === null) return resposta.code(400).send({ erro: "Vídeo inválido." });
    const fila = filas.get(requisicao.params.channelId) ?? [];
    if (fila.length >= FILA_JUNTOS_MAXIMA) return resposta.code(409).send({ erro: "A fila está cheia." });
    filas.set(requisicao.params.channelId, [...fila, { ...video, key: randomUUID() }]);
    return resposta.code(204).send();
  });

  app.delete<NoCanal>(`${BASE}/queue/:key`, rota("fila do Juntos", 200, true), async (requisicao, resposta) => {
    const { channelId, key } = requisicao.params;
    filas.set(channelId, (filas.get(channelId) ?? []).filter((item) => item.key !== key));
    return resposta.code(204).send();
  });

  // Corpo { id }: o vídeo que acabou. Sem o dono na chamada, todas as janelas avisam;
  // só a primeira puxa a fila. Sem id (versões antigas), sempre puxa.
  app.post<NoCanal>(`${BASE}/next`, rota("fila do Juntos", 200, true), async (requisicao) => {
    const { channelId } = requisicao.params;
    const video = (requisicao.body as Bruto | null)?.id;
    if (typeof video === "string") {
      const fim = ultimoFim.get(channelId);
      if (fim?.video === video && agora() - fim.em < MESMO_FIM_MS) return { item: null };
      ultimoFim.set(channelId, { video: video.slice(0, 20), em: agora() });
    }
    return { item: filas.get(channelId)?.shift() ?? null };
  });

  app.post<NoServidor>("/servers/:serverId/juntos/history", rota("histórico do Juntos", 400), async (requisicao, resposta) => {
    const video = videoJuntosValido(requisicao.body);
    const position = (requisicao.body as Bruto | null)?.position;
    if (video === null || !Number.isInteger(position) || position < 0 || position > 86400)
      return resposta.code(400).send({ erro: "Vídeo inválido." });
    const { serverId } = requisicao.params;
    await db.run(sql`INSERT INTO juntos_history (server_id, video_id, title, duration, position, updated_at)
      VALUES (${serverId}, ${video.id}, ${video.title}, ${video.duration}, ${position}, ${agora()})
      ON CONFLICT (server_id, video_id) DO UPDATE SET title = excluded.title, duration = excluded.duration,
        position = excluded.position, updated_at = excluded.updated_at`);
    await db.run(sql`DELETE FROM juntos_history WHERE server_id = ${serverId} AND video_id NOT IN
      (SELECT video_id FROM juntos_history WHERE server_id = ${serverId} ORDER BY updated_at DESC LIMIT ${HISTORICO_MAXIMO})`);
    return resposta.code(204).send();
  });
}
