// Uma checagem do piloto: GET /health. Sai com código 1 se não responder
// {"status":"ok"} em 10 s. Para usar numa tarefa agendada ou em loop.
// Uso: node scripts/vigiar-piloto-square.mjs https://sapazana-piloto-9c27ad6b.squareweb.app
const base = process.argv[2];
try {
  const url = new URL("/health", base);
  if (url.protocol !== "https:" && url.hostname !== "127.0.0.1") throw new Error("Use HTTPS.");
  const resposta = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: "error" });
  const corpo = await resposta.json();
  if (resposta.status !== 200 || corpo?.status !== "ok") throw new Error(`HTTP ${resposta.status}`);
  console.log(`${new Date().toISOString()} piloto no ar.`);
} catch (erro) {
  console.error(`${new Date().toISOString()} PILOTO FORA DO AR: ${erro.message}`);
  process.exit(1);
}
