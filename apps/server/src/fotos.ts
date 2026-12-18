// 1.6a.2 · Foto de perfil e banner.
// PUT /auth/me/avatar|banner: corpo com os bytes da imagem (image/jpeg, png ou
// webp). O servidor refaz a imagem (imagens.ts) e guarda só o resultado.
// DELETE /auth/me/avatar|banner: tira a foto. GET /users/:id/avatar|banner:
// a foto de qualquer conta, pública para quem tem o id (como o @ e o nome),
// para o app mostrar com <img>, que não manda token.
import { randomUUID } from "node:crypto";
import { FORMATO_UUID } from "@sapazana/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { consultarSessao, limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, semCache } from "./auth/credenciais.ts";
import type { Banco } from "./db/banco.ts";
import { userImages } from "./db/schema.ts";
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
function naFila<T>(tarefa: () => Promise<T>): Promise<T> {
  const vez = fila.then(tarefa);
  fila = vez.catch(() => {});
  return vez;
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

export function registrarRotasFotos(app: FastifyInstance, opcoes: { db: Banco }): void {
  const { db } = opcoes;
  const contaDaSessao = consultarSessao(app, db);

  // Leitor de bytes só nestas rotas: o resto da API continua aceitando só JSON.
  void app.register(async (fotos) => {
    fotos.addContentTypeParser(FORMATOS, { parseAs: "buffer", bodyLimit: LIMITE_CORPO_FOTO }, (_req, corpo, pronto) =>
      pronto(null, corpo),
    );

    for (const tipo of TIPOS) {
      fotos.put(
        `/auth/me/${tipo}`,
        {
          bodyLimit: LIMITE_CORPO_FOTO,
          onRequest: semCache,
          config: limitePorConta(app, "envio de foto", 20),
          schema: {
            response: {
              200: { type: "object", additionalProperties: false, required: ["version"], properties: { version: { type: "string" } } },
              "4xx": ESQUEMA_ERRO,
              "5xx": ESQUEMA_ERRO,
            },
          },
        },
        async (requisicao, resposta) => {
          const idConta = await contaDaSessao(requisicao.headers.authorization);
          if (idConta === null) return sessaoInvalida(resposta);
          if (!Buffer.isBuffer(requisicao.body)) return resposta.code(415).send({ erro: MENSAGENS.formato });

          const imagem = await preparar(requisicao.body, tipo);
          if (imagem === null) return resposta.code(503).send({ erro: "Envio de fotos indisponível no momento." });
          if (!imagem.ok) return resposta.code(400).send({ erro: MENSAGENS[imagem.motivo] });

          const version = randomUUID();
          await db
            .insert(userImages)
            .values({ userId: idConta, kind: tipo, data: imagem.dados, version })
            .onConflictDoUpdate({ target: [userImages.userId, userImages.kind], set: { data: imagem.dados, version } });
          return resposta.code(200).send({ version });
        },
      );

      fotos.delete(
        `/auth/me/${tipo}`,
        { onRequest: semCache, config: limitePorConta(app, "remoção de foto", 20) },
        async (requisicao, resposta) => {
          const idConta = await contaDaSessao(requisicao.headers.authorization);
          if (idConta === null) return sessaoInvalida(resposta);
          await db.delete(userImages).where(and(eq(userImages.userId, idConta), eq(userImages.kind, tipo)));
          return resposta.code(204).send();
        },
      );

      fotos.get<{ Params: { id: string } }>(`/users/:id/${tipo}`, async (requisicao, resposta) => {
        const { id } = requisicao.params;
        const foto = FORMATO_UUID.test(id)
          ? await db
              .select({ data: userImages.data, version: userImages.version })
              .from(userImages)
              .where(and(eq(userImages.userId, id), eq(userImages.kind, tipo)))
              .get()
          : undefined;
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
      });
    }
  });
}
