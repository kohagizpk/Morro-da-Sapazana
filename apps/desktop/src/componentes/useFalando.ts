import { useEffect, useRef, useState } from "react";
import type { Chamada } from "../chamada";
import { atualizarFala, nivelDoSom } from "../falando";

const A_CADA_MS = 100;
const SEM_NINGUEM: ReadonlySet<string> = new Set();

// Conjunto de quem está falando agora na chamada: as outras pessoas e você
// (pelo microfone, que no mudo fica em silêncio). Só mede; nada sai do app.
export function useFalando(chamada: Chamada | null, idConta: string): ReadonlySet<string> {
  const [falando, setFalando] = useState<ReadonlySet<string>>(SEM_NINGUEM);
  const fontes: [string, MediaStream][] = [];
  if (chamada?.microfoneLocal) fontes.push([idConta, chamada.microfoneLocal]);
  for (const [id, pessoa] of chamada?.pessoas() ?? []) if (pessoa.audio) fontes.push([id, pessoa.audio]);
  const fontesAgora = useRef(fontes);
  fontesAgora.current = fontes;
  const chave = fontes.map(([id, fluxo]) => `${id}:${fluxo.id}`).join("|");

  // biome-ignore lint/correctness/useExhaustiveDependencies: "chave" só diz quando as vozes mudaram.
  useEffect(() => {
    const lista = fontesAgora.current;
    const Contexto = window.AudioContext;
    if (lista.length === 0 || Contexto === undefined) {
      setFalando(SEM_NINGUEM);
      return;
    }
    const contexto = new Contexto();
    const medidores = lista.flatMap(([id, fluxo]) => {
      try {
        const analisador = contexto.createAnalyser();
        analisador.fftSize = 512;
        contexto.createMediaStreamSource(fluxo).connect(analisador);
        return [{ id, analisador, amostras: new Float32Array(analisador.fftSize), ultimaFala: null as number | null }];
      } catch {
        return []; // fluxo sem áudio ainda
      }
    });
    let anterior = "";
    const relogio = setInterval(() => {
      // Janela escondida: ninguém vê o indicador, então não gasta CPU medindo.
      if (document.hidden) return;
      const agora = Date.now();
      const quem: string[] = [];
      for (const m of medidores) {
        m.analisador.getFloatTimeDomainData(m.amostras);
        const r = atualizarFala(nivelDoSom(m.amostras), agora, m.ultimaFala);
        m.ultimaFala = r.ultimaFala;
        if (r.falando) quem.push(m.id);
      }
      const assinatura = quem.sort().join(",");
      if (assinatura !== anterior) {
        anterior = assinatura;
        setFalando(new Set(quem));
      }
    }, A_CADA_MS);
    void contexto.resume().catch(() => {});
    return () => {
      clearInterval(relogio);
      void contexto.close().catch(() => {});
      setFalando(SEM_NINGUEM);
    };
  }, [chave]);

  return falando;
}
