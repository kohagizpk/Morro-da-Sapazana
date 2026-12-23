// Aviso do sistema quando chega mensagem e a janela não está em uso. Ligado em
// Configurações, só neste aparelho. Nunca mostra o texto nem quem escreveu: o
// aviso aparece por cima de tudo, até na tela bloqueada.
import { traduzir } from "./idioma.ts";
import { lerPreferencias } from "./preferenciasChamada.ts";

// servidor: null para conversa privada. A mesma conversa troca o aviso anterior.
export function avisarNoSistema(conversa: string, marcado: boolean, servidor: string | null): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  if (document.hasFocus() || !lerPreferencias().avisos) return;
  const texto = traduzir(servidor === null ? "avisoPrivada" : marcado ? "avisoMarcado" : "avisoMensagem", { servidor: servidor ?? "" });
  try {
    // silent: o som é o do próprio app.
    const aviso = new Notification("Morro da Sapazana", { body: texto, tag: conversa, silent: true });
    aviso.onclick = () => {
      window.focus();
      aviso.close();
    };
  } catch {
    // Chrome no Android só avisa por service worker: fica sem aviso.
  }
}
