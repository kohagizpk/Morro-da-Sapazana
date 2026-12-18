import path from "node:path";
import { construirApp } from "./app.ts";
import { criarEncerramento } from "./encerramento.ts";

const segredo = process.env.SAPAZANA_PILOTO;
const porta = Number(process.env.PORT ?? 80);
if (!segredo || !/^[0-9a-f]{64}$/.test(segredo)) {
  console.error("Defina SAPAZANA_PILOTO com 64 caracteres hexadecimais antes de iniciar.");
  process.exit(1);
}
if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
  console.error("PORT deve indicar uma porta entre 1 e 65535.");
  process.exit(1);
}

try {
  const app = await construirApp({
    caminhoBanco: path.resolve("dados-piloto", "sapazana.sqlite"),
    acessoPiloto: Buffer.from(segredo),
    // Opcional: origens https da versão Web, separadas por vírgula.
    origensExtras: (process.env.SAPAZANA_ORIGENS ?? "").split(",").map((o) => o.trim()).filter(Boolean),
  });
  const encerrar = criarEncerramento(app, (codigo) => process.exit(codigo));
  for (const sinal of ["SIGINT", "SIGTERM"] as const) {
    process.on(sinal, () => { void encerrar(0); });
  }
  try {
    await app.listen({ host: "0.0.0.0", port: porta });
    console.log(`Piloto pronto. Node ${process.version}, SQLite com migrações aplicadas, porta ${porta}.`);
  } catch (erro) {
    console.error(`Falha ao abrir a porta do piloto (${(erro as NodeJS.ErrnoException).code ?? "erro"}).`);
    await encerrar(1);
  }
} catch (erro) {
  console.error(`Falha ao preparar o piloto (${(erro as Error).name}).`);
  process.exit(1);
}
