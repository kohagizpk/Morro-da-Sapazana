// Rota POST /auth/login: confere nome e senha e devolve um token de acesso e
// o código de renovação da sessão (auth/renovacao.ts).
import { nomeCanonico } from "@sapazana/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Banco } from "../db/banco.ts";
import { users } from "../db/schema.ts";
import {
  erroDeLimite,
  ESQUEMA_ERRO,
  lerCredenciais,
  LIMITE_CORPO_BYTES,
  semCache,
  type LimiteTentativas,
} from "./credenciais.ts";
import { criarSessao, ESQUEMA_SESSAO } from "./renovacao.ts";
import { senhaConfere } from "./senha.ts";
import { DURACAO_TOKEN_SEGUNDOS, emitirToken } from "./token.ts";

// A mesma resposta para nome inexistente e senha errada: assim ninguém
// descobre pelo login quais nomes estão cadastrados.
const ERRO_CREDENCIAIS = { erro: "Usuário ou senha inválidos." };

// Além do limite por IP: muitos endereços tentando a senha do mesmo @. Vale
// também para nomes inexistentes, para não revelar quais existem. A janela é
// curta para um atacante não trancar o dono por muito tempo.
export const ERROS_POR_CONTA = 20;
const JANELA_ERROS_MS = 5 * 60 * 1000;
const NOMES_GUARDADOS = 10_000;

// Endereços de onde cada conta já entrou ou renovou o login. Só em memória. A
// pausa por @ não vale para eles: quem erra a senha de propósito não tranca o
// dono em casa. O limite por IP continua valendo.
// shortcut: por IP e perdido ao reiniciar (cada renovação, a cada ~14 min, repõe); usar um código guardado no aparelho se não bastar.
export class Conhecidos {
  readonly #pares = new Set<string>();
  lembrar(username: string, ip: string): void {
    const par = `${username} ${ip}`;
    this.#pares.delete(par);
    this.#pares.add(par);
    if (this.#pares.size > NOMES_GUARDADOS) this.#pares.delete(this.#pares.values().next().value as string);
  }
  tem(username: string, ip: string): boolean {
    return this.#pares.has(`${username} ${ip}`);
  }
}

export function registrarRotaLogin(
  app: FastifyInstance,
  opcoes: { db: Banco; limite: LimiteTentativas; hashFicticio: string; agora: () => number; conhecidos: Conhecidos },
): void {
  const { db, limite, hashFicticio, agora, conhecidos } = opcoes;
  const erros = new Map<string, { total: number; fim: number }>();

  app.post(
    "/auth/login",
    {
      bodyLimit: LIMITE_CORPO_BYTES,
      onRequest: semCache,
      config: {
        // Contador próprio do login, separado do cadastro. Conta por IP
        // ANTES de ler o corpo e de conferir o hash.
        rateLimit: {
          max: limite.maximo,
          timeWindow: limite.janelaMs,
          errorResponseBuilder: erroDeLimite("login"),
        },
      },
      schema: { response: { 200: ESQUEMA_SESSAO, "4xx": ESQUEMA_ERRO } },
    },
    async (requisicao, resposta) => {
      const dados = lerCredenciais(requisicao.body);
      if (!dados.ok) {
        return resposta.code(400).send({ erro: dados.mensagem });
      }

      // Um nome fora do formato não pode existir: nem consulta o banco.
      // nomeCanonico confere o formato ASCII ANTES de passar para minúsculas.
      // Consulta com parâmetros pelo Drizzle (sem montar SQL com texto).
      const username = nomeCanonico(dados.username);
      if (username !== null && !conhecidos.tem(username, requisicao.ip)) {
        const momento = agora();
        const atual = erros.get(username);
        if (atual !== undefined && atual.fim > momento) {
          if (atual.total >= ERROS_POR_CONTA) {
            const segundos = Math.ceil((atual.fim - momento) / 1000);
            return resposta.code(429).header("retry-after", segundos)
              .send({ erro: `Muitas tentativas de login. Aguarde ${segundos} segundos e tente novamente.` });
          }
          // Conta antes de conferir: tentativas ao mesmo tempo não passam juntas.
          atual.total++;
        } else {
          if (erros.size >= NOMES_GUARDADOS) {
            for (const [nome, e] of erros) if (e.fim <= momento) erros.delete(nome);
            // Ainda cheio (ataque com nomes inventados): sai o mais antigo.
            const primeiro = erros.keys().next().value;
            if (erros.size >= NOMES_GUARDADOS && primeiro !== undefined) erros.delete(primeiro);
          }
          erros.delete(username);
          erros.set(username, { total: 1, fim: momento + JANELA_ERROS_MS });
        }
      }
      const conta = username !== null
        ? await db
            .select({
              id: users.id,
              username: users.username,
              passwordHash: users.passwordHash,
              createdAt: users.createdAt,
            })
            .from(users)
            .where(eq(users.username, username))
            .get()
        : undefined;

      // Sempre confere um hash, mesmo sem conta, para o tempo de resposta
      // não revelar se o nome existe. O hash fictício nunca autentica.
      const confere = await senhaConfere(conta?.passwordHash ?? hashFicticio, dados.password);
      if (conta === undefined || !confere) {
        return resposta.code(401).send(ERRO_CREDENCIAIS);
      }
      erros.delete(conta.username);
      conhecidos.lembrar(conta.username, requisicao.ip);

      return resposta.code(200).send({
        accessToken: emitirToken(app, conta.id),
        tokenType: "Bearer",
        expiresIn: DURACAO_TOKEN_SEGUNDOS,
        refreshToken: await criarSessao(db, conta.id, agora()),
        user: { id: conta.id, username: conta.username, createdAt: conta.createdAt },
      });
    },
  );
}
