import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Download, LoaderCircle } from "lucide-react";
import { appElectron } from "../nativo";

// Só no app instalado (Windows e Linux): procura versão nova ao abrir e a cada
// hora. No navegador não aparece (o site já é sempre a versão nova).
const INTERVALO_MS = 60 * 60 * 1000;
const RELEASES = "https://github.com/kohagizpk/Morro-da-Sapazana/releases/latest";

// O que os dois apps (Electron e o Tauri antigo) contam da versão nova.
// instalar null: este app não se troca sozinho (pacote do sistema ou AppImage).
interface Versao {
  atual: string;
  nova: string;
  instalar: ((aoProgresso: (porcento: number | null) => void) => Promise<void>) | null;
  pacote: boolean;
}

async function procurarElectron(): Promise<Versao | null> {
  const app = appElectron;
  const r = await app?.verificarAtualizacao();
  if (!app || !r) return null;
  const umClique = r.modo === "pasta" || r.modo === "instalador";
  return { atual: r.atual, nova: r.nova, pacote: r.modo === "pacote", instalar: umClique ? (p) => app.instalarAtualizacao(p) : null };
}

async function procurarTauri(): Promise<Versao | null> {
  const { check } = await import("@tauri-apps/plugin-updater");
  const versao = await check();
  if (!versao) return null;
  return {
    atual: versao.currentVersion,
    nova: versao.version,
    pacote: false,
    async instalar(aoProgresso) {
      let total = 0;
      let baixado = 0;
      await versao.downloadAndInstall((evento) => {
        if (evento.event === "Started") total = evento.data.contentLength ?? 0;
        if (evento.event === "Progress") {
          baixado += evento.data.chunkLength;
          aoProgresso(total > 0 ? Math.min(100, Math.round((baixado / total) * 100)) : null);
        }
      });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },
  };
}

type Estado =
  | { fase: "nada" }
  | { fase: "disponivel" | "erro"; versao: Versao }
  | { fase: "baixando"; versao: Versao; porcento: number | null };

export default function AvisoAtualizacao() {
  const [estado, setEstado] = useState<Estado>({ fase: "nada" });
  // "Depois": esconde esta versão até o app reabrir (uma mais nova volta a avisar).
  const [dispensada, setDispensada] = useState<string | null>(null);

  useEffect(() => {
    const procurar = appElectron ? procurarElectron : isTauri() ? procurarTauri : null;
    if (!procurar) return;
    let ativo = true;
    async function verificar(buscar: () => Promise<Versao | null>) {
      try {
        const versao = await buscar();
        if (ativo && versao) setEstado((atual) => (atual.fase === "baixando" ? atual : { fase: "disponivel", versao }));
      } catch {
        // Sem internet ou GitHub fora do ar: tenta de novo na próxima hora.
      }
    }
    void verificar(procurar);
    const relogio = setInterval(() => void verificar(procurar), INTERVALO_MS);
    return () => {
      ativo = false;
      clearInterval(relogio);
    };
  }, []);

  if (estado.fase === "nada" || (estado.fase === "disponivel" && dispensada === estado.versao.nova)) return null;
  const { versao } = estado;

  async function atualizar() {
    if (!versao.instalar) {
      window.open(RELEASES, "_blank", "noopener");
      return;
    }
    setEstado({ fase: "baixando", versao, porcento: null });
    try {
      // O app fecha e reabre na versão nova; se voltar daqui, deu errado.
      await versao.instalar((porcento) => setEstado({ fase: "baixando", versao, porcento }));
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
            ? `Baixando a versão ${versao.nova}${estado.porcento === null ? "…" : ` (${estado.porcento}%)`}. O app vai reabrir sozinho.`
            : estado.fase === "erro"
              ? "Não deu para atualizar agora. Confira a internet e tente de novo."
              : versao.pacote
                ? `Você está na versão ${versao.atual}. A versão ${versao.nova} já está disponível: atualize pelo gerenciador de pacotes do sistema.`
                : `Você está na versão ${versao.atual}. A versão ${versao.nova} já está disponível.`}
        </p>
        {estado.fase !== "baixando" && (
          <div className="atualizacao__acoes">
            {!versao.pacote && (
              <button type="button" className="botao-conta botao-conta--principal" onClick={() => void atualizar()}>
                {estado.fase === "erro" ? "Tentar de novo" : versao.instalar ? "Atualizar" : "Baixar"}
              </button>
            )}
            <button type="button" className="botao-conta" onClick={() => { setDispensada(versao.nova); setEstado({ fase: "disponivel", versao }); }}>
              Depois
            </button>
          </div>
        )}
      </div>
      {estado.fase === "baixando" && <LoaderCircle className="atualizacao__girando" aria-hidden="true" focusable="false" size={18} />}
    </aside>
  );
}
