// Quem está falando: mede o volume de cada voz e segura o "falando" por um
// instante, para a borda não piscar entre as palavras.
export const LIMIAR_DE_FALA = 0.02;
export const SEGURAR_FALA_MS = 350;

// Volume médio (RMS, 0 a 1) de um bloco de amostras de áudio.
export function nivelDoSom(amostras: ArrayLike<number>): number {
  if (amostras.length === 0) return 0;
  let soma = 0;
  for (let i = 0; i < amostras.length; i++) soma += amostras[i] * amostras[i];
  return Math.sqrt(soma / amostras.length);
}

// Devolve a hora da última vez em que a voz passou do limiar e se, agora, conta
// como falando (ainda dentro do tempo de segurar).
export function atualizarFala(nivel: number, agora: number, ultimaFala: number | null): { ultimaFala: number | null; falando: boolean } {
  const ultima = nivel >= LIMIAR_DE_FALA ? agora : ultimaFala;
  return { ultimaFala: ultima, falando: ultima !== null && agora - ultima <= SEGURAR_FALA_MS };
}
