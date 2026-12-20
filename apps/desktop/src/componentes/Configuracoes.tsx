import { useEffect, useRef, useState } from "react";
import { Mic, Square, Volume2, X } from "lucide-react";
import { NIVEIS_RUIDO, type Chamada, type NivelRuido } from "../chamada";
import { definirIdioma, useIdioma, type Idioma } from "../idioma";
import { guardarPreferencias, lerPreferencias } from "../preferenciasChamada";
import type { Tema } from "../tema";
import { aplicarSaida, bipe, MedidorDoMicrofone, SUPORTA_SAIDA, useDispositivos } from "./ControlesDaChamada";
import SeletorTema from "./SeletorTema";

interface Props {
  tema: Tema;
  aoMudarTema: (tema: Tema) => void;
  // Na chamada, a troca vale na hora; fora dela, na próxima.
  chamada: Chamada | null;
  aoFechar: () => void;
}

const RUIDO = { desligada: "ruidoDesligada", baixa: "ruidoBaixa", media: "ruidoMedia", alta: "ruidoAlta" } as const;

// Configurações simples: tema, microfone, saída de som e idioma.
export default function Configuracoes({ tema, aoMudarTema, chamada, aoFechar }: Props) {
  const { idioma, t } = useIdioma();
  const { entradas, saidas } = useDispositivos(true);
  const [preferencias, setPreferencias] = useState(lerPreferencias);
  const [falhou, setFalhou] = useState(false);
  const janela = useRef<HTMLDivElement>(null);
  const [teste, setTeste] = useState<MediaStream | null>(null);
  const [testeFalhou, setTesteFalhou] = useState(false);
  const retorno = useRef<HTMLAudioElement>(null);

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

  // Teste do microfone: a voz volta pela saída escolhida e o medidor mostra o nível,
  // já com a redução de ruído escolhida.
  async function alternarTeste() {
    if (teste) return pararTeste();
    setTesteFalhou(false);
    try {
      const bruto = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(preferencias.microfone === null ? {} : { deviceId: { exact: preferencias.microfone } }),
          echoCancellation: true,
          noiseSuppression: preferencias.ruido !== "desligada",
          autoGainControl: false,
        },
      });
      if (preferencias.ruido === "media" || preferencias.ruido === "alta") {
        const { filtrarMicrofone } = await import("../filtroDoMicrofone");
        setTeste(await filtrarMicrofone(bruto, preferencias.ruido));
      } else setTeste(bruto);
    } catch {
      setTesteFalhou(true);
    }
  }

  function pararTeste() {
    setTeste((atual) => {
      atual?.getTracks().forEach((faixa) => {
        faixa.stop();
      });
      return null;
    });
  }

  // O som do teste sai pelo elemento de áudio; sem teste, ele fica mudo.
  useEffect(() => {
    const el = retorno.current;
    if (!el) return;
    el.srcObject = teste;
    if (teste) {
      aplicarSaida(el, preferencias.saida);
      void el.play().catch(() => {});
    }
  }, [teste, preferencias.saida]);

  // Fechar a janela, trocar de microfone ou de ruído encerra o teste.
  // biome-ignore lint/correctness/useExhaustiveDependencies: só reinicia quando o aparelho ou o nível mudam.
  useEffect(() => pararTeste, [preferencias.microfone, preferencias.ruido]);

  async function escolherRuido(nivel: NivelRuido) {
    const ok = chamada ? await chamada.trocarMicrofone(chamada.microfoneId, nivel) : true;
    setFalhou(!ok);
    if (ok) setPreferencias(guardarPreferencias({ ruido: nivel }));
  }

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
    <div className="config__fundo">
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
        <label className="config__campo">
          <span>{t("ruido")}</span>
          <select value={preferencias.ruido} onChange={(e) => void escolherRuido(e.target.value as NivelRuido)}>
            {NIVEIS_RUIDO.map((nivel) => (
              <option key={nivel} value={nivel}>
                {t(RUIDO[nivel])}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="botao-conta" aria-pressed={teste !== null} onClick={() => void alternarTeste()}>
          {teste ? <Square aria-hidden="true" focusable="false" size={16} /> : <Mic aria-hidden="true" focusable="false" size={16} />}
          {teste ? t("pararTeste") : t("testarMicrofone")}
        </button>
        {teste && (
          <>
            <MedidorDoMicrofone fluxo={teste} />
            <p className="chamada__nota">{t("testeAviso")}</p>
          </>
        )}
        {testeFalhou && (
          <p role="alert" className="chamada__nota chamada__nota--erro">
            {t("testeFalhou")}
          </p>
        )}
        {/* biome-ignore lint/a11y/useMediaCaption: é a voz da própria pessoa, sem legenda */}
        <audio ref={retorno} hidden />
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
