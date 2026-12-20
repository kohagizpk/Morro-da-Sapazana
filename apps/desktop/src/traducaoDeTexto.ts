// Português → inglês de um texto: exato, ou por modelo com pedaços que mudam.
import { EN } from "./traducoes.ts";

export const normalizar = (t: string) => t.replace(/\s+/g, " ").trim();

const exatas = new Map<string, string>();
const modelos: { re: RegExp; saida: string; tamanho: number; traduzirPartes: boolean }[] = [];
for (const [pt, en] of Object.entries(EN)) {
  const chave = normalizar(pt);
  if (!/\{\*?\}/.test(chave)) {
    exatas.set(chave, en);
    continue;
  }
  const tamanho = chave.replace(/\{\*?\}/g, "").length;
  // "{}" no começo de um modelo curto ("{} de {}", "{} pessoas") só vale para números:
  // senão pegaria texto de qualquer pessoa. "{*}" pega qualquer texto.
  const soNumero = tamanho < 12 && chave.startsWith("{}");
  const re = chave
    .split(/(\{\*?\})/)
    .map((parte) => (parte === "{*}" ? "(.+?)" : parte === "{}" ? (soNumero ? "(\\d+)" : "(.+?)") : parte.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&")))
    .join("");
  modelos.push({ re: new RegExp(`^${re}$`, "s"), saida: en, tamanho,
    traduzirPartes: /Aguarde|Tente novamente ou saia|^O servidor |^Não foi possível falar|^\{\*\} (salvo|removido)/.test(chave) });
}
// Os mais específicos primeiro ("{} segundos" antes de "Aguarde {}").
modelos.sort((a, b) => b.tamanho - a.tamanho);

const cache = new Map<string, string | null>();

// null: não há tradução para este texto.
export function traduzirTexto(texto: string): string | null {
  const chave = normalizar(texto);
  if (chave === "") return null;
  const guardado = cache.get(chave);
  if (guardado !== undefined) return guardado;
  let resultado: string | null = exatas.get(chave) ?? null;
  if (resultado === null) {
    for (const { re, saida, traduzirPartes } of modelos) {
      const m = re.exec(chave);
      if (!m) continue;
      // Só traduza partes de avisos da interface. Preserve nomes de pessoas e canais.
      const partes = m.slice(1).map((p) => traduzirPartes ? traduzirTexto(p) ?? p : p);
      let sequencia = 0;
      resultado = saida.replace(/\{(\d*)\}/g, (_, n: string) => partes[n === "" ? sequencia++ : Number(n) - 1] ?? "");
      break;
    }
  }
  if (cache.size > 5000) cache.clear();
  cache.set(chave, resultado);
  return resultado;
}

