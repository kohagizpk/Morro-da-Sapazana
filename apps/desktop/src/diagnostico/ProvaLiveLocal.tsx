// 1.1e.4a · Prova local da Live: a trilha vinda do Rust e, se escolhido, o
// microfone seguem por WebRTC para um receptor nesta mesma tela. Cada trilha
// tem medidor próprio. Nada toca nos fones nem sai do computador.
import { useEffect, useId, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Radio, Square } from "lucide-react";
import { textoAviso, type Metricas, type Ponte } from "./audioLive";
import { ligarLiveLocal, medirFluxo, type LiveLocal, type Medidor } from "./ponteLive";

const INTERVALO_MS = 250;

function dB(rms: number): string {
  return rms < 0.0001 ? "silêncio" : `${Math.round(20 * Math.log10(rms))} dB`;
}

// No Linux, o tratador do Rust libera um único pedido de microfone. No
// Windows o comando não existe e a WebView2 decide sozinha.
async function abrirMicrofone(): Promise<MediaStreamTrack> {
  let tentativa: number | null = null;
  try {
    tentativa = await invoke<number>("diagnostico_autorizar", { recurso: "microfone" });
  } catch (erro) {
    if (!(typeof erro === "string" && /^Command [a-z_]+ not found$/.test(erro))) throw "microfone-recusado";
  }
  try {
    const fluxo = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
    return fluxo.getAudioTracks()[0];
  } catch {
    throw "microfone-recusado";
  } finally {
    if (tentativa !== null) void invoke("diagnostico_encerrar", { tentativa }).catch(() => {});
  }
}

interface Leitura {
  live: number;
  voz: number | null;
  ponte: Metricas;
  bufferMs: number | null;
  perdidosRtp: number | null;
}

export default function ProvaLiveLocal({ ponte }: { ponte: Ponte }) {
  const id = useId();
  const [fase, setFase] = useState<"pronta" | "ligando" | "ligada">("pronta");
  const [comMicrofone, setComMicrofone] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  // Tudo que precisa ser fechado ao desligar ou sair.
  const recursos = useRef<{ live?: LiveLocal; mic?: MediaStreamTrack; medidores: Medidor[]; timer?: number; geracao: number }>({
    medidores: [],
    geracao: 0,
  });

  function desligar() {
    const r = recursos.current;
    r.geracao++;
    if (r.timer !== undefined) clearInterval(r.timer);
    r.medidores.forEach((m) => { m.fechar(); });
    r.live?.fechar();
    r.mic?.stop();
    recursos.current = { medidores: [], geracao: r.geracao };
    setLeitura(null);
    setFase("pronta");
  }

  useEffect(() => desligar, [ponte]);

  async function ligar() {
    if (fase !== "pronta") return;
    const geracao = ++recursos.current.geracao;
    setFase("ligando");
    setAviso(null);
    let mic: MediaStreamTrack | undefined;
    try {
      mic = comMicrofone ? await abrirMicrofone() : undefined;
      const live = await ligarLiveLocal(ponte.trilha, mic ?? null);
      if (geracao !== recursos.current.geracao) {
        live.fechar();
        mic?.stop();
        return;
      }
      const medLive = medirFluxo(live.live);
      const medVoz = live.voz ? medirFluxo(live.voz) : null;
      recursos.current = { ...recursos.current, live, mic, medidores: medVoz ? [medLive, medVoz] : [medLive] };
      recursos.current.timer = window.setInterval(() => {
        void live.estatisticas().then((s) => {
          if (geracao !== recursos.current.geracao) return;
          setLeitura({ live: medLive.nivel(), voz: medVoz?.nivel() ?? null, ponte: ponte.metricas(), ...s });
        });
      }, INTERVALO_MS);
      setFase("ligada");
    } catch (erro) {
      mic?.stop();
      if (geracao !== recursos.current.geracao) return;
      setAviso(typeof erro === "string" ? erro : "webrtc-falhou");
      setFase("pronta");
    }
  }

  return (
    <div className="diagnostico__captura" data-ativa={fase !== "pronta"} aria-labelledby={`${id}-titulo`} role="group">
      <h3 id={`${id}-titulo`} className="diagnostico__subtitulo">Live local por WebRTC</h3>
      <p className="diagnostico__nota">
        Envia a trilha da Live a um receptor nesta mesma tela, sem servidor e sem sair do computador. O receptor só mede:
        nada toca nos fones.
      </p>
      {aviso !== null && (
        <p className="diagnostico__alerta" role="alert">
          {textoAviso(aviso)}
        </p>
      )}
      {fase === "pronta" && (
        <div className="diagnostico__acoes">
          <label>
            <input type="checkbox" checked={comMicrofone} onChange={(e) => setComMicrofone(e.target.checked)} /> Incluir o microfone na
            trilha de voz
          </label>
          <button type="button" className="botao-conta botao-conta--principal" onClick={() => void ligar()}>
            <Radio aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            Ligar a Live local
          </button>
        </div>
      )}
      {fase === "ligando" && <p role="status">Ligando o transmissor ao receptor…</p>}
      {fase === "ligada" && (
        <>
          <div className="diagnostico__medidor">
            <label htmlFor={`${id}-live`}>Recebido na trilha da Live</label>
            <meter id={`${id}-live`} min={0} max={1} value={Math.min(1, (leitura?.live ?? 0) * 4)} />
            <span aria-live="off">{dB(leitura?.live ?? 0)}</span>
          </div>
          {leitura?.voz !== null && leitura?.voz !== undefined && (
            <div className="diagnostico__medidor">
              <label htmlFor={`${id}-voz`}>Recebido na trilha de voz (microfone)</label>
              <meter id={`${id}-voz`} min={0} max={1} value={Math.min(1, leitura.voz * 4)} />
              <span aria-live="off">{dB(leitura.voz)}</span>
            </div>
          )}
          {leitura && (
            <p className="diagnostico__nota" aria-live="off">
              Blocos do Rust: {leitura.ponte.recebidos} recebidos, {leitura.ponte.perdidos} perdidos · Atraso até a tela:{" "}
              {Math.round(leitura.ponte.atrasoMs)} ms · Faltas na trilha: {leitura.ponte.faltas} (
              {Math.round(leitura.ponte.faltaMs)} ms, a maior {Math.round(leitura.ponte.maiorFaltaMs)} ms), descartes: {leitura.ponte.descartes} ·
              Buffer do WebRTC: {leitura.bufferMs === null ? "—" : `${Math.round(leitura.bufferMs)} ms`}, pacotes perdidos:{" "}
              {leitura.perdidosRtp ?? "—"}
            </p>
          )}
          <div className="diagnostico__acoes">
            <button type="button" className="botao-conta" onClick={desligar}>
              <Square aria-hidden="true" focusable="false" size={14} strokeWidth={2} />
              Desligar a Live local
            </button>
          </div>
        </>
      )}
    </div>
  );
}
