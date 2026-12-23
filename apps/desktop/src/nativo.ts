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

// Ponte do app de celular (apps/android). A resposta não importa: só enviamos.
interface AppCelular {
  postMessage(dados: string | ArrayBuffer): void;
}
export const appCelular = (globalThis as { sapazanaCelular?: AppCelular }).sapazanaCelular;

// O Android não baixa arquivos "blob:": o app recebe os dados e salva em Downloads.
export async function salvarNoCelular(arquivo: Blob, nome: string): Promise<void> {
  const dados = await arquivo.arrayBuffer();
  appCelular?.postMessage(JSON.stringify({ tipo: "salvar", nome, mime: arquivo.type }));
  appCelular?.postMessage(dados);
}

// Botão voltar do celular: fecha a janela ou o menu de cima, se houver.
export function fecharPorCima(): boolean {
  const janela = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1);
  if (janela) {
    // O mesmo que o Esc faz. (requestClose() só existe no WebView 134 em diante.)
    if (janela.dispatchEvent(new Event("cancel", { cancelable: true }))) janela.close();
    return true;
  }
  const caixa = [...document.querySelectorAll('[role="dialog"], .menu-contexto, .chamada__menu, .painel-gif, .fixadas')].at(-1);
  caixa?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  return caixa !== undefined;
}

export interface TelaParaLive {
  id: string;
  nome: string;
  previa: Uint8Array<ArrayBuffer> | null;
}

export const appElectron = (globalThis as { sapazanaApp?: AppElectron }).sapazanaApp;
