// 1.8: na versão Web, o código de renovação fica no localStorage do site,
// para o login sobreviver ao F5 e a fechar o navegador (pedido da Julia). O
// token de acesso continua só na memória. O app de computador não usa isto.
// Proteção: a CSP do site só roda scripts do próprio site, e um código
// copiado e usado é detectado pelo servidor, que derruba a sessão.
import { FORMATO_RENOVACAO } from "./api";
import type { Cofre } from "./sessao";

const CHAVE = "sapazana.renovacao";

export const cofreDoNavegador: Cofre = {
  ler() {
    try {
      const valor = window.localStorage.getItem(CHAVE);
      return valor !== null && FORMATO_RENOVACAO.test(valor) ? valor : null;
    } catch {
      return null;
    }
  },
  gravar(codigo) {
    try {
      if (codigo === null) window.localStorage.removeItem(CHAVE);
      else window.localStorage.setItem(CHAVE, codigo);
    } catch {
      // Armazenamento bloqueado: o login vale só enquanto a aba estiver aberta.
    }
  },
};

// Abas do mesmo site dividem o cofre: uma renovação por vez, para cada uma
// usar o código que a anterior acabou de gravar. Sem Web Locks, direto.
export function exclusivoEntreAbas<T>(acao: () => Promise<T>): Promise<T> {
  const travas = globalThis.navigator?.locks;
  return travas ? travas.request("sapazana.renovacao", acao) : acao();
}
