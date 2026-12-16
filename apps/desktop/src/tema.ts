// Tema da interface: só "escuro" e "claro". A preferência fica guardada no
// próprio computador (localStorage da WebView). Nada mais é salvo.

export type Tema = "escuro" | "claro";

const CHAVE = "sapazana.tema";
const TEMA_PADRAO: Tema = "escuro";

function ehTema(valor: unknown): valor is Tema {
  return valor === "escuro" || valor === "claro";
}

// Lê a preferência salva. Valor estranho ou armazenamento indisponível
// (bloqueado, corrompido) não trava o app: volta para o escuro.
export function lerTemaSalvo(): Tema {
  try {
    const valor = window.localStorage.getItem(CHAVE);
    return ehTema(valor) ? valor : TEMA_PADRAO;
  } catch {
    return TEMA_PADRAO;
  }
}

export function salvarTema(tema: Tema): void {
  try {
    window.localStorage.setItem(CHAVE, tema);
  } catch {
    // Sem armazenamento: o tema vale só até fechar a janela.
  }
}

// As cores mudam pelas variáveis CSS ligadas a data-tema no <html>.
export function aplicarTema(tema: Tema): void {
  document.documentElement.dataset.tema = tema;
}
