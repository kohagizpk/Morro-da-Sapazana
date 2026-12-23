// Monta o servidor Fastify SEM abrir a porta. Assim os testes conseguem
// usar app.inject() com um banco temporário, e o server.ts só abre a porta.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { isIP } from "node:net";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { registrarRotasAmizades } from "./amizades.ts";
import { registrarRotaCadastro } from "./auth/cadastro.ts";
import { registrarRotasCanais } from "./canais.ts";
import { registrarRotasModeracao } from "./moderacao.ts";
import { registrarRotaConta } from "./auth/conta.ts";
import { erroDeLimite, type LimiteTentativas } from "./auth/credenciais.ts";
import { registrarExclusao } from "./auth/exclusao.ts";
import { Conhecidos, registrarRotaLogin } from "./auth/login.ts";
import { registrarTrocaDeSenha } from "./auth/trocaDeSenha.ts";
import { registrarRotasSessao } from "./auth/renovacao.ts";
import { registrarRotasPerfil } from "./auth/perfil.ts";
import { gerarHashFicticio } from "./auth/senha.ts";
import { registrarJwt, TAMANHO_MINIMO_CHAVE } from "./auth/token.ts";
import { registrarRotasConvites } from "./convites.ts";
import { registrarRotasAnexos } from "./anexos.ts";
import { registrarRotasFotos } from "./fotos.ts";
import { type OpcoesGifs, registrarRotasGifs } from "./gifs.ts";
import { type OpcoesJuntos, registrarRotasJuntos } from "./juntos.ts";
import { registrarRotasMensagens } from "./mensagens.ts";
import { ORIGENS_DO_APP, registrarCors, validarOrigensExtras } from "./cors.ts";
import { type OpcoesTempoReal, registrarTempoReal, TEMPO_REAL_PADRAO } from "./tempoReal.ts";
import { abrirBanco } from "./db/banco.ts";
import { registrarRotasServidores } from "./servidores.ts";
import { registrarMeusDados } from "./meusDados.ts";
import { registrarRotasSilenciados } from "./silenciados.ts";
import { registrarRotasSons } from "./sons.ts";

export interface OpcoesApp {
  // Arquivo SQLite a usar. O servidor real usa CAMINHO_BANCO_PADRAO.
  caminhoBanco: string;
  // Tentativas de cadastro por IP. Padrão: 10 a cada 15 minutos.
  limiteCadastro?: LimiteTentativas;
  // Tentativas de login por IP (contador separado). Padrão: 10 a cada 15 minutos.
  limiteLogin?: LimiteTentativas;
  // Renovações e saídas por IP (contador de cada rota). Padrão: 60 a cada 15 minutos.
  limiteRenovacao?: LimiteTentativas;
  // Chave que assina os tokens. Só os testes informam uma. Sem ela, cada
  // instância do servidor sorteia a própria chave ao iniciar.
  chaveJwt?: Uint8Array;
  // Origens https extras aceitas no CORS e no WebSocket (ex.: a versão Web).
  origensExtras?: readonly string[];
  // Só o servidor de desenvolvimento (server.ts) usa.
  origensLocais?: readonly string[];
  // Segredo de acesso exclusivo do piloto. Em desenvolvimento, fica ausente.
  acessoPiloto?: Buffer;
  // Endereços (IP, faixa CIDR ou "uniquelocal"/"loopback") dos proxies da
  // hospedagem (1.5b). Só uma conexão vinda deles tem o X-Forwarded-For lido,
  // e só até o primeiro endereço não confiável: o que o cliente escreve à
  // esquerda é ignorado. Contagem de saltos não é aceita (o Fastify a recusa
  // porque não confere quem conectou). Local: nenhum.
  proxiesConfiaveis?: readonly string[];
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
  // Chaves do Tenor e do Klipy (sem chave, a fonte aparece como indisponível).
  gifs?: OpcoesGifs;
  juntos?: OpcoesJuntos;
  // Pasta dos arquivos anexados. Padrão: "anexos", ao lado do banco.
  pastaAnexos?: string;
  // Soma máxima de todos os anexos. Padrão: COTA_TOTAL_ANEXOS_BYTES.
  cotaTotalAnexos?: number;
}

// 1.5c: com o cadastro livre, 5 contas por hora por IP (antes, 10 a cada 15 min).
const LIMITE_CADASTRO_PADRAO: LimiteTentativas = { maximo: 5, janelaMs: 60 * 60 * 1000 };
const LIMITE_LOGIN_PADRAO: LimiteTentativas = { maximo: 10, janelaMs: 15 * 60 * 1000 };
// Cada aba aberta renova a cada ~14 min; 60 dá folga para uma casa inteira no mesmo IP.
const LIMITE_RENOVACAO_PADRAO: LimiteTentativas = { maximo: 60, janelaMs: 15 * 60 * 1000 };
const LIMITE_GERACAO_CONVITES_PADRAO: LimiteTentativas = { maximo: 20, janelaMs: 60 * 60 * 1000 };
const LIMITE_ENTRADA_CONVITE_PADRAO: LimiteTentativas = { maximo: 10, janelaMs: 15 * 60 * 1000 };
const LIMITE_ENVIO_MENSAGENS_PADRAO: LimiteTentativas = { maximo: 30, janelaMs: 60 * 1000 };
const LIMITE_SOLICITACOES_AMIZADE_PADRAO: LimiteTentativas = { maximo: 20, janelaMs: 60 * 60 * 1000 };

// Prazos HTTP (ms) do servidor real. A API local só troca JSON pequeno.
// requestTimeout: tempo máximo para o cliente enviar a requisição inteira
// (cabeçalhos e corpo). Um anexo de 25 MB em 30 s pedia mais de 6,7 Mbps de
// subida; 5 minutos cabem ~0,7 Mbps. Os cabeçalhos seguem no headersTimeout do
// Node (60 s) e um socket parado cai pelo connectionTimeout.
export const PRAZO_REQUISICAO_MS = 300_000;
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

// IP, IP/prefixo ou um dos nomes de faixas privadas do proxy-addr. Nunca uma
// faixa que inclua a internet inteira: aí qualquer cliente forjaria o IP.
const NOMES_DE_FAIXA = new Set(["loopback", "linklocal", "uniquelocal"]);
export function validarProxies(lista: readonly string[]): string[] {
  return lista.map((entrada) => {
    const [ip, prefixo, ...resto] = entrada.split("/");
    const tipo = isIP(ip ?? "");
    const prefixoOk =
      prefixo === undefined || (/^\d{1,3}$/.test(prefixo) && Number(prefixo) >= (tipo === 6 ? 16 : 8) && Number(prefixo) <= (tipo === 6 ? 128 : 32));
    if (NOMES_DE_FAIXA.has(entrada) || (tipo !== 0 && prefixoOk && resto.length === 0)) return entrada;
    throw new Error(`Proxy confiável inválido: ${JSON.stringify(entrada)}. Use um IP, uma faixa CIDR ou uniquelocal.`);
  });
}

export async function construirApp(opcoes: OpcoesApp): Promise<FastifyInstance> {
  // Local: chave aleatória de 32 bytes, só na memória; reiniciar invalida os
  // tokens (as contas continuam no banco). Publicado: o piloto passa a chave
  // de SAPAZANA_JWT, e as sessões sobrevivem ao reinício (1.5b).
  const chaveJwt = Buffer.from(opcoes.chaveJwt ?? randomBytes(TAMANHO_MINIMO_CHAVE));
  if (chaveJwt.length < TAMANHO_MINIMO_CHAVE) {
    throw new Error(`A chave do token precisa ter pelo menos ${TAMANHO_MINIMO_CHAVE} bytes.`);
  }

  const conexao = await abrirBanco(opcoes.caminhoBanco);

  try {
    // Sem logger: o Fastify não registra requisições, corpos nem senhas.
    const proxies = validarProxies(opcoes.proxiesConfiaveis ?? []);
    const app = Fastify({
      requestTimeout: PRAZO_REQUISICAO_MS,
      connectionTimeout: PRAZO_CONEXAO_MS,
      trustProxy: proxies.length === 0 ? false : proxies.join(","),
    });

    const origens = [...ORIGENS_DO_APP, ...(opcoes.origensLocais ?? []), ...validarOrigensExtras(opcoes.origensExtras ?? [])];
    const acessoPiloto = opcoes.acessoPiloto;
    if (acessoPiloto) {
      app.addHook("onRequest", async (requisicao, resposta) => {
        if (requisicao.method === "GET" && requisicao.url === "/health") return;
        const informado = requisicao.headers["x-sapazana-piloto"];
        const bytes = typeof informado === "string" ? Buffer.from(informado) : null;
        if (bytes?.length === acessoPiloto.length && timingSafeEqual(acessoPiloto, bytes)) return;
        return resposta.header("cache-control", "no-store").code(404).send({ erro: "Rota não encontrada." });
      });
      // Só no piloto e só com o segredo: mostra como o proxy entrega o IP, para
      // escolher os proxies confiáveis. Devolve apenas dados da própria requisição.
      app.get("/piloto/rede", { onRequest: async (_r, resposta) => { resposta.header("cache-control", "no-store"); } }, async (requisicao) => {
        const texto = (nome: string) => {
          const valor = requisicao.headers[nome];
          return typeof valor === "string" ? valor : null;
        };
        return {
          ip: requisicao.ip,
          ips: requisicao.ips ?? [],
          remoto: requisicao.socket.remoteAddress ?? null,
          xForwardedFor: texto("x-forwarded-for"),
          xRealIp: texto("x-real-ip"),
          cfConnectingIp: texto("cf-connecting-ip"),
          proxiesConfiaveis: proxies,
        };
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
      // 1.8: a API só devolve dados de conta; nada fica em cache sem pedir.
      if (!resposta.hasHeader("cache-control")) resposta.header("cache-control", "no-store");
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
    const conhecidos = new Conhecidos();
    registrarRotaLogin(app, {
      db: conexao.db,
      conhecidos,
      limite: opcoes.limiteLogin ?? LIMITE_LOGIN_PADRAO,
      hashFicticio,
      agora: opcoes.agora ?? Date.now,
    });
    registrarRotasSessao(app, {
      db: conexao.db,
      conhecidos,
      agora: opcoes.agora ?? Date.now,
      limite: opcoes.limiteRenovacao ?? LIMITE_RENOVACAO_PADRAO,
    });
    registrarRotaConta(app, { db: conexao.db });
    registrarTrocaDeSenha(app, { db: conexao.db, agora: opcoes.agora ?? Date.now });
    const pastaAnexosSons = opcoes.pastaAnexos ?? path.join(path.dirname(opcoes.caminhoBanco), "anexos");
    // Soundboard: a pasta "sounds" fica ao lado de "anexos".
    const pastaSons = path.join(path.dirname(pastaAnexosSons), "sounds");
    registrarRotasSons(app, { db: conexao.db, pasta: pastaSons, agora: opcoes.agora ?? Date.now });
    const apagarSons = async (ids: string[]) => {
      for (const sid of ids) await rm(path.join(pastaSons, sid), { force: true });
    };
    registrarExclusao(app, conexao.db, avisar.amizades, avisar.servidores, apagarSons);
    registrarRotasPerfil(app, { db: conexao.db, aoMudar: avisar.amizades });
    registrarRotasFotos(app, { db: conexao.db });
    registrarRotasServidores(app, {
      db: conexao.db,
      aoMudar: avisar.servidores,
      aoApagar: async (serverId, sons) => {
        avisar.tirar(serverId);
        await apagarSons(sons);
      },
    });
    registrarRotasCanais(app, { db: conexao.db, aoMudar: avisar.canais, aoApagar: (serverId, channelId) => avisar.tirar(serverId, { channelId }), presenca: avisar.presenca });
    registrarRotasModeracao(app, { db: conexao.db, agora: opcoes.agora ?? Date.now, aoMudar: avisar.canais, aoRevogar: avisar.convites, aoExpulsar: avisar.expulsar });
    registrarRotasConvites(app, {
      avisarConviteDireto: (id) => avisar.direta(id, "direct.invites.changed"),
      avisarConvites: avisar.convites,
      avisarServidores: avisar.servidores,
      db: conexao.db,
      agora: opcoes.agora ?? Date.now,
      limiteGeracao: opcoes.limiteGeracaoConvites ?? LIMITE_GERACAO_CONVITES_PADRAO,
      limiteEntrada: opcoes.limiteEntradaConvite ?? LIMITE_ENTRADA_CONVITE_PADRAO,
    });
    registrarRotasSilenciados(app, conexao.db);
    registrarMeusDados(app, conexao.db);
    const pastaAnexos = opcoes.pastaAnexos ?? path.join(path.dirname(opcoes.caminhoBanco), "anexos");
    registrarRotasMensagens(app, {
      db: conexao.db,
      agora: opcoes.agora ?? Date.now,
      limiteEnvio: opcoes.limiteEnvioMensagens ?? LIMITE_ENVIO_MENSAGENS_PADRAO,
      aoGravar: avisar.mensagem,
      aoGravarDireta: (id, autor) => avisar.direta(id, "direct.changed", autor),
      aoAlterar: (aviso) => avisar.mensagem(aviso),
      aoAlterarDireta: (id) => avisar.direta(id),
      aoApagarAnexo: (id) => rm(path.join(pastaAnexos, id), { force: true }),
    });
    // Depois das mensagens: a limpeza delas roda antes e libera os anexos vencidos.
    registrarRotasAnexos(app, {
      db: conexao.db,
      pasta: pastaAnexos,
      agora: opcoes.agora ?? Date.now,
      cotaTotal: opcoes.cotaTotalAnexos,
    });
    registrarRotasGifs(app, { db: conexao.db, agora: opcoes.agora ?? Date.now, ...opcoes.gifs });
    registrarRotasJuntos(app, { db: conexao.db, agora: opcoes.agora ?? Date.now, naChamada: avisar.naChamada, ...opcoes.juntos });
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
