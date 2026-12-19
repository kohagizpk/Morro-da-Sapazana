// Ponte do app Electron do Linux (electron-linux/preload.js). Fora dele não existe.
export interface Nativo {
  listar(): Promise<unknown>;
  transmitir(opcao: number, aoQuadro: (dados: ArrayBuffer) => void): Promise<void>;
  parar(): Promise<void>;
}

export const nativo = (globalThis as { sapazanaNativo?: Nativo }).sapazanaNativo;
