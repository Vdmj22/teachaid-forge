import { normalizeWatermarkConfig, type SlideWatermarkConfig } from "@/lib/slide-themes";

interface SlideWatermarkLayerProps {
  watermark?: Partial<SlideWatermarkConfig> | null;
  fgHex: string;
}

/**
 * Renders the customizable logo and/or text watermark strictly behind question content
 * (pointer-events-none, z-[2]) across live preview, fullscreen presentation, and PDF print.
 */
export function SlideWatermarkLayer({ watermark, fgHex }: SlideWatermarkLayerProps) {
  const wm = normalizeWatermarkConfig(watermark);
  if (!wm.enabled) return null;

  const showLogo = (wm.type === "logo" || wm.type === "both") && Boolean(wm.logoDataUrl);
  const showText = (wm.type === "text" || wm.type === "both") && Boolean(wm.text.trim());
  if (!showLogo && !showText) return null;

  const opacity = wm.opacity / 100;
  const scaleFactor = wm.scale / 100;
  const textColor = `#${fgHex}`;

  const renderMark = (variant: "center" | "corner" | "tile") => {
    const logoSizeCqw =
      variant === "center" ? 9 * scaleFactor : variant === "corner" ? 4.4 * scaleFactor : 4.2 * scaleFactor;
    const fontSizeCqw =
      variant === "center" ? 4.4 * scaleFactor : variant === "corner" ? 1.55 * scaleFactor : 1.85 * scaleFactor;
    const stacked = variant === "center" || variant === "tile";

    return (
      <div
        className={`flex items-center justify-center ${
          stacked ? "flex-col gap-[0.8cqw] text-center" : "flex-row gap-[0.8cqw]"
        }`}
        style={{
          transform: `rotate(${wm.rotation}deg)`,
          color: textColor,
        }}
      >
        {showLogo && wm.logoDataUrl && (
          <img
            src={wm.logoDataUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="object-contain select-none"
            style={{
              height: `${logoSizeCqw}cqw`,
              maxWidth: `${logoSizeCqw * 2.4}cqw`,
            }}
          />
        )}
        {showText && (
          <span
            className="font-display font-bold tracking-wide whitespace-nowrap select-none"
            style={{ fontSize: `${fontSizeCqw}cqw`, lineHeight: 1.15 }}
          >
            {wm.text.trim()}
          </span>
        )}
      </div>
    );
  };

  if (wm.position === "tiled") {
    return (
      <div
        aria-hidden="true"
        data-testid="slide-watermark"
        className="pointer-events-none absolute inset-0 z-[2] grid grid-cols-3 grid-rows-3 place-items-center overflow-hidden p-[4%] select-none"
        style={{ opacity }}
      >
        {Array.from({ length: 9 }).map((_, idx) => (
          <div key={idx} className="flex items-center justify-center">
            {renderMark("tile")}
          </div>
        ))}
      </div>
    );
  }

  if (wm.position === "bottom_right") {
    return (
      <div
        aria-hidden="true"
        data-testid="slide-watermark"
        className="pointer-events-none absolute right-[3.5%] bottom-[4%] z-[2] flex items-end justify-end overflow-visible select-none"
        style={{ opacity }}
      >
        {renderMark("corner")}
      </div>
    );
  }

  if (wm.position === "top_right") {
    return (
      <div
        aria-hidden="true"
        data-testid="slide-watermark"
        className="pointer-events-none absolute top-[9%] right-[3.5%] z-[2] flex items-start justify-end overflow-visible select-none"
        style={{ opacity }}
      >
        {renderMark("corner")}
      </div>
    );
  }

  // Default: center_diagonal
  return (
    <div
      aria-hidden="true"
      data-testid="slide-watermark"
      className="pointer-events-none absolute inset-0 z-[2] flex items-center justify-center overflow-hidden select-none"
      style={{ opacity }}
    >
      {renderMark("center")}
    </div>
  );
}

/**
 * Renders the exact same watermark to a transparent 1920x1080 PNG data URL
 * so PowerPoint (.pptx) exports preserve logo, text, position, opacity, scale, and rotation.
 */
export async function renderWatermarkLayerPng(
  watermark: SlideWatermarkConfig,
  fgHex: string,
): Promise<string | null> {
  const wm = normalizeWatermarkConfig(watermark);
  if (!wm.enabled) return null;
  const showLogo = (wm.type === "logo" || wm.type === "both") && Boolean(wm.logoDataUrl);
  const showText = (wm.type === "text" || wm.type === "both") && Boolean(wm.text.trim());
  if (!showLogo && !showText) return null;
  if (typeof document === "undefined") return null;

  const W = 1920;
  const H = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  let logoImg: HTMLImageElement | null = null;
  if (showLogo && wm.logoDataUrl) {
    logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = wm.logoDataUrl!;
    });
  }

  const scaleFactor = wm.scale / 100;
  const rad = (wm.rotation * Math.PI) / 180;
  const label = wm.text.trim();

  const drawStamp = (cx: number, cy: number, variant: "center" | "corner" | "tile") => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rad);
    ctx.globalAlpha = wm.opacity / 100;
    ctx.fillStyle = `#${fgHex}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const logoH =
      (variant === "center" ? 170 : variant === "corner" ? 84 : 80) * scaleFactor;
    const fontSize =
      (variant === "center" ? 84 : variant === "corner" ? 30 : 35) * scaleFactor;
    ctx.font = `700 ${Math.round(fontSize)}px "Plus Jakarta Sans", Calibri, sans-serif`;

    if (variant === "corner") {
      let logoW = 0;
      if (logoImg && logoImg.height > 0) {
        const aspect = logoImg.width / logoImg.height;
        logoW = Math.min(logoH * 2.4, logoH * aspect);
      }
      const textW = showText ? ctx.measureText(label).width : 0;
      const gap = logoImg && showText ? 16 * scaleFactor : 0;
      const totalW = logoW + gap + textW;
      let cursorX = -totalW / 2;

      if (logoImg) {
        ctx.drawImage(logoImg, cursorX, -logoH / 2, logoW, logoH);
        cursorX += logoW + gap;
      }
      if (showText) {
        ctx.textAlign = "left";
        ctx.fillText(label, cursorX, 0);
      }
    } else {
      const gap = logoImg && showText ? 18 * scaleFactor : 0;
      const totalH = (logoImg ? logoH : 0) + gap + (showText ? fontSize : 0);
      let cursorY = -totalH / 2;

      if (logoImg && logoImg.height > 0) {
        const aspect = logoImg.width / logoImg.height;
        const logoW = Math.min(logoH * 2.4, logoH * aspect);
        ctx.drawImage(logoImg, -logoW / 2, cursorY, logoW, logoH);
        cursorY += logoH + gap;
      }
      if (showText) {
        ctx.fillText(label, 0, cursorY + fontSize / 2);
      }
    }
    ctx.restore();
  };

  if (wm.position === "tiled") {
    const cols = [W * 0.2, W * 0.5, W * 0.8];
    const rows = [H * 0.2, H * 0.5, H * 0.8];
    for (const cy of rows) {
      for (const cx of cols) {
        drawStamp(cx, cy, "tile");
      }
    }
  } else if (wm.position === "bottom_right") {
    drawStamp(W - 220 * Math.max(0.85, scaleFactor * 0.85), H - 78, "corner");
  } else if (wm.position === "top_right") {
    drawStamp(W - 220 * Math.max(0.85, scaleFactor * 0.85), 140, "corner");
  } else {
    drawStamp(W / 2, H / 2, "center");
  }

  return canvas.toDataURL("image/png");
}
