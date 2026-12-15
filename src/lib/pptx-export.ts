/** Browser-side PowerPoint export for slides. Math becomes editable Unicode text. */
import { formatMcqOption } from "./qbank";
import { mixedToPlain } from "./latex-unicode";
import { toPngDataUrl } from "./diagram";
import { questionLayout, type QuestionLayout } from "./slide-layout";
import {
  normalizeStudioStyle,
  resolveSlideAppearance,
  type SlideStudioStyle,
} from "./slide-themes";
import { renderWatermarkLayerPng } from "@/components/SlideWatermark";

export interface PptSlide {
  content: string;
  options: string[];
  questionType: string;
  marks: number;
  chapter?: string | undefined;
  partLabel?: string | undefined;
  diagramDataUrl?: string | undefined;
  inkDataUrl?: string | undefined;
  questionLayout?: Partial<QuestionLayout> | undefined;
}

function imageSize(dataUrl: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.width || 4, h: img.height || 3 });
    img.onerror = () => resolve({ w: 4, h: 3 });
    img.src = dataUrl;
  });
}

export async function exportSlidesToPptx(
  slides: PptSlide[],
  title: string,
  studioInput?: Partial<SlideStudioStyle>,
) {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 in
  pptx.title = title;

  const studio = normalizeStudioStyle(studioInput);
  const bgPngCache = new Map<string, string>();
  const watermarkPngCache = new Map<string, string | null>();

  for (const [i, s] of slides.entries()) {
    const slide = pptx.addSlide();
    const hasImg = Boolean(s.diagramDataUrl);
    const layout = questionLayout(s.questionLayout, hasImg);
    const appearance = resolveSlideAppearance(layout.theme, studio);

    if (appearance.customBgDataUrl) {
      let customPng = bgPngCache.get("custom");
      if (!customPng) {
        customPng = await toPngDataUrl(appearance.customBgDataUrl, 1920, 1080);
        bgPngCache.set("custom", customPng);
      }
      slide.background = { data: customPng };
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 0,
        w: 13.333,
        h: 7.5,
        fill: { color: appearance.isDark ? "090D1A" : "FFFFFF", transparency: appearance.isDark ? 36 : 20 },
        line: { width: 0 },
      });
    } else {
      let bgPng = bgPngCache.get(appearance.bgCacheKey);
      if (!bgPng) {
        bgPng = await toPngDataUrl(appearance.bgSvgDataUrl, 1920, 1080);
        bgPngCache.set(appearance.bgCacheKey, bgPng);
      }
      if (bgPng.startsWith("data:image/png")) {
        slide.background = { data: bgPng };
      } else {
        slide.background = { color: appearance.bgHex };
      }
    }

    if (appearance.glowEnabled && appearance.glowIntensity > 0) {
      const borderTransparency = Math.max(15, Math.round(75 - (appearance.glowIntensity / 100) * 55));
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 0.16,
        y: 0.12,
        w: 13.01,
        h: 7.26,
        rectRadius: 0.16,
        fill: { type: "none" },
        line: {
          color: appearance.glowHex,
          width: 1.4,
          transparency: borderTransparency,
        },
      });
    }

    if (studio.watermark.enabled) {
      const wmKey = appearance.fgHex;
      if (!watermarkPngCache.has(wmKey)) {
        watermarkPngCache.set(wmKey, await renderWatermarkLayerPng(studio.watermark, appearance.fgHex));
      }
      const wmPng = watermarkPngCache.get(wmKey);
      if (wmPng) {
        slide.addImage({
          data: wmPng,
          x: 0,
          y: 0,
          w: 13.333,
          h: 7.5,
        });
      }
    }

    if (studio.showHeaderMeta) {
      const metaParts = [
        `Q.${i + 1}`,
        s.partLabel?.trim() || null,
        s.chapter?.trim() || null,
        `${s.questionType} · ${s.marks} mark${s.marks === 1 ? "" : "s"}`,
      ].filter(Boolean);
      slide.addText(metaParts.join("   ·   "), {
        x: 0.55,
        y: 0.24,
        w: 9.8,
        h: 0.4,
        fontSize: 13,
        color: appearance.mutedHex,
        fontFace: "Calibri",
        bold: true,
      });
    }

    slide.addText(`${i + 1} / ${slides.length}`, {
      x: 11.1,
      y: 0.24,
      w: 1.7,
      h: 0.4,
      fontSize: 13,
      color: appearance.accentHex,
      align: "right",
      fontFace: "Calibri",
      bold: true,
    });

    const boxX = (layout.x * 13.333) / 100;
    const boxY = (layout.y * 7.5) / 100;
    const boxW = (layout.width * 13.333) / 100;
    const safeMaxHeightPct = Math.max(36, 76 - layout.y);
    const boxH = (safeMaxHeightPct * 7.5) / 100;

    if (appearance.glassEnabled) {
      slide.addShape(pptx.ShapeType.roundRect, {
        x: boxX,
        y: boxY,
        w: boxW,
        h: boxH,
        rectRadius: 0.16,
        fill: {
          color: appearance.glassFillHex,
          transparency: appearance.glassFillTransparency,
        },
        line: {
          color: appearance.glowEnabled ? appearance.glowHex : appearance.isDark ? "FFFFFF" : "94A3B8",
          width: 1,
          transparency: appearance.glowEnabled ? 45 : 70,
        },
      });
    }

    const cleanSlidePlain = mixedToPlain(s.content).replace(/\*\*([^*\n]+?)\*\*/g, "$1");
    const runs: { text: string; options: Record<string, unknown> }[] = [
      {
        text: cleanSlidePlain,
        options: {
          fontSize: layout.fontSize,
          bold: layout.bold,
          color: appearance.fgHex,
          fontFace: layout.font,
          breakLine: true,
          paraSpaceAfter: 14,
        },
      },
    ];
    s.options.forEach((o, index) =>
      runs.push({
        text: mixedToPlain(formatMcqOption(o, index)),
        options: {
          fontSize: (layout.fontSize * 22) / 26,
          color: appearance.fgHex,
          fontFace: layout.font,
          breakLine: true,
          paraSpaceAfter: 6,
        },
      }),
    );
    const pad = appearance.glassEnabled ? 0.22 : 0;
    slide.addText(runs as never, {
      x: boxX + pad,
      y: boxY + pad,
      w: Math.max(1, boxW - pad * 2),
      h: Math.max(0.8, boxH - pad * 2),
      align: layout.align,
      valign: "top",
      fit: "shrink",
      margin: 0,
    });

    if (s.diagramDataUrl) {
      const png = await toPngDataUrl(s.diagramDataUrl, 1200, 900);
      const { w, h } = await imageSize(png);
      const boxW = 4.6;
      const boxH = 5.4;
      const r = Math.min(boxW / w, boxH / h);
      const imgW = w * r;
      const imgH = h * r;
      const imgX = 8.2 + (boxW - imgW) / 2;
      const imgY = 1.05 + (boxH - imgH) / 2;
      if (appearance.isDark) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: imgX - 0.14,
          y: imgY - 0.14,
          w: imgW + 0.28,
          h: imgH + 0.28,
          rectRadius: 0.12,
          fill: { color: "FFFFFF" },
          line: { width: 0 },
        });
      }
      slide.addImage({
        data: png,
        x: imgX,
        y: imgY,
        w: imgW,
        h: imgH,
      });
    }
    if (studio.brandText.trim()) {
      slide.addText(studio.brandText.trim(), {
        x: 0.55,
        y: 7.05,
        w: 7,
        h: 0.3,
        fontSize: 11,
        color: appearance.mutedHex,
        fontFace: "Calibri",
        bold: true,
      });
    }
    if (s.inkDataUrl) {
      slide.addImage({ data: s.inkDataUrl, x: 0, y: 0, w: 13.333, h: 7.5 });
    }
    slide.addNotes(`LaTeX source:\n${s.content}\n${s.options.join("\n")}`);
  }
  await pptx.writeFile({ fileName: `${title.replace(/[^\w -]/g, "") || "slides"}.pptx` });
}
