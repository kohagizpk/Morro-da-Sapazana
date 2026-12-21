import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { VOLUME_MAXIMO } from "../chamada";

export interface PosicaoMenu {
  x: number;
  y: number;
  origem: HTMLElement;
}

// Posição do menu a partir do clique direito. Pela tecla de menu do teclado não
// há posição do mouse: o menu abre ao lado do elemento.
export function posicaoDoMenu(evento: MouseEvent<HTMLElement>): PosicaoMenu {
  const origem = evento.currentTarget;
  const caixa = origem.getBoundingClientRect();
  const peloTeclado = evento.clientX === 0 && evento.clientY === 0;
  return { origem, x: peloTeclado ? caixa.left + 8 : evento.clientX, y: peloTeclado ? caixa.bottom : evento.clientY };
}

export interface ItemMenu {
  rotulo: string;
  icone?: ReactNode;
  agir: () => void;
  perigo?: boolean;
  // Slider direto no menu (0 a 1), no lugar do botão. Não fecha o menu.
  volume?: { valor: number; aoMudar: (valor: number) => void };
}

function ItemVolume({ item }: { item: ItemMenu & { volume: NonNullable<ItemMenu["volume"]> } }) {
  const [valor, setValor] = useState(item.volume.valor);
  return (
    <label className="menu-contexto__volume">
      <span>
        {item.icone}
        {item.rotulo}: {Math.round(valor * 100)}%
      </span>
      <input
        type="range"
        min={0}
        max={VOLUME_MAXIMO * 100}
        step={5}
        value={Math.round(valor * 100)}
        onChange={(e) => {
          const v = Number(e.target.value) / 100;
          setValor(v);
          item.volume.aoMudar(v);
        }}
      />
    </label>
  );
}

// Menu do botão direito, como no Discord. Fecha ao clicar fora, com Escape ou
// ao escolher; setas sobem e descem entre as opções.
export default function MenuContexto({
  x,
  y,
  rotulo,
  itens,
  fechar,
}: {
  x: number;
  y: number;
  rotulo: string;
  itens: ItemMenu[];
  fechar: (devolverFoco?: boolean) => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [posicao, setPosicao] = useState({ x, y });
  useEffect(() => {
    const elemento = caixa.current;
    if (!elemento) return;
    // Não deixa o menu sair da janela.
    const { width, height } = elemento.getBoundingClientRect();
    setPosicao({ x: Math.min(x, window.innerWidth - width - 8), y: Math.min(y, window.innerHeight - height - 8) });
    elemento.querySelector<HTMLElement>("[role=menuitem], input")?.focus();
  }, [x, y]);

  function aoTecla(evento: KeyboardEvent<HTMLDivElement>) {
    const opcoes = [...(caixa.current?.querySelectorAll<HTMLElement>("[role=menuitem], input") ?? [])];
    const atual = opcoes.indexOf(document.activeElement as HTMLElement);
    if (evento.key === "Escape" || evento.key === "Tab") {
      evento.preventDefault();
      fechar();
    } else if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      const passo = evento.key === "ArrowDown" ? 1 : -1;
      opcoes[(atual + passo + opcoes.length) % opcoes.length]?.focus();
    }
  }

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: o fundo só fecha o menu; Esc faz o mesmo pelo teclado. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Esc fecha o menu. */}
      <div className="menu-contexto__fundo" onClick={() => fechar(false)} onContextMenu={(evento) => { evento.preventDefault(); fechar(false); }} />
      <div ref={caixa} className="menu-contexto" role="menu" aria-label={rotulo} style={{ left: posicao.x, top: posicao.y }} onKeyDown={aoTecla}>
        {itens.map((item) =>
          item.volume ? (
            <ItemVolume key={item.rotulo} item={{ ...item, volume: item.volume }} />
          ) : (
          <button key={item.rotulo} type="button" role="menuitem" className={item.perigo ? "menu-contexto__item menu-contexto__item--perigo" : "menu-contexto__item"}
            onClick={() => { fechar(false); item.agir(); }}>
            {item.icone}
            {item.rotulo}
          </button>
          ),
        )}
      </div>
    </>
  );
}
