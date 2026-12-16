import Fastify from "fastify";

// Só aceita conexões vindas deste próprio computador.
const HOST = "127.0.0.1";
const PORTA = 3000;

const app = Fastify();

app.get("/health", async () => ({ status: "ok" }));

async function encerrar(sinal: string): Promise<void> {
  console.log(`\nRecebido ${sinal}. Encerrando o servidor…`);
  await app.close();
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
  process.exit(1);
}
