import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import FormularioCredenciais, { TELAS, type Modo } from "./componentes/FormularioCredenciais";
import TelaEntrada from "./componentes/TelaEntrada";
import { aplicarTema, lerTemaSalvo, salvarTema, type Tema } from "./tema";

const TITULO = "Morro da Sapazana";

export default function App() {
  const [erro, setErro] = useState<string | null>(null);
  const [tema, setTema] = useState<Tema>(lerTemaSalvo);
  // Sempre abre no login. A troca de tela fica só na memória (nada é salvo).
  const [modo, setModo] = useState<Modo>("login");
  const [trocouDeTela, setTrocouDeTela] = useState(false);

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

  function trocarDeTela() {
    setModo((atual) => (atual === "login" ? "cadastro" : "login"));
    setTrocouDeTela(true);
  }

  return (
    <TelaEntrada
      titulo={TELAS[modo].titulo}
      subtitulo={TELAS[modo].subtitulo}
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
      {/* key={modo}: cada troca de tela cria um formulário novo e limpo. */}
      <FormularioCredenciais
        key={modo}
        modo={modo}
        aoTrocarModo={trocarDeTela}
        focarAoAbrir={trocouDeTela}
      />
    </TelaEntrada>
  );
}
