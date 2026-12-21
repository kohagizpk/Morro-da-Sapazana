import assert from "node:assert/strict";
import { test } from "node:test";
import { ALTURAS_DA_LIVE, bitrateDaLive } from "../src/chamada.ts";

test("taxa de envio da Live sobe com a qualidade e 60 FPS custa 1,5 vez mais", () => {
  const a30 = ALTURAS_DA_LIVE.map((a) => bitrateDaLive(a, 30));
  assert.deepEqual([...a30].sort((x, y) => x - y), a30);
  assert.equal(bitrateDaLive(1080, 30), 4_500_000);
  assert.equal(bitrateDaLive(1080, 60), 6_750_000);
});
