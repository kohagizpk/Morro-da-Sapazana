// 2.7 · Juntos: regras de sincronia, sem tela nem player (testáveis em Node).
import type { LinkJuntos } from "@sapazana/shared";

// O que o player desta janela relatou. posicao em segundos; agora em ms.
export interface Relato {
  tocando: boolean;
  posicao: number;
  agora: number;
}

export type Decisao =
  | { tipo: "nada" }
  // A pessoa mexeu no próprio player: vale para a sala.
  | { tipo: "avisar"; tocando: boolean; posicao: number }
  // O player ficou para trás (ou adiantado): volta para o ponto da sala.
  | { tipo: "corrigir"; tocando: boolean; posicao: number };

// Pulo maior que isso entre dois relatos é a pessoa arrastando a barra.
export const SALTO_S = 2;
// Diferença tolerada antes de corrigir (carregamento, rede).
export const DERIVA_S = 2;
// Depois de comandar o player, ignora os relatos por este tempo.
export const CARENCIA_MS = 2000;

export function decidir(
  esperado: { tocando: boolean; posicao: number },
  anterior: Relato | null,
  relato: Relato,
  emCarencia: boolean,
): Decisao {
  if (emCarencia) return { tipo: "nada" };
  if (anterior !== null) {
    const andou = anterior.tocando ? (relato.agora - anterior.agora) / 1000 : 0;
    if (Math.abs(relato.posicao - anterior.posicao - andou) > SALTO_S) {
      return { tipo: "avisar", tocando: relato.tocando, posicao: relato.posicao };
    }
  }
  if (relato.tocando !== esperado.tocando) return { tipo: "avisar", tocando: relato.tocando, posicao: relato.posicao };
  if (Math.abs(relato.posicao - esperado.posicao) > DERIVA_S) {
    return { tipo: "corrigir", tocando: esperado.tocando, posicao: esperado.posicao };
  }
  return { tipo: "nada" };
}

// Endereço do conteúdo no próprio serviço (abrir fora do app).
export function enderecoExterno(link: LinkJuntos): string {
  if (link.tipo === "youtube") return `https://www.youtube.com/watch?v=${link.id}`;
  if (link.tipo === "soundcloud") return `https://soundcloud.com${link.caminho}`;
  return `https://open.spotify.com${link.caminho}`;
}

export function nomeDoLink(link: LinkJuntos): string {
  if (link.tipo === "youtube") return link.musica ? "Música do YouTube" : "Vídeo do YouTube";
  if (link.tipo === "soundcloud")
    return link.caminho.includes("/sets/") ? "Playlist do SoundCloud" : "Faixa do SoundCloud";
  const tipo = link.caminho.split("/")[1];
  return tipo === "track" ? "Música do Spotify" : tipo === "playlist" ? "Playlist do Spotify" : "Conteúdo do Spotify";
}
