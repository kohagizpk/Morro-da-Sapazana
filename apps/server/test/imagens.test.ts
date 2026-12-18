import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { crc32 } from "node:zlib";
import sharp from "sharp";
import { LIMITE_BYTES_IMAGEM, prepararImagem } from "../src/imagens.ts";

const cor = { r: 200, g: 80, b: 120 };
const criar = (largura: number, altura: number) =>
  sharp({ create: { width: largura, height: altura, channels: 3, background: cor } });

// PNG mínimo que só declara as dimensões no cabeçalho (IHDR), sem pixels:
// é assim que uma imagem-bomba engana um servidor que confia no tamanho do arquivo.
function pngQueDeclara(largura: number, altura: number): Buffer {
  const pedaco = (tipo: string, corpo: Buffer) => {
    const cabeca = Buffer.alloc(4);
    cabeca.writeUInt32BE(corpo.length);
    const conteudo = Buffer.concat([Buffer.from(tipo, "latin1"), corpo]);
    const verificacao = Buffer.alloc(4);
    verificacao.writeUInt32BE(crc32(conteudo));
    return Buffer.concat([cabeca, conteudo, verificacao]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pedaco("IHDR", ihdr),
    pedaco("IEND", Buffer.alloc(0)),
  ]);
}

describe("imagens (1.6a)", () => {
  it("foto de celular com GPS e câmera sai em WebP 512x512 sem nenhum metadado", async () => {
    const original = await criar(1200, 900)
      .withExif({ IFD0: { Make: "Celular", Model: "Modelo X" }, IFD3: { GPSLatitudeRef: "S", GPSLatitude: "23/1 33/1 0/1" } })
      .jpeg()
      .toBuffer();
    assert.ok((await sharp(original).metadata()).exif, "a entrada do teste precisa ter EXIF");

    const r = await prepararImagem(original, "avatar");
    assert.equal(r.ok, true);
    if (!r.ok) return;
    const saida = await sharp(r.dados).metadata();
    assert.equal(saida.format, "webp");
    assert.deepEqual([saida.width, saida.height], [512, 512]);
    assert.equal(saida.exif, undefined);
    assert.equal(saida.xmp, undefined);
    assert.equal(saida.icc, undefined);
    assert.equal(r.dados.includes(Buffer.from("Modelo X")), false);
  });

  it("banner sai em 1500x500; PNG e WebP também são aceitos", async () => {
    for (const entrada of [await criar(3000, 1000).png().toBuffer(), await criar(800, 800).webp().toBuffer()]) {
      const r = await prepararImagem(entrada, "banner");
      assert.equal(r.ok, true);
      if (r.ok) assert.deepEqual([r.largura, r.altura], [1500, 500]);
    }
  });

  it("aplica a rotação do EXIF antes de descartá-lo", async () => {
    // Quadrado com a metade esquerda vermelha e a direita azul, marcado com
    // orientação 6 (girar 90° no sentido horário). De pé, vermelho fica em cima.
    const azul = await sharp({ create: { width: 200, height: 400, channels: 3, background: { r: 0, g: 0, b: 255 } } }).png().toBuffer();
    const deitada = await sharp({ create: { width: 400, height: 400, channels: 3, background: { r: 255, g: 0, b: 0 } } })
      .composite([{ input: azul, left: 200, top: 0 }])
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const r = await prepararImagem(deitada, "avatar");
    assert.equal(r.ok, true);
    if (!r.ok) return;
    const { data, info } = await sharp(r.dados).raw().toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
    const [vermelhoEmCima, , azulEmCima] = pixel(480, 30);
    const [vermelhoEmBaixo, , azulEmBaixo] = pixel(480, 480);
    assert.ok(vermelhoEmCima > 200 && azulEmCima < 60, "canto superior direito deve ser vermelho (girada)");
    assert.ok(azulEmBaixo > 200 && vermelhoEmBaixo < 60, "canto inferior direito deve ser azul");
    assert.equal((await sharp(r.dados).metadata()).orientation, undefined);
  });

  it("imagem-bomba: arquivo minúsculo que declara 30000x30000 é recusado sem ser aberto", async () => {
    const bomba = pngQueDeclara(30_000, 30_000);
    assert.ok(bomba.length < 100);
    const r = await prepararImagem(bomba, "avatar");
    assert.equal(r.ok, false);
    if (!r.ok) assert.ok(["dimensoes", "corrompida"].includes(r.motivo));
  });

  it("recusa SVG, GIF, texto e arquivo vazio pelo formato", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="http://exemplo.invalido/x.png"/></svg>');
    const gif = await criar(10, 10).gif().toBuffer();
    for (const entrada of [svg, gif, Buffer.from("não é imagem")]) {
      assert.deepEqual(await prepararImagem(entrada, "avatar"), { ok: false, motivo: "formato" });
    }
    assert.deepEqual(await prepararImagem(Buffer.alloc(0), "avatar"), { ok: false, motivo: "tamanho" });
  });

  it("recusa arquivo grande demais antes de abrir", async () => {
    const grande = Buffer.alloc(LIMITE_BYTES_IMAGEM + 1, 0xff);
    assert.deepEqual(await prepararImagem(grande, "avatar"), { ok: false, motivo: "tamanho" });
  });

  it("recusa JPEG cortado no meio e assinatura falsa (PNG com conteúdo JPEG)", async () => {
    const jpeg = await criar(400, 400).jpeg().toBuffer();
    const cortado = jpeg.subarray(0, Math.floor(jpeg.length / 2));
    assert.deepEqual(await prepararImagem(cortado, "avatar"), { ok: false, motivo: "corrompida" });

    const falso = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), jpeg]);
    const r = await prepararImagem(falso, "avatar");
    assert.equal(r.ok, false);
  });

  it("recusa WebP animado", async () => {
    // Quadros iguais seriam fundidos num só pelo codificador: cores diferentes.
    const quadro = (r: number) => sharp({ create: { width: 20, height: 20, channels: 3, background: { r, g: 0, b: 0 } } }).png().toBuffer();
    const animada = await sharp([await quadro(255), await quadro(0)], { join: { animated: true } }).webp({ loop: 0 }).toBuffer();
    assert.equal((await sharp(animada).metadata()).pages, 2, "a entrada do teste precisa ter 2 quadros");
    assert.deepEqual(await prepararImagem(animada, "avatar"), { ok: false, motivo: "animada" });
  });
});
