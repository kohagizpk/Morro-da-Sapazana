// 2.2d · Preferências de áudio da chamada, lembradas só neste computador
// (localStorage da WebView). Nada disso vai para o servidor.
import { NIVEIS_RUIDO, type NivelRuido } from "./chamada.ts";

const CHAVE = "sapazana.chamada";

export interface PreferenciasChamada {
  // null: o padrão do sistema.
  microfone: string | null;
  saida: string | null;
  ruido: NivelRuido;
}

export const PADRAO: PreferenciasChamada = { microfone: null, saida: null, ruido: "baixa" };

export function lerPreferencias(): PreferenciasChamada {
  try {
    const bruto: unknown = JSON.parse(window.localStorage.getItem(CHAVE) ?? "null");
    if (typeof bruto !== "object" || bruto === null) return PADRAO;
    const { microfone, saida, ruido } = bruto as Record<string, unknown>;
    return {
      microfone: typeof microfone === "string" ? microfone : null,
      saida: typeof saida === "string" ? saida : null,
      // Versões até 0.1.5 guardavam ligado/desligado.
      ruido:
        ruido === false ? "desligada" : NIVEIS_RUIDO.includes(ruido as NivelRuido) ? (ruido as NivelRuido) : "baixa",
    };
  } catch {
    return PADRAO;
  }
}

export function guardarPreferencias(parcial: Partial<PreferenciasChamada>): PreferenciasChamada {
  const novas = { ...lerPreferencias(), ...parcial };
  try {
    window.localStorage.setItem(CHAVE, JSON.stringify(novas));
  } catch {
    // Sem armazenamento: vale só nesta sessão.
  }
  return novas;
}
