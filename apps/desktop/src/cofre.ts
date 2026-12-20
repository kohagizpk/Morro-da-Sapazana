// 1.8: o código de renovação fica no localStorage (do site e do app de
// computador), para o login sobreviver ao F5 e a fechar o app (pedido da
// Julia). O token de acesso continua só na memória.
// Proteção: a CSP do site só roda scripts do próprio site, e um código
// copiado e usado é detectado pelo servidor, que derruba a sessão.
import { FORMATO_UUID } from "@sapazana/shared";
import { FORMATO_RENOVACAO } from "./api.ts";
import type { Cofre } from "./sessao";

export const CHAVE_RENOVACAO = "sapazana.renovacao";

export const cofreDoNavegador: Cofre = {
  ler() {
    try {
      const valor = window.localStorage.getItem(CHAVE_RENOVACAO);
      if (!valor) return null;
      // Uma instalação antiga ainda pode ter só o código, sem identificador local.
      if (FORMATO_RENOVACAO.test(valor)) return { codigo: valor, login: "legado" };
      const { codigo, login } = JSON.parse(valor);
      return typeof codigo === "string" && FORMATO_RENOVACAO.test(codigo) &&
        typeof login === "string" && FORMATO_UUID.test(login) ? { codigo, login } : null;
    } catch {
      return null;
    }
  },
  gravar(registro) {
    try {
      if (registro === null) window.localStorage.removeItem(CHAVE_RENOVACAO);
      else window.localStorage.setItem(CHAVE_RENOVACAO, JSON.stringify(registro));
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
