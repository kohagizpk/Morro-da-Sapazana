// Administração do servidor no app: quem é dono, admin, silenciado ou ensurdecido, e o
// que cada cargo pode fazer. A lista vem do servidor e se atualiza a cada aviso.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Moderacao } from "./api";
import type { GerenciadorSessao } from "./sessao";

export type AcoesModeracao = Pick<GerenciadorSessao, "lerModeracao" | "assinar" | "revisaoModeracao">;

// 0 membro, 1 admin, 2 dono.
export function papelNo(moderacao: Moderacao | null, id: string): 0 | 1 | 2 {
  if (moderacao === null) return 0;
  return moderacao.owner === id ? 2 : moderacao.admins.has(id) ? 1 : 0;
}

// Admin e dono agem só sobre quem está abaixo deles (e nunca sobre si mesmos).
export const podeAgirSobre = (moderacao: Moderacao | null, eu: string, alvo: string): boolean =>
  eu !== alvo && papelNo(moderacao, eu) >= 1 && papelNo(moderacao, eu) > papelNo(moderacao, alvo);

// "" lê nada (sem servidor). Relê a cada aviso de mudança do servidor.
export function useModeracao(serverId: string, acoes: AcoesModeracao): Moderacao | null {
  const revisao = useSyncExternalStore(acoes.assinar, acoes.revisaoModeracao);
  const [lido, setLido] = useState<{ serverId: string; moderacao: Moderacao } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: "revisao" só pede uma nova leitura.
  useEffect(() => {
    if (serverId === "") return;
    const controle = new AbortController();
    void acoes.lerModeracao(serverId, controle.signal).then((resultado) => {
      if (resultado?.ok) setLido({ serverId, moderacao: resultado.moderacao });
    });
    return () => controle.abort();
  }, [acoes, serverId, revisao]);
  return lido?.serverId === serverId ? lido.moderacao : null;
}
