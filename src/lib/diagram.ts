/** Browser helpers for turning saved diagrams into export-friendly images. */

export async function toPngDataUrl(dataUrl: string, width = 720, height = 480): Promise<string> {
  if (!dataUrl.startsWith("data:image/svg+xml")) return dataUrl;
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(dataUrl);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        const ratio = Math.min(width / (image.width || width), height / (image.height || height));
        const w = (image.width || width) * ratio;
        const h = (image.height || height) * ratio;
        ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(dataUrl);
      }
    };
    image.onerror = () => resolve(dataUrl);
    image.src = dataUrl;
  });
}
