// Monta o servidor Fastify SEM abrir a porta. Assim os testes conseguem
// usar app.inject() com um banco temporário, e o server.ts só abre a porta.
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { registrarRotaCadastro, type LimiteTentativas } from "./auth/cadastro.ts";
import { abrirBanco } from "./db/banco.ts";

export interface OpcoesApp {
  // Arquivo SQLite a usar. O servidor real usa CAMINHO_BANCO_PADRAO.
  caminhoBanco: string;
  // Tentativas de cadastro por IP. Padrão: 10 a cada 15 minutos.
  limiteCadastro?: LimiteTentativas;
}

const LIMITE_CADASTRO_PADRAO: LimiteTentativas = { maximo: 10, janelaMs: 15 * 60 * 1000 };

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
  const conexao = await abrirBanco(opcoes.caminhoBanco);

  try {
    // Sem logger: o Fastify não registra requisições, corpos nem senhas.
    const app = Fastify();

    // Fecha o banco junto com o servidor (Ctrl+C, testes, etc.).
    app.addHook("onClose", async () => {
      conexao.fechar();
    });

    // Só JSON é aceito. Sem o leitor de texto puro, outros formatos recebem 415.
    app.removeContentTypeParser("text/plain");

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

    await app.register(rateLimit, {
      global: false, // só nas rotas que pedirem (hoje, apenas o cadastro)
      errorResponseBuilder: (_requisicao, contexto) => {
        const segundos = Math.max(1, Math.ceil(contexto.ttl / 1000));
        const erro = new Error(
          `Muitas tentativas de cadastro. Aguarde ${segundos} segundos e tente novamente.`,
        ) as Error & { statusCode: number };
        erro.statusCode = contexto.statusCode;
        return erro;
      },
    });

    app.get("/health", async () => ({ status: "ok" }));

    registrarRotaCadastro(app, {
      db: conexao.db,
      limite: opcoes.limiteCadastro ?? LIMITE_CADASTRO_PADRAO,
    });

    await app.ready();
    return app;
  } catch (erro) {
    conexao.fechar();
    throw erro;
  }
}
