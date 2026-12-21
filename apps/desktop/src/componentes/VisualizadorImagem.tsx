// Imagem enviada no chat, grande dentro do app: roda do mouse ou +/- dão zoom,
// arrastar move, duplo clique alterna 1x e 3x, Esc ou clicar fora fecha.
import { type PointerEvent, type WheelEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, X } from "lucide-react";

const MAXIMO = 8;
const limitar = (v: number) => Math.min(MAXIMO, Math.max(1, v));

export default function VisualizadorImagem({ url, nome, fechar }: { url: string; nome: string; fechar: () => void }) {
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const arrasto = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [fechar]);

  function mudarZoom(novo: number) {
    const z = limitar(novo);
    setZoom(z);
    if (z === 1) setPos({ x: 0, y: 0 });
  }

  function aoPressionar(e: PointerEvent<HTMLImageElement>) {
    if (zoom === 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    arrasto.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
  }
  function aoMover(e: PointerEvent<HTMLImageElement>) {
    const a = arrasto.current;
    if (a) setPos({ x: a.px + e.clientX - a.x, y: a.py + e.clientY - a.y });
  }

  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc fecha (ouvinte no document); o clique é só um atalho do mouse.
    // biome-ignore lint/a11y/noStaticElementInteractions: o diálogo tem role; o clique fora é só um atalho do mouse.
    <div className="visualizador" role="dialog" aria-modal="true" aria-label={`Imagem: ${nome}`} onClick={fechar}>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: o clique só impede de fechar o visualizador. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: idem. */}
      <div className="visualizador__barra" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="visualizador__botao" aria-label="Diminuir o zoom" onClick={() => mudarZoom(zoom / 1.5)} disabled={zoom === 1}>
          <Minus aria-hidden="true" size={18} />
        </button>
        <span aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button type="button" className="visualizador__botao" aria-label="Aumentar o zoom" onClick={() => mudarZoom(zoom * 1.5)} disabled={zoom === MAXIMO}>
          <Plus aria-hidden="true" size={18} />
        </button>
        <button type="button" className="visualizador__botao" aria-label="Fechar" onClick={fechar}>
          <X aria-hidden="true" size={18} />
        </button>
      </div>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: o clique alterna o zoom; os botões da barra fazem o mesmo pelo teclado. */}
      <img
        className="visualizador__imagem"
        src={url}
        alt={nome}
        draggable={false}
        style={{ transform: `translate(${pos.x}px, ${pos.y}px) scale(${zoom})`, cursor: zoom === 1 ? "zoom-in" : "grab" }}
        onClick={(e) => {
          e.stopPropagation();
          if (zoom === 1) mudarZoom(2);
        }}
        onDoubleClick={() => mudarZoom(zoom === 1 ? 3 : 1)}
        onWheel={(e: WheelEvent<HTMLImageElement>) => mudarZoom(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2))}
        onPointerDown={aoPressionar}
        onPointerMove={aoMover}
        onPointerUp={() => {
          arrasto.current = null;
        }}
      />
    </div>,
    document.body,
  );
}
