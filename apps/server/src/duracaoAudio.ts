// Duração real de um áudio curto lendo só os cabeçalhos, em Node puro (sem ffmpeg).
// Aceita OGG (Opus ou Vorbis), MP3 e M4A. null: arquivo estragado ou sem duração.
// O arquivo inteiro já está na memória (no máximo SOM_MAXIMO_BYTES).

// OGG: a duração vem da última página (posição granular) e do começo do arquivo (taxa).
function duracaoOgg(b: Buffer): number | null {
  if (b.length < 64 || b.toString("latin1", 0, 4) !== "OggS") return null;
  const inicio = 27 + b[26];
  const primeiro = b.subarray(inicio, inicio + b.subarray(27, inicio).reduce((a, n) => a + n, 0));
  let taxa: number;
  let pular = 0;
  if (primeiro.toString("latin1", 0, 8) === "OpusHead") {
    taxa = 48000; // o Opus conta sempre em 48 kHz
    pular = primeiro.readUInt16LE(10);
  } else if (primeiro[0] === 1 && primeiro.toString("latin1", 1, 7) === "vorbis") {
    taxa = primeiro.readUInt32LE(12);
  } else return null;
  if (taxa <= 0) return null;
  const ultima = b.lastIndexOf("OggS");
  if (ultima <= 0 || ultima + 14 > b.length) return null;
  const granular = b.readBigInt64LE(ultima + 6);
  if (granular <= 0n || granular > 1n << 40n) return null;
  const amostras = Number(granular) - pular;
  return amostras > 0 ? Math.round((amostras * 1000) / taxa) : null;
}

// Camada III: kbps por índice e taxas por versão (MPEG1, MPEG2, MPEG2.5).
const KBPS_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const KBPS_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const TAXAS_MP3 = [[44100, 48000, 32000], [22050, 24000, 16000], [11025, 12000, 8000]];

// MP3: soma os quadros (serve para taxa fixa e variável). Camada III apenas.
function duracaoMp3(b: Buffer): number | null {
  let i = 0;
  if (b.toString("latin1", 0, 3) === "ID3" && b.length > 10) {
    i = 10 + ((b[6] & 0x7f) << 21) + ((b[7] & 0x7f) << 14) + ((b[8] & 0x7f) << 7) + (b[9] & 0x7f);
  }
  let amostras = 0;
  let taxa = 0;
  let quadros = 0;
  while (i + 4 <= b.length) {
    const versao = (b[i + 1] >> 3) & 3; // 3: MPEG1, 2: MPEG2, 0: MPEG2.5
    const bits = b[i + 2] >> 4;
    const idxTaxa = (b[i + 2] >> 2) & 3;
    const valido = b[i] === 0xff && (b[i + 1] & 0xe0) === 0xe0 && versao !== 1 && ((b[i + 1] >> 1) & 3) === 1 && bits > 0 && bits < 15 && idxTaxa < 3;
    if (!valido) {
      if (quadros === 0) { i++; continue; } // procura o primeiro quadro
      break; // sobra depois dos quadros (etiqueta final)
    }
    const v = versao === 3 ? 0 : versao === 2 ? 1 : 2;
    taxa = TAXAS_MP3[v][idxTaxa];
    const kbps = (v === 0 ? KBPS_V1 : KBPS_V2)[bits];
    i += Math.floor(((v === 0 ? 144 : 72) * kbps * 1000) / taxa) + ((b[i + 2] >> 1) & 1);
    amostras += v === 0 ? 1152 : 576;
    quadros++;
  }
  return quadros > 0 ? Math.round((amostras * 1000) / taxa) : null;
}

// M4A: caixa "moov" > "mvhd" (escala de tempo e duração).
function duracaoM4a(b: Buffer): number | null {
  const achar = (inicio: number, fim: number, nome: string): [number, number] | null => {
    let i = inicio;
    while (i + 8 <= fim) {
      let tamanho = b.readUInt32BE(i);
      let cabeca = 8;
      if (tamanho === 1) {
        if (i + 16 > fim) return null;
        tamanho = Number(b.readBigUInt64BE(i + 8));
        cabeca = 16;
      } else if (tamanho === 0) tamanho = fim - i;
      if (tamanho < cabeca || i + tamanho > fim) return null;
      if (b.toString("latin1", i + 4, i + 8) === nome) return [i + cabeca, i + tamanho];
      i += tamanho;
    }
    return null;
  };
  const moov = achar(0, b.length, "moov");
  const mvhd = moov && achar(moov[0], moov[1], "mvhd");
  if (!mvhd || mvhd[1] - mvhd[0] < 20) return null;
  const [p] = mvhd;
  const versao = b[p];
  if (versao === 1 && mvhd[1] - p < 32) return null;
  const escala = b.readUInt32BE(p + (versao === 1 ? 20 : 12));
  const duracao = versao === 1 ? Number(b.readBigUInt64BE(p + 24)) : b.readUInt32BE(p + 16);
  return escala > 0 && duracao > 0 ? Math.round((duracao * 1000) / escala) : null;
}

// Duração em ms de um áudio do tipo (os de tipoDoArquivo). null: inválido.
export function duracaoDoAudio(b: Buffer, tipo: string): number | null {
  try {
    if (tipo === "audio/ogg") return duracaoOgg(b);
    if (tipo === "audio/mpeg") return duracaoMp3(b);
    if (tipo === "audio/mp4") return duracaoM4a(b);
  } catch {
    // Cabeçalho cortado: tratado como inválido.
  }
  return null;
}
