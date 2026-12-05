/** Browser-side PowerPoint export for slides. Math becomes editable Unicode text. */
import { formatMcqOption } from "./qbank";
import { mixedToPlain } from "./latex-unicode";
import { toPngDataUrl } from "./diagram";
import { questionLayout, type QuestionLayout } from "./slide-layout";

export interface PptSlide {
  content: string;
  options: string[];
  questionType: string;
  marks: number;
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

export async function exportSlidesToPptx(slides: PptSlide[], title: string) {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 in
  pptx.title = title;

  for (const [i, s] of slides.entries()) {
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };
    slide.addText(`${s.questionType} · ${s.marks} mark${s.marks === 1 ? "" : "s"}`, {
      x: 0.5, y: 0.25, w: 8, h: 0.4, fontSize: 14, color: "5B6B6B", fontFace: "Calibri", bold: true,
    });
    slide.addText(`${i + 1} / ${slides.length}`, {
      x: 10.8, y: 0.25, w: 2, h: 0.4, fontSize: 14, color: "5B6B6B", align: "right", fontFace: "Calibri",
    });

    const hasImg = Boolean(s.diagramDataUrl);
    const layout = questionLayout(s.questionLayout, hasImg);
    const runs: { text: string; options: Record<string, unknown> }[] = [
      {
        text: mixedToPlain(s.content),
        options: { fontSize: layout.fontSize, bold: layout.bold, color: "1F2D2D", fontFace: layout.font, breakLine: true, paraSpaceAfter: 14 },
      },
    ];
    s.options.forEach((o, index) =>
      runs.push({
        text: mixedToPlain(formatMcqOption(o, index)),
        options: { fontSize: layout.fontSize * 22 / 26, color: "1F2D2D", fontFace: layout.font, breakLine: true, paraSpaceAfter: 6 },
      }),
    );
    slide.addText(runs as never, {
      x: layout.x * 13.333 / 100, y: layout.y * 7.5 / 100,
      w: layout.width * 13.333 / 100, h: (96 - layout.y) * 7.5 / 100,
      align: layout.align, valign: "top", fit: "shrink", margin: 0,
    });

    if (s.diagramDataUrl) {
      const png = await toPngDataUrl(s.diagramDataUrl, 1200, 900);
      const { w, h } = await imageSize(png);
      const boxW = 4.8;
      const boxH = 5.6;
      const r = Math.min(boxW / w, boxH / h);
      slide.addImage({
        data: png, x: 8.1 + (boxW - w * r) / 2, y: 1.1 + (boxH - h * r) / 2, w: w * r, h: h * r,
      });
    }
    if (s.inkDataUrl) {
      slide.addImage({ data: s.inkDataUrl, x: 0, y: 0, w: 13.333, h: 7.5 });
    }
    slide.addNotes(`LaTeX source:\n${s.content}\n${s.options.join("\n")}`);
  }
  await pptx.writeFile({ fileName: `${title.replace(/[^\w -]/g, "") || "slides"}.pptx` });
}
