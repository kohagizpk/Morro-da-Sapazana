import type { FastifyInstance } from "fastify";
import { construirApp } from "./app.ts";
import { CAMINHO_BANCO_PADRAO } from "./caminhos.ts";

// Só aceita conexões vindas deste próprio computador.
const HOST = "127.0.0.1";
const PORTA = 3000;

let app: FastifyInstance;
try {
  app = await construirApp({ caminhoBanco: CAMINHO_BANCO_PADRAO });
} catch (erro) {
  console.error(
    `Erro ao preparar o banco de dados em ${CAMINHO_BANCO_PADRAO}: ${(erro as Error).message}`,
  );
  process.exit(1);
}

async function encerrar(sinal: string): Promise<void> {
  console.log(`\nRecebido ${sinal}. Encerrando o servidor…`);
  await app.close(); // também fecha o banco de dados
  process.exit(0);
}

process.once("SIGINT", () => void encerrar("SIGINT"));
process.once("SIGTERM", () => void encerrar("SIGTERM"));

try {
  const endereco = await app.listen({ host: HOST, port: PORTA });
  console.log(`Servidor pronto em ${endereco}`);
  console.log(`Teste: ${endereco}/health`);
  console.log("Para parar, aperte Ctrl+C.");
} catch (erro) {
  const codigo = (erro as NodeJS.ErrnoException).code;
  if (codigo === "EADDRINUSE") {
    console.error(
      `Erro: a porta ${PORTA} já está em uso por outro programa. ` +
        "Feche esse programa (ou o servidor aberto em outro terminal) e tente de novo.",
    );
  } else {
    console.error("Erro ao iniciar o servidor:", erro);
  }
  await app.close();
  process.exit(1);
}
