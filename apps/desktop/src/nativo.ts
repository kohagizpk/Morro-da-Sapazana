// Ponte do app Electron do Linux (electron/preload.js). Fora dele não existe.
export interface Nativo {
  listar(): Promise<unknown>;
  transmitir(opcao: number, aoQuadro: (dados: ArrayBuffer) => void): Promise<void>;
  parar(): Promise<void>;
}

export const nativo = (globalThis as { sapazanaNativo?: Nativo }).sapazanaNativo;

// Ponte do app Electron (Linux e Windows) para a atualização com um clique.
// modo "pasta" e "instalador": um clique troca a versão; "pacote": pelo sistema; "manual": baixar.
export interface AppElectron {
  verificarAtualizacao(): Promise<{ atual: string; nova: string; modo: "pasta" | "instalador" | "pacote" | "manual" } | null>;
  instalarAtualizacao(aoProgresso: (porcento: number | null) => void): Promise<void>;
  // Só no Windows, da versão 0.3.4 em diante: telas e janelas para a Live.
  listarTelas?(tipo: "screen" | "window"): Promise<TelaParaLive[]>;
  escolherTela?(id: string): Promise<void>;
}

export interface TelaParaLive {
  id: string;
  nome: string;
  previa: Uint8Array<ArrayBuffer> | null;
}

export const appElectron = (globalThis as { sapazanaApp?: AppElectron }).sapazanaApp;
