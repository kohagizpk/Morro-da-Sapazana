// 1.6a · Tratamento das fotos de perfil e banners enviadas pelas pessoas.
// A imagem que entra nunca é guardada: só a versão refeita aqui, em WebP, no
// tamanho fixo, sem metadados (EXIF, GPS, câmera, ICC, XMP).
import sharp, { type Metadata } from "sharp";

// O piloto tem 512 MB: sem cache de operações e uma imagem por vez por núcleo.
sharp.cache(false);
sharp.concurrency(1);

// Fotos de perfil e anexos dividem a mesma vez: duas fotos grandes juntas não cabem na memória.
let fila: Promise<unknown> = Promise.resolve();
function umaPorVez<T>(tarefa: () => Promise<T>): Promise<T> {
  const vez = fila.then(tarefa);
  fila = vez.catch(() => {});
  return vez;
}

export type TipoImagem = "avatar" | "banner";

export const LIMITE_BYTES_IMAGEM = 5 * 1024 * 1024;
// Contra imagem-bomba: um arquivo pequeno que declara dimensões enormes.
// 40 megapixels cobre fotos de celular atuais.
export const LIMITE_PIXELS_IMAGEM = 40_000_000;
// Refazer WebP gasta bem mais memória que JPEG: 39 MP chegaram a 552 MB; 12 MP, a 358 MB.
export const LIMITE_PIXELS_WEBP = 12_000_000;

const SAIDA: Record<TipoImagem, { largura: number; altura: number }> = {
  avatar: { largura: 512, altura: 512 },
  banner: { largura: 1500, altura: 500 },
};

export type ResultadoImagem =
  | { ok: true; dados: Buffer; largura: number; altura: number; tipo: "image/webp" }
  | { ok: false; motivo: "tamanho" | "formato" | "dimensoes" | "animada" | "corrompida" };

// Só JPEG, PNG e WebP, conferidos pelos primeiros bytes antes de a biblioteca
// abrir o arquivo. Isso deixa de fora SVG (pode buscar recursos externos),
// TIFF, HEIC, PDF e GIF, que a libvips também sabe ler.
function formatoPelosBytes(dados: Buffer): "jpeg" | "png" | "webp" | null {
  if (dados.length >= 3 && dados[0] === 0xff && dados[1] === 0xd8 && dados[2] === 0xff) return "jpeg";
  if (dados.length >= 8 && dados.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (dados.length >= 12 && dados.toString("latin1", 0, 4) === "RIFF" && dados.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

// AVIF fica de fora: refazer uma foto de 12 MP chega a 607 MB e derruba o servidor.
export type FotoSemMetadados = "image/jpeg" | "image/webp" | "image/png";

// Anexos: refaz a foto no mesmo formato, sem EXIF/GPS/textos. false: não abriu.
export function semMetadados(entrada: string, saida: string, tipo: FotoSemMetadados): Promise<boolean> {
  return umaPorVez(() => refazer(entrada, saida, tipo));
}

async function refazer(entrada: string, saida: string, tipo: FotoSemMetadados): Promise<boolean> {
  try {
    const opcoes = {
      limitInputPixels: tipo === "image/webp" ? LIMITE_PIXELS_WEBP : LIMITE_PIXELS_IMAGEM,
      sequentialRead: true,
      animated: tipo === "image/webp",
    };
    // rotate() aplica a orientação do EXIF antes de ele sumir (WebP animado não aceita girar).
    const base = sharp(entrada, opcoes);
    const imagem =
      tipo === "image/jpeg"
        ? base.rotate().jpeg({ quality: 90 })
        : tipo === "image/png"
          ? base.rotate().png()
          : base.webp({ quality: 90 });
    await imagem.toFile(saida);
    return true;
  } catch {
    return false;
  }
}

export function prepararImagem(dados: Buffer, tipo: TipoImagem): Promise<ResultadoImagem> {
  return umaPorVez(() => preparar(dados, tipo));
}

async function preparar(dados: Buffer, tipo: TipoImagem): Promise<ResultadoImagem> {
  if (dados.length === 0 || dados.length > LIMITE_BYTES_IMAGEM) return { ok: false, motivo: "tamanho" };
  const formato = formatoPelosBytes(dados);
  if (!formato) return { ok: false, motivo: "formato" };

  // failOn "warning": um arquivo truncado ou malformado é recusado, não "consertado".
  const opcoes = { limitInputPixels: LIMITE_PIXELS_IMAGEM, failOn: "warning", sequentialRead: true } as const;
  let info: Metadata;
  try {
    info = await sharp(dados, opcoes).metadata();
  } catch {
    return { ok: false, motivo: "corrompida" };
  }
  // Os bytes dizem um formato e o conteúdo outro: recusa.
  if (info.format !== formato) return { ok: false, motivo: "formato" };
  if (!info.width || !info.height) return { ok: false, motivo: "corrompida" };
  if (info.width * info.height > LIMITE_PIXELS_IMAGEM) return { ok: false, motivo: "dimensoes" };
  if ((info.pages ?? 1) > 1) return { ok: false, motivo: "animada" };

  const { largura, altura } = SAIDA[tipo];
  try {
    const saida = await sharp(dados, opcoes)
      // Aplica a rotação do EXIF antes de descartá-lo, para a foto não ficar deitada.
      .rotate()
      .resize(largura, altura, { fit: "cover", position: "attention" })
      // Sem withMetadata(): a sharp grava a saída sem EXIF, XMP, IPTC nem ICC.
      .toColourspace("srgb")
      .webp({ quality: 82, effort: 4 })
      .toBuffer();
    return { ok: true, dados: saida, largura, altura, tipo: "image/webp" };
  } catch {
    return { ok: false, motivo: "corrompida" };
  }
}
