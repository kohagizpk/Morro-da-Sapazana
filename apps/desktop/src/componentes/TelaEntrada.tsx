import type { ReactNode } from "react";
import type { Tema } from "../tema";
import PainelArte from "./PainelArte";
import SeletorTema from "./SeletorTema";

interface Props {
  titulo: string;
  subtitulo: string;
  tema: Tema;
  aoMudarTema: (tema: Tema) => void;
  // Área reutilizável: aqui entra o formulário de login ou de cadastro.
  children?: ReactNode;
  // Escondida sem desmontar (o diagnóstico de desenvolvimento usa isto).
  oculta?: boolean;
}

export default function TelaEntrada({ titulo, subtitulo, tema, aoMudarTema, children, oculta = false }: Props) {
  return (
    <div className="tela" hidden={oculta} style={oculta ? { display: "none" } : undefined}>
      <PainelArte />

      <main className="conteudo">
        <header className="conteudo__topo">
          <SeletorTema tema={tema} aoMudar={aoMudarTema} />
        </header>

        <div className="conteudo__centro">
          <section className="conteudo__coluna" aria-labelledby="titulo-tela">
            <h1 id="titulo-tela" className="conteudo__titulo">
              {titulo}
            </h1>
            <p className="conteudo__subtitulo">{subtitulo}</p>
            {children}
          </section>
        </div>
      </main>
    </div>
  );
}
