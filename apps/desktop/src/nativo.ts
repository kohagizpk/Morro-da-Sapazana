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
}

export const appElectron = (globalThis as { sapazanaApp?: AppElectron }).sapazanaApp;
