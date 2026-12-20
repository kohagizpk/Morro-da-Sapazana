import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface OpcaoDeSelecao {
  valor: string;
  rotulo: string;
}

interface Props {
  valor: string;
  opcoes: readonly OpcaoDeSelecao[];
  aoMudar: (valor: string) => void;
  id?: string;
  // Quem dá nome à caixa: o id de um texto da tela, ou um rótulo direto.
  rotuloDe?: string;
  rotulo?: string;
}

// Caixa de seleção do próprio app: a do navegador sai clara no Linux mesmo com o
// tema escuro. Teclado: setas, Home/End, Enter ou Espaço escolhem, Esc fecha.
export default function Selecao({ valor, opcoes, aoMudar, id, rotuloDe, rotulo }: Props) {
  const lista = useId();
  const [aberta, setAberta] = useState(false);
  const [destaque, setDestaque] = useState(0);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const atual = opcoes.find((o) => o.valor === valor) ?? opcoes[0];

  useEffect(() => {
    if (!aberta) return;
    const fora = (e: MouseEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAberta(false);
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberta]);

  // A opção em destaque sempre fica à vista na lista.
  // biome-ignore lint/correctness/useExhaustiveDependencies: roda de novo quando o destaque muda.
  useEffect(() => {
    if (aberta) raiz.current?.querySelector('[data-destaque="true"]')?.scrollIntoView({ block: "nearest" });
  }, [aberta, destaque]);

  function abrir() {
    setDestaque(Math.max(0, opcoes.findIndex((o) => o.valor === valor)));
    setAberta(true);
  }

  function escolher(i: number) {
    const opcao = opcoes[i];
    setAberta(false);
    botao.current?.focus();
    if (opcao && opcao.valor !== valor) aoMudar(opcao.valor);
  }

  function aoTecla(e: KeyboardEvent<HTMLButtonElement>) {
    const ultima = opcoes.length - 1;
    if (e.key === "Escape" && aberta) {
      e.preventDefault();
      e.stopPropagation();
      setAberta(false);
      return;
    }
    if (!aberta) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        abrir();
      }
      return;
    }
    const mover = { ArrowDown: Math.min(ultima, destaque + 1), ArrowUp: Math.max(0, destaque - 1), Home: 0, End: ultima }[e.key];
    if (mover !== undefined) {
      e.preventDefault();
      setDestaque(mover);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      escolher(destaque);
    } else if (e.key === "Tab") {
      setAberta(false);
    }
  }

  return (
    <div className="selecao" ref={raiz}>
      <button
        ref={botao}
        id={id}
        type="button"
        className="selecao__botao"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={aberta}
        aria-controls={lista}
        aria-labelledby={rotuloDe}
        aria-label={rotuloDe ? undefined : rotulo}
        onClick={() => (aberta ? setAberta(false) : abrir())}
        onKeyDown={aoTecla}
      >
        <span className="selecao__texto">{atual?.rotulo}</span>
        <ChevronDown aria-hidden="true" focusable="false" size={16} />
      </button>
      {aberta && (
        <div id={lista} className="selecao__lista" role="listbox" aria-labelledby={rotuloDe} aria-label={rotuloDe ? undefined : rotulo}>
          {opcoes.map((o, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: o teclado é tratado pelo botão da caixa (aria-activedescendant não precisa de foco aqui).
            <div
              key={o.valor}
              role="option"
              tabIndex={-1}
              aria-selected={o.valor === valor}
              data-destaque={i === destaque}
              className="selecao__opcao"
              onMouseEnter={() => setDestaque(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => escolher(i)}
            >
              <span>{o.rotulo}</span>
              {o.valor === valor && <Check aria-hidden="true" focusable="false" size={14} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
