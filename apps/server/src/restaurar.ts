// Restaura uma cópia de backup com o servidor parado (1.5b).
// Uso: node apps/server/dist/restaurar.js <copia.sqlite> <destino.sqlite>
import { restaurarBackup } from "./backup.ts";

const [copia, destino] = process.argv.slice(2);
if (!copia || !destino) {
  console.error("Uso: node restaurar.js <copia.sqlite> <destino.sqlite>");
  process.exit(1);
}
try {
  await restaurarBackup(copia, destino);
  console.log("Banco restaurado e conferido. Inicie o servidor.");
} catch (erro) {
  console.error(`Restauração recusada: ${(erro as Error).message}`);
  process.exit(1);
}
