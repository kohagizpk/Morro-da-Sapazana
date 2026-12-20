// Credenciais temporárias compatíveis com a API REST do coturn.
// A chave compartilhada nunca sai do servidor.
import { createHmac, randomUUID } from "node:crypto";
import { urlsTurnValidas } from "@sapazana/shared";

export interface Turn {
  urls: string[];
  segredo: string;
}

export function configurarTurn(urls: string[], segredo?: string): Turn | undefined {
  if (!urls.length && !segredo) return undefined;
  if (!urlsTurnValidas(urls) || !segredo || segredo.length < 32 || /\s/.test(segredo)) {
    throw new Error("Configuração TURN inválida.");
  }
  return { urls, segredo };
}

export function credencialTurn(turn: Turn, agora = Date.now()) {
  // Identificador aleatório para não revelar a conta ao retransmissor.
  const username = `${Math.floor(agora / 1000) + 4 * 3600}:${randomUUID()}`;
  const credential = createHmac("sha1", turn.segredo).update(username).digest("base64");
  return { urls: turn.urls, username, credential };
}
