/** Browser-side diagram shrinking so question rows never carry multi-MB images. */
export const MAX_DIAGRAM_BYTES = 150_000;
const MAX_SIDE = 1400;

export function dataUrlBytes(url: string) {
  const i = url.indexOf(",");
  return Math.floor(((i < 0 ? url.length : url.length - i - 1) * 3) / 4);
}

export function needsCompression(url: string | undefined) {
  return Boolean(url && /^data:image\/(png|jpe?g|webp|gif|bmp)/i.test(url) && dataUrlBytes(url) > MAX_DIAGRAM_BYTES);
}

/** Resizes and re-encodes a raster data URL; returns the original if it is already small or not raster. */
export async function compressDiagram(url: string): Promise<{ dataUrl: string; mime: string }> {
  const mimeIn = url.slice(5, url.indexOf(";")) || "image/png";
  if (typeof document === "undefined" || !needsCompression(url)) return { dataUrl: url, mime: mimeIn };
  const img = new Image();
  img.src = url;
  await img.decode();
  let scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  let best = { dataUrl: url, mime: mimeIn };
  for (let attempt = 0; attempt < 4; attempt++) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; // diagrams print on white; avoids black JPEG backgrounds
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    // PNG keeps line art crisp; JPEG is the fallback when PNG is still too big.
    for (const [mime, q] of [["image/png", undefined], ["image/jpeg", 0.85], ["image/jpeg", 0.7]] as const) {
      const out = canvas.toDataURL(mime, q);
      if (dataUrlBytes(out) < dataUrlBytes(best.dataUrl)) best = { dataUrl: out, mime };
      if (dataUrlBytes(out) <= MAX_DIAGRAM_BYTES) return { dataUrl: out, mime };
    }
    scale *= 0.7;
  }
  return best;
}
