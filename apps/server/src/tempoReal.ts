// Avisos em tempo real (1.3.4a): WebSocket em /ws, na mesma porta da API.
//
// - Só avisa que uma mensagem nova foi gravada ({ type: "message.created",
//   serverId, channelId, messageId }). Texto, autor e ordem vêm do GET.
// - Upgrade só das origens exatas do app, sem consulta na URL e sem
//   subprotocolo. Token só no primeiro quadro (auth), uma vez, em até 5 s.
//   Depois da verificação fica só o id da conta e o fim do prazo: o token bruto
//   é descartado. A conexão fecha quando o prazo acaba, mesmo ociosa.
// - Uma inscrição por conexão, com vínculo conferido no SQLite. Antes de cada
//   entrega o acesso é conferido de novo.
// - Comandos de cada conexão são tratados em ordem (uma fila de promessas).
// - Limites: tamanho do quadro, conexões no total e por conta, comandos por
//   janela e fila de envio. Ping a cada 25 s; sem pong, a conexão cai.
// - Nada de texto, token ou corpo no terminal.
//
// Limitação: um único processo. As inscrições ficam na memória; com mais de
// uma instância seria preciso um canal entre elas. Sem garantia de entrega
// durante desconexões: o cliente relê o histórico ao reconectar.
import websocket from "@fastify/websocket";
import {
  CHAMADA_MAXIMO_PARTICIPANTES,
  type DescricaoSessao,
  type EstadoChamada,
  type EventoWs,
  FORMATO_UUID,
  type Presenca,
  lerComandoWs,
  type MidiaJuntos,
  POSICAO_JUNTOS_MAXIMA,
  SOM_INTERVALO_MS,
  WS_CAMINHO,
  WS_FECHAMENTO,
  WS_INTERVALO_PING_MS,
  WS_PRAZO_AUTENTICACAO_MS,
  WS_QUADRO_MAXIMO_BYTES,
  lerMarcacoes,
} from "@sapazana/shared";
import { type SQL, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import { limitePorConta, sessaoInvalida } from "./auth/conta.ts";
import { ESQUEMA_ERRO, semCache } from "./auth/credenciais.ts";
import { credencialTurn, type Turn } from "./turn.ts";
import { idDaSessao, sessaoDoToken } from "./auth/token.ts";
import { ORIGENS_DO_APP } from "./cors.ts";
import type { Banco } from "./db/banco.ts";
import { papelDe } from "./moderacao.ts";

export interface OpcoesTempoReal {
  turn?: Turn;
  prazoAutenticacaoMs: number;
  intervaloPingMs: number;
  // Bytes ainda não enviados ao cliente. Acima disso, a conexão é encerrada.
  filaMaximaBytes: number;
  comandos: { maximo: number; janelaMs: number };
  conexoesPorConta: number;
  conexoesTotais: number;
  // Por IP, só das conexões ainda não autenticadas: um só endereço não esgota o
  // teto total, e uma casa ou operadora (CGNAT) com várias contas logadas não é barrada.
  conexoesPorIp: number;
  // Origens exatas aceitas no upgrade (as do app mais as extras da configuração).
  origens: readonly string[];
}

export const TEMPO_REAL_PADRAO: OpcoesTempoReal = {
  prazoAutenticacaoMs: WS_PRAZO_AUTENTICACAO_MS,
  intervaloPingMs: WS_INTERVALO_PING_MS,
  filaMaximaBytes: 64 * 1024,
  comandos: { maximo: 20, janelaMs: 10_000 },
  conexoesPorConta: 5,
  conexoesTotais: 200,
  conexoesPorIp: 10,
  origens: ORIGENS_DO_APP,
};

export interface AvisoMensagem {
  serverId: string;
  channelId: string;
  messageId: string;
}

interface Conexao {
  ip: string;
  presenca: Presenca;
  socket: WebSocket;
  conta: string | null;
  // Fim do prazo do token, em ms.
  expiraEm: number;
  inscricao: { serverId: string; channelId: string } | null;
  // 2.1: a chamada em que esta janela está (no máximo uma por conta).
  chamada: { serverId: string; channelId: string } | null;
  // 2.3: esta janela entende "call.chat" (mandou "call.chat.enable").
  chatDaChamada: boolean;
  // Entende "chat.new" e "call.message" (mandou "notices.enable").
  avisos: boolean;
  // Entende "call.sound" (mandou "call.sound.enable").
  sons: boolean;
  // Entende "call.info" (mandou "call.info.enable").
  info: boolean;
  // Entende "chat.mention" (mandou "mentions.enable").
  marcacoes: boolean;
  // De quem assiste a Live na chamada atual. null: ainda não mandou
  // "call.watching" (versão antiga): não recebe "call.watching" nem "owner".
  assistindo: string[] | null;
  // Mudo e ensurdecido escolhidos por esta pessoa na chamada atual.
  estado: { muted: boolean; deafened: boolean };
  // Comandos e entregas em ordem.
  fila: Promise<void>;
  comandos: number[];
  vivo: boolean;
  fechada: boolean;
  temporizador: ReturnType<typeof setTimeout> | null;
}

const chave = (serverId: string, channelId: string) => `${serverId}/${channelId}`;

interface Juntos {
  from: string;
  dono: string;
  media: MidiaJuntos;
  playing: boolean;
  position: number;
  em: number;
}

const mesmaMidia = (a: MidiaJuntos, b: MidiaJuntos) =>
  a.tipo === "youtube" ? b.tipo === "youtube" && a.id === b.id : b.tipo === "soundcloud" && a.caminho === b.caminho;

// Registra o plugin e /ws. Os avisos são emitidos após a gravação.
export async function registrarTempoReal(
  app: FastifyInstance,
  db: Banco,
  opcoes: OpcoesTempoReal,
) {
  const conexoes = new Set<Conexao>();
  const porCanal = new Map<string, Set<Conexao>>();
  // 2.1: chave do canal → janelas na chamada, na ordem de entrada (Set preserva).
  const porChamada = new Map<string, Set<Conexao>>();
  // Quando cada chamada abriu e o status dela; somem quando ela esvazia.
  const inicioDaChamada = new Map<string, number>();
  const statusDaChamada = new Map<string, string>();
  // 2.7: a atividade "Juntos" de cada chamada, só na memória; some quando a
  // chamada esvazia. "em": Date.now() de quando "position" valia.
  // "dono": quem colocou a mídia; só essa conta troca ou encerra para todos.
  const juntosPorChamada = new Map<string, Juntos>();
  // Soundboard: quando cada conta disparou o último som (ms). Entradas velhas saem a cada disparo.
  const ultimoSom = new Map<string, number>();

  await app.register(websocket, {
    options: { maxPayload: WS_QUADRO_MAXIMO_BYTES },
    // Encerramento: avisa os clientes com 1001 e fecha o servidor WebSocket.
    preClose: async () => {
      for (const conexao of conexoes) fechar(conexao, WS_FECHAMENTO.SERVIDOR_SAINDO, "Servidor encerrando.");
      await new Promise<void>((resolver) => app.websocketServer.close(() => resolver()));
    },
    // Erro depois do upgrade: só o tipo, sem mensagem.
    errorHandler: (erro, socket) => {
      console.error(`Erro na conexão de tempo real (${erro.name}).`);
      socket.terminate();
    },
  });

  // Um temporizador só para todas as conexões: ping, pong, conta e acesso ao canal.
  const batimento = setInterval(() => {
    for (const conexao of conexoes) {
      if (!conexao.vivo) {
        encerrar(conexao);
        continue;
      }
      conexao.vivo = false;
      try {
        conexao.socket.ping();
      } catch {
        encerrar(conexao);
      }
      const conta = conexao.conta;
      if (conta) {
        enfileirar(conexao, async () => {
          if (!(await contaExiste(conta))) {
            fechar(conexao, WS_FECHAMENTO.SESSAO_ENCERRADA, "Sessão encerrada.");
            return;
          }
          const atual = conexao.inscricao;
          if (atual && !(await participa(conta, atual.serverId, atual.channelId, "text")) && conexao.inscricao === atual) {
            desinscrever(conexao);
            enviar(conexao, { type: "subscription.ended", ...atual });
          }
          const chamada = conexao.chamada;
          if (chamada && !(await participa(conta, chamada.serverId, chamada.channelId, "voice")) && conexao.chamada === chamada) {
            sairDaChamada(conexao);
            enviar(conexao, { type: "call.left", reason: "removed" });
          }
        });
      }
    }
  }, opcoes.intervaloPingMs);
  batimento.unref();
  app.addHook("onClose", async () => {
    clearInterval(batimento);
    for (const conexao of conexoes) encerrar(conexao);
  });

  async function contaExiste(conta: string): Promise<boolean> {
    const [existe] = (await db.get(sql`SELECT EXISTS (SELECT 1 FROM users WHERE id = ${conta})`)) as [number];
    return existe === 1;
  }

  // Mensagens só em canal de texto; chamadas só em canal de voz.
  async function participa(conta: string, serverId: string, channelId: string, tipo: "text" | "voice"): Promise<boolean> {
    const [ok] = (await db.get(sql`SELECT EXISTS (
      SELECT 1 FROM server_channels c JOIN server_members sm ON sm.server_id = c.server_id
      WHERE c.id = ${channelId} AND c.server_id = ${serverId} AND c.kind = ${tipo} AND sm.user_id = ${conta})`)) as [number];
    return ok === 1;
  }

  app.get<{ Params: { serverId: string; channelId: string } }>(
    "/servers/:serverId/channels/:channelId/turn",
    {
      onRequest: semCache,
      config: limitePorConta(app, "chamadas", 30),
      schema: {
        response: {
          200: {
            type: "object",
            additionalProperties: false,
            required: ["urls", "username", "credential"],
            properties: {
              urls: { type: "array", items: { type: "string" } },
              username: { type: "string" },
              credential: { type: "string" },
            },
          },
          "4xx": ESQUEMA_ERRO,
        },
      },
    },
    async (req, resposta) => {
      const id = idDaSessao(app, req.headers.authorization);
      if (!id) return sessaoInvalida(resposta);
      const { serverId, channelId } = req.params;
      if (!FORMATO_UUID.test(serverId) || !FORMATO_UUID.test(channelId)) {
        return resposta.code(400).send({ erro: "Identificador inválido." });
      }
      if (!opcoes.turn) return resposta.code(204).send();
      if (!(await participa(id, serverId, channelId, "voice"))) return resposta.code(404).send({ erro: "Canal indisponível." });
      return credencialTurn(opcoes.turn);
    },
  );

  // Origem exata, caminho sem consulta e nenhum subprotocolo, antes do upgrade.
  app.get(
    WS_CAMINHO,
    {
      websocket: true,
      onRequest: async (requisicao, resposta) => {
        const origem = requisicao.headers.origin;
        if (origem === undefined || !opcoes.origens.includes(origem)) {
          return resposta.code(403).send({ erro: "Origem não permitida." });
        }
        if (requisicao.raw.url !== WS_CAMINHO || requisicao.headers["sec-websocket-protocol"] !== undefined) {
          return resposta.code(400).send({ erro: "Requisição inválida." });
        }
        if (conexoes.size >= opcoes.conexoesTotais) {
          return resposta.code(503).send({ erro: "Muitas conexões. Tente mais tarde." });
        }
        let doIp = 0;
        // "" é um auth em andamento: ainda conta.
        for (const c of conexoes) if (c.ip === requisicao.ip && !c.conta) doIp++;
        if (doIp >= opcoes.conexoesPorIp) {
          return resposta.code(429).send({ erro: "Muitas conexões deste endereço. Tente mais tarde." });
        }
      },
    },
    (socket, requisicao) => {
      const conexao: Conexao = {
        socket,
        ip: requisicao.ip,
        conta: null,
        presenca: "online",
        expiraEm: 0,
        inscricao: null,
        chamada: null,
        chatDaChamada: false,
        avisos: false,
        sons: false,
        info: false,
        marcacoes: false,
        assistindo: null,
        estado: { muted: false, deafened: false },
        fila: Promise.resolve(),
        comandos: [],
        vivo: true,
        fechada: false,
        temporizador: null,
      };
      conexoes.add(conexao);
      conexao.temporizador = setTimeout(() => {
        if (!conexao.conta) fechar(conexao, WS_FECHAMENTO.AUTENTICACAO_DEMOROU, "Autenticação demorou.");
      }, opcoes.prazoAutenticacaoMs);

      socket.on("pong", () => {
        conexao.vivo = true;
      });
      socket.on("close", () => limpar(conexao));
      socket.on("error", () => encerrar(conexao));
      socket.on("message", (dados, binario) => {
        if (conexao.fechada) return;
        if (binario) {
          fechar(conexao, WS_FECHAMENTO.FORMATO, "Envie texto JSON.");
          return;
        }
        const agora = Date.now();
        conexao.comandos = conexao.comandos.filter((t) => agora - t < opcoes.comandos.janelaMs);
        conexao.comandos.push(agora);
        if (conexao.comandos.length > opcoes.comandos.maximo) {
          fechar(conexao, WS_FECHAMENTO.MUITOS_COMANDOS, "Comandos demais.");
          return;
        }
        const comando = lerComandoWs(dados.toString());
        if (comando === null || (conexao.conta === null) !== (comando.type === "auth")) {
          // Formato errado, comando antes do auth ou auth repetido.
          fechar(conexao, WS_FECHAMENTO.PROTOCOLO, "Comando inválido.");
          return;
        }
        if (comando.type === "auth") {
          autenticar(conexao, comando.token);
          return;
        }
        if (comando.type === "auth.renew") {
          renovar(conexao, comando.token);
          return;
        }
        if (comando.type === "presence.set") {
          enfileirar(conexao, async () => {
            const id = conexao.conta;
            if (!id || conexao.presenca === comando.status) return;
            const antes = presenca(id);
            conexao.presenca = comando.status;
            informarMudanca(id, antes);
          });
          return;
        }
        if (comando.type === "calls.get") {
          enfileirar(conexao, async () => {
            const conta = conexao.conta as string;
            if (await membro(conta, comando.serverId)) {
              enviarChamadas(conexao, comando.serverId);
            } else {
              // Mesma resposta de um servidor sem chamadas: não revela se o id existe.
              enviar(conexao, { type: "calls.state", serverId: comando.serverId, calls: [] });
            }
          });
          return;
        }
        if (comando.type === "call.join") {
          enfileirar(conexao, () => entrarNaChamada(conexao, comando.serverId, comando.channelId));
          return;
        }
        if (comando.type === "call.leave") {
          enfileirar(conexao, async () => {
            sairDaChamada(conexao);
            enviar(conexao, { type: "call.left", reason: "requested" });
          });
          return;
        }
        if (comando.type === "call.signal") {
          enfileirar(conexao, async () => repassarSinal(conexao, comando.to, comando.description));
          return;
        }
        if (comando.type === "call.chat.enable") {
          conexao.chatDaChamada = true;
          return;
        }
        if (comando.type === "mentions.enable") {
          conexao.marcacoes = true;
          return;
        }
        if (comando.type === "call.info.enable") {
          conexao.info = true;
          return;
        }
        if (comando.type === "call.topic") {
          enfileirar(conexao, async () => {
            const atual = conexao.chamada;
            if (atual === null) return;
            const id = chave(atual.serverId, atual.channelId);
            const texto = comando.text.trim();
            if (texto === (statusDaChamada.get(id) ?? "")) return;
            if (texto === "") statusDaChamada.delete(id);
            else statusDaChamada.set(id, texto);
            avisarChamadas(atual.serverId);
          });
          return;
        }
        if (comando.type === "call.sound.enable") {
          conexao.sons = true;
          return;
        }
        if (comando.type === "call.sound") {
          enfileirar(conexao, () => repassarSom(conexao, comando.serverId, comando.channelId, comando.soundId));
          return;
        }
        if (comando.type === "notices.enable") {
          conexao.avisos = true;
          return;
        }
        if (comando.type === "call.together") {
          enfileirar(conexao, async () => repassarJuntos(conexao, comando.media, comando.playing, comando.position));
          return;
        }
        if (comando.type === "call.watching") {
          enfileirar(conexao, async () => repassarAssistindo(conexao, comando.ids));
          return;
        }
        if (comando.type === "call.chat") {
          enfileirar(conexao, async () => repassarChat(conexao, comando.text));
          return;
        }
        if (comando.type === "call.status") {
          enfileirar(conexao, async () => repassarEstado(conexao, comando.muted, comando.deafened));
          return;
        }
        if (comando.type === "call.move") {
          enfileirar(conexao, () => moverParaOutraChamada(conexao, comando.userId, comando.channelId));
          return;
        }
        // Cancela já a entrega antiga. A fila também remove inscrições ainda pendentes.
        desinscrever(conexao);
        enfileirar(conexao, async () => {
          desinscrever(conexao);
          if (comando.type === "unsubscribe") {
            enviar(conexao, { type: "unsubscribe.ok" });
            return;
          }
          const { serverId, channelId } = comando;
          const conta = conexao.conta as string;
          const permitido = await participa(conta, serverId, channelId, "text");
          if (conexao.fechada) return;
          if (!permitido) {
            enviar(conexao, { type: "subscribe.error", serverId, channelId, error: "not-found" });
            return;
          }
          conexao.inscricao = { serverId, channelId };
          const id = chave(serverId, channelId);
          if (!porCanal.has(id)) porCanal.set(id, new Set());
          porCanal.get(id)?.add(conexao);
          enviar(conexao, { type: "subscribe.ok", serverId, channelId });
        });
      });
    },
  );

  function autenticar(conexao: Conexao, token: string): void {
    // Marca já: um segundo auth, mesmo antes da consulta, é recusado.
    conexao.conta = "";
    const sessao = sessaoDoToken(app, token);
    enfileirar(conexao, async () => {
      if (sessao === null || !(await contaExiste(sessao.id))) {
        fechar(conexao, WS_FECHAMENTO.AUTENTICACAO_RECUSADA, "Sessão inválida ou expirada.");
        return;
      }
      if (conexao.fechada) return;
      const daConta = [...conexoes].filter((c) => c.conta === sessao.id).length;
      if (daConta >= opcoes.conexoesPorConta) {
        fechar(conexao, WS_FECHAMENTO.MUITAS_CONEXOES, "Conexões demais nesta conta.");
        return;
      }
      const antes = presenca(sessao.id);
      conexao.conta = sessao.id;
      conexao.expiraEm = sessao.exp * 1000;
      if (conexao.temporizador !== null) clearTimeout(conexao.temporizador);
      // Fecha no fim do prazo do token, mesmo sem tráfego. Não renova.
      conexao.temporizador = setTimeout(
        () => fechar(conexao, WS_FECHAMENTO.SESSAO_ENCERRADA, "Sessão encerrada."),
        Math.max(0, conexao.expiraEm - Date.now()),
      );
      enviar(conexao, { type: "auth.ok" });
      informarMudanca(sessao.id, antes);
    });
  }

  // 1.8: novo prazo para a conexão, só com token válido da mesma conta. Na fila,
  // depois de um auth ainda pendente.
  function renovar(conexao: Conexao, token: string): void {
    const sessao = sessaoDoToken(app, token);
    enfileirar(conexao, async () => {
      if (conexao.fechada) return;
      if (sessao === null || sessao.id !== conexao.conta || !(await contaExiste(sessao.id))) {
        fechar(conexao, WS_FECHAMENTO.AUTENTICACAO_RECUSADA, "Sessão inválida ou expirada.");
        return;
      }
      conexao.expiraEm = Math.max(conexao.expiraEm, sessao.exp * 1000);
      if (conexao.temporizador !== null) clearTimeout(conexao.temporizador);
      conexao.temporizador = setTimeout(
        () => fechar(conexao, WS_FECHAMENTO.SESSAO_ENCERRADA, "Sessão encerrada."),
        Math.max(0, conexao.expiraEm - Date.now()),
      );
    });
  }

  async function membro(conta: string, serverId: string): Promise<boolean> {
    const [ok] = (await db.get(sql`SELECT EXISTS (
      SELECT 1 FROM server_members WHERE server_id = ${serverId} AND user_id = ${conta})`)) as [number];
    return ok === 1;
  }

  function chamadasDo(serverId: string): EstadoChamada[] {
    const prefixo = `${serverId}/`;
    const lista: EstadoChamada[] = [];
    for (const [id, janelas] of porChamada) {
      if (!id.startsWith(prefixo)) continue;
      lista.push({ channelId: id.slice(prefixo.length), participants: [...janelas].map((c) => c.conta as string) });
    }
    return lista;
  }

  function enviarChamadas(conexao: Conexao, serverId: string): void {
    const calls = chamadasDo(serverId);
    enviar(conexao, { type: "calls.state", serverId, calls });
    if (!conexao.info) return;
    enviar(conexao, {
      type: "call.info",
      serverId,
      calls: calls.map(({ channelId }) => {
        const id = chave(serverId, channelId);
        return { channelId, elapsed: Math.max(0, Date.now() - (inicioDaChamada.get(id) ?? Date.now())), status: statusDaChamada.get(id) ?? "" };
      }),
    });
  }

  function avisarChamadas(serverId: string): void {
    // Calculado na hora da entrega, para nunca mandar um estado velho depois de um novo.
    if (conexoes.size === 0) return;
    void db.all(sql`SELECT user_id FROM server_members WHERE server_id = ${serverId}`)
      .then((linhas) => {
        const destino = new Set((linhas as [string][]).map(([id]) => id));
        for (const conexao of conexoes) {
          if (conexao.conta && destino.has(conexao.conta)) {
            enfileirar(conexao, async () => enviarChamadas(conexao, serverId));
          }
        }
      })
      .catch(() => console.error("Falha ao avisar as chamadas."));
  }

  async function entrarNaChamada(conexao: Conexao, serverId: string, channelId: string): Promise<void> {
    const conta = conexao.conta as string;
    const atual = conexao.chamada;
    if (atual?.serverId === serverId && atual.channelId === channelId) return;
    const permitido = await participa(conta, serverId, channelId, "voice");
    if (conexao.fechada) return;
    if (!permitido) {
      enviar(conexao, { type: "call.error", serverId, channelId, error: "not-found" });
      return;
    }
    const id = chave(serverId, channelId);
    const janelas = porChamada.get(id) ?? new Set<Conexao>();
    const outras = [...janelas].filter((c) => c.conta !== conta);
    if (outras.length >= CHAMADA_MAXIMO_PARTICIPANTES) {
      enviar(conexao, { type: "call.error", serverId, channelId, error: "full" });
      return;
    }
    // Uma chamada por conta: a outra janela (ou esta, noutro canal) sai.
    sairDaChamada(conexao);
    for (const outra of conexoes) {
      if (outra !== conexao && outra.conta === conta && outra.chamada) {
        sairDaChamada(outra);
        enfileirar(outra, async () => enviar(outra, { type: "call.left", reason: "elsewhere" }));
      }
    }
    janelas.add(conexao);
    porChamada.set(id, janelas);
    if (!inicioDaChamada.has(id)) inicioDaChamada.set(id, Date.now());
    conexao.chamada = { serverId, channelId };
    enviar(conexao, { type: "call.joined", serverId, channelId, participants: outras.map((c) => c.conta as string) });
    const juntos = juntosPorChamada.get(id);
    if (juntos && conexao.chatDaChamada) enviar(conexao, eventoJuntos(juntos, conexao));
    avisarChamadas(serverId);
  }

  // Admin ou dono leva alguém que está numa chamada do servidor para outro canal de
  // voz dele. Só quem está abaixo; quem não pode ou erra o destino não recebe resposta.
  async function moverParaOutraChamada(quem: Conexao, userId: string, channelId: string): Promise<void> {
    const conta = quem.conta as string;
    for (const alvo of [...conexoes]) {
      const atual = alvo.chamada;
      if (alvo.conta !== userId || atual === null || atual.channelId === channelId) continue;
      const { serverId } = atual;
      const [eu, ele] = await Promise.all([papelDe(db, serverId, conta), papelDe(db, serverId, userId)]);
      if (eu === null || ele === null || eu < 1 || eu <= ele) continue;
      if (!(await participa(userId, serverId, channelId, "voice")) || alvo.fechada || alvo.chamada !== atual) continue;
      if ((porChamada.get(chave(serverId, channelId))?.size ?? 0) >= CHAMADA_MAXIMO_PARTICIPANTES) continue;
      sairDaChamada(alvo);
      enfileirar(alvo, async () =>
        enviar(alvo, alvo.chatDaChamada ? { type: "call.moved", serverId, channelId } : { type: "call.left", reason: "removed" }),
      );
    }
  }

  // Saiu ou foi expulso do servidor: sai da chamada e da conversa agora, e a lista de servidores dele se atualiza.
  function expulsar(serverId: string, userId: string): void {
    servidores([userId]);
    tirar(serverId, { userId });
  }

  // Fecha a chamada e a conversa abertas no servidor: de uma pessoa, de um canal
  // apagado ou, sem filtro, de todo mundo (servidor apagado).
  function tirar(serverId: string, so: { userId?: string; channelId?: string } = {}): void {
    const vale = (onde: { serverId: string; channelId: string } | null) =>
      onde?.serverId === serverId && (so.channelId === undefined || onde.channelId === so.channelId);
    for (const c of conexoes) {
      if (so.userId !== undefined && c.conta !== so.userId) continue;
      const inscricao = c.inscricao;
      if (vale(c.chamada)) {
        sairDaChamada(c);
        enfileirar(c, async () => enviar(c, { type: "call.left", reason: "removed" }));
      }
      if (inscricao !== null && vale(inscricao)) {
        desinscrever(c);
        enfileirar(c, async () => enviar(c, { type: "subscription.ended", ...inscricao }));
      }
    }
  }

  // A conta está agora na chamada deste canal de voz.
  function naChamada(conta: string, channelId: string): boolean {
    return [...conexoes].some((c) => c.conta === conta && c.chamada?.channelId === channelId);
  }

  function sairDaChamada(conexao: Conexao): void {
    const atual = conexao.chamada;
    if (atual === null) return;
    const id = chave(atual.serverId, atual.channelId);
    const janelas = porChamada.get(id);
    janelas?.delete(conexao);
    if (janelas?.size === 0) {
      porChamada.delete(id);
      juntosPorChamada.delete(id);
      inicioDaChamada.delete(id);
      statusDaChamada.delete(id);
    }
    conexao.chamada = null;
    // Na próxima chamada a janela manda "call.watching" de novo.
    conexao.assistindo = null;
    conexao.estado = { muted: false, deafened: false };
    avisarChamadas(atual.serverId);
  }

  // Só entre duas janelas na MESMA chamada. Destino fora dela: descarta em
  // silêncio (pode ter acabado de sair).
  function repassarSinal(conexao: Conexao, para: string, description: DescricaoSessao): void {
    const atual = conexao.chamada;
    if (atual === null) return;
    for (const alvo of porChamada.get(chave(atual.serverId, atual.channelId)) ?? []) {
      if (alvo.conta === para && alvo !== conexao) {
        enfileirar(alvo, async () => enviar(alvo, { type: "call.signal", from: conexao.conta as string, description }));
      }
    }
  }

  // Soundboard: avisa a chamada de que som tocar (o áudio vem do GET, nunca pelo WebRTC).
  // Só vale na chamada em que a janela está e com som do mesmo servidor; no máximo um a cada
  // SOM_INTERVALO_MS por conta (o excesso é ignorado em silêncio).
  async function repassarSom(conexao: Conexao, serverId: string, channelId: string, soundId: string): Promise<void> {
    const atual = conexao.chamada;
    if (atual === null || atual.serverId !== serverId || atual.channelId !== channelId) return;
    const conta = conexao.conta as string;
    const agora = Date.now();
    if (agora - (ultimoSom.get(conta) ?? 0) < SOM_INTERVALO_MS) return;
    // Quem está silenciada no servidor não fala, nem por som.
    const existe = await db.get(sql`SELECT 1 FROM server_sounds s JOIN server_members m ON m.server_id = s.server_id AND m.user_id = ${conta}
      WHERE s.id = ${soundId} AND s.server_id = ${serverId} AND m.muted = 0 AND m.deafened = 0`);
    if (existe === undefined || conexao.fechada || conexao.chamada !== atual) return;
    for (const [outra, quando] of ultimoSom) if (agora - quando >= SOM_INTERVALO_MS) ultimoSom.delete(outra);
    ultimoSom.set(conta, agora);
    const evento: EventoWs = { type: "call.sound", serverId, channelId, soundId, userId: conta };
    for (const alvo of porChamada.get(chave(serverId, channelId)) ?? []) {
      if (alvo.sons) enfileirar(alvo, async () => enviar(alvo, evento));
    }
  }

  // 2.3: para todas as janelas da MESMA chamada que entendem o chat, inclusive
  // quem enviou. Fora de uma chamada, descarta. Nada é guardado nem registrado.
  function repassarChat(conexao: Conexao, text: string): void {
    const atual = conexao.chamada;
    if (atual === null) return;
    const evento = {
      type: "call.chat",
      from: conexao.conta as string,
      text,
      sentAt: new Date().toISOString(),
    } as const;
    for (const alvo of porChamada.get(chave(atual.serverId, atual.channelId)) ?? []) {
      if (alvo.chatDaChamada) enfileirar(alvo, async () => enviar(alvo, evento));
    }
  }

  // "owner" só para quem entende (mandou "call.watching"): as versões antigas recusam chaves a mais.
  function eventoJuntos(j: Juntos, alvo: Conexao): EventoWs {
    const position = j.playing ? Math.min(POSICAO_JUNTOS_MAXIMA, j.position + (Date.now() - j.em) / 1000) : j.position;
    // "musica" (só o áudio) veio junto com o "call.info": versões antigas recusam a chave a mais.
    const media: MidiaJuntos = !alvo.info && j.media.tipo === "youtube" ? { tipo: "youtube", id: j.media.id } : j.media;
    const evento = { type: "call.together", from: j.from, media, playing: j.playing, position } as const;
    return alvo.assistindo === null ? evento : { ...evento, owner: j.dono };
  }

  // 2.7: para as outras janelas da mesma chamada que entendem o evento. Com a
  // dona da mídia na chamada, só ela troca ou encerra; os outros pausam e avançam.
  function repassarJuntos(conexao: Conexao, media: MidiaJuntos | null, playing: boolean, position: number): void {
    const atual = conexao.chamada;
    if (atual === null) return;
    const id = chave(atual.serverId, atual.channelId);
    const from = conexao.conta as string;
    const janelas = porChamada.get(id) ?? new Set<Conexao>();
    const antes = juntosPorChamada.get(id);
    const donoPresente = antes !== undefined && [...janelas].some((c) => c.conta === antes.dono);
    const mesma = antes !== undefined && media !== null && mesmaMidia(antes.media, media);
    if (antes && donoPresente && antes.dono !== from && !mesma) {
      // Recusado: devolve o estado certo para a tela de quem tentou voltar a ele.
      if (conexao.chatDaChamada) enviar(conexao, eventoJuntos(antes, conexao));
      return;
    }
    if (media === null) juntosPorChamada.delete(id);
    else juntosPorChamada.set(id, { from, dono: mesma && donoPresente && antes ? antes.dono : from, media, playing, position, em: Date.now() });
    const depois = juntosPorChamada.get(id);
    for (const alvo of janelas) {
      if (alvo === conexao || !alvo.chatDaChamada) continue;
      const evento: EventoWs = depois ? eventoJuntos(depois, alvo) : { type: "call.together", from, media: null, playing: false, position: 0 };
      enfileirar(alvo, async () => enviar(alvo, evento));
    }
  }

  // Quem assiste a Live de quem. A primeira vez (logo depois de entrar) também
  // recebe o que os outros assistem e o Juntos com a dona.
  function repassarAssistindo(conexao: Conexao, ids: string[]): void {
    const atual = conexao.chamada;
    if (atual === null) return;
    const id = chave(atual.serverId, atual.channelId);
    const primeira = conexao.assistindo === null;
    conexao.assistindo = ids;
    const from = conexao.conta as string;
    for (const alvo of porChamada.get(id) ?? []) {
      if (alvo === conexao || alvo.assistindo === null) continue;
      enfileirar(alvo, async () => enviar(alvo, { type: "call.watching", from, ids }));
      if (primeira) {
        enviar(conexao, { type: "call.watching", from: alvo.conta as string, ids: alvo.assistindo });
        if (alvo.estado.muted || alvo.estado.deafened) enviar(conexao, { type: "call.status", from: alvo.conta as string, ...alvo.estado });
      }
    }
    const juntos = juntosPorChamada.get(id);
    if (primeira && juntos && conexao.chatDaChamada) enviar(conexao, eventoJuntos(juntos, conexao));
  }

  // Quem se muta ou ensurdece avisa as outras janelas novas da mesma chamada.
  function repassarEstado(conexao: Conexao, muted: boolean, deafened: boolean): void {
    const atual = conexao.chamada;
    if (atual === null || conexao.assistindo === null) return;
    conexao.estado = { muted, deafened };
    const from = conexao.conta as string;
    for (const alvo of porChamada.get(chave(atual.serverId, atual.channelId)) ?? []) {
      if (alvo === conexao || alvo.assistindo === null) continue;
      enfileirar(alvo, async () => enviar(alvo, { type: "call.status", from, muted, deafened }));
    }
  }

  function desinscrever(conexao: Conexao): void {
    const atual = conexao.inscricao;
    if (atual === null) return;
    const id = chave(atual.serverId, atual.channelId);
    const lista = porCanal.get(id);
    lista?.delete(conexao);
    if (lista?.size === 0) porCanal.delete(id);
    conexao.inscricao = null;
  }

  function enfileirar(conexao: Conexao, tarefa: () => Promise<void>): void {
    conexao.fila = conexao.fila
      .then(() => (conexao.fechada ? undefined : tarefa()))
      .catch((erro: unknown) => {
        // Falha de banco ou de envio: a conexão cai, sem detalhes no terminal.
        console.error(`Erro na conexão de tempo real (${erro instanceof Error ? erro.name : "desconhecido"}).`);
        encerrar(conexao);
      });
  }

  function enviar(conexao: Conexao, evento: EventoWs): void {
    if (conexao.fechada || conexao.socket.readyState !== conexao.socket.OPEN) return;
    if (Date.now() >= conexao.expiraEm) {
      fechar(conexao, WS_FECHAMENTO.SESSAO_ENCERRADA, "Sessão encerrada.");
      return;
    }
    const texto = JSON.stringify(evento);
    if (conexao.socket.bufferedAmount + Buffer.byteLength(texto) > opcoes.filaMaximaBytes) {
      fechar(conexao, WS_FECHAMENTO.CLIENTE_LENTO, "Cliente lento.");
      return;
    }
    try {
      conexao.socket.send(texto, (erro) => {
        if (erro) encerrar(conexao);
      });
    } catch {
      encerrar(conexao);
    }
  }

  // Fecha com código e motivo (o cliente recebe o quadro de fechamento).
  function fechar(conexao: Conexao, codigo: number, motivo: string): void {
    if (conexao.fechada) return;
    limpar(conexao);
    try {
      conexao.socket.close(codigo, motivo);
    } catch {
      conexao.socket.terminate();
    }
    // Sem resposta ao fechamento em 1 s: corta.
    setTimeout(() => conexao.socket.terminate(), 1000).unref();
  }

  // Corta sem quadro de fechamento (sem pong, erro de socket ou de entrega).
  function encerrar(conexao: Conexao): void {
    limpar(conexao);
    conexao.socket.terminate();
  }

  function limpar(conexao: Conexao): void {
    if (conexao.fechada) return;
    const antes = conexao.conta ? presenca(conexao.conta) : undefined;
    conexao.fechada = true;
    desinscrever(conexao);
    sairDaChamada(conexao);
    conexoes.delete(conexao);
    if (conexao.conta) informarMudanca(conexao.conta, antes);
    if (conexao.temporizador !== null) clearTimeout(conexao.temporizador);
    conexao.temporizador = null;
  }

  function avisarMarcados({ serverId, channelId }: AvisoMensagem, autor: string, marcados: Set<string>): void {
    if (marcados.size === 0 || conexoes.size === 0) return;
    // @everyone e @here só valem vindos do dono ou de admin; dos outros, são texto comum.
    const pediuTodos = marcados.has("everyone") || marcados.has("here");
    void Promise.all([
      pediuTodos ? papelDe(db, serverId, autor) : null,
      db.all(sql`SELECT u.id, u.username FROM server_members sm JOIN users u ON u.id = sm.user_id WHERE sm.server_id = ${serverId}`),
    ])
      .then(([papel, linhas]) => {
        const todos = (papel ?? 0) >= 1;
        const destino = new Set((linhas as [string, string][])
          .filter(([id, nome]) => id !== autor && (todos || marcados.has(nome.toLowerCase())))
          .map(([id]) => id));
        for (const conexao of conexoes) {
          if (conexao.marcacoes && conexao.conta && destino.has(conexao.conta)) {
            enfileirar(conexao, async () => enviar(conexao, { type: "chat.mention", serverId, channelId, from: autor }));
          }
        }
      })
      .catch(() => console.error("Falha ao avisar a marcação."));
  }

  // Depois de uma gravação nova. Nunca lança: o POST já foi confirmado.
  function mensagem(aviso: AvisoMensagem, autor?: string, texto = "") {
    try {
      if (autor !== undefined) avisarMarcados(aviso, autor, lerMarcacoes(texto));
      if (autor !== undefined)
        avisarConsulta(
          sql`SELECT user_id FROM server_members WHERE server_id = ${aviso.serverId}`,
          { type: "chat.new", serverId: aviso.serverId, channelId: aviso.channelId, from: autor },
          "Falha ao avisar a mensagem nova.",
          true,
        );
      // Chat do canal de voz: avisa quem está na chamada dele (o batimento confere a participação).
      for (const conexao of conexoes) {
        const c = conexao.chamada;
        if (conexao.avisos && c?.serverId === aviso.serverId && c.channelId === aviso.channelId)
          enfileirar(conexao, async () => enviar(conexao, { type: "call.message", serverId: aviso.serverId, channelId: aviso.channelId }));
      }
      const inscritos = porCanal.get(chave(aviso.serverId, aviso.channelId));
      if (inscritos === undefined) return;
      for (const conexao of inscritos) {
        enfileirar(conexao, async () => {
          const conta = conexao.conta as string;
          if (Date.now() >= conexao.expiraEm) {
            fechar(conexao, WS_FECHAMENTO.SESSAO_ENCERRADA, "Sessão encerrada.");
            return;
          }
          const permitido = await participa(conta, aviso.serverId, aviso.channelId, "text");
          if (conexao.fechada) return;
          const atual = conexao.inscricao;
          if (atual === null || atual.serverId !== aviso.serverId || atual.channelId !== aviso.channelId) return;
          if (!permitido) {
            desinscrever(conexao);
            if (!(await contaExiste(conta))) {
              fechar(conexao, WS_FECHAMENTO.SESSAO_ENCERRADA, "Sessão encerrada.");
              return;
            }
            enviar(conexao, { type: "subscription.ended", serverId: aviso.serverId, channelId: aviso.channelId });
            return;
          }
          enviar(conexao, { type: "message.created", ...aviso });
        });
      }
    } catch {
      console.error("Falha ao preparar avisos de tempo real.");
    }
  }

  // Não depende do canal inscrito. Envia só às sessões das contas afetadas.
  // soAvisos: só para as janelas que mandaram "notices.enable".
  function avisarContas(ids: string[], evento: EventoWs, soAvisos = false): void {
    const destino = new Set(ids);
    for (const conexao of conexoes) {
      if (conexao.conta && destino.has(conexao.conta) && (!soAvisos || conexao.avisos)) {
        enfileirar(conexao, async () => enviar(conexao, evento));
      }
    }
  }

  function amizades(ids: string[]): void {
    avisarContas(ids, { type: "friends.changed" });
  }

  // A conversa privada nunca entra nas inscrições dos canais de servidor.
  // Só a dupla recebe o aviso. Ler o conteúdo exige uma nova autorização HTTP.
  function direta(channelId: string, type: "direct.changed" | "direct.invites.changed" = "direct.changed", autor?: string): void {
    void db.get(sql`SELECT requester_id, addressee_id FROM friendships
      WHERE id = ${channelId} AND status = 'accepted'`).then((ids) => {
      if (!ids) return;
      avisarContas(ids as [string, string], { type, channelId });
      if (autor !== undefined) avisarContas(ids as [string, string], { type: "chat.new", serverId: null, channelId, from: autor }, true);
    }).catch(() => console.error("Falha ao avisar a conversa privada."));
  }

  // 1.4.8c. Os destinatários são lidos depois da gravação: só quem participa
  // (ou é dono) agora. O aviso leva só o id do servidor, que a conta já conhece.
  function servidores(ids: string[]): void {
    avisarContas(ids, { type: "servers.changed" });
  }

  function avisarConsulta(consulta: SQL, evento: EventoWs, falha: string, soAvisos = false): void {
    if (conexoes.size === 0) return;
    void db.all(consulta)
      .then((linhas) => avisarContas((linhas as [string][]).map(([id]) => id), evento, soAvisos))
      .catch(() => console.error(falha));
  }

  function canais(serverId: string): void {
    avisarConsulta(sql`SELECT user_id FROM server_members WHERE server_id = ${serverId}`,
      { type: "channels.changed", serverId }, "Falha ao avisar os canais.");
  }

  function convites(serverId: string): void {
    avisarConsulta(sql`SELECT owner_id FROM servers WHERE id = ${serverId}`,
      { type: "invites.changed", serverId }, "Falha ao avisar os convites.");
  }

  // A preferência de silêncio tem prioridade, depois uma janela em uso.
  function presenca(id: string): Presenca | undefined {
    let estado: Presenca | undefined;
    for (const c of conexoes) {
      if (c.conta !== id) continue;
      if (c.presenca === "dnd") return "dnd";
      if (!estado || c.presenca === "online") estado = c.presenca;
    }
    return estado;
  }

  function informarMudanca(id: string, antes: Presenca | undefined): void {
    if (conexoes.size === 0 || presenca(id) === antes) return;
    // O aviso não identifica quem mudou. GET /friends reconfere os vínculos.
    void db.all(sql`SELECT CASE WHEN requester_id = ${id} THEN addressee_id ELSE requester_id END
      FROM friendships WHERE status = 'accepted' AND (requester_id = ${id} OR addressee_id = ${id})`)
      .then((linhas) => amizades((linhas as [string][]).map(([outro]) => outro)))
      .catch(() => console.error("Falha ao sincronizar presença."));
  }

  return { mensagem, amizades, direta, presenca, servidores, canais, convites, expulsar, tirar, naChamada };
}
