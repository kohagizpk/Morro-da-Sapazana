import { Moon, Sun } from "lucide-react";
import type { Tema } from "../tema";

interface Props {
  tema: Tema;
  aoMudar: (tema: Tema) => void;
}

const OPCOES = [
  { valor: "escuro", rotulo: "Escuro", Icone: Moon },
  { valor: "claro", rotulo: "Claro", Icone: Sun },
] as const;

// Dois botões de verdade: Tab chega neles; Enter e Espaço ativam.
// aria-pressed informa aos leitores de tela qual está ligado.
export default function SeletorTema({ tema, aoMudar }: Props) {
  return (
    <div className="seletor-tema" role="group" aria-label="Tema">
      {OPCOES.map(({ valor, rotulo, Icone }) => (
        <button
          key={valor}
          type="button"
          className="seletor-tema__botao"
          aria-pressed={tema === valor}
          onClick={() => aoMudar(valor)}
        >
          <Icone aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          {rotulo}
        </button>
      ))}
    </div>
  );
}
