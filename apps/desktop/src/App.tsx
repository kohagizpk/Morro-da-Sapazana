import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import FormularioLogin from "./componentes/FormularioLogin";
import TelaEntrada from "./componentes/TelaEntrada";
import { aplicarTema, lerTemaSalvo, salvarTema, type Tema } from "./tema";

const TITULO = "Morro da Sapazana";

export default function App() {
  const [erro, setErro] = useState<string | null>(null);
  const [tema, setTema] = useState<Tema>(lerTemaSalvo);

  useEffect(() => {
    try {
      getCurrentWindow()
        .setTitle(TITULO)
        .catch((motivo: unknown) => setErro(String(motivo)));
    } catch (motivo: unknown) {
      // Acontece, por exemplo, ao abrir a página num navegador comum, fora do Tauri.
      setErro(String(motivo));
    }
  }, []);

  function mudarTema(novo: Tema) {
    setTema(novo);
    aplicarTema(novo);
    salvarTema(novo);
  }

  return (
    <TelaEntrada
      titulo="De volta ao Morro"
      subtitulo="Entre para conversar com a sua galera."
      tema={tema}
      aoMudarTema={mudarTema}
      aviso={
        erro && (
          <p role="alert" className="aviso-erro">
            Não foi possível definir o título da janela: {erro}
          </p>
        )
      }
    >
      <FormularioLogin />
    </TelaEntrada>
  );
}
