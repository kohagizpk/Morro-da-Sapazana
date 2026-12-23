// Janelas de administração do servidor: quem está banido (admin e dono) e apagar
// o servidor (só o dono, digitando o nome).
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PessoaAmizade, Servidor } from "../api";
import type { GerenciadorSessao } from "../sessao";

export type AcoesBanidos = Pick<GerenciadorSessao, "listarBanidos" | "mudarBanimento">;

export function JanelaBanidos({ servidor, acoes, fechar }: { servidor: Servidor; acoes: AcoesBanidos; fechar: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [pessoas, setPessoas] = useState<PessoaAmizade[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    const dialogo = caixa.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);
  useEffect(() => {
    const controle = new AbortController();
    void acoes.listarBanidos(servidor.id, controle.signal).then((r) => {
      if (controle.signal.aborted) return;
      if (r?.ok) setPessoas(r.pessoas);
      else setFalhou(true);
    });
    return () => controle.abort();
  }, [acoes, servidor.id]);
  async function desbanir(id: string) {
    setEnviando(true);
    const r = await acoes.mudarBanimento(servidor.id, id, false);
    setEnviando(false);
    setFalhou(!r?.ok);
    if (r?.ok) setPessoas((atual) => atual?.filter((p) => p.id !== id) ?? null);
  }
  return (
    <dialog ref={caixa} className="convites" aria-labelledby="titulo-banidos" onCancel={(e) => { e.preventDefault(); fechar(); }}>
      <header>
        <h2 id="titulo-banidos">Pessoas banidas</h2>
        <button type="button" className="convites-fechar" onClick={fechar}>Fechar</button>
      </header>
      <strong className="convites-servidor">{servidor.name}</strong>
      <p>Nenhum convite deste servidor funciona para quem está nesta lista.</p>
      {falhou && <p role="alert">Não foi possível fazer isso agora. Tente de novo.</p>}
      {pessoas === null ? !falhou && <p role="status">Carregando…</p> : pessoas.length === 0 ? <p role="status">Ninguém está banido.</p> : (
        <ul>
          {pessoas.map((p) => (
            <li key={p.id} className="convites-linha">
              <span data-nao-traduzir>{p.displayName} (@{p.username})</span>
              <button type="button" className="botao-conta" disabled={enviando} aria-label={`Desbanir @${p.username}`} onClick={() => void desbanir(p.id)}>Desbanir</button>
            </li>
          ))}
        </ul>
      )}
    </dialog>
  );
}

export function JanelaApagarServidor({ servidor, aoApagar, fechar }: {
  servidor: Servidor;
  // null em sucesso; senão, o aviso para a pessoa.
  aoApagar: () => Promise<string | null>;
  fechar: () => void;
}) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    const dialogo = caixa.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);
  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (enviando || nome.trim() !== servidor.name.trim()) return;
    setEnviando(true);
    const aviso = await aoApagar();
    setEnviando(false);
    if (aviso === null) fechar();
    else setErro(aviso);
  }
  return (
    <dialog ref={caixa} className="convites" aria-labelledby="titulo-apagar-servidor"
      onCancel={(e) => { e.preventDefault(); if (!enviando) fechar(); }}>
      <form onSubmit={enviar}>
        <h2 id="titulo-apagar-servidor">Apagar servidor</h2>
        <p>Apaga para todo mundo os canais, as mensagens, os sons e os convites. Não dá para desfazer.</p>
        <label htmlFor="nome-apagar-servidor" style={{ marginTop: 16 }}>Para confirmar, digite o nome do servidor:</label>
        <strong className="convites-servidor" style={{ userSelect: "text" }}>{servidor.name}</strong>
        <input id="nome-apagar-servidor" autoComplete="off" spellCheck={false} value={nome} readOnly={enviando} onChange={(e) => setNome(e.target.value)} />
        <p role="alert">{erro}</p>
        <div className="servidores__acoes">
          <button type="submit" className="botao-conta apagar" disabled={enviando || nome.trim() !== servidor.name.trim()}>{enviando ? "Apagando…" : "Apagar para sempre"}</button>
          <button type="button" className="botao-conta" disabled={enviando} onClick={fechar}>Cancelar</button>
        </div>
      </form>
    </dialog>
  );
}
