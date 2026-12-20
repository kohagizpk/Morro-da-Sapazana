// Backup do SQLite (1.5b). Cópia consistente com a API de backup do SQLite,
// que funciona com o banco aberto e em WAL: nunca copiar só o arquivo
// principal de um banco ativo. Cada cópia é conferida (integrity_check) antes
// de ganhar o nome final. Mantém a última cópia de cada dia UTC por sete dias.
//
// Limitação: a cópia fica no mesmo disco. Protege contra erro de migração,
// exclusão indevida e arquivo corrompido, não contra perda do disco. Baixe
// cópias com scripts/baixar-backups-square.mjs para outro computador.
import { chmod, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

export const MANTER_BACKUPS = 7;
const PADRAO = /^sapazana-\d{8}-\d{6}\.sqlite$/;

function carimbo(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

// A cópia herda o modo WAL da origem. Volta ao diário comum para virar um
// arquivo único (sem -wal/-shm ao lado), que pode ser movido ou baixado.
async function copiarParaArquivoUnico(origemArquivo: string, destino: string): Promise<void> {
  const origem = new DatabaseSync(origemArquivo, { readOnly: true });
  try {
    await backup(origem, destino);
  } finally {
    origem.close();
  }
  const copia = new DatabaseSync(destino);
  try {
    copia.exec("PRAGMA journal_mode = DELETE");
  } finally {
    copia.close();
  }
}

// Confere o arquivo sem alterar nada. Lança se não for um banco íntegro.
export function conferirBanco(arquivo: string): void {
  const db = new DatabaseSync(arquivo, { readOnly: true });
  try {
    const linha = db.prepare("PRAGMA integrity_check").get() as { integrity_check: string } | undefined;
    if (linha?.integrity_check !== "ok") throw new Error("A cópia não passou na verificação de integridade.");
    db.prepare("SELECT count(*) FROM users").get();
  } finally {
    db.close();
  }
}

export async function fazerBackup(caminhoBanco: string, pasta: string, agora = Date.now()): Promise<string> {
  await mkdir(pasta, { recursive: true, mode: 0o700 });
  const final = path.join(pasta, `sapazana-${carimbo(agora)}.sqlite`);
  const parcial = `${final}.parcial`;
  const restos = [parcial, `${parcial}-wal`, `${parcial}-shm`, `${parcial}-journal`];
  for (const arquivo of restos) await rm(arquivo, { force: true });
  try {
    await copiarParaArquivoUnico(caminhoBanco, parcial);
    await chmod(parcial, 0o600);
    conferirBanco(parcial);
  } catch (erro) {
    for (const arquivo of restos) await rm(arquivo, { force: true });
    throw erro;
  }
  await rename(parcial, final);
  const copias = (await readdir(pasta)).filter((nome) => PADRAO.test(nome)).sort();
  // Reinícios no mesmo dia substituem apenas a cópia daquele dia.
  const primeiroDia = carimbo(agora - (MANTER_BACKUPS - 1) * 86_400_000).slice(0, 8);
  const dias = new Set<string>();
  for (const nome of copias.reverse()) {
    const dia = nome.slice(9, 17);
    if (dia < primeiroDia || dias.has(dia)) await rm(path.join(pasta, nome), { force: true });
    dias.add(dia);
  }
  return final;
}

// Restaura com o servidor PARADO. Recusa sobrescrever um banco existente:
// quem restaura move o atual para o lado antes, para não perder nada.
export async function restaurarBackup(copia: string, destino: string): Promise<void> {
  conferirBanco(copia);
  for (const arquivo of [destino, `${destino}-wal`, `${destino}-shm`]) {
    const existe = await stat(arquivo).then(() => true, () => false);
    if (existe) throw new Error(`${path.basename(arquivo)} já existe. Mova o banco atual para outra pasta antes de restaurar.`);
  }
  await mkdir(path.dirname(destino), { recursive: true });
  await copiarParaArquivoUnico(copia, destino);
  conferirBanco(destino);
}
