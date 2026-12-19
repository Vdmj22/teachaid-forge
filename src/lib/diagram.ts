import {
  extractSvgFromDataUrl,
  parseSvgViewBox,
  svgToDataUrl,
  withSvgIntrinsicDimensions,
} from "./figure-roundtrip";

/** Browser helpers for turning saved diagrams into 4x high-DPI (300+ DPI) export-friendly PNG images. */

export interface HighResRasterOptions {
  minScale?: number;
  minLongEdge?: number;
  maxWidth?: number;
  maxHeight?: number;
}

/**
 * Computes lossless PNG canvas dimensions at >= 4x SVG viewBox scale (minimum 1200px long edge
 * for 300+ DPI textbook print sharpness) while staying within safe browser canvas limits.
 */
export function computeHighResRasterDimensions(
  baseW: number,
  baseH: number,
  opts: HighResRasterOptions = {},
): { width: number; height: number } {
  const safeW = Math.max(10, Number.isFinite(baseW) ? baseW : 420);
  const safeH = Math.max(10, Number.isFinite(baseH) ? baseH : 300);
  const minScale = opts.minScale ?? 4;
  const minLongEdge = opts.minLongEdge ?? 1200;
  const maxWidth = opts.maxWidth ?? 3200;
  const maxHeight = opts.maxHeight ?? 3200;

  const targetScale = Math.max(minScale, minLongEdge / Math.max(safeW, safeH));
  const clampedScale = Math.min(targetScale, maxWidth / safeW, maxHeight / safeH);

  return {
    width: Math.max(120, Math.round(safeW * clampedScale)),
    height: Math.max(90, Math.round(safeH * clampedScale)),
  };
}

export async function toPngDataUrl(
  dataUrl: string,
  minWidth = 1200,
  minHeight = 900,
): Promise<string> {
  if (!/^data:image\/svg\+xml/i.test(dataUrl.trim())) return dataUrl;

  const cleanSvg = extractSvgFromDataUrl(dataUrl);
  const vb = cleanSvg ? parseSvgViewBox(cleanSvg) : null;
  const minLongEdge = Math.max(1200, minWidth, minHeight);

  // Pre-scale root SVG intrinsic dimensions so browsers rasterize vector paths natively at 4x resolution.
  const sourceUrl = (() => {
    if (!cleanSvg || !vb) return dataUrl;
    const preTarget = computeHighResRasterDimensions(vb.width, vb.height, {
      minScale: 4,
      minLongEdge,
    });
    return svgToDataUrl(withSvgIntrinsicDimensions(cleanSvg, preTarget.width, preTarget.height));
  })();

  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const baseW = vb?.width || image.naturalWidth || image.width || 420;
        const baseH = vb?.height || image.naturalHeight || image.height || 300;
        const { width: canvasW, height: canvasH } = computeHighResRasterDimensions(baseW, baseH, {
          minScale: 4,
          minLongEdge,
        });

        const canvas = document.createElement("canvas");
        canvas.width = canvasW;
        canvas.height = canvasH;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(dataUrl);

        // Solid white background prevents dark/transparent anti-aliasing fringing in Word & PDF.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvasW, canvasH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        // 3% inset margin keeps outer stroke widths and axis/vertex labels crisp inside the frame.
        const drawScale = 0.94;
        const drawW = canvasW * drawScale;
        const drawH = canvasH * drawScale;
        ctx.drawImage(image, (canvasW - drawW) / 2, (canvasH - drawH) / 2, drawW, drawH);
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(dataUrl);
      }
    };
    image.onerror = () => resolve(dataUrl);
    image.src = sourceUrl;
  });
}
