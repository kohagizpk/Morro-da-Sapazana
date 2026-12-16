// Acesso discreto ao "Diagnóstico de mídia" na entrada (1.1e.1).
// Só aparece em desenvolvimento e dentro do Tauri: num navegador comum (por
// exemplo, abrindo o Vite direto) o botão não aparece.
import { useEffect, useRef } from "react";
import { isTauri } from "@tauri-apps/api/core";
import "./diagnostico.css";

interface Props {
  aoAbrir: () => void;
  // Quantas vezes a pessoa voltou do diagnóstico. Quando muda, o foco
  // retorna a este botão. Ao montar de novo (por exemplo, depois de sair da
  // conta) não rouba o foco do formulário.
  retornos: number;
}

export default function AtalhoDiagnostico({ aoAbrir, retornos }: Props) {
  const botao = useRef<HTMLButtonElement>(null);
  const ultimoRetorno = useRef(retornos);

  useEffect(() => {
    if (retornos === ultimoRetorno.current) return;
    ultimoRetorno.current = retornos;
    botao.current?.focus();
  }, [retornos]);

  if (!isTauri()) return null;

  return (
    <p className="diagnostico-atalho">
      <button type="button" ref={botao} className="diagnostico-atalho__botao" onClick={aoAbrir}>
        Diagnóstico de mídia
      </button>
      <span className="diagnostico-atalho__selo">{import.meta.env.DEV ? "desenvolvimento" : "teste"}</span>
    </p>
  );
}
