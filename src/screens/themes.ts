/** Image loading + phosphor tinting helpers for CRT screen art. */
const images = new Map<string, HTMLImageElement>();
const tinted = new Map<string, HTMLCanvasElement>();

/** Loads (once) and returns the image when ready; calls onReady the first time it loads. */
export function themeImage(url: string, onReady: () => void): HTMLImageElement | undefined {
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.decoding = 'async';
    img.src = url;
    images.set(url, img);
  }
  if (img.complete && img.naturalWidth) return img;
  img.addEventListener('load', onReady, { once: true });
  return undefined;
}

/** Greyscale art recoloured to a phosphor colour (cached per colour). */
export function tintedArt(img: HTMLImageElement, color: string): HTMLCanvasElement {
  const key = `${img.src}|${color}`;
  let c = tinted.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  // Lift the highlights back toward white-hot phosphor.
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.18;
  ctx.drawImage(img, 0, 0);
  tinted.set(key, c);
  return c;
}
