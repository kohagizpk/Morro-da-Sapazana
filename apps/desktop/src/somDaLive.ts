// 2.5b · Som da Live sem as vozes da chamada.
// - App no Linux (PipeWire) e no Windows (captura por processo do WASAPI): o som
//   vem só do aplicativo escolhido, capturado no Rust (ou, no app Electron do
//   Linux, por electron-linux/audio.js, com o mesmo formato de blocos). O Sapazana nunca aparece
//   na lista, então a voz de quem está na chamada não tem como voltar pela Live.
//   No Windows a WebView2 não tira as vozes sozinha ("restrictOwnAudio" não vale).
// - Navegador: o seletor do sistema captura o som e "restrictOwnAudio" tira
//   dele o que a própria página toca (as vozes), onde o navegador suporta.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { nativo } from "./nativo";
import type { SomExterno } from "./chamada";
import { abrirPonte } from "./diagnostico/ponteLive";

// App Electron do Linux (nativo) ou app Tauri no Linux e no Windows.
export const SOM_POR_APLICATIVO = nativo !== undefined || (isTauri() && /Linux|Windows/.test(navigator.userAgent));

// O som capturado da tela fica sem as vozes da chamada.
export function somIsolado(): boolean {
  if (SOM_POR_APLICATIVO) return true;
  const suportadas = navigator.mediaDevices?.getSupportedConstraints?.() as Record<string, boolean> | undefined;
  return suportadas?.restrictOwnAudio === true;
}

export interface AplicativoComSom {
  opcao: number;
  nome: string;
  // Por que não dá para escolher (null: dá).
  recusa: string | null;
}

const RECUSAS: Record<string, string> = {
  "processo-desconhecido": "não dá para confirmar qual programa é",
  "mistura-do-sistema": "é a mistura do sistema",
  "sem-portas": "sem saída de som agora",
};

export function textoDaRecusa(codigo: string): string {
  return RECUSAS[codigo] ?? "indisponível";
}

export async function listarAplicativos(): Promise<AplicativoComSom[]> {
  const lista = nativo ? await nativo.listar() : await invoke<unknown>("audio_live_listar");
  if (!Array.isArray(lista)) return [];
  return lista.flatMap((item) => {
    const { opcao, nome, recusa } = (item ?? {}) as Record<string, unknown>;
    if (typeof opcao !== "number" || typeof nome !== "string") return [];
    return [{ opcao, nome, recusa: typeof recusa === "string" ? recusa : null }];
  });
}

// Chamar direto no clique: o AudioContext da ponte nasce antes do primeiro await.
export async function capturarAplicativo(opcao: number, sinal: AbortSignal): Promise<SomExterno> {
  const ponte = await abrirPonte();
  let encerrada = false;
  function parar() {
    if (encerrada) return;
    encerrada = true;
    void (nativo ? nativo.parar() : invoke("audio_live_parar")).catch(() => {});
    ponte.trilha.stop();
    ponte.fechar();
  }
  try {
    sinal.throwIfAborted();
    sinal.addEventListener("abort", parar, { once: true });
    if (nativo && ponte.entregar) await nativo.transmitir(opcao, ponte.entregar);
    else await invoke("audio_live_transmitir", { opcao, canal: ponte.canal });
  } catch (erro) {
    if (!encerrada) {
      ponte.trilha.stop();
      ponte.fechar();
    }
    throw erro;
  } finally {
    sinal.removeEventListener("abort", parar);
  }
  return { trilha: ponte.trilha, parar };
}
