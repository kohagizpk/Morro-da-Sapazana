import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { Update } from "@tauri-apps/plugin-updater";
import { Download, LoaderCircle } from "lucide-react";

// Só no app instalado (Windows e Linux): procura versão nova ao abrir e a cada
// hora. No navegador não aparece (o site já é sempre a versão nova).
const INTERVALO_MS = 60 * 60 * 1000;

type Estado =
  | { fase: "nada" }
  | { fase: "disponivel" | "erro"; versao: Update }
  | { fase: "baixando"; versao: Update; porcento: number | null };

export default function AvisoAtualizacao() {
  const [estado, setEstado] = useState<Estado>({ fase: "nada" });
  // "Depois": esconde esta versão até o app reabrir (uma mais nova volta a avisar).
  const [dispensada, setDispensada] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauri()) return;
    let ativo = true;
    async function procurar() {
      try {
        const { check } = await import("@tauri-apps/plugin-updater");
        const versao = await check();
        if (ativo && versao) setEstado((atual) => (atual.fase === "baixando" ? atual : { fase: "disponivel", versao }));
      } catch {
        // Sem internet ou GitHub fora do ar: tenta de novo na próxima hora.
      }
    }
    void procurar();
    const relogio = setInterval(() => void procurar(), INTERVALO_MS);
    return () => {
      ativo = false;
      clearInterval(relogio);
    };
  }, []);

  if (estado.fase === "nada" || (estado.fase === "disponivel" && dispensada === estado.versao.version)) return null;
  const { versao } = estado;

  async function atualizar() {
    let total = 0;
    let baixado = 0;
    setEstado({ fase: "baixando", versao, porcento: null });
    try {
      await versao.downloadAndInstall((evento) => {
        if (evento.event === "Started") total = evento.data.contentLength ?? 0;
        if (evento.event === "Progress") {
          baixado += evento.data.chunkLength;
          setEstado({ fase: "baixando", versao, porcento: total > 0 ? Math.min(100, Math.round((baixado / total) * 100)) : null });
        }
      });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch {
      setEstado({ fase: "erro", versao });
    }
  }

  return (
    <aside className="atualizacao" aria-labelledby="atualizacao-titulo" aria-live="polite">
      <Download className="atualizacao__icone" aria-hidden="true" focusable="false" size={20} />
      <div className="atualizacao__texto">
        <p id="atualizacao-titulo" className="atualizacao__titulo">Sua versão está desatualizada</p>
        <p>
          {estado.fase === "baixando"
            ? `Baixando a versão ${versao.version}${estado.porcento === null ? "…" : ` (${estado.porcento}%)`}. O app vai reabrir sozinho.`
            : estado.fase === "erro"
              ? "Não deu para atualizar agora. Confira a internet e tente de novo."
              : `Você está na versão ${versao.currentVersion}. A versão ${versao.version} já está disponível.`}
        </p>
        {estado.fase !== "baixando" && (
          <div className="atualizacao__acoes">
            <button type="button" className="botao-conta botao-conta--principal" onClick={() => void atualizar()}>
              {estado.fase === "erro" ? "Tentar de novo" : "Atualizar"}
            </button>
            <button type="button" className="botao-conta" onClick={() => { setDispensada(versao.version); setEstado({ fase: "disponivel", versao }); }}>
              Depois
            </button>
          </div>
        )}
      </div>
      {estado.fase === "baixando" && <LoaderCircle className="atualizacao__girando" aria-hidden="true" focusable="false" size={18} />}
    </aside>
  );
}
