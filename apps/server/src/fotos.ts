// 1.6a.2 · Foto de perfil e banner. 1.6c · Ícone do servidor.
// PUT /auth/me/avatar|banner e /servers/:id/icon: corpo com os bytes da imagem
// (image/jpeg, png ou webp). O servidor refaz a imagem (imagens.ts) e guarda só
// o resultado. DELETE nas mesmas rotas tira a imagem. GET /users/:id/avatar|banner
// e /servers/:id/icon: públicos para quem tem o id (como o @ e o nome), para o
// app mostrar com <img>, que não manda token.
import { randomUUID } from "node:crypto";
import { FORMATO_UUID } from "@sapazana/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, semCache } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";
import { serverImages, servers, userImages } from "./db/schema.ts";
import type { ResultadoImagem, TipoImagem } from "./imagens.ts";

// Igual a LIMITE_BYTES_IMAGEM (imagens.ts), repetido para não carregar a sharp na partida.
export const LIMITE_CORPO_FOTO = 5 * 1024 * 1024;
const TIPOS: TipoImagem[] = ["avatar", "banner"];
const FORMATOS = ["image/jpeg", "image/png", "image/webp"];

const MENSAGENS: Record<Exclude<ResultadoImagem, { ok: true }>["motivo"], string> = {
  tamanho: "Envie uma imagem de até 5 MB.",
  formato: "Envie uma imagem JPEG, PNG ou WebP.",
  dimensoes: "A imagem é grande demais. Use até 40 megapixels.",
  animada: "Imagens animadas não são aceitas.",
  corrompida: "Não foi possível ler a imagem. Tente outro arquivo.",
};

// Uma imagem por vez no servidor inteiro: decodificar uma foto de 40 MP usa
// até ~160 MB, e o piloto tem 512 MB.
let fila: Promise<unknown> = Promise.resolve();
// Cada envio na espera segura até 5 MB: acima disso responde 429.
const FILA_MAXIMA = 4;
let pendentes = 0;
function naFila<T>(tarefa: () => Promise<T>): Promise<T> {
  pendentes++;
  const vez = fila.then(tarefa);
  fila = vez.catch(() => {});
  return vez.finally(() => {
    pendentes--;
  });
}

// A sharp só carrega no primeiro envio: se a biblioteca nativa faltar na
// hospedagem, o resto da API continua no ar e o envio responde 503.
async function preparar(dados: Buffer, tipo: TipoImagem): Promise<ResultadoImagem | null> {
  try {
    const { prepararImagem } = await import("./imagens.ts");
    return await naFila(() => prepararImagem(dados, tipo));
  } catch {
    return null;
  }
}

// Confere o corpo e refaz a imagem. Devolve os bytes prontos ou já respondeu o erro.
async function receber(requisicao: FastifyRequest, resposta: FastifyReply, tipo: TipoImagem): Promise<Buffer | null> {
  if (!Buffer.isBuffer(requisicao.body)) {
    await resposta.code(415).send({ erro: MENSAGENS.formato });
    return null;
  }
  if (pendentes >= FILA_MAXIMA) {
    await resposta.code(429).send({ erro: "Muitos envios de foto agora. Tente de novo em instantes." });
    return null;
  }
  const imagem = await preparar(requisicao.body, tipo);
  if (imagem === null) {
    await resposta.code(503).send({ erro: "Envio de fotos indisponível no momento." });
    return null;
  }
  if (!imagem.ok) {
    await resposta.code(400).send({ erro: MENSAGENS[imagem.motivo] });
    return null;
  }
  return imagem.dados;
}

function servir(requisicao: FastifyRequest, resposta: FastifyReply, foto: { data: Buffer; version: string } | undefined) {
  if (foto === undefined) return resposta.code(404).header("cache-control", "no-store").send({ erro: "Foto não encontrada." });
  // Cache curto: uma troca aparece para os outros em até 5 minutos.
  const etag = `"${foto.version}"`;
  resposta
    .header("cache-control", "public, max-age=300")
    .header("etag", etag)
    .header("cross-origin-resource-policy", "cross-origin")
    .header("content-security-policy", "default-src 'none'");
  if (requisicao.headers["if-none-match"] === etag) return resposta.code(304).send();
  return resposta.code(200).type("image/webp").send(foto.data);
}

const ESQUEMA_ENVIO = {
  response: {
    200: { type: "object", additionalProperties: false, required: ["version"], properties: { version: { type: "string" } } },
    "4xx": ESQUEMA_ERRO,
    "5xx": ESQUEMA_ERRO,
  },
};

export function registrarRotasFotos(app: FastifyInstance, opcoes: { db: Banco }): void {
  const { db } = opcoes;
  const contaDaSessao = consultarSessao(app, db);
  // Confere a sessão antes de ler o corpo de até 5 MB: sem token válido, nada é lido.
  const soComSessao = async (requisicao: FastifyRequest, resposta: FastifyReply) => {
    if ((await contaDaSessao(requisicao.headers.authorization)) === null) return sessaoInvalida(resposta);
  };
  const envio = { bodyLimit: LIMITE_CORPO_FOTO, onRequest: [semCache, soComSessao], config: limitePorConta(app, "envio de foto", 20), schema: ESQUEMA_ENVIO };
  const remocao = { onRequest: semCache, config: limitePorConta(app, "remoção de foto", 20) };

  // Só o dono mexe no ícone. Quem não é dono recebe 404, como se o servidor
  // não existisse, para não revelar quais ids existem.
  async function servidorDoDono(requisicao: FastifyRequest<{ Params: { serverId: string } }>, resposta: FastifyReply): Promise<string | null> {
    const idConta = await contaDaSessao(requisicao.headers.authorization);
    if (idConta === null) {
      await sessaoInvalida(resposta);
      return null;
    }
    const { serverId: id } = requisicao.params;
    const dono = FORMATO_UUID.test(id)
      ? await db.select({ id: servers.id }).from(servers).where(and(eq(servers.id, id), eq(servers.ownerId, idConta))).get()
      : undefined;
    if (dono === undefined) {
      await resposta.code(404).send({ erro: "Servidor não encontrado." });
      return null;
    }
    return dono.id;
  }

  // Leitor de bytes só nestas rotas: o resto da API continua aceitando só JSON.
  void app.register(async (fotos) => {
    fotos.addContentTypeParser(FORMATOS, { parseAs: "buffer", bodyLimit: LIMITE_CORPO_FOTO }, (_req, corpo, pronto) =>
      pronto(null, corpo),
    );

    for (const tipo of TIPOS) {
      fotos.put(`/auth/me/${tipo}`, envio, async (requisicao, resposta) => {
        const idConta = await contaDaSessao(requisicao.headers.authorization);
        if (idConta === null) return sessaoInvalida(resposta);
        const dados = await receber(requisicao, resposta, tipo);
        if (dados === null) return resposta;
        const version = randomUUID();
        await db
          .insert(userImages)
          .values({ userId: idConta, kind: tipo, data: dados, version })
          .onConflictDoUpdate({ target: [userImages.userId, userImages.kind], set: { data: dados, version } });
        return resposta.code(200).send({ version });
      });

      fotos.delete(`/auth/me/${tipo}`, remocao, async (requisicao, resposta) => {
        const idConta = await contaDaSessao(requisicao.headers.authorization);
        if (idConta === null) return sessaoInvalida(resposta);
        await db.delete(userImages).where(and(eq(userImages.userId, idConta), eq(userImages.kind, tipo)));
        return resposta.code(204).send();
      });

      fotos.get<{ Params: { id: string } }>(`/users/:id/${tipo}`, async (requisicao, resposta) => {
        const { id } = requisicao.params;
        const foto = FORMATO_UUID.test(id)
          ? await db
              .select({ data: userImages.data, version: userImages.version })
              .from(userImages)
              .where(and(eq(userImages.userId, id), eq(userImages.kind, tipo)))
              .get()
          : undefined;
        return servir(requisicao, resposta, foto);
      });
    }

    fotos.put<{ Params: { serverId: string } }>("/servers/:serverId/icon", envio, async (requisicao, resposta) => {
      const idServidor = await servidorDoDono(requisicao, resposta);
      if (idServidor === null) return resposta;
      // O ícone é quadrado como a foto de perfil.
      const dados = await receber(requisicao, resposta, "avatar");
      if (dados === null) return resposta;
      const version = randomUUID();
      await db
        .insert(serverImages)
        .values({ serverId: idServidor, data: dados, version })
        .onConflictDoUpdate({ target: serverImages.serverId, set: { data: dados, version } });
      return resposta.code(200).send({ version });
    });

    fotos.delete<{ Params: { serverId: string } }>("/servers/:serverId/icon", remocao, async (requisicao, resposta) => {
      const idServidor = await servidorDoDono(requisicao, resposta);
      if (idServidor === null) return resposta;
      await db.delete(serverImages).where(eq(serverImages.serverId, idServidor));
      return resposta.code(204).send();
    });

    fotos.get<{ Params: { serverId: string } }>("/servers/:serverId/icon", async (requisicao, resposta) => {
      const { serverId: id } = requisicao.params;
      const foto = FORMATO_UUID.test(id)
        ? await db.select({ data: serverImages.data, version: serverImages.version }).from(serverImages).where(eq(serverImages.serverId, id)).get()
        : undefined;
      return servir(requisicao, resposta, foto);
    });
  });
}
