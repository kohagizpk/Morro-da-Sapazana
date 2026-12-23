import { useEffect, useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { useIdioma } from "../idioma";
import { appElectron } from "../nativo";

// Só no app instalado (Windows e Linux): procura versão nova ao abrir e a cada
// hora. No navegador não aparece (o site já é sempre a versão nova).
const INTERVALO_MS = 60 * 60 * 1000;
const RELEASES = "https://github.com/kohagizpk/Morro-da-Sapazana/releases/latest";

// O que o app Electron conta da versão nova.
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

type Estado =
  | { fase: "nada" }
  | { fase: "disponivel" | "erro"; versao: Versao }
  | { fase: "baixando"; versao: Versao; porcento: number | null };

export default function AvisoAtualizacao() {
  const [estado, setEstado] = useState<Estado>({ fase: "nada" });
  // "Depois": esconde esta versão até o app reabrir (uma mais nova volta a avisar).
  const [dispensada, setDispensada] = useState<string | null>(null);
  const { t } = useIdioma();

  useEffect(() => {
    const procurar = appElectron ? procurarElectron : null;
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
    const consultar = () => void verificar(procurar);
    consultar();
    window.addEventListener("online", consultar);
    const relogio = setInterval(consultar, INTERVALO_MS);
    return () => {
      ativo = false;
      window.removeEventListener("online", consultar);
      clearInterval(relogio);
    };
  }, []);

  if (estado.fase === "nada" || (estado.fase === "disponivel" && dispensada === estado.versao.nova)) return null;
  const { versao } = estado;
  const aviso = versao.instalar ? "atualizacaoAutomatica" : versao.pacote ? "atualizacaoPacote" : "atualizacaoAtual";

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
        <p id="atualizacao-titulo" className="atualizacao__titulo">{t("atualizacaoTitulo")}</p>
        <p>
          {estado.fase === "baixando"
            ? estado.porcento === 100
              ? t("atualizacaoInstalando", { nova: versao.nova })
              : t("atualizacaoBaixando", { nova: versao.nova, progresso: estado.porcento === null ? "…" : ` (${estado.porcento}%)` })
            : estado.fase === "erro"
              ? t("atualizacaoErro")
              : t(aviso, { atual: versao.atual, nova: versao.nova })}
        </p>
        {estado.fase !== "baixando" && (
          <div className="atualizacao__acoes">
            {!versao.pacote && (
              <button type="button" className="botao-conta botao-conta--principal" onClick={() => void atualizar()}>
                {estado.fase === "erro" ? t("tentarDeNovo") : versao.instalar ? t("atualizar") : t("baixar")}
              </button>
            )}
            <button type="button" className="botao-conta" onClick={() => { setDispensada(versao.nova); setEstado({ fase: "disponivel", versao }); }}>
              {t("depois")}
            </button>
          </div>
        )}
      </div>
      {estado.fase === "baixando" && <LoaderCircle className="atualizacao__girando" aria-hidden="true" focusable="false" size={18} />}
    </aside>
  );
}
