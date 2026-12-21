// Silenciar um servidor, um canal ou uma conversa privada: sem som nem contador.
// A lista vem do gerenciador da sessão e vale em todos os aparelhos da conta.
import { createContext, useContext } from "react";
import { Bell, BellOff } from "lucide-react";
import type { ItemMenu } from "./MenuContexto";

export const Silenciados = createContext<{ ids: ReadonlySet<string>; alternar: (id: string) => void }>({ ids: new Set(), alternar: () => {} });

// Item para os menus do botão direito. oQue: "servidor", "canal" ou "conversa".
export function useItemSilenciar(): (id: string, oQue: "servidor" | "canal" | "conversa") => ItemMenu {
  const { ids, alternar } = useContext(Silenciados);
  return (id, oQue) => itemSilenciar(ids, alternar, id, oQue);
}

export function itemSilenciar(ids: ReadonlySet<string>, alternar: (id: string) => void, id: string, oQue: "servidor" | "canal" | "conversa"): ItemMenu {
  const mudo = ids.has(id);
  const Icone = mudo ? Bell : BellOff;
  return { rotulo: mudo ? "Voltar a receber notificações" : `Silenciar ${oQue}`, icone: <Icone aria-hidden="true" focusable="false" size={16} />, agir: () => alternar(id) };
}

export function MarcaSilenciado({ id }: { id: string }) {
  return useContext(Silenciados).ids.has(id) ? <BellOff className="silenciado" role="img" aria-label="Silenciado" size={14} /> : null;
}

export function BotaoSilenciar({ id }: { id: string }) {
  const { ids, alternar } = useContext(Silenciados);
  const mudo = ids.has(id);
  const Icone = mudo ? BellOff : Bell;
  return (
    <button type="button" className="conversa__ferramenta" aria-pressed={mudo} aria-label="Silenciar esta conversa"
      title={mudo ? "Voltar a receber notificações" : "Silenciar esta conversa"} onClick={() => alternar(id)}>
      <Icone aria-hidden="true" focusable="false" size={17} />
    </button>
  );
}
