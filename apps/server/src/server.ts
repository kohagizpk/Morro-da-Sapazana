import type { FastifyInstance } from "fastify";
import { construirApp } from "./app.ts";
import { CAMINHO_BANCO_PADRAO } from "./caminhos.ts";
import { criarEncerramento } from "./encerramento.ts";

// Só aceita conexões vindas deste próprio computador.
const HOST = "127.0.0.1";
const PORTA = 3000;

let app: FastifyInstance;
try {
  app = await construirApp({
    caminhoBanco: CAMINHO_BANCO_PADRAO,
    // O YouTube bloqueia várias músicas em 127.0.0.1; em "localhost" elas tocam.
    origensLocais: ["http://localhost:1420"],
    gifs: { tenor: process.env.SAPAZANA_TENOR || undefined, klipy: process.env.SAPAZANA_KLIPY || undefined },
    juntos: { youtube: process.env.SAPAZANA_YOUTUBE || undefined },
  });
} catch (erro) {
  console.error(
    `Erro ao preparar o banco de dados em ${CAMINHO_BANCO_PADRAO}: ${(erro as Error).message}`,
  );
  process.exit(1);
}

const encerrar = criarEncerramento(app, (codigo) => process.exit(codigo));

// "on", e não "once": um segundo Ctrl+C cai no aviso, sem fechar o banco de novo.
for (const sinal of ["SIGINT", "SIGTERM"] as const) {
  process.on(sinal, () => {
    console.log(`\nRecebido ${sinal}. Encerrando o servidor…`);
    void encerrar(0);
  });
}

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
    console.error(`Erro ao iniciar o servidor (${codigo ?? (erro as Error).name}).`);
  }
  await encerrar(1);
}
