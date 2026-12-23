// Bolinha vermelha de mensagens não lidas (como no Discord). As contagens vêm
// do gerenciador da sessão, por "<serverId ou dm>/<channelId>".
import { createContext, useContext } from "react";

export const NaoLidas = createContext<ReadonlyMap<string, number>>(new Map());

// chave: uma conversa. prefixo: a soma de várias (todas de um servidor, "dm/").
export default function Contagem({ chave, prefixo }: { chave?: string; prefixo?: string }) {
  const mapa = useContext(NaoLidas);
  let total = chave === undefined ? 0 : (mapa.get(chave) ?? 0);
  if (prefixo !== undefined) for (const [k, n] of mapa) if (k.startsWith(prefixo)) total += n;
  if (total === 0) return null;
  const marcado = [...mapa.keys()].some((k) => (chave !== undefined && k === `@${chave}`) || (prefixo !== undefined && k.startsWith(`@${prefixo}`)));
  return (
    <span className="nao-lidas">
      {marcado && <><span aria-hidden="true">@</span><span className="sr-only">Você foi marcado, </span></>}
      {total > 99 ? "99+" : total}
      <span className="sr-only">{total === 1 ? " mensagem não lida" : " mensagens não lidas"}</span>
    </span>
  );
}
