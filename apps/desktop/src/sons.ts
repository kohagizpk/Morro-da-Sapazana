// Sons do app, gerados na hora pelo navegador (sem arquivos): mensagem nova,
// alguém entrou na chamada e alguém saiu. Um AudioContext só, criado no primeiro som.
export type Som = "mensagem" | "entrou" | "saiu" | "mutou" | "desmutou" | "ensurdeceu" | "desensurdeceu";

// [frequência em Hz, início em segundos] de cada nota.
const NOTAS: Record<Som, [number, number][]> = {
  mensagem: [
    [988, 0],
    [1319, 0.08],
  ],
  entrou: [
    [523, 0],
    [659, 0.08],
    [784, 0.16],
  ],
  saiu: [
    [784, 0],
    [659, 0.08],
    [523, 0.16],
  ],
  // Mudo e ensurdecer: descem ao ligar e sobem ao desligar; ensurdecer é mais grave.
  mutou: [
    [660, 0],
    [440, 0.08],
  ],
  desmutou: [
    [440, 0],
    [660, 0.08],
  ],
  ensurdeceu: [
    [440, 0],
    [330, 0.08],
    [220, 0.16],
  ],
  desensurdeceu: [
    [220, 0],
    [330, 0.08],
    [440, 0.16],
  ],
};

let contexto: AudioContext | null = null;

export function tocarSom(som: Som, volume = 0.12): void {
  try {
    contexto ??= new AudioContext();
    void contexto.resume();
    const agora = contexto.currentTime;
    for (const [frequencia, inicio] of NOTAS[som]) {
      const nota = contexto.createOscillator();
      const ganho = contexto.createGain();
      nota.type = "sine";
      nota.frequency.value = frequencia;
      ganho.gain.setValueAtTime(0, agora + inicio);
      ganho.gain.linearRampToValueAtTime(volume, agora + inicio + 0.01);
      ganho.gain.exponentialRampToValueAtTime(0.0001, agora + inicio + 0.22);
      nota.connect(ganho).connect(contexto.destination);
      nota.start(agora + inicio);
      nota.stop(agora + inicio + 0.25);
    }
  } catch {
    // Sem áudio (navegador sem suporte ou bloqueado): segue sem som.
  }
}
