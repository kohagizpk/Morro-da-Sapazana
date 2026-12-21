// POST /auth/me/password { currentPassword, newPassword }: troca a senha e
// encerra o login em todos os aparelhos. Quem pediu recebe uma sessão nova; os
// outros não renovam mais (o token já emitido vale até 15 minutos).
import { problemaNaSenhaDeCadastro, textoBemFormado } from "@sapazana/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Banco } from "../db/banco.ts";
import { users, userSessions } from "../db/schema.ts";
import { limitePorConta, sessaoInvalida } from "./conta.ts";
import { ESQUEMA_ERRO, LIMITE_CORPO_BYTES, semCache } from "./credenciais.ts";
import { criarSessao, ESQUEMA_SESSAO } from "./renovacao.ts";
import { gerarHashSenha, senhaConfere } from "./senha.ts";
import { DURACAO_TOKEN_SEGUNDOS, emitirToken, idDaSessao } from "./token.ts";

export function registrarTrocaDeSenha(app: FastifyInstance, opcoes: { db: Banco; agora: () => number }): void {
  const { db, agora } = opcoes;
  app.post("/auth/me/password", {
    bodyLimit: LIMITE_CORPO_BYTES,
    onRequest: semCache,
    config: limitePorConta(app, "troca de senha", 5),
    schema: { response: { 200: ESQUEMA_SESSAO, "4xx": ESQUEMA_ERRO } },
  }, async (requisicao, resposta) => {
    const id = idDaSessao(app, requisicao.headers.authorization);
    if (id === null) return sessaoInvalida(resposta);
    const conta = await db.select().from(users).where(eq(users.id, id)).get();
    if (conta === undefined) return sessaoInvalida(resposta);
    const dados = requisicao.body as { currentPassword?: unknown; newPassword?: unknown } | null;
    if (typeof dados !== "object" || dados === null || Object.keys(dados).length !== 2 ||
      typeof dados.currentPassword !== "string" || !textoBemFormado(dados.currentPassword) || typeof dados.newPassword !== "string") {
      return resposta.code(400).send({ erro: "Envie somente os campos currentPassword e newPassword." });
    }
    if (problemaNaSenhaDeCadastro(dados.newPassword) !== null) return resposta.code(400).send({ erro: "A senha nova deve ter de 8 a 128 caracteres." });
    if (!(await senhaConfere(conta.passwordHash, dados.currentPassword))) return resposta.code(403).send({ erro: "Senha incorreta." });

    const novo = await gerarHashSenha(dados.newPassword);
    // Só troca se a senha ainda for a conferida: duas trocas juntas não se atropelam.
    const [trocada] = await db.update(users).set({ passwordHash: novo })
      .where(and(eq(users.id, id), eq(users.passwordHash, conta.passwordHash)))
      .returning({ id: users.id });
    if (trocada === undefined) return resposta.code(409).send({ erro: "Sua senha mudou no meio da troca. Tente de novo." });
    await db.delete(userSessions).where(eq(userSessions.userId, id));
    return resposta.code(200).send({
      accessToken: emitirToken(app, id),
      tokenType: "Bearer",
      expiresIn: DURACAO_TOKEN_SEGUNDOS,
      refreshToken: await criarSessao(db, id, agora()),
      user: { id, username: conta.username, createdAt: conta.createdAt },
    });
  });
}
