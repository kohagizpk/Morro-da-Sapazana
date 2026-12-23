// Como no Discord: há quanto tempo a chamada está aberta e o status dela
// (texto curto com emoji, que quem está na chamada pode mudar).
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Smile } from "lucide-react";
import { STATUS_CHAMADA_MAXIMO } from "@sapazana/shared";
import PainelEmoji from "./PainelEmoji";

export function duracao(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const horas = Math.floor(total / 3600);
  const minutos = Math.floor(total / 60) % 60;
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${horas > 0 ? `${horas}:${dois(minutos)}` : minutos}:${dois(total % 60)}`;
}

export function Cronometro({ desde }: { desde: number }) {
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => {
    const relogio = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(relogio);
  }, []);
  return <span className="chamada__tempo">{duracao(agora - desde)}</span>;
}

export function JanelaStatusDaChamada({ atual, aoSalvar, fechar }: { atual: string; aoSalvar: (texto: string) => void; fechar: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [texto, setTexto] = useState(atual);
  const [emojis, setEmojis] = useState(false);

  useEffect(() => {
    const dialogo = caixa.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    aoSalvar(texto.trim());
    fechar();
  }

  return (
    <dialog ref={caixa} className="convites" aria-labelledby="titulo-status-chamada"
      onCancel={(evento) => { evento.preventDefault(); fechar(); }}>
      <form onSubmit={enviar}>
        <h2 id="titulo-status-chamada">Status da chamada</h2>
        <label htmlFor="status-chamada" style={{ marginTop: 16 }}>O que está rolando?</label>
        <input id="status-chamada" type="text" autoComplete="off" value={texto} maxLength={STATUS_CHAMADA_MAXIMO}
          onChange={(evento) => setTexto(evento.target.value)} />
        <div className="servidores__acoes">
          <button type="button" className="botao-conta" aria-expanded={emojis} onClick={() => setEmojis(!emojis)}>
            <Smile aria-hidden="true" focusable="false" size={16} />
            Emojis
          </button>
          <button type="submit" className="botao-conta botao-conta--principal">Salvar</button>
          <button type="button" className="botao-conta" onClick={fechar}>Cancelar</button>
        </div>
      </form>
      {/* Fora do form: Enter na busca de emojis não salva o status. */}
      {emojis && (
        <PainelEmoji titulo="Emojis" fechar={() => setEmojis(false)}
          aoEscolher={(emoji) => setTexto((antes) => (antes.length + emoji.length > STATUS_CHAMADA_MAXIMO ? antes : antes + emoji))} />
      )}
    </dialog>
  );
}
