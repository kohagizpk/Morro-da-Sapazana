import { useEffect, useRef, useState } from "react";
import { Volume2, X } from "lucide-react";
import type { Chamada } from "../chamada";
import { definirIdioma, useIdioma, type Idioma } from "../idioma";
import { guardarPreferencias, lerPreferencias } from "../preferenciasChamada";
import type { Tema } from "../tema";
import { aplicarSaida, bipe, SUPORTA_SAIDA, useDispositivos } from "./ControlesDaChamada";
import SeletorTema from "./SeletorTema";

interface Props {
  tema: Tema;
  aoMudarTema: (tema: Tema) => void;
  // Na chamada, a troca vale na hora; fora dela, na próxima.
  chamada: Chamada | null;
  aoFechar: () => void;
}

// Configurações simples: tema, microfone, saída de som e idioma.
export default function Configuracoes({ tema, aoMudarTema, chamada, aoFechar }: Props) {
  const { idioma, t } = useIdioma();
  const { entradas, saidas } = useDispositivos(true);
  const [preferencias, setPreferencias] = useState(lerPreferencias);
  const [falhou, setFalhou] = useState(false);
  const janela = useRef<HTMLDivElement>(null);

  useEffect(() => {
    janela.current?.focus();
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && aoFechar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [aoFechar]);

  // Sem permissão do microfone o navegador não diz o nome dos aparelhos: pede uma vez e solta.
  useEffect(() => {
    if (entradas.length === 0 || entradas.some((d) => d.label !== "")) return;
    void navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((fluxo) => fluxo.getTracks().forEach((faixa) => { faixa.stop(); }))
      .catch(() => {});
  }, [entradas]);

  async function escolherMicrofone(id: string) {
    const novo = id === "" ? null : id;
    const ok = chamada ? await chamada.trocarMicrofone(novo) : true;
    setFalhou(!ok);
    if (ok) setPreferencias(guardarPreferencias({ microfone: novo }));
  }

  function escolherSaida(id: string) {
    const novo = id === "" ? null : id;
    chamada?.definirSaida(novo);
    setPreferencias(guardarPreferencias({ saida: novo }));
  }

  function testarSaida() {
    const url = bipe();
    const som = new Audio(url);
    aplicarSaida(som, preferencias.saida);
    const limpar = () => URL.revokeObjectURL(url);
    som.addEventListener("ended", limpar, { once: true });
    som.addEventListener("error", limpar, { once: true });
    void som.play().catch(limpar);
  }

  const reais = (lista: MediaDeviceInfo[]) => lista.filter((d) => d.deviceId !== "default" && d.deviceId !== "");

  return (
    <div className="config__fundo" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
      <div ref={janela} className="config" role="dialog" aria-modal="true" aria-labelledby="config-titulo" tabIndex={-1}>
        <header className="config__topo">
          <h2 id="config-titulo">{t("configuracoes")}</h2>
          <button type="button" className="botao-conta" aria-label={t("fechar")} title={t("fechar")} onClick={aoFechar}>
            <X aria-hidden="true" focusable="false" size={16} />
          </button>
        </header>

        <div className="config__campo">
          <span>{t("tema")}</span>
          <SeletorTema tema={tema} aoMudar={aoMudarTema} />
        </div>

        <label className="config__campo">
          <span>{t("entrada")}</span>
          <select value={preferencias.microfone ?? ""} onChange={(e) => void escolherMicrofone(e.target.value)}>
            <option value="">{t("padrao")}</option>
            {reais(entradas).map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || t("microfone")}
              </option>
            ))}
          </select>
        </label>
        {falhou && (
          <p role="alert" className="chamada__nota chamada__nota--erro">
            {t("microfoneFalhou")}
          </p>
        )}

        {SUPORTA_SAIDA ? (
          <label className="config__campo">
            <span>{t("saida")}</span>
            <select value={preferencias.saida ?? ""} onChange={(e) => escolherSaida(e.target.value)}>
              <option value="">{t("padrao")}</option>
              {reais(saidas).map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || t("saidaNome")}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="chamada__nota">{t("semSaida")}</p>
        )}
        <button type="button" className="botao-conta" onClick={testarSaida}>
          <Volume2 aria-hidden="true" focusable="false" size={16} />
          {t("testarSaida")}
        </button>

        <label className="config__campo">
          <span>{t("idioma")}</span>
          <select value={idioma} onChange={(e) => definirIdioma(e.target.value as Idioma)}>
            <option value="pt">{t("portugues")}</option>
            <option value="en">{t("ingles")}</option>
          </select>
        </label>
      </div>
    </div>
  );
}
