// Ignore transparent padding around the artwork; colored logos with white
// details should not acquire a dark halo on the light possession pin.
export function isMostlyWhiteLogo(pixels) {
  let visible = 0;
  let white = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 64) continue;
    visible++;
    if (pixels[i] >= 220 && pixels[i + 1] >= 220 && pixels[i + 2] >= 220) white++;
  }
  return visible > 0 && white / visible >= .85;
}

const outlineCache = new Map();

export function logoNeedsOutline(url) {
  if (!url) return Promise.resolve(false);
  if (!outlineCache.has(url)) {
    outlineCache.set(url, new Promise((resolve) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 64;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          context.drawImage(image, 0, 0, 64, 64);
          resolve(isMostlyWhiteLogo(context.getImageData(0, 0, 64, 64).data));
        } catch { resolve(false); } // Unknown/cross-origin artwork stays unoutlined.
      };
      image.onerror = () => resolve(false);
      image.src = url;
    }));
  }
  return outlineCache.get(url);
}
