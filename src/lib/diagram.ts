/** Browser helpers for turning saved diagrams into export-friendly images. */

export async function toPngDataUrl(dataUrl: string, width = 720, height = 480): Promise<string> {
  if (!dataUrl.startsWith("data:image/svg+xml")) return dataUrl;
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const srcW = image.naturalWidth || image.width || width;
        const srcH = image.naturalHeight || image.height || height;
        const fit = Math.min(width / srcW, height / srcH);
        const canvasW = Math.max(120, Math.round(srcW * fit));
        const canvasH = Math.max(90, Math.round(srcH * fit));
        const canvas = document.createElement("canvas");
        canvas.width = canvasW;
        canvas.height = canvasH;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(dataUrl);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvasW, canvasH);
        // 4% inset safety margin prevents outer stroke/label clipping at canvas edges.
        const drawScale = 0.92;
        const drawW = canvasW * drawScale;
        const drawH = canvasH * drawScale;
        ctx.drawImage(image, (canvasW - drawW) / 2, (canvasH - drawH) / 2, drawW, drawH);
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(dataUrl);
      }
    };
    image.onerror = () => resolve(dataUrl);
    image.src = dataUrl;
  });
}
