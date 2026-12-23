import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Fontes locais (sem internet): só o alfabeto latino e só os pesos usados.
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/barlow-condensed/latin-900-italic.css";
import App from "./App";
import AvisoAtualizacao from "./componentes/AvisoAtualizacao";
import AvisoVersaoNova from "./componentes/AvisoVersaoNova";
import { aplicarTema, lerTemaSalvo } from "./tema";
import { iniciarTraducaoDoDom } from "./traducaoDoDom";
import "./index.css";

// Aplica o tema salvo antes do primeiro desenho, para a tela não piscar.
aplicarTema(lerTemaSalvo());

const raiz = document.getElementById("root");

if (!raiz) {
  throw new Error('Elemento "#root" não encontrado em index.html.');
}

iniciarTraducaoDoDom();

createRoot(raiz).render(
  <StrictMode>
    <AvisoVersaoNova>
      <App />
    </AvisoVersaoNova>
    <AvisoAtualizacao />
  </StrictMode>,
);
