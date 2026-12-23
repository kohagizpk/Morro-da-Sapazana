// 2.2d · Preferências de áudio da chamada e avisos do sistema, lembradas só neste computador
// (localStorage da WebView). Nada disso vai para o servidor.
import { ALTURAS_DA_LIVE, FPS_DA_LIVE, NIVEIS_RUIDO, type AlturaDaLive, type FpsDaLive, type NivelRuido } from "./chamada.ts";

const CHAVE = "sapazana.chamada";

export interface PreferenciasChamada {
  // null: o padrão do sistema.
  microfone: string | null;
  saida: string | null;
  ruido: NivelRuido;
  // Volume da Soundboard, de 0 a 1.
  volumeSons: number;
  // Qualidade e quadros por segundo da Live.
  liveAltura: AlturaDaLive;
  liveFps: FpsDaLive;
  // Aviso do sistema quando chega mensagem (avisos.ts).
  avisos: boolean;
}

export const PADRAO: PreferenciasChamada = { microfone: null, saida: null, ruido: "baixa", volumeSons: 1, liveAltura: 1080, liveFps: 30, avisos: false };

export function lerPreferencias(): PreferenciasChamada {
  try {
    const bruto: unknown = JSON.parse(window.localStorage.getItem(CHAVE) ?? "null");
    if (typeof bruto !== "object" || bruto === null) return PADRAO;
    const { microfone, saida, ruido, volumeSons, liveAltura, liveFps, avisos } = bruto as Record<string, unknown>;
    return {
      microfone: typeof microfone === "string" ? microfone : null,
      saida: typeof saida === "string" ? saida : null,
      // Versões até 0.1.5 guardavam ligado/desligado.
      ruido:
        ruido === false ? "desligada" : NIVEIS_RUIDO.includes(ruido as NivelRuido) ? (ruido as NivelRuido) : "baixa",
      volumeSons: typeof volumeSons === "number" && volumeSons >= 0 && volumeSons <= 1 ? volumeSons : 1,
      liveAltura: ALTURAS_DA_LIVE.includes(liveAltura as AlturaDaLive) ? (liveAltura as AlturaDaLive) : 1080,
      liveFps: FPS_DA_LIVE.includes(liveFps as FpsDaLive) ? (liveFps as FpsDaLive) : 30,
      avisos: avisos === true,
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
