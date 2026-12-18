import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lerLinkJuntos, midiaJuntosValida } from "@sapazana/shared";
import { decidir, enderecoExterno } from "../src/juntos.ts";

const ID = "dQw4w9WgXcQ";
const SPOTIFY = "4cOdK2wGLETKBW3PvgPWqT";

describe("2.7a · links do Juntos", () => {
  it("reconhece YouTube, SoundCloud e Spotify nas formas comuns", () => {
    for (const link of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?feature=share&v=${ID}&t=30`,
      `https://m.youtube.com/watch?v=${ID}`,
      `https://music.youtube.com/watch?v=${ID}&list=x`,
      `https://youtu.be/${ID}?si=abc`,
      `https://www.youtube.com/shorts/${ID}`,
      `  https://www.youtube.com/embed/${ID}  `,
    ]) {
      assert.deepEqual(lerLinkJuntos(link), { tipo: "youtube", id: ID }, link);
    }
    assert.deepEqual(lerLinkJuntos("https://soundcloud.com/artista/faixa-boa?in=x"), {
      tipo: "soundcloud",
      caminho: "/artista/faixa-boa",
    });
    assert.deepEqual(lerLinkJuntos("https://soundcloud.com/artista/sets/lista/"), {
      tipo: "soundcloud",
      caminho: "/artista/sets/lista",
    });
    assert.deepEqual(lerLinkJuntos(`https://open.spotify.com/intl-pt/track/${SPOTIFY}?si=1`), {
      tipo: "spotify",
      caminho: `/track/${SPOTIFY}`,
    });
  });

  it("recusa o resto", () => {
    for (const link of [
      "oi, olha isso",
      `javascript:alert(1)//youtube.com/watch?v=${ID}`,
      `https://youtube.com.mal.example/watch?v=${ID}`,
      `https://user@youtube.com/watch?v=${ID}`,
      "https://www.youtube.com/watch?v=curto",
      `https://www.youtube.com/watch?v=${ID}x`,
      "https://soundcloud.com/artista",
      "https://soundcloud.com/a/b/c/d",
      `https://open.spotify.com/user/${SPOTIFY}`,
      `ftp://youtu.be/${ID}`,
    ]) {
      assert.equal(lerLinkJuntos(link), null, link);
    }
    assert.equal(midiaJuntosValida({ tipo: "youtube", id: ID, extra: 1 }), false);
    assert.equal(midiaJuntosValida({ tipo: "spotify", caminho: `/track/${SPOTIFY}` }), false, "Spotify não toca junto");
    assert.equal(enderecoExterno({ tipo: "youtube", id: ID }), `https://www.youtube.com/watch?v=${ID}`);
  });
});

describe("2.7b · sincronia do player", () => {
  const tocando = { tocando: true, posicao: 30 };
  it("pausa, play e arrasto da pessoa valem para a sala", () => {
    assert.deepEqual(decidir(tocando, null, { tocando: false, posicao: 30, agora: 0 }, false), {
      tipo: "avisar",
      tocando: false,
      posicao: 30,
    });
    const antes = { tocando: true, posicao: 30, agora: 1000 };
    assert.deepEqual(decidir(tocando, antes, { tocando: true, posicao: 90, agora: 1500 }, false), {
      tipo: "avisar",
      tocando: true,
      posicao: 90,
    });
  });

  it("atraso é corrigido; tocar normalmente e a carência não fazem nada", () => {
    const antes = { tocando: true, posicao: 25, agora: 0 };
    assert.deepEqual(decidir(tocando, antes, { tocando: true, posicao: 26, agora: 1000 }, false), {
      tipo: "corrigir",
      tocando: true,
      posicao: 30,
    });
    assert.deepEqual(decidir(tocando, { ...antes, posicao: 29 }, { tocando: true, posicao: 30, agora: 1000 }, false), {
      tipo: "nada",
    });
    assert.deepEqual(decidir(tocando, null, { tocando: false, posicao: 0, agora: 0 }, true), { tipo: "nada" });
  });
});
