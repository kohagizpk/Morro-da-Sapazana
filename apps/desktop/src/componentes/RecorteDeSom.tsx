// Escolha do trecho de um áudio (ou do áudio de um vídeo) para a Soundboard: onda, início, fim e "ouvir".
import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Square } from "lucide-react";
import { ajustarTrecho, picos } from "../cortarAudio.ts";

const BARRAS = 120;
const segundos = (s: number) => `${s.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;

export default function RecorteDeSom({ buffer, ini, fim, aoMudar }: { buffer: AudioBuffer; ini: number; fim: number; aoMudar: (ini: number, fim: number) => void }) {
  const tela = useRef<HTMLCanvasElement>(null);
  const [tocando, setTocando] = useState(false);
  const parar = useRef<(() => void) | null>(null);
  const onda = useMemo(() => picos(buffer.getChannelData(0), BARRAS), [buffer]);

  useEffect(() => {
    const c = tela.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    g.clearRect(0, 0, c.width, c.height);
    // A cor vem do tema (CSS "color" do canvas).
    g.fillStyle = getComputedStyle(c).color;
    const largura = c.width / BARRAS;
    for (let i = 0; i < BARRAS; i++) {
      const dentro = (i + 0.5) / BARRAS >= ini / buffer.duration && (i + 0.5) / BARRAS <= fim / buffer.duration;
      g.globalAlpha = dentro ? 1 : 0.25;
      const h = Math.max(2, (onda[i] ?? 0) * c.height);
      g.fillRect(i * largura + 0.5, (c.height - h) / 2, Math.max(1, largura - 1), h);
    }
  }, [onda, ini, fim, buffer.duration]);

  // Sair da tela ou mudar o trecho para o som que está tocando.
  useEffect(() => () => parar.current?.(), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: mudar o trecho interrompe a prévia.
  useEffect(() => parar.current?.(), [ini, fim]);

  function ouvir() {
    if (tocando) return parar.current?.();
    const contexto = new AudioContext();
    const fonte = contexto.createBufferSource();
    fonte.buffer = buffer;
    fonte.connect(contexto.destination);
    const fechar = () => {
      fonte.onended = null;
      try {
        fonte.stop();
      } catch {
        // já tinha parado
      }
      void contexto.close();
      parar.current = null;
      setTocando(false);
    };
    fonte.onended = fechar;
    parar.current = fechar;
    fonte.start(0, ini, fim - ini);
    setTocando(true);
  }

  const mudar = (qual: "ini" | "fim", valor: number) => {
    const [i, f] = ajustarTrecho(buffer.duration, qual === "ini" ? valor : ini, qual === "fim" ? valor : fim, qual);
    aoMudar(i, f);
  };

  return (
    <div className="sons__recorte">
      <canvas ref={tela} className="sons__onda" width={480} height={64} role="img" aria-label="Onda do áudio" />
      <label className="sons__inicio">
        <span>
          Início: <span data-nao-traduzir>{segundos(ini)}</span>
        </span>
        <input type="range" min={0} max={buffer.duration} step={0.05} value={ini} onChange={(e) => mudar("ini", Number(e.target.value))} />
      </label>
      <label className="sons__inicio">
        <span>
          Fim: <span data-nao-traduzir>{segundos(fim)}</span>
        </span>
        <input type="range" min={0} max={buffer.duration} step={0.05} value={fim} onChange={(e) => mudar("fim", Number(e.target.value))} />
      </label>
      <div className="sons__linha">
        <button type="button" className="botao-conta" onClick={ouvir}>
          {tocando ? <Square aria-hidden="true" focusable="false" size={14} /> : <Play aria-hidden="true" focusable="false" size={14} />}
          {tocando ? "Parar" : "Ouvir o trecho"}
        </button>
        <span className="chamada__nota" data-nao-traduzir>
          {segundos(fim - ini)}
        </span>
      </div>
    </div>
  );
}
