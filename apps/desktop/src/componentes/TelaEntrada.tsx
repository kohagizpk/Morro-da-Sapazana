import type { ReactNode } from "react";
import type { Tema } from "../tema";
import PainelArte from "./PainelArte";
import SeletorTema from "./SeletorTema";

interface Props {
  titulo: string;
  subtitulo: string;
  tema: Tema;
  aoMudarTema: (tema: Tema) => void;
  // Aviso exibido acima do conteúdo (por exemplo, erro ao definir o título).
  aviso?: ReactNode;
  // Área reutilizável: aqui entra o formulário de login ou de cadastro.
  children?: ReactNode;
}

export default function TelaEntrada({ titulo, subtitulo, tema, aoMudarTema, aviso, children }: Props) {
  return (
    <div className="tela">
      <PainelArte />

      <main className="conteudo">
        <header className="conteudo__topo">
          <SeletorTema tema={tema} aoMudar={aoMudarTema} />
        </header>

        <div className="conteudo__centro">
          <section className="conteudo__coluna" aria-labelledby="titulo-tela">
            {aviso}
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
