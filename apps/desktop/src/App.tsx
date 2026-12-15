import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

const TITULO = "Morro da Sapazana";

export default function App() {
  const [erro, setErro] = useState<string | null>(null);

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

  return (
    <main className="min-h-screen">
      {erro && (
        <p role="alert" className="m-4 rounded bg-red-100 p-3 text-red-800">
          Não foi possível definir o título da janela: {erro}
        </p>
      )}
    </main>
  );
}
