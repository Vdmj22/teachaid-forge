import { z } from "zod";
import { extractCompactAnswer } from "./answer-key-policy";
import { DocxInput } from "./export-docx.schema";
import { extractSvgFromDataUrl, parseSvgViewBox, withSvgIntrinsicDimensions } from "./figure-roundtrip";
import { latexToUnicode, replaceBareLatex } from "./latex-unicode";

export type DocxData = z.infer<typeof DocxInput>;

const DOC_MAX_IMG_W = 295;
const DOC_MAX_IMG_H = 260;
// Minimal valid 1x1 white PNG fallback used only if an SVG is supplied without a pre-rasterized PNG.
const MINIMAL_WHITE_PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC"),
  (c) => c.charCodeAt(0),
);

const MATH_SPLIT_RE = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g;

/** Normalize Indian-syllabus & display LaTeX macros so docx's OMML parser handles them cleanly. */
function normalizeLatexForOmml(src: string): string {
  return src
    .trim()
    .replace(/\\cosec\b/g, "\\operatorname{cosec}")
    .replace(/\\arcsec\b/g, "\\operatorname{arcsec}")
    .replace(/\\arccsc\b/g, "\\operatorname{arccsc}")
    .replace(/\\arccot\b/g, "\\operatorname{arccot}")
    .replace(/\\limits\b/g, "")
    .replace(/\\nolimits\b/g, "")
    .replace(/\\displaystyle\b/g, "")
    .replace(/\\textstyle\b/g, "");
}

/** Read intrinsic PNG or JPEG dimensions so high-res raster figures downscale to crisp ~295px A4 print size. */
function imageDimensions(bytes: Uint8Array, type: "png" | "jpg"): { width: number; height: number } {
  const MAX_W = DOC_MAX_IMG_W;
  const MAX_H = DOC_MAX_IMG_H;
  let w = 0;
  let h = 0;

  if (
    type === "png" &&
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    w = ((bytes[16]! << 24) | (bytes[17]! << 16) | (bytes[18]! << 8) | bytes[19]!) >>> 0;
    h = ((bytes[20]! << 24) | (bytes[21]! << 16) | (bytes[22]! << 8) | bytes[23]!) >>> 0;
  } else if (type === "jpg" && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 8 < bytes.length) {
      if (bytes[i] !== 0xff) break;
      const marker = bytes[i + 1]!;
      const len = (bytes[i + 2]! << 8) | bytes[i + 3]!;
      if (len < 2) break;
      if (marker >= 0xc0 && marker <= 0xc3) {
        h = (bytes[i + 5]! << 8) | bytes[i + 6]!;
        w = (bytes[i + 7]! << 8) | bytes[i + 8]!;
        break;
      }
      i += 2 + len;
    }
  }

  if (w > 0 && h > 0) {
    const scale = Math.min(MAX_W / w, MAX_H / h, 1);
    return {
      width: Math.max(24, Math.round(w * scale)),
      height: Math.max(24, Math.round(h * scale)),
    };
  }
  return { width: 295, height: 221 };
}

function svgDimensions(svg: string): { width: number; height: number } {
  const vb = parseSvgViewBox(svg);
  if (!vb) return { width: 295, height: 221 };
  const scale = Math.min(DOC_MAX_IMG_W / vb.width, DOC_MAX_IMG_H / vb.height);
  return {
    width: Math.max(24, Math.round(vb.width * scale)),
    height: Math.max(24, Math.round(vb.height * scale)),
  };
}

/** Builds the board-style Word file (fixed borderless 3-column grid with native OMML math). */
export async function buildDocx(data: DocxData) {
  const [d, dm] = await Promise.all([import("docx"), import("docx/math")]);
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    Tab,
    AlignmentType,
    ImageRun,
    TabStopType,
    Footer,
    PageNumber,
    Table,
    TableRow,
    TableCell,
    TableLayoutType,
    WidthType,
    BorderStyle,
    VerticalAlign,
  } = d;
  const { Math: DocxMath, latexToMath } = dm;

  const font = { cambria: "Cambria", times: "Times New Roman", sans: "Arial" }[data.fontFamily];
  // Consistent half-point body size explicitly applied to every run (avoids Word's 10pt TableNormal override).
  const size = { compact: 20, standard: 22, large: 24 }[data.fontSize]; // 10pt / 11pt / 12pt
  const marginTw = Math.round({ compact: 10, standard: 12.7, wide: 20 }[data.pageMargin] * 56.7);
  const width = 11906 - marginTw * 2;
  const NO_COL = 460;
  const MARK_COL = 660;
  const BODY_COL = width - NO_COL - MARK_COL;

  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const noBorders = {
    top: none,
    bottom: none,
    left: none,
    right: none,
    insideHorizontal: none,
    insideVertical: none,
  };
  const cellNoBorders = { top: none, bottom: none, left: none, right: none };
  const gridCellMargins = { top: 45, bottom: 75, left: 30, right: 30 };
  const metaCellMargins = { top: 18, bottom: 18, left: 0, right: 0 };

  const fourColTabs = [0, 0.25, 0.5, 0.75].map((ratio) => ({
    type: TabStopType.LEFT,
    position: Math.round(BODY_COL * ratio),
  }));
  const twoColTabs = [
    { type: TabStopType.LEFT, position: 0 },
    { type: TabStopType.LEFT, position: Math.round(BODY_COL * 0.5) },
  ];

  type RunStyle = { bold?: boolean; italics?: boolean; size?: number; color?: string };

  const makeRun = (text: string, style: RunStyle = {}) =>
    new TextRun({
      text,
      font,
      size: style.size ?? size,
      ...(style.bold ? { bold: true } : {}),
      ...(style.italics ? { italics: true } : {}),
      ...(style.color ? { color: style.color } : {}),
    });

  /** Convert mixed text + LaTeX into native Word OMML equations + styled TextRuns, with safe Unicode fallback. */
  function richChildren(
    text: string,
    style: RunStyle = {},
  ): (InstanceType<typeof TextRun> | InstanceType<typeof DocxMath>)[] {
    const out: (InstanceType<typeof TextRun> | InstanceType<typeof DocxMath>)[] = [];
    const parts = text.split(MATH_SPLIT_RE);
    for (const part of parts) {
      if (!part) continue;
      let tex: string | null = null;
      if (part.startsWith("$$") && part.endsWith("$$") && part.length > 4) tex = part.slice(2, -2);
      else if (part.startsWith("\\[") && part.endsWith("\\]") && part.length > 4) tex = part.slice(2, -2);
      else if (part.startsWith("\\(") && part.endsWith("\\)") && part.length > 4) tex = part.slice(2, -2);
      else if (part.startsWith("$") && part.endsWith("$") && part.length > 2) tex = part.slice(1, -1);

      if (tex !== null) {
        const cleaned = normalizeLatexForOmml(tex);
        if (!cleaned) continue;
        try {
          const nodes = latexToMath(cleaned);
          if (nodes.length > 0) {
            out.push(new DocxMath({ children: [...nodes] }));
            continue;
          }
        } catch {
          // Fall back to clean Unicode math if a question contains malformed LaTeX.
        }
        out.push(makeRun(latexToUnicode(cleaned), style));
      } else {
        out.push(makeRun(replaceBareLatex(part), style));
      }
    }
    return out.length ? out : [makeRun("", style)];
  }

  const center = (text: string, sz: number, bold = true, after = 40, color?: string) =>
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after },
      children: [makeRun(text, { bold, size: sz, ...(color ? { color } : {}) })],
    });

  const cell = (
    children: InstanceType<typeof Paragraph>[],
    w: number,
    extra: Record<string, unknown> = {},
    margins: { top: number; bottom: number; left: number; right: number } = gridCellMargins,
  ) =>
    new TableCell({
      children,
      width: { size: w, type: WidthType.DXA },
      borders: cellNoBorders,
      margins,
      ...extra,
    });

  const isClean = data.template === "clean";
  const top: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [];

  if (data.school) top.push(center(data.school.toUpperCase(), size + 8, true, 40));
  top.push(
    center(
      `${data.title.toUpperCase()}${data.academicYear ? ` (${data.academicYear})` : ""}${data.answerKey ? " — MARKING SCHEME" : ""}`,
      size + 4,
      true,
      40,
    ),
  );
  if (data.classLevel) top.push(center(`CLASS – ${data.classLevel.replace(/^class\s*/i, "").toUpperCase()}`, size + 2, true, 30));
  if (data.subject)
    top.push(center(`SUBJECT – ${data.subject.toUpperCase()}${data.qpCode ? `  (${data.qpCode})` : ""}`, size + 2, true, 100));

  // Board-style metadata box: left = questions / marks / time, right = roll no / date.
  const totalQ = data.sections.reduce((n, s) => n + s.questions.length, 0);
  const half = Math.round(width / 2);
  const metaSize = Math.max(18, size - 2);
  const metaRows: [string, string][] = [
    [`No. of Questions: ${totalQ}`, data.showRollNo && !data.answerKey ? "Roll No: ______________" : ""],
    [data.showMarks && data.maxMarks ? `Max. Marks: ${data.maxMarks}` : "", !data.answerKey ? "Date: ______________" : ""],
    [data.showTime && data.time ? `Time: ${data.time}` : "", ""],
  ];
  top.push(
    new Table({
      width: { size: width, type: WidthType.DXA },
      columnWidths: [half, width - half],
      layout: TableLayoutType.FIXED,
      borders: noBorders,
      rows: metaRows
        .filter(([a, b]) => a || b)
        .map(
          ([a, b]) =>
            new TableRow({
              cantSplit: true,
              children: [
                cell([new Paragraph({ spacing: { after: 20 }, children: [makeRun(a, { bold: true, size: metaSize })] })], half, {}, metaCellMargins),
                cell(
                  [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      spacing: { after: 20 },
                      children: [makeRun(b, { bold: true, size: metaSize })],
                    }),
                  ],
                  width - half,
                  {},
                  metaCellMargins,
                ),
              ],
            }),
        ),
    }),
    new Paragraph({
      spacing: { before: 40, after: 100 },
      border: {
        bottom: {
          style: isClean ? BorderStyle.SINGLE : BorderStyle.DOUBLE,
          size: isClean ? 6 : 6,
          color: "222222",
          space: 1,
        },
      },
      children: [],
    }),
  );

  if (!data.answerKey && data.instructions.trim()) {
    const instrSize = Math.max(18, size - 2);
    top.push(
      new Paragraph({
        spacing: { before: 40, after: 40 },
        keepNext: true,
        children: [makeRun("General Instructions:", { bold: true, size })],
      }),
    );
    data.instructions
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .forEach((line) =>
        top.push(
          new Paragraph({
            indent: { left: 360, hanging: 220 },
            spacing: { after: 30, line: 250 },
            children: richChildren(line, { size: instrSize }),
          }),
        ),
      );
    top.push(new Paragraph({ spacing: { after: 40 }, children: [] }));
  }

  // All questions live in one fixed borderless 3-column grid so marks stay locked to the right edge.
  const rows: InstanceType<typeof TableRow>[] = [];
  for (const section of data.sections) {
    if (data.showSections) {
      const headingMatch = section.heading.match(/^(SECTION\s+[A-Z0-9]+)\s*(\(.+\))$/i);
      const secChildren = headingMatch
        ? [
            makeRun(headingMatch[1]!.toUpperCase(), { bold: true, size }),
            makeRun(`  ${headingMatch[2]!}`, { italics: true, size: Math.max(18, size - 2), color: "333333" }),
          ]
        : [makeRun(section.heading, { bold: true, size })];

      rows.push(
        new TableRow({
          cantSplit: true,
          children: [
            cell(
              [
                new Paragraph({
                  alignment: isClean ? AlignmentType.LEFT : AlignmentType.CENTER,
                  spacing: { before: 160, after: 80 },
                  keepNext: true,
                  border: {
                    bottom: { style: BorderStyle.SINGLE, size: 4, color: "CCCCCC", space: 3 },
                  },
                  children: secChildren,
                }),
              ],
              width,
              { columnSpan: 3 },
              { top: 40, bottom: 60, left: 0, right: 0 },
            ),
          ],
        }),
      );
    }

    for (const q of section.questions) {
      const rawLines = q.content.split("\n");
      const stemText = rawLines[0] ?? "";
      const restLines = rawLines.slice(1).filter((l) => l.trim().length > 0);
      const hasFollowUps = restLines.length > 0 || Boolean(q.diagramDataUrl) || data.answerKey;

      const body: InstanceType<typeof Paragraph>[] = [
        new Paragraph({
          spacing: { before: 20, after: restLines.length ? 45 : 30, line: 276 },
          alignment: AlignmentType.LEFT,
          keepNext: hasFollowUps,
          children: richChildren(stemText, { size }),
        }),
      ];

      restLines.forEach((line, idx) => {
        const isLastRest = idx === restLines.length - 1;
        const cells = line.split("\t\t");
        const isOpt = cells.length > 1 || /^\([a-hA-H]\)/.test(line.trim());

        if (isOpt && cells.length > 1) {
          const children: (InstanceType<typeof TextRun> | InstanceType<typeof DocxMath>)[] = [];
          cells.forEach((optText, ci) => {
            if (ci > 0) children.push(new TextRun({ children: [new Tab()], font, size }));
            children.push(...richChildren(optText.trim(), { size }));
          });
          body.push(
            new Paragraph({
              spacing: { before: 15, after: isLastRest ? 35 : 25, line: 264 },
              tabStops: cells.length > 2 ? fourColTabs : twoColTabs,
              keepNext: !isLastRest || Boolean(q.diagramDataUrl),
              children,
            }),
          );
        } else {
          const isYearTag = /^\[[^\]]+\]$/.test(line.trim());
          body.push(
            new Paragraph({
              spacing: { before: 15, after: isLastRest ? 30 : 20, line: 264 },
              keepNext: !isLastRest || Boolean(q.diagramDataUrl),
              children: richChildren(line, {
                size: isYearTag ? Math.max(16, size - 4) : size,
                italics: isYearTag,
                ...(isYearTag ? { color: "555555" } : {}),
              }),
            }),
          );
        }
      });

      const cleanSvg = extractSvgFromDataUrl(q.diagramSvgDataUrl);
      const rasterMatch = q.diagramDataUrl?.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
      const rasterBytes = rasterMatch?.[2]
        ? Uint8Array.from(atob(rasterMatch[2]), (c) => c.charCodeAt(0))
        : null;
      const rasterType: "png" | "jpg" = rasterMatch?.[1]?.toLowerCase() === "png" ? "png" : "jpg";

      if (cleanSvg) {
        const vb = parseSvgViewBox(cleanSvg);
        const sizedSvg = vb ? withSvgIntrinsicDimensions(cleanSvg, vb.width, vb.height) : cleanSvg;
        const svgBytes = new TextEncoder().encode(sizedSvg);
        const dims = vb
          ? svgDimensions(sizedSvg)
          : rasterBytes
            ? imageDimensions(rasterBytes, rasterType)
            : svgDimensions(sizedSvg);
        body.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            keepLines: true,
            spacing: { before: 60, after: 60 },
            children: [
              new ImageRun({
                type: "svg",
                data: svgBytes,
                transformation: dims,
                fallback: {
                  type: rasterBytes ? rasterType : "png",
                  data: rasterBytes ?? MINIMAL_WHITE_PNG,
                },
              }),
            ],
          }),
        );
      } else if (rasterBytes) {
        const dims = imageDimensions(rasterBytes, rasterType);
        body.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            keepLines: true,
            spacing: { before: 60, after: 60 },
            children: [new ImageRun({ data: rasterBytes, transformation: dims, type: rasterType })],
          }),
        );
      }

      if (data.answerKey) {
        const ans = (q.answer || "").trim();
        const sol = (q.solution || "").trim();
        const solSvg = extractSvgFromDataUrl(q.solutionDiagramSvgDataUrl);
        const solRasterMatch = q.solutionDiagramDataUrl?.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
        const solRasterBytes = solRasterMatch?.[2]
          ? Uint8Array.from(atob(solRasterMatch[2]), (c) => c.charCodeAt(0))
          : null;
        const solRasterType: "png" | "jpg" = solRasterMatch?.[1]?.toLowerCase() === "png" ? "png" : "jpg";
        const hasSolFigure = Boolean(solSvg || solRasterBytes);
        const ansSize = Math.max(18, size - 2);
        if (ans && (!sol || sol !== ans)) {
          body.push(
            new Paragraph({
              spacing: { before: 60, after: sol || hasSolFigure ? 25 : 40, line: 260 },
              indent: { left: 200 },
              children: [makeRun("Ans. ", { bold: true, size: ansSize, color: "1B5E20" }), ...richChildren(ans, { bold: true, size: ansSize })],
            }),
          );
        }
        if (sol) {
          sol
            .split("\n")
            .filter((l) => l.trim())
            .forEach((l, i) =>
              body.push(
                new Paragraph({
                  spacing: { before: i === 0 ? (ans ? 20 : 60) : 15, after: 25, line: 260 },
                  indent: { left: 200 },
                  children: [
                    ...(i === 0 ? [makeRun(ans ? "Solution: " : "Ans. ", { bold: true, size: ansSize, color: "1B5E20" })] : []),
                    ...richChildren(l, { size: ansSize }),
                  ],
                }),
              ),
            );
        } else if (!ans && !hasSolFigure) {
          body.push(
            new Paragraph({
              spacing: { before: 50, after: 30 },
              indent: { left: 200 },
              children: [makeRun("Ans. —", { italics: true, size: ansSize, color: "666666" })],
            }),
          );
        }
        if (solSvg) {
          const vb = parseSvgViewBox(solSvg);
          const sizedSolSvg = vb ? withSvgIntrinsicDimensions(solSvg, vb.width, vb.height) : solSvg;
          const svgBytes = new TextEncoder().encode(sizedSolSvg);
          const dims = vb
            ? svgDimensions(sizedSolSvg)
            : solRasterBytes
              ? imageDimensions(solRasterBytes, solRasterType)
              : svgDimensions(sizedSolSvg);
          body.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              keepLines: true,
              spacing: { before: 40, after: 50 },
              children: [
                new ImageRun({
                  type: "svg",
                  data: svgBytes,
                  transformation: dims,
                  fallback: {
                    type: solRasterBytes ? solRasterType : "png",
                    data: solRasterBytes ?? MINIMAL_WHITE_PNG,
                  },
                }),
              ],
            }),
          );
        } else if (solRasterBytes) {
          const dims = imageDimensions(solRasterBytes, solRasterType);
          body.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              keepLines: true,
              spacing: { before: 40, after: 50 },
              children: [new ImageRun({ data: solRasterBytes, transformation: dims, type: solRasterType })],
            }),
          );
        }
      }

      // Keep every normal question together on one page so MCQ options never break away from the stem.
      const keepTogether = !data.answerKey || body.length <= 12;

      rows.push(
        new TableRow({
          cantSplit: keepTogether,
          children: [
            cell(
              [
                new Paragraph({
                  spacing: { before: 20, after: 20, line: 276 },
                  children: [makeRun(`${q.number}.`, { bold: true, size })],
                }),
              ],
              NO_COL,
              { verticalAlign: VerticalAlign.TOP },
            ),
            cell(body, BODY_COL, { verticalAlign: VerticalAlign.TOP }),
            cell(
              [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 20, after: 20, line: 276 },
                  children: [makeRun(data.showMarks ? `(${q.marks})` : "", { bold: true, size })],
                }),
              ],
              MARK_COL,
              { verticalAlign: VerticalAlign.TOP },
            ),
          ],
        }),
      );
    }
  }

  const grid = new Table({
    width: { size: width, type: WidthType.DXA },
    columnWidths: [NO_COL, BODY_COL, MARK_COL],
    layout: TableLayoutType.FIXED,
    borders: noBorders,
    rows,
  });

  const end: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [
    new Paragraph({ spacing: { before: 140 }, children: [] }),
    center(data.footerText || "————————  END OF PAPER  ————————", Math.max(18, size - 2), false, 0, "555555"),
  ];

  // Compact "Answer Key" block on the final page (Q# + final answer only — no step-by-step solutions).
  if (!data.answerKey && data.includeAnswerKeyAtEnd) {
    const flatAnswers = data.sections.flatMap((sec) =>
      sec.questions.map((q) => ({
        number: q.number,
        answer:
          (q.compactAnswer || "").trim() ||
          extractCompactAnswer({ answer: q.answer ?? "", options: [], solution: q.solution ?? "" }),
      })),
    );
    if (flatAnswers.length > 0) {
      const longest = Math.max(0, ...flatAnswers.map((a) => a.answer.length));
      const cols = longest <= 18 ? 4 : longest <= 38 ? 3 : 2;
      const colW = Math.floor(width / cols);
      const keySize = Math.max(18, size - 2);
      const subtleBorder = { style: BorderStyle.SINGLE, size: 2, color: "D4D4D8" };
      const keyCellBorders = {
        top: subtleBorder,
        bottom: subtleBorder,
        left: subtleBorder,
        right: subtleBorder,
      };
      const keyRows: InstanceType<typeof TableRow>[] = [];
      for (let i = 0; i < flatAnswers.length; i += cols) {
        const rowCells: InstanceType<typeof TableCell>[] = [];
        for (let c = 0; c < cols; c++) {
          const item = flatAnswers[i + c];
          rowCells.push(
            new TableCell({
              width: { size: colW, type: WidthType.DXA },
              borders: keyCellBorders,
              margins: { top: 45, bottom: 45, left: 80, right: 80 },
              children: [
                new Paragraph({
                  spacing: { before: 0, after: 0, line: 240 },
                  children: item
                    ? [
                        makeRun(`${item.number}. `, { bold: true, size: keySize }),
                        ...richChildren(item.answer, { size: keySize }),
                      ]
                    : [makeRun("", { size: keySize })],
                }),
              ],
            }),
          );
        }
        keyRows.push(new TableRow({ cantSplit: true, children: rowCells }));
      }

      end.push(
        new Paragraph({
          pageBreakBefore: true,
          alignment: AlignmentType.CENTER,
          spacing: { before: 40, after: 120 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 6, color: "222222", space: 4 },
          },
          children: [makeRun("ANSWER KEY", { bold: true, size: size + 2 })],
        }),
        new Table({
          width: { size: colW * cols, type: WidthType.DXA },
          columnWidths: Array.from({ length: cols }, () => colW),
          layout: TableLayoutType.FIXED,
          borders: {
            top: subtleBorder,
            bottom: subtleBorder,
            left: subtleBorder,
            right: subtleBorder,
            insideHorizontal: subtleBorder,
            insideVertical: subtleBorder,
          },
          rows: keyRows,
        }),
      );
    }
  }

  const footers = data.showPageNumbers
    ? {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES],
                  font,
                  size: 18,
                  color: "555555",
                }),
              ],
            }),
          ],
        }),
      }
    : undefined;

  const doc = new Document({
    styles: { default: { document: { run: { font, size } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: marginTw, bottom: marginTw, left: marginTw, right: marginTw },
          },
        },
        ...(footers ? { footers } : {}),
        children: [...top, ...(rows.length ? [grid] : []), ...end],
      },
    ],
  });

  const buffer = await Packer.toBase64String(doc);
  const base = data.title.replace(/[^\w\s-]/g, "").trim() || "exam-paper";
  return { fileName: `${base}${data.answerKey ? " - Answer Key" : ""}.docx`, base64: buffer };
}
