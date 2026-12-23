import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hrefDoLink, partirLinks } from "../src/links.ts";

describe("links no chat", () => {
  it("acha os endereços e deixa a pontuação de fora", () => {
    assert.deepEqual(partirLinks("veja (https://a.com/x?q=1&b=@ana), ok"), ["veja (", "https://a.com/x?q=1&b=@ana", "), ok"]);
    assert.deepEqual(partirLinks("www.site.com.br!"), ["", "www.site.com.br", "!"]);
    assert.deepEqual(partirLinks("javascript:alert(1) nada.aqui @ana"), ["javascript:alert(1) nada.aqui @ana"]);
    assert.equal(hrefDoLink("www.a.com"), "https://www.a.com");
    assert.equal(hrefDoLink("http://a.com"), "http://a.com");
  });
});
