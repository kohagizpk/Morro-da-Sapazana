import path from "node:path";
import { construirApp } from "./app.ts";
import { configurarTurn } from "./turn.ts";
import { fazerBackup } from "./backup.ts";
import { criarEncerramento } from "./encerramento.ts";

const HEX_64 = /^[0-9a-f]{64}$/;
const segredo = process.env.SAPAZANA_PILOTO;
// 1.5b: chave fixa dos tokens, para as sessões sobreviverem ao reinício.
const chaveJwt = process.env.SAPAZANA_JWT;
const porta = Number(process.env.PORT ?? 80);
// 1.5b: endereços do proxy da hospedagem, separados por vírgula (veja /piloto/rede).
const lista = (nome: string) => (process.env[nome] ?? "").split(",").map((o) => o.trim()).filter(Boolean);
const proxiesConfiaveis = lista("SAPAZANA_PROXIES");
// 1.5c: só com SAPAZANA_ABERTO=sim o servidor aceita quem não manda o segredo
// do piloto. Qualquer outro valor mantém o acesso fechado.
const aberto = process.env.SAPAZANA_ABERTO === "sim";
if (!aberto && (!segredo || !HEX_64.test(segredo))) {
  console.error("Defina SAPAZANA_PILOTO com 64 caracteres hexadecimais antes de iniciar.");
  process.exit(1);
}
if (!chaveJwt || !HEX_64.test(chaveJwt) || chaveJwt === segredo) {
  console.error("Defina SAPAZANA_JWT com 64 caracteres hexadecimais, diferente de SAPAZANA_PILOTO.");
  process.exit(1);
}
if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
  console.error("PORT deve indicar uma porta entre 1 e 65535.");
  process.exit(1);
}

const caminhoBanco = path.resolve("dados-piloto", "sapazana.sqlite");
const pastaBackups = path.resolve("dados-piloto", "backups");
const UM_DIA_MS = 24 * 60 * 60 * 1000;

async function copiar(): Promise<void> {
  try {
    const arquivo = await fazerBackup(caminhoBanco, pastaBackups);
    console.log(`Backup conferido: ${path.basename(arquivo)}.`);
  } catch (erro) {
    console.error(`Falha no backup (${(erro as Error).name}).`);
  }
}

try {
  const app = await construirApp({
    caminhoBanco,
    acessoPiloto: aberto || !segredo ? undefined : Buffer.from(segredo),
    chaveJwt: Buffer.from(chaveJwt, "hex"),
    proxiesConfiaveis,
    tempoReal: { turn: configurarTurn(lista("SAPAZANA_TURN_URLS"), process.env.SAPAZANA_TURN_SECRET) },
    // Opcional: origens https da versão Web, separadas por vírgula.
    origensExtras: lista("SAPAZANA_ORIGENS"),
    // Opcionais: sem chave, a fonte de GIFs aparece como indisponível.
    gifs: { tenor: process.env.SAPAZANA_TENOR || undefined, klipy: process.env.SAPAZANA_KLIPY || undefined },
    juntos: { youtube: process.env.SAPAZANA_YOUTUBE || undefined },
  });
  const encerrar = criarEncerramento(app, (codigo) => process.exit(codigo));
  for (const sinal of ["SIGINT", "SIGTERM"] as const) {
    process.on(sinal, () => { void encerrar(0); });
  }
  try {
    await app.listen({ host: "0.0.0.0", port: porta });
    console.log(`Piloto ${aberto ? "ABERTO ao público" : "fechado"}. Node ${process.version}, SQLite com migrações aplicadas, porta ${porta}, proxies confiáveis: ${proxiesConfiaveis.length ? proxiesConfiaveis.join(", ") : "nenhum"}.`);
    // Uma cópia ao iniciar e outra a cada 24 h, guardando a última de cada dia por 7 dias.
    await copiar();
    setInterval(() => { void copiar(); }, UM_DIA_MS).unref();
  } catch (erro) {
    console.error(`Falha ao abrir a porta do piloto (${(erro as NodeJS.ErrnoException).code ?? "erro"}).`);
    await encerrar(1);
  }
} catch (erro) {
  // As mensagens de configuração (proxy ou origem inválida) não têm segredos.
  const mensagem = (erro as Error).message;
  console.error(`Falha ao preparar o piloto (${(erro as Error).name}${/^(Configuração TURN|Proxy confiável|Origem extra) inválid/.test(mensagem) ? `: ${mensagem}` : ""}).`);
  process.exit(1);
}
