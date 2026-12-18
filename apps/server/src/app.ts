// Monta o servidor Fastify SEM abrir a porta. Assim os testes conseguem
// usar app.inject() com um banco temporário, e o server.ts só abre a porta.
import { randomBytes, timingSafeEqual } from "node:crypto";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { registrarRotasAmizades } from "./amizades.ts";
import { registrarRotaCadastro } from "./auth/cadastro.ts";
import { registrarRotasCanais } from "./canais.ts";
import { registrarRotaConta } from "./auth/conta.ts";
import { erroDeLimite, type LimiteTentativas } from "./auth/credenciais.ts";
import { registrarExclusao } from "./auth/exclusao.ts";
import { registrarRotaLogin } from "./auth/login.ts";
import { registrarRotasPerfil } from "./auth/perfil.ts";
import { gerarHashFicticio } from "./auth/senha.ts";
import { registrarJwt, TAMANHO_MINIMO_CHAVE } from "./auth/token.ts";
import { registrarRotasConvites } from "./convites.ts";
import { registrarRotasMensagens } from "./mensagens.ts";
import { ORIGENS_DO_APP, registrarCors, validarOrigensExtras } from "./cors.ts";
import { type OpcoesTempoReal, registrarTempoReal, TEMPO_REAL_PADRAO } from "./tempoReal.ts";
import { abrirBanco } from "./db/banco.ts";
import { registrarRotasServidores } from "./servidores.ts";

export interface OpcoesApp {
  // Arquivo SQLite a usar. O servidor real usa CAMINHO_BANCO_PADRAO.
  caminhoBanco: string;
  // Tentativas de cadastro por IP. Padrão: 10 a cada 15 minutos.
  limiteCadastro?: LimiteTentativas;
  // Tentativas de login por IP (contador separado). Padrão: 10 a cada 15 minutos.
  limiteLogin?: LimiteTentativas;
  // Chave que assina os tokens. Só os testes informam uma. Sem ela, cada
  // instância do servidor sorteia a própria chave ao iniciar.
  chaveJwt?: Uint8Array;
  // Origens https extras aceitas no CORS e no WebSocket (ex.: a versão Web).
  origensExtras?: readonly string[];
  // Segredo de acesso exclusivo do piloto. Em desenvolvimento, fica ausente.
  acessoPiloto?: Buffer;
  // Convites criados por conta. Padrão: 20 por hora.
  limiteGeracaoConvites?: LimiteTentativas;
  // Tentativas de entrar por convite, por conta. Padrão: 10 a cada 15 minutos.
  limiteEntradaConvite?: LimiteTentativas;
  // Envios de mensagem por conta. Padrão: 30 por minuto.
  limiteEnvioMensagens?: LimiteTentativas;
  // Solicitações de amizade enviadas por conta, inclusive para @ inexistente. Padrão: 20 por hora.
  limiteSolicitacoesAmizade?: LimiteTentativas;
  // Relógio em ms usado na validade dos convites, na retenção das mensagens e nas datas das amizades. Só os testes informam.
  agora?: () => number;
  // Prazos e limites do WebSocket (/ws). Só os testes informam.
  tempoReal?: Partial<OpcoesTempoReal>;
}

const LIMITE_CADASTRO_PADRAO: LimiteTentativas = { maximo: 10, janelaMs: 15 * 60 * 1000 };
const LIMITE_LOGIN_PADRAO: LimiteTentativas = { maximo: 10, janelaMs: 15 * 60 * 1000 };
const LIMITE_GERACAO_CONVITES_PADRAO: LimiteTentativas = { maximo: 20, janelaMs: 60 * 60 * 1000 };
const LIMITE_ENTRADA_CONVITE_PADRAO: LimiteTentativas = { maximo: 10, janelaMs: 15 * 60 * 1000 };
const LIMITE_ENVIO_MENSAGENS_PADRAO: LimiteTentativas = { maximo: 30, janelaMs: 60 * 1000 };
const LIMITE_SOLICITACOES_AMIZADE_PADRAO: LimiteTentativas = { maximo: 20, janelaMs: 60 * 60 * 1000 };

// Prazos HTTP (ms) do servidor real. A API local só troca JSON pequeno.
// requestTimeout: tempo máximo para o cliente enviar a requisição inteira
// (cabeçalhos e corpo). Cobre também o headersTimeout padrão do Node (60 s).
export const PRAZO_REQUISICAO_MS = 30_000;
// connectionTimeout: tempo máximo de inatividade do socket durante uma
// requisição. Entre requisições, quem manda é o keepAliveTimeout (72 s do Fastify).
// Proxy e conexões persistentes serão reavaliados na 1.5. O WebSocket (1.3.4a)
// tem ping próprio a cada 25 s, abaixo deste prazo.
export const PRAZO_CONEXAO_MS = 60_000;

const ERROS_DE_JSON = new Set([
  "FST_ERR_CTP_INVALID_JSON_BODY",
  "FST_ERR_CTP_EMPTY_JSON_BODY",
  "FST_ERR_CTP_INVALID_CONTENT_LENGTH",
]);

// Mensagem simples para erros causados pela requisição (4xx).
function mensagemErroDoCliente(erro: FastifyError, status: number): string {
  if (status === 429) {
    return erro.message; // mensagem montada por nós em errorResponseBuilder
  }
  if (status === 413) {
    return "Os dados enviados são grandes demais.";
  }
  if (status === 415) {
    return "Envie os dados em formato JSON (cabeçalho Content-Type: application/json).";
  }
  if (status === 400 && (ERROS_DE_JSON.has(erro.code) || erro instanceof SyntaxError)) {
    return "Os dados enviados não são um JSON válido.";
  }
  return "Requisição inválida.";
}

export async function construirApp(opcoes: OpcoesApp): Promise<FastifyInstance> {
  // Etapa local: chave aleatória de 32 bytes, criada uma vez por instância e
  // guardada só na memória. Reiniciar o servidor invalida os tokens antigos
  // (as contas continuam no banco). Rever esta estratégia antes da 1.5.
  const chaveJwt = Buffer.from(opcoes.chaveJwt ?? randomBytes(TAMANHO_MINIMO_CHAVE));
  if (chaveJwt.length < TAMANHO_MINIMO_CHAVE) {
    throw new Error(`A chave do token precisa ter pelo menos ${TAMANHO_MINIMO_CHAVE} bytes.`);
  }

  const conexao = await abrirBanco(opcoes.caminhoBanco);

  try {
    // Sem logger: o Fastify não registra requisições, corpos nem senhas.
    const app = Fastify({ requestTimeout: PRAZO_REQUISICAO_MS, connectionTimeout: PRAZO_CONEXAO_MS });

    const origens = [...ORIGENS_DO_APP, ...validarOrigensExtras(opcoes.origensExtras ?? [])];
    const acessoPiloto = opcoes.acessoPiloto;
    if (acessoPiloto) {
      app.addHook("onRequest", async (requisicao, resposta) => {
        if (requisicao.method === "GET" && requisicao.url === "/health") return;
        const informado = requisicao.headers["x-sapazana-piloto"];
        const bytes = typeof informado === "string" ? Buffer.from(informado) : null;
        if (bytes?.length === acessoPiloto.length && timingSafeEqual(acessoPiloto, bytes)) return;
        return resposta.header("cache-control", "no-store").code(404).send({ erro: "Rota não encontrada." });
      });
    }

    // Ao encerrar, respostas ainda em andamento fecham a conexão. Sem isso, o
    // encerramento esperaria a conexão ociosa pelo keepAliveTimeout (72 s).
    let encerrando = false;
    app.addHook("preClose", async () => {
      encerrando = true;
    });

    // Primeiro hook: vale para todas as respostas (sucesso, erros, 404 e preflight).
    app.addHook("onSend", async (_requisicao, resposta) => {
      resposta.header("x-content-type-options", "nosniff");
      if (encerrando) resposta.header("connection", "close");
    });

    // Fecha o banco junto com o servidor (Ctrl+C, testes, etc.).
    app.addHook("onClose", async () => {
      conexao.fechar();
    });

    // Só JSON é aceito. Sem o leitor de texto puro, outros formatos recebem 415.
    app.removeContentTypeParser("text/plain");

    // Rota desconhecida: nunca ecoa a URL, a query ou o corpo.
    app.setNotFoundHandler((_requisicao, resposta) => {
      return resposta.code(404).send({ erro: "Rota não encontrada." });
    });

    app.setErrorHandler((erro: FastifyError, _requisicao, resposta) => {
      const status = erro.statusCode ?? 500;
      if (status >= 400 && status < 500) {
        return resposta.code(status).send({ erro: mensagemErroDoCliente(erro, status) });
      }
      // Erro interno: não registra a mensagem nem a consulta, que podem conter
      // o hash da senha. Mostra só o tipo do erro no terminal do servidor.
      console.error(`Erro interno ao atender uma requisição (${erro.name}).`);
      return resposta.code(500).send({ erro: "Erro interno no servidor. Tente novamente mais tarde." });
    });

    // Antes de tudo: assim até as respostas de erro e de limite (429)
    // levam os cabeçalhos CORS e o app consegue lê-las.
    await registrarCors(app, origens);

    await app.register(rateLimit, {
      global: false, // só nas rotas que pedirem (cadastro, login e convites, cada uma com seu contador)
      errorResponseBuilder: erroDeLimite("acesso"), // cada rota troca pela própria mensagem
    });

    await registrarJwt(app, chaveJwt);

    // Antes das rotas, como pede o @fastify/websocket.
    const avisar = await registrarTempoReal(app, conexao.db, { ...TEMPO_REAL_PADRAO, origens, ...opcoes.tempoReal });

    // Gerado uma vez por instância, para o login de nomes inexistentes.
    const hashFicticio = await gerarHashFicticio();

    app.get("/health", async () => ({ status: "ok" }));

    registrarRotaCadastro(app, {
      db: conexao.db,
      limite: opcoes.limiteCadastro ?? LIMITE_CADASTRO_PADRAO,
    });
    registrarRotaLogin(app, {
      db: conexao.db,
      limite: opcoes.limiteLogin ?? LIMITE_LOGIN_PADRAO,
      hashFicticio,
    });
    registrarRotaConta(app, { db: conexao.db });
    registrarExclusao(app, conexao.db, avisar.amizades);
    registrarRotasPerfil(app, { db: conexao.db, aoMudar: avisar.amizades });
    registrarRotasServidores(app, { db: conexao.db, aoMudar: avisar.servidores });
    registrarRotasCanais(app, { db: conexao.db, aoMudar: avisar.canais });
    registrarRotasConvites(app, {
      avisarConviteDireto: (id) => avisar.direta(id, "direct.invites.changed"),
      avisarConvites: avisar.convites,
      avisarServidores: avisar.servidores,
      db: conexao.db,
      agora: opcoes.agora ?? Date.now,
      limiteGeracao: opcoes.limiteGeracaoConvites ?? LIMITE_GERACAO_CONVITES_PADRAO,
      limiteEntrada: opcoes.limiteEntradaConvite ?? LIMITE_ENTRADA_CONVITE_PADRAO,
    });
    registrarRotasMensagens(app, {
      db: conexao.db,
      agora: opcoes.agora ?? Date.now,
      limiteEnvio: opcoes.limiteEnvioMensagens ?? LIMITE_ENVIO_MENSAGENS_PADRAO,
      aoGravar: avisar.mensagem,
      aoGravarDireta: avisar.direta,
    });
    registrarRotasAmizades(app, {
      presenca: avisar.presenca,
      aoMudar: avisar.amizades,
      db: conexao.db,
      agora: opcoes.agora ?? Date.now,
      limiteEnvio: opcoes.limiteSolicitacoesAmizade ?? LIMITE_SOLICITACOES_AMIZADE_PADRAO,
    });

    await app.ready();
    return app;
  } catch (erro) {
    conexao.fechar();
    throw erro;
  }
}
