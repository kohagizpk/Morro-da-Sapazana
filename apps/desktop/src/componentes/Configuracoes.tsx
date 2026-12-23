import { useEffect, useRef, useState } from "react";
import { Mic, Square, Volume2, X } from "lucide-react";
import { NIVEIS_RUIDO, type Chamada, type NivelRuido } from "../chamada";
import { definirIdioma, useIdioma, type Idioma } from "../idioma";
import { guardarPreferencias, lerPreferencias } from "../preferenciasChamada";
import type { Tema } from "../tema";
import { aplicarSaida, bipe, MedidorDoMicrofone, SUPORTA_SAIDA, useDispositivos } from "./ControlesDaChamada";
import Selecao from "./Selecao";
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
  const escolhaAudio = useRef(0);
  const janela = useRef<HTMLDivElement>(null);
  const [teste, setTeste] = useState<MediaStream | null>(null);
  const pedidoTeste = useRef<AbortController | null>(null);
  const [abrindo, setAbrindo] = useState(false);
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
    if (pedidoTeste.current) return pararTeste();
    const pedido = new AbortController();
    pedidoTeste.current = pedido;
    setAbrindo(true);
    let fluxo: MediaStream | undefined;
    const soltar = () => fluxo?.getTracks().forEach((faixa) => { faixa.stop(); });
    pedido.signal.addEventListener("abort", soltar, { once: true });
    setTesteFalhou(false);
    try {
      fluxo = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(preferencias.microfone === null ? {} : { deviceId: { exact: preferencias.microfone } }),
          echoCancellation: true,
          noiseSuppression: preferencias.ruido !== "desligada",
          autoGainControl: false,
        },
      });
      if (pedido.signal.aborted) return soltar();
      if (preferencias.ruido === "media" || preferencias.ruido === "alta") {
        const { filtrarMicrofone } = await import("../filtroDoMicrofone");
        if (pedido.signal.aborted) return;
        fluxo = await filtrarMicrofone(fluxo, preferencias.ruido);
        if (pedido.signal.aborted) return soltar();
      }
      setTeste(fluxo);
      setAbrindo(false);
    } catch {
      if (pedido.signal.aborted) return;
      pararTeste();
      setTesteFalhou(true);
    }
  }

  function pararTeste() {
    pedidoTeste.current?.abort();
    pedidoTeste.current = null;
    setAbrindo(false);
    setTeste(null);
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
    const pedido = ++escolhaAudio.current;
    const ok = chamada ? await chamada.trocarMicrofone(chamada.microfoneId, nivel) : true;
    if (pedido !== escolhaAudio.current) return;
    setFalhou(!ok);
    if (ok) setPreferencias(guardarPreferencias({ ruido: nivel }));
  }

  async function escolherMicrofone(id: string) {
    const novo = id === "" ? null : id;
    const pedido = ++escolhaAudio.current;
    const ok = chamada ? await chamada.trocarMicrofone(novo) : true;
    if (pedido !== escolhaAudio.current) return;
    setFalhou(!ok);
    if (ok) setPreferencias(guardarPreferencias({ microfone: novo }));
  }

  function escolherSaida(id: string) {
    const novo = id === "" ? null : id;
    chamada?.definirSaida(novo);
    setPreferencias(guardarPreferencias({ saida: novo }));
  }

  function escolherVolumeDosSons(v: number) {
    chamada?.definirVolumeSons(v);
    setPreferencias(guardarPreferencias({ volumeSons: v }));
  }

  const [avisosBloqueados, setAvisosBloqueados] = useState(false);
  async function mudarAvisos(ligar: boolean) {
    const permitido = !ligar || (typeof Notification !== "undefined" && (await Notification.requestPermission()) === "granted");
    setAvisosBloqueados(!permitido);
    if (permitido) setPreferencias(guardarPreferencias({ avisos: ligar }));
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

        <div className="config__campo">
          <span id="cfg-entrada">{t("entrada")}</span>
          <Selecao rotuloDe="cfg-entrada" valor={preferencias.microfone ?? ""} aoMudar={(v) => void escolherMicrofone(v)} opcoes={[{ valor: "", rotulo: t("padrao") }, ...reais(entradas).map((d) => ({ valor: d.deviceId, rotulo: d.label || t("microfone") }))]} />
        </div>
        <div className="config__campo">
          <span id="cfg-ruido">{t("ruido")}</span>
          <Selecao rotuloDe="cfg-ruido" valor={preferencias.ruido} aoMudar={(v) => void escolherRuido(v as NivelRuido)} opcoes={NIVEIS_RUIDO.map((nivel) => ({ valor: nivel, rotulo: t(RUIDO[nivel]) }))} />
        </div>
        <button type="button" className="botao-conta" aria-pressed={abrindo || teste !== null} onClick={() => void alternarTeste()}>
          {abrindo || teste ? <Square aria-hidden="true" focusable="false" size={16} /> : <Mic aria-hidden="true" focusable="false" size={16} />}
          {abrindo || teste ? t("pararTeste") : t("testarMicrofone")}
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
          <div className="config__campo">
          <span id="cfg-saida">{t("saida")}</span>
          <Selecao rotuloDe="cfg-saida" valor={preferencias.saida ?? ""} aoMudar={escolherSaida} opcoes={[{ valor: "", rotulo: t("padrao") }, ...reais(saidas).map((d) => ({ valor: d.deviceId, rotulo: d.label || t("saidaNome") }))]} />
        </div>
        ) : (
          <p className="chamada__nota">{t("semSaida")}</p>
        )}
        <button type="button" className="botao-conta" onClick={testarSaida}>
          <Volume2 aria-hidden="true" focusable="false" size={16} />
          {t("testarSaida")}
        </button>
        <label className="config__campo">
          <span>
            {t("volumeSons")}: {Math.round(preferencias.volumeSons * 100)}%
          </span>
          <input type="range" min={0} max={100} step={5} value={Math.round(preferencias.volumeSons * 100)} onChange={(e) => escolherVolumeDosSons(Number(e.target.value) / 100)} />
        </label>

        {/* O app de celular não tem estes avisos: sem opção que não funciona. */}
        {typeof Notification !== "undefined" && (
        <>
        <label className="config__marcar">
          <input type="checkbox" checked={preferencias.avisos} aria-describedby="cfg-avisos-nota" onChange={(e) => void mudarAvisos(e.target.checked)} />
          <span>{t("avisos")}</span>
        </label>
        <p id="cfg-avisos-nota" className="chamada__nota">{t("avisosNota")}</p>
        {avisosBloqueados && <p role="alert" className="chamada__nota chamada__nota--erro">{t("avisosBloqueados")}</p>}
        </>
        )}

        <div className="config__campo">
          <span id="cfg-idioma">{t("idioma")}</span>
          <Selecao rotuloDe="cfg-idioma" valor={idioma} aoMudar={(v) => definirIdioma(v as Idioma)} opcoes={[{ valor: "pt", rotulo: t("portugues") }, { valor: "en", rotulo: t("ingles") }]} />
        </div>
      </div>
    </div>
  );
}
