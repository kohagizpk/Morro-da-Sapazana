import { useState, type ReactNode } from "react";
import "./imagens.css";

// Foto vinda do servidor, com a versão padrão (a inicial ou a arte) quando não
// existe ou não carrega. Decorativa: o nome da pessoa já está ao lado.
export default function Foto({ url, className, fallback }: { url: string | null; className: string; fallback: ReactNode }) {
  const [semFoto, setSemFoto] = useState<string | null>(null);
  if (url === null || semFoto === url) return <>{fallback}</>;
  return <img className={className} src={url} alt="" decoding="async" draggable={false} onError={() => setSemFoto(url)} />;
}
