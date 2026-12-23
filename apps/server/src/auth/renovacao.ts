// Sessões renováveis (1.8). O login entrega, além do token de acesso de 15
// minutos, um código de renovação. POST /auth/renovar troca esse código por um
// token novo e um código novo (rotação). POST /auth/sair apaga a sessão.
// O token de acesso continua sem estado: sair ou perder a sessão impede a
// PRÓXIMA renovação, e o token já emitido vale até o fim dos 15 minutos.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gte, lt, notInArray, or } from "drizzle-orm";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Banco } from "../db/banco.ts";
import { users, userSessions } from "../db/schema.ts";
import {
  erroDeLimite,
  ESQUEMA_ERRO,
  ESQUEMA_USUARIO,
  LIMITE_CORPO_BYTES,
  semCache,
  type LimiteTentativas,
} from "./credenciais.ts";
import type { Conhecidos } from "./login.ts";
import { DURACAO_TOKEN_SEGUNDOS, emitirToken } from "./token.ts";

// Sem uso por 90 dias, a sessão acaba. Usada ao menos uma vez nesse prazo,
// continua sem limite total (pedido da Julia: ficar logado "pra sempre").
export const INATIVIDADE_SESSAO_MS = 90 * 24 * 60 * 60 * 1000;
// Logins guardados por conta; o mais antigo sai quando passa disso.
export const MAXIMO_SESSOES_POR_CONTA = 20;

// randomBytes(32) em base64url: sempre 43 caracteres deste alfabeto.
const FORMATO_CODIGO = /^[A-Za-z0-9_-]{43}$/;

const hashDoCodigo = (codigo: string) => createHash("sha256").update(codigo).digest("hex");

export const ESQUEMA_SESSAO = {
  type: "object",
  additionalProperties: false,
  required: ["accessToken", "tokenType", "expiresIn", "refreshToken", "user"],
  properties: {
    accessToken: { type: "string" },
    tokenType: { type: "string", enum: ["Bearer"] },
    expiresIn: { type: "integer" },
    refreshToken: { type: "string" },
    user: ESQUEMA_USUARIO,
  },
} as const;

// Cria a sessão de um login e devolve o código de renovação (o único lugar em
// que ele existe em texto). Aproveita para apagar sessões vencidas e o excesso.
export async function criarSessao(db: Banco, idConta: string, agora: number): Promise<string> {
  const codigo = randomBytes(32).toString("base64url");
  const momento = new Date(agora).toISOString();
  const recentes = db
    .select({ id: userSessions.id })
    .from(userSessions)
    .where(eq(userSessions.userId, idConta))
    .orderBy(desc(userSessions.lastUsedAt))
    .limit(MAXIMO_SESSOES_POR_CONTA);
  await db.batch([
    db.insert(userSessions).values({
      id: randomUUID(),
      userId: idConta,
      tokenHash: hashDoCodigo(codigo),
      createdAt: momento,
      lastUsedAt: momento,
    }),
    db.delete(userSessions).where(and(eq(userSessions.userId, idConta), notInArray(userSessions.id, recentes))),
    // shortcut: limpeza geral a cada login (varre a tabela); trocar por tarefa periódica se crescer muito.
    db.delete(userSessions).where(lt(userSessions.lastUsedAt, new Date(agora - INATIVIDADE_SESSAO_MS).toISOString())),
  ]);
  return codigo;
}

// Corpo com exatamente { refreshToken } no formato emitido; senão, null.
const JANELA_REPETICAO_MS = 60_000;

function lerCodigo(corpo: unknown): string | null {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) return null;
  const chaves = Object.keys(corpo);
  const { refreshToken } = corpo as { refreshToken?: unknown };
  if (chaves.length !== 1 || typeof refreshToken !== "string" || !FORMATO_CODIGO.test(refreshToken)) return null;
  return refreshToken;
}

function renovacaoRecusada(resposta: FastifyReply) {
  return resposta.code(401).send({ erro: "Sua sessão terminou. Entre de novo." });
}

export function registrarRotasSessao(
  app: FastifyInstance,
  opcoes: { db: Banco; agora: () => number; limite: LimiteTentativas; conhecidos: Conhecidos },
): void {
  const { db, agora, limite, conhecidos } = opcoes;
  const configuracao = (acao: string) => ({
    bodyLimit: LIMITE_CORPO_BYTES,
    onRequest: semCache,
    config: { rateLimit: { max: limite.maximo, timeWindow: limite.janelaMs, errorResponseBuilder: erroDeLimite(acao) } },
  });

  app.post(
    "/auth/renovar",
    { ...configuracao("renovação"), schema: { response: { 200: ESQUEMA_SESSAO, "4xx": ESQUEMA_ERRO } } },
    async (requisicao, resposta) => {
      const codigo = lerCodigo(requisicao.body);
      if (codigo === null) return resposta.code(400).send({ erro: "Envie somente o campo refreshToken." });

      const momento = agora();
      const hash = hashDoCodigo(codigo);
      const novo = randomBytes(32).toString("base64url");
      // Troca atômica: com o mesmo código, só uma renovação ganha. ISO 8601 em
      // UTC compara certo como texto.
      let [sessao] = await db
        .update(userSessions)
        .set({ tokenHash: hashDoCodigo(novo), previousHash: hash, lastUsedAt: new Date(momento).toISOString() })
        .where(and(
          eq(userSessions.tokenHash, hash),
          gte(userSessions.lastUsedAt, new Date(momento - INATIVIDADE_SESSAO_MS).toISOString()),
        ))
        .returning({ userId: userSessions.userId });

      if (sessao === undefined) {
        // Resposta perdida (rede ruim): o código anterior volta uma única vez logo
        // depois da troca. Zera previousHash para impedir reuso repetido na janela.
        [sessao] = await db
          .update(userSessions)
          .set({ tokenHash: hashDoCodigo(novo), previousHash: null })
          .where(and(
            eq(userSessions.previousHash, hash),
            gte(userSessions.lastUsedAt, new Date(momento - JANELA_REPETICAO_MS).toISOString()),
          ))
          .returning({ userId: userSessions.userId });
      }
      if (sessao === undefined) {
        // Código já trocado voltou: foi copiado. Apaga a sessão para os dois
        // lados (quem copiou e o dono, que entra de novo). Vencido ou
        // desconhecido: apaga se existir.
        await db.delete(userSessions).where(or(eq(userSessions.previousHash, hash), eq(userSessions.tokenHash, hash)));
        return renovacaoRecusada(resposta);
      }

      const conta = await db
        .select({ id: users.id, username: users.username, createdAt: users.createdAt })
        .from(users)
        .where(eq(users.id, sessao.userId))
        .get();
      if (conta === undefined) return renovacaoRecusada(resposta); // apagada no meio (a cascata leva a sessão)
      conhecidos.lembrar(conta.username, requisicao.ip);

      return resposta.code(200).send({
        accessToken: emitirToken(app, conta.id),
        tokenType: "Bearer",
        expiresIn: DURACAO_TOKEN_SEGUNDOS,
        refreshToken: novo,
        user: conta,
      });
    },
  );

  // Sair: apaga a sessão do código (atual ou o anterior). Sempre 204, para não
  // revelar se o código existia.
  app.post("/auth/sair", configuracao("saída"), async (requisicao, resposta) => {
    const codigo = lerCodigo(requisicao.body);
    if (codigo === null) return resposta.code(400).send({ erro: "Envie somente o campo refreshToken." });
    const hash = hashDoCodigo(codigo);
    await db.delete(userSessions).where(or(eq(userSessions.tokenHash, hash), eq(userSessions.previousHash, hash)));
    return resposta.code(204).send();
  });
}
