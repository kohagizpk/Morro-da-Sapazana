// 1.6b · Contas do recorte da foto, sem tela (o DOM fica no EditorImagem).
// A moldura tem a proporção da imagem final (quadrada ou 3:1). zoom 1 é a
// imagem cobrindo a moldura inteira; mais que isso aproxima. O ponto (cx, cy),
// em frações de 0 a 1 da imagem, é o que fica no centro da moldura.

export const ZOOM_MAXIMO = 4;

export interface Recorte {
  zoom: number;
  cx: number;
  cy: number;
}

export interface Retangulo {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

export const RECORTE_INICIAL: Recorte = { zoom: 1, cx: 0.5, cy: 0.5 };

const limitar = (valor: number, minimo: number, maximo: number) => Math.min(Math.max(valor, minimo), maximo);

// Pedaço da imagem (em pixels dela) que aparece na moldura de pw x ph.
// Nunca sai da imagem: não existe borda vazia.
export function retanguloVisivel(iw: number, ih: number, pw: number, ph: number, recorte: Recorte): Retangulo {
  const escala = Math.max(pw / iw, ph / ih) * limitar(recorte.zoom, 1, ZOOM_MAXIMO);
  const largura = pw / escala;
  const altura = ph / escala;
  return {
    x: limitar(recorte.cx * iw - largura / 2, 0, iw - largura),
    y: limitar(recorte.cy * ih - altura / 2, 0, ih - altura),
    largura,
    altura,
  };
}

// Arrastar a imagem dx, dy pixels da moldura: a imagem anda junto com o dedo,
// então o centro anda para o lado oposto. Parte do centro que está de fato
// visível, para a imagem não "grudar" na borda depois de um arrasto grande.
export function arrastar(iw: number, ih: number, pw: number, ph: number, recorte: Recorte, dx: number, dy: number): Recorte {
  const r = retanguloVisivel(iw, ih, pw, ph, recorte);
  const escala = pw / r.largura;
  return {
    zoom: recorte.zoom,
    cx: limitar((r.x + r.largura / 2 - dx / escala) / iw, 0, 1),
    cy: limitar((r.y + r.altura / 2 - dy / escala) / ih, 0, 1),
  };
}
