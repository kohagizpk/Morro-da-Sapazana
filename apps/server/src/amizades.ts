// Solicitações de amizade (1.4.1). Contrato completo em docs/TESTE_1_4_1.md.
//
// - Só rotas autenticadas. Quem age é sempre a conta do token (UUID).
// - O pedido aponta para o @ exato (mesma regra e normalização do login).
//   Sem busca parcial, lista de contas ou @ na URL.
// - O vínculo guarda os UUIDs, nunca o @: trocar ou reaproveitar um @ não
//   leva pedidos nem amizades para outra conta.
// - Só o destinatário aceita ou recusa; só o remetente cancela. Cada mudança
//   é um único comando condicional (sem janela entre conferir e gravar), então
//   numa corrida aceitar/cancelar só um vence. Pedido ausente, já resolvido ou
//   de outra pessoa: o mesmo 404.
// - Nada de corpo, perfil ou token vai para o terminal.
import { randomUUID } from "node:crypto";
import { FORMATO_UUID, nomeCanonico, type Presenca, type SolicitacaoAmizade } from "@sapazana/shared";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { chaveDaConta, consultarSessao, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, erroDeLimite, invalido, LIMITE_CORPO_BYTES, type LimiteTentativas, semCache } from "./auth/credenciais.ts";
import { corpoVazio } from "./convites.ts";
import type { Banco } from "./db/banco.ts";

// Teto de pedidos pendentes enviados por conta (os recebidos não contam).
export const PENDENTES_ENVIADOS_MAXIMO = 100;

const ERRO_ID = { erro: "Identificador inválido." };
const ERRO_PEDIDO = { erro: "Solicitação não encontrada." };
const ERRO_CONTA = { erro: "Conta não encontrada." };
const ERRO_CORPO_VAZIO = { erro: "Esta rota não recebe dados no corpo." };

const ESQUEMA_PESSOA = {
  type: "object",
  additionalProperties: false,
  required: ["id", "username", "displayName"],
  properties: { id: { type: "string" }, username: { type: "string" }, displayName: { type: "string" } },
} as const;

const ESQUEMA_SOLICITACAO = {
  type: "object",
  additionalProperties: false,
  required: ["id", "createdAt", "user"],
  properties: { id: { type: "string" }, createdAt: { type: "string" }, user: ESQUEMA_PESSOA },
} as const;

const ESQUEMA_AMIZADE = {
  type: "object",
  additionalProperties: false,
  required: ["id", "since", "user"],
  properties: { id: { type: "string" }, since: { type: "string" }, presence: { type: "string" }, user: ESQUEMA_PESSOA },
} as const;

const PARAMS = { type: "object", required: ["id"], properties: { id: { type: "string" } } } as const;

// Consulta antes de apagar uma conta, pois a cascata também apaga os vínculos.
export async function contatosDaConta(db: Banco, id: string): Promise<string[]> {
  const linhas = (await db.all(sql`SELECT CASE WHEN requester_id = ${id} THEN addressee_id ELSE requester_id END
    FROM friendships WHERE requester_id = ${id} OR addressee_id = ${id}`)) as [string][];
  return linhas.map(([outro]) => outro);
}

export interface OpcoesAmizades {
  presenca(id: string): Presenca | undefined;
  aoMudar(ids: string[]): void;
  db: Banco;
  agora: () => number;
  // Tentativas de envio por conta, válidas ou não (padrão: 20 por hora).
  limiteEnvio: LimiteTentativas;
}

// Corpo de POST /friends/requests: somente { username }, sem "@".
export function lerDestinatario(corpo: unknown): { ok: true; username: string } | { ok: false; mensagem: string } {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
    return invalido("Envie um objeto JSON com o campo username.");
  }
  const chaves = Object.keys(corpo);
  if (chaves.length !== 1 || chaves[0] !== "username") return invalido("Envie somente o campo username.");
  const { username } = corpo as { username: unknown };
  // nomeCanonico confere o ASCII antes das minúsculas (o Kelvin não vira "k").
  const canonico = typeof username === "string" ? nomeCanonico(username) : null;
  if (canonico === null) {
    return invalido("Informe o @ exato, sem o símbolo @: de 3 a 32 letras sem acento, números ou _.");
  }
  return { ok: true, username: canonico };
}

// O outro lado do vínculo: as colunas públicas atuais da conta, nunca a linha inteira.
type Linha = [string, string, string, string, string];
const paraItem = ([id, data, userId, username, displayName]: Linha) => ({
  id,
  data,
  user: { id: userId, username, displayName },
});

export function registrarRotasAmizades(app: FastifyInstance, opcoes: OpcoesAmizades): void {
  const { db, agora, limiteEnvio } = opcoes;
  const contaDaSessao = consultarSessao(app, db);

  // Junta cada vínculo da conta à outra pessoa, nas duas direções.
  const outro = (eu: string) => sql`JOIN users u ON u.id = CASE WHEN f.requester_id = ${eu} THEN f.addressee_id ELSE f.requester_id END
    WHERE (f.requester_id = ${eu} OR f.addressee_id = ${eu})`;

  const bloqueado = (eu: string, alvo: string) => sql`EXISTS (
    SELECT 1 FROM user_blocks WHERE (blocker_id = ${eu} AND blocked_id = ${alvo})
      OR (blocker_id = ${alvo} AND blocked_id = ${eu}))`;

  app.post(
    "/friends/requests",
    {
      bodyLimit: LIMITE_CORPO_BYTES,
      onRequest: semCache,
      config: {
        // Conta toda tentativa, inclusive @ inexistente, antes de ler o corpo.
        rateLimit: {
          max: limiteEnvio.maximo,
          timeWindow: limiteEnvio.janelaMs,
          keyGenerator: chaveDaConta(app),
          errorResponseBuilder: erroDeLimite("solicitação de amizade"),
        },
      },
      schema: {
        response: {
          201: { type: "object", additionalProperties: false, required: ["request"], properties: { request: ESQUEMA_SOLICITACAO } },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const eu = await contaDaSessao(requisicao.headers.authorization);
      if (eu === null) return sessaoInvalida(resposta);
      const leitura = lerDestinatario(requisicao.body);
      if (!leitura.ok) return resposta.code(400).send({ erro: leitura.mensagem });

      const alvo = (await db.get(sql`SELECT id FROM users WHERE username = ${leitura.username}`)) as [string] | undefined;
      if (alvo === undefined) return resposta.code(404).send(ERRO_CONTA);
      const [alvoId] = alvo;
      if (alvoId === eu) return resposta.code(400).send({ erro: "Você não pode enviar uma solicitação para si." });

      // Um só comando: grava se a conta ainda existir, se o teto permitir e se
      // não houver vínculo do par em nenhuma direção (o índice único decide).
      const id = randomUUID();
      const gravado = await db.get(sql`
        INSERT INTO friendships (id, requester_id, addressee_id, status, created_at)
        SELECT ${id}, ${eu}, id, 'pending', ${new Date(agora()).toISOString()} FROM users
        WHERE id = ${alvoId} AND username = ${leitura.username} AND NOT ${bloqueado(eu, alvoId)}
          AND (SELECT count(*) FROM friendships WHERE requester_id = ${eu} AND status = 'pending') < ${PENDENTES_ENVIADOS_MAXIMO}
        ON CONFLICT DO NOTHING
        RETURNING id`);

      if (gravado !== undefined) {
        opcoes.aoMudar([eu, alvoId]);
        const linha = (await db.get(sql`SELECT f.id, f.created_at, u.id, u.username, u.display_name
          FROM friendships f JOIN users u ON u.id = f.addressee_id WHERE f.id = ${id}`)) as Linha | undefined;
        if (linha === undefined) return resposta.code(404).send(ERRO_CONTA);
        const { data, ...resto } = paraItem(linha);
        return resposta.code(201).send({ request: { ...resto, createdAt: data } });
      }

      // Não gravou: descobre o motivo sem tratar erro do banco como conflito.
      const [semContato] = (await db.get(sql`SELECT ${bloqueado(eu, alvoId)}`)) as [number];
      if (semContato) return resposta.code(404).send(ERRO_CONTA);
      const existente = (await db.get(sql`SELECT status, requester_id = ${eu} FROM friendships
        WHERE (requester_id = ${eu} AND addressee_id = ${alvoId}) OR (requester_id = ${alvoId} AND addressee_id = ${eu})`)) as
        | [string, number]
        | undefined;
      if (existente !== undefined) {
        const [status, enviei] = existente;
        if (status === "accepted") return resposta.code(409).send({ erro: "Esta conta já está na sua lista de amigos." });
        if (enviei === 1) return resposta.code(409).send({ erro: "Você já enviou uma solicitação para esta conta." });
        return resposta.code(409).send({ erro: "Esta conta já enviou uma solicitação para você. Aceite ou recuse." });
      }
      const [pendentes] = (await db.get(
        sql`SELECT count(*) FROM friendships WHERE requester_id = ${eu} AND status = 'pending'`,
      )) as [number];
      if (pendentes >= PENDENTES_ENVIADOS_MAXIMO) {
        return resposta.code(403).send({ erro: `Limite de ${PENDENTES_ENVIADOS_MAXIMO} solicitações pendentes enviadas.` });
      }
      return resposta.code(404).send(ERRO_CONTA); // a conta foi apagada no meio do caminho
    },
  );

  app.get(
    "/friends/requests",
    {
      onRequest: semCache,
      schema: {
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["incoming", "outgoing"],
            properties: {
              incoming: { type: "array", items: ESQUEMA_SOLICITACAO },
              outgoing: { type: "array", items: ESQUEMA_SOLICITACAO },
            },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const eu = await contaDaSessao(requisicao.headers.authorization);
      if (eu === null) return sessaoInvalida(resposta);
      const linhas = (await db.all(sql`SELECT f.id, f.created_at, u.id, u.username, u.display_name, f.requester_id = ${eu}
        FROM friendships f ${outro(eu)} AND f.status = 'pending'
        ORDER BY f.created_at, f.id`)) as [...Linha, number][];
      const incoming: SolicitacaoAmizade[] = [];
      const outgoing: SolicitacaoAmizade[] = [];
      for (const linha of linhas) {
        const { data, ...resto } = paraItem(linha.slice(0, 5) as Linha);
        (linha[5] === 1 ? outgoing : incoming).push({ ...resto, createdAt: data });
      }
      return resposta.code(200).send({ incoming, outgoing });
    },
  );

  app.get(
    "/friends",
    {
      onRequest: semCache,
      schema: {
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["friends"],
            properties: { friends: { type: "array", items: ESQUEMA_AMIZADE } },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (requisicao, resposta) => {
      const eu = await contaDaSessao(requisicao.headers.authorization);
      if (eu === null) return sessaoInvalida(resposta);
      // O @ é único: ordem estável.
      const linhas = (await db.all(sql`SELECT f.id, f.accepted_at, u.id, u.username, u.display_name
        FROM friendships f ${outro(eu)} AND f.status = 'accepted'
        ORDER BY u.username`)) as Linha[];
      const friends = linhas.map(paraItem).map(({ data, ...resto }) => ({ ...resto, since: data, presence: opcoes.presenca(resto.user.id) }));
      return resposta.code(200).send({ friends });
    },
  );

  app.get("/friends/blocks", {
    onRequest: semCache,
    schema: { response: {
      200: { type: "object", required: ["blocked"], properties: {
        blocked: { type: "array", items: ESQUEMA_PESSOA },
      } },
      "4xx": ESQUEMA_ERRO,
    } },
  }, async (requisicao, resposta) => {
    const eu = await contaDaSessao(requisicao.headers.authorization);
    if (eu === null) return sessaoInvalida(resposta);
    const linhas = (await db.all(sql`SELECT u.id, u.username, u.display_name
      FROM user_blocks b JOIN users u ON u.id = b.blocked_id
      WHERE b.blocker_id = ${eu} ORDER BY u.username`)) as [string, string, string][];
    return resposta.send({ blocked: linhas.map(([id, username, displayName]) => ({ id, username, displayName })) });
  });

  const relacao = (id: string, eu: string) => sql`id = ${id} AND (requester_id = ${eu} OR addressee_id = ${eu})`;
  const contatos = {
    "/friends/:id/remove": (id: string, eu: string) => sql`DELETE FROM friendships
      WHERE ${relacao(id, eu)} AND status = 'accepted'
      RETURNING CASE WHEN requester_id = ${eu} THEN addressee_id ELSE requester_id END`,
    "/friends/:id/block": (id: string, eu: string) => sql`INSERT INTO user_blocks (blocker_id, blocked_id)
      SELECT ${eu}, CASE WHEN requester_id = ${eu} THEN addressee_id ELSE requester_id END
      FROM friendships WHERE ${relacao(id, eu)}
      ON CONFLICT DO NOTHING RETURNING blocked_id`,
    "/friends/blocks/:id/unblock": (id: string, eu: string) => sql`DELETE FROM user_blocks
      WHERE blocker_id = ${eu} AND blocked_id = ${id} RETURNING blocked_id`,
  };

  for (const [caminho, comando] of Object.entries(contatos)) {
    app.post<{ Params: { id: string } }>(
      caminho,
      { bodyLimit: LIMITE_CORPO_BYTES, onRequest: semCache, schema: { params: PARAMS, response: { "4xx": ESQUEMA_ERRO } } },
      async (requisicao, resposta) => {
        const eu = await contaDaSessao(requisicao.headers.authorization);
        if (eu === null) return sessaoInvalida(resposta);
        const { id } = requisicao.params;
        if (!FORMATO_UUID.test(id)) return resposta.code(400).send(ERRO_ID);
        if (requisicao.body === null || !corpoVazio(requisicao.body)) return resposta.code(400).send(ERRO_CORPO_VAZIO);
        const alvo = (await db.get(comando(id, eu))) as [string] | undefined;
        if (!alvo) return resposta.code(404).send(ERRO_CONTA);
        opcoes.aoMudar([eu, alvo[0]]);
        return resposta.code(204).send();
      },
    );
  }

  // Cada ação é um comando condicional: só a pessoa certa, só se ainda pendente.
  const acoes = {
    accept: (id: string, eu: string) => sql`UPDATE friendships SET status = 'accepted', accepted_at = ${new Date(agora()).toISOString()}
      WHERE id = ${id} AND addressee_id = ${eu} AND status = 'pending' RETURNING requester_id, addressee_id`,
    decline: (id: string, eu: string) =>
      sql`DELETE FROM friendships WHERE id = ${id} AND addressee_id = ${eu} AND status = 'pending' RETURNING requester_id, addressee_id`,
    cancel: (id: string, eu: string) =>
      sql`DELETE FROM friendships WHERE id = ${id} AND requester_id = ${eu} AND status = 'pending' RETURNING requester_id, addressee_id`,
  };

  for (const [nome, comando] of Object.entries(acoes)) {
    app.post<{ Params: { id: string } }>(
      `/friends/requests/:id/${nome}`,
      { bodyLimit: LIMITE_CORPO_BYTES, onRequest: semCache, schema: { params: PARAMS, response: { "4xx": ESQUEMA_ERRO } } },
      async (requisicao, resposta) => {
        const eu = await contaDaSessao(requisicao.headers.authorization);
        if (eu === null) return sessaoInvalida(resposta);
        const { id } = requisicao.params;
        if (!FORMATO_UUID.test(id)) return resposta.code(400).send(ERRO_ID);
        if (requisicao.body === null || !corpoVazio(requisicao.body)) {
          return resposta.code(400).send(ERRO_CORPO_VAZIO);
        }
        const feito = (await db.get(comando(id, eu))) as [string, string] | undefined;
        if (feito === undefined) return resposta.code(404).send(ERRO_PEDIDO);
        opcoes.aoMudar(feito);
        return resposta.code(204).send();
      },
    );
  }
}
