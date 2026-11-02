import test from "node:test";
import assert from "node:assert/strict";
import { isMostlyWhiteLogo, logoNeedsOutline } from "../public/logo-contrast.js";

function pixels(white, colored, transparent = 0) {
  return Uint8ClampedArray.from([
    ...Array.from({ length: white }, () => [255, 255, 255, 255]),
    ...Array.from({ length: colored }, () => [0, 36, 84, 255]),
    ...Array.from({ length: transparent }, () => [255, 255, 255, 0]),
  ].flat());
}

test("outline only mostly white visible artwork, not colored logos with white details", () => {
  assert.equal(isMostlyWhiteLogo(pixels(100, 0)), true, "Indiana's white-only logo");
  assert.equal(isMostlyWhiteLogo(pixels(85, 15, 100)), true);
  assert.equal(isMostlyWhiteLogo(pixels(84, 16)), false);
  assert.equal(isMostlyWhiteLogo(pixels(23, 77)), false, "the Cowboys star has white details but is colored");
  assert.equal(isMostlyWhiteLogo(pixels(0, 0, 100)), false, "transparent padding is not artwork");
});

test("logo inspection caches the result and leaves unavailable images unoutlined", async () => {
  const previousImage = globalThis.Image;
  const previousDocument = globalThis.document;
  const loaded = [];
  class FakeImage {
    set src(url) {
      loaded.push({ url, crossOrigin: this.crossOrigin });
      queueMicrotask(() => url.includes("failed") ? this.onerror() : this.onload());
    }
  }
  globalThis.Image = FakeImage;
  globalThis.document = { createElement: () => ({ getContext: () => ({
    drawImage() {}, getImageData: () => ({ data: pixels(95, 5) }),
  }) }) };
  try {
    const url = "https://example.test/white-for-cache-test.png";
    assert.equal(await logoNeedsOutline(url), true);
    assert.equal(await logoNeedsOutline(url), true);
    assert.deepEqual(loaded, [{ url, crossOrigin: "anonymous" }]);
    assert.equal(await logoNeedsOutline("https://example.test/failed-for-cache-test.png"), false);
    globalThis.document.createElement = () => ({ getContext: () => { throw new Error("CORS"); } });
    assert.equal(await logoNeedsOutline("https://example.test/unreadable-for-cache-test.png"), false);
  } finally {
    globalThis.Image = previousImage;
    globalThis.document = previousDocument;
  }
});
