import type { Presenca } from "@sapazana/shared";
import type { Relogio } from "./sessao";

export const INATIVIDADE_MS = 5 * 60_000;

// A atividade fica na janela. Só mudanças de estado chegam ao servidor.
// O timer confere o último uso ao acordar, sem reagendar a cada movimento.
export function acompanharAtividade(relogio: Relogio, mudar: (estado: Presenca) => void) {
  let ultima = relogio.agora();
  let ausente = false;
  let encerrada = false;
  function conferir() {
    if (encerrada) return;
    const falta = INATIVIDADE_MS - Math.max(0, relogio.agora() - ultima);
    if (falta > 0) timer = relogio.agendar(conferir, falta);
    else {
      ausente = true;
      mudar("away");
    }
  }
  let timer = relogio.agendar(conferir, INATIVIDADE_MS);
  return {
    atividade() {
      if (encerrada) return;
      ultima = relogio.agora();
      if (!ausente) return;
      ausente = false;
      timer = relogio.agendar(conferir, INATIVIDADE_MS);
      mudar("online");
    },
    encerrar() {
      encerrada = true;
      relogio.cancelar(timer);
    },
  };
}
