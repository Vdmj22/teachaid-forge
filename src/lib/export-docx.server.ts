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

export type MarkdownTableAlignment = "left" | "center" | "right" | null;

export interface ParsedMarkdownTable {
  type: "table";
  headers: string[];
  alignments: MarkdownTableAlignment[];
  rows: string[][];
}

export interface ParsedTextBlock {
  type: "text";
  lines: string[];
}

export type ParsedDocxBlock = ParsedTextBlock | ParsedMarkdownTable;

/**
 * Splits a single Markdown table row by unescaped `|` characters outside LaTeX math
 * delimiters (`$...$`, `$$...$$`, `\(...\)`) so expressions like `$|x|$` or `$P(A|B)$`
 * remain intact inside their cells.
 */
export function splitMarkdownTableRow(line: string): string[] {
  const trimmed = line.trim();
  const cells: string[] = [];
  let current = "";
  let inInlineMath = false;
  let inDisplayMath = false;
  let inParenMath = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    const next = trimmed[i + 1];

    if (ch === "\\") {
      if (next === "|" && !inInlineMath && !inDisplayMath && !inParenMath) {
        current += "|";
        i += 1;
        continue;
      }
      if (next === "(" && !inInlineMath && !inDisplayMath) {
        inParenMath = true;
        current += "\\(";
        i += 1;
        continue;
      }
      if (next === ")" && inParenMath) {
        inParenMath = false;
        current += "\\)";
        i += 1;
        continue;
      }
      if (next !== undefined) {
        current += ch + next;
        i += 1;
        continue;
      }
    }

    if (ch === "$" && next === "$" && !inInlineMath && !inParenMath) {
      inDisplayMath = !inDisplayMath;
      current += "$$";
      i += 1;
      continue;
    }

    if (ch === "$" && !inDisplayMath && !inParenMath) {
      inInlineMath = !inInlineMath;
      current += "$";
      continue;
    }

    if (ch === "|" && !inInlineMath && !inDisplayMath && !inParenMath) {
      cells.push(current.trim());
      current = "";
      continue;
    }

    current += ch;
  }
  cells.push(current.trim());

  if (trimmed.startsWith("|") && cells.length > 0 && cells[0] === "") {
    cells.shift();
  }
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|") && cells.length > 0 && cells[cells.length - 1] === "") {
    cells.pop();
  }
  return cells;
}

/** Checks if a line is a Markdown table separator row such as `|---|---|` or `| :--- | :---: | ---: |`. */
export function parseMarkdownSeparatorRow(line: string): MarkdownTableAlignment[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes("|") || !trimmed.includes("-")) return null;
  const cells = splitMarkdownTableRow(trimmed);
  if (cells.length === 0) return null;
  if (cells.length === 1 && !(trimmed.startsWith("|") && trimmed.endsWith("|"))) return null;

  const alignments: MarkdownTableAlignment[] = [];
  for (const raw of cells) {
    const c = raw.trim();
    if (!/^:?-{1,}:?$/.test(c)) return null;
    if (cells.length === 1 && !/^:?-{3,}:?$/.test(c)) return null;
    const left = c.startsWith(":");
    const right = c.endsWith(":");
    if (left && right) alignments.push("center");
    else if (right) alignments.push("right");
    else if (left) alignments.push("left");
    else alignments.push(null);
  }
  return alignments;
}

function isLikelyMarkdownTableRow(line: string, expectedCols: number): boolean {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes("|")) return false;
  // Never absorb tab-separated MCQ option lines like `(a) 1\t\t(b) 2` into a table.
  if (trimmed.includes("\t\t")) return false;
  const cells = splitMarkdownTableRow(trimmed);
  if (cells.length < 2 && !(trimmed.startsWith("|") && trimmed.endsWith("|") && expectedCols === 1)) {
    return false;
  }
  return cells.length >= 1;
}

/**
 * Splits multi-line question or solution content into alternating plain text blocks
 * and parsed Markdown table blocks while preserving exact ordering.
 */
export function parseMarkdownBlocks(text: string): ParsedDocxBlock[] {
  const rawLines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ParsedDocxBlock[] = [];
  let pendingLines: string[] = [];

  const flushText = () => {
    if (pendingLines.length > 0) {
      blocks.push({ type: "text", lines: pendingLines });
      pendingLines = [];
    }
  };

  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i] ?? "";
    const nextLine = rawLines[i + 1];

    if (nextLine !== undefined && line.trim().includes("|")) {
      const alignments = parseMarkdownSeparatorRow(nextLine);
      if (alignments) {
        const headerCells = splitMarkdownTableRow(line);
        const validHeader =
          headerCells.length >= 2 ||
          (headerCells.length === 1 && line.trim().startsWith("|") && line.trim().endsWith("|"));

        if (validHeader && Math.abs(headerCells.length - alignments.length) <= 1) {
          flushText();
          const bodyRows: string[][] = [];
          let j = i + 2;
          while (j < rawLines.length && isLikelyMarkdownTableRow(rawLines[j]!, headerCells.length)) {
            if (parseMarkdownSeparatorRow(rawLines[j]!)) {
              j += 1;
              continue;
            }
            bodyRows.push(splitMarkdownTableRow(rawLines[j]!));
            j += 1;
          }

          const numCols = Math.max(
            headerCells.length,
            alignments.length,
            ...bodyRows.map((r) => r.length),
          );
          const padRow = (row: string[]) =>
            Array.from({ length: numCols }, (_, idx) => (row[idx] ?? "").trim());
          const normAlignments: MarkdownTableAlignment[] = Array.from(
            { length: numCols },
            (_, idx) => alignments[idx] ?? null,
          );

          blocks.push({
            type: "table",
            headers: padRow(headerCells),
            alignments: normAlignments,
            rows: bodyRows.map(padRow),
          });
          i = j;
          continue;
        }
      }
    }

    pendingLines.push(line);
    i += 1;
  }

  flushText();
  return blocks;
}

/** Estimates human-readable character length for proportional column sizing (ignoring LaTeX boilerplate). */
function visibleCellTextLength(cellText: string): number {
  const plain = cellText
    .replace(/\\(?:dfrac|frac)\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "$1/$2")
    .replace(/\\(?:text|mathrm|operatorname|mathbf)\s*\{([^{}]+)\}/g, "$1")
    .replace(/\\[a-zA-Z]+/g, "x")
    .replace(/[$^{}\\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length;
}

/**
 * Computes exact integer DXA column widths summing strictly to `usableWidth`,
 * giving label columns (e.g. `Quantity Supplied (x)`) proportionally more room
 * while keeping compact numeric columns balanced inside the A4 printable margin.
 */
export function computeTableColumnWidths(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  usableWidth: number,
): number[] {
  const numCols = Math.max(1, headers.length);
  const safeUsable = Math.max(numCols * 360, Math.floor(usableWidth));
  if (numCols === 1) return [safeUsable];

  const allRows = [headers, ...rows];
  const rawWeights = Array.from({ length: numCols }, (_, c) => {
    let maxLen = 0;
    for (const row of allRows) {
      const len = visibleCellTextLength(row[c] ?? "");
      if (len > maxLen) maxLen = len;
    }
    // Clamp weights so one very long header doesn't crush numeric columns and short columns stay readable
    return Math.max(4, Math.min(28, maxLen + 2));
  });

  const weightSum = rawWeights.reduce((a, b) => a + b, 0) || numCols;
  const minColW = Math.min(
    Math.floor(safeUsable / numCols),
    Math.max(480, Math.floor(safeUsable / (numCols * 1.65))),
  );

  // Initial proportional widths respecting minColW
  const widths = rawWeights.map((w) => Math.max(minColW, Math.floor((safeUsable * w) / weightSum)));
  let total = widths.reduce((a, b) => a + b, 0);

  // If minColW clamping pushed total above safeUsable, trim proportionally from columns above minColW
  while (total > safeUsable) {
    let shrunk = false;
    for (let c = 0; c < numCols && total > safeUsable; c++) {
      if (widths[c]! > minColW) {
        widths[c] = widths[c]! - 1;
        total -= 1;
        shrunk = true;
      }
    }
    if (!shrunk) {
      // Fallback: even split
      const base = Math.floor(safeUsable / numCols);
      const even = Array.from({ length: numCols }, () => base);
      even[0] = even[0]! + (safeUsable - base * numCols);
      return even;
    }
  }

  // Distribute any rounding remainder across the widest columns so sum(widths) === safeUsable exactly
  let rem = safeUsable - total;
  let idx = 0;
  while (rem > 0) {
    widths[idx % numCols] = widths[idx % numCols]! + 1;
    rem -= 1;
    idx += 1;
  }

  return widths;
}

function isNumericLikeCell(raw: string): boolean {
  const clean = raw.replace(/\$+/g, "").replace(/\\,/g, "").trim();
  if (!clean) return false;
  return /^[+-]?\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?%?$/.test(clean);
}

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

/** Builds the board-style Word file (fixed borderless 3-column grid with native OMML math and Markdown tables). */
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
    ShadingType,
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
  const bodyTableUsableWidth = Math.max(3600, BODY_COL - gridCellMargins.left - gridCellMargins.right);

  const fourColTabs = [0, 0.25, 0.5, 0.75].map((ratio) => ({
    type: TabStopType.LEFT,
    position: Math.round(BODY_COL * ratio),
  }));
  const twoColTabs = [
    { type: TabStopType.LEFT, position: 0 },
    { type: TabStopType.LEFT, position: Math.round(BODY_COL * 0.5) },
  ];

  type RunStyle = { bold?: boolean; italics?: boolean; size?: number; color?: string };
  type BodyNode = InstanceType<typeof Paragraph> | InstanceType<typeof Table>;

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

  /** Renders a parsed Markdown table as a native fixed-width, bordered Word Table fitting flush within A4 margins. */
  function buildMarkdownDocxTable(
    tbl: ParsedMarkdownTable,
    usableWidth: number,
    baseFontSize: number,
  ): InstanceType<typeof Table> {
    const numCols = Math.max(1, tbl.headers.length);
    const colWidths = computeTableColumnWidths(tbl.headers, tbl.rows, usableWidth);
    const isWide = numCols >= 6;
    const cellFontSize = isWide
      ? Math.min(baseFontSize, numCols >= 8 ? 18 : 19) // 9pt–9.5pt for 6+ column tables
      : Math.min(baseFontSize, size);
    const cellPadding = isWide
      ? { top: 60, bottom: 60, left: 50, right: 50 }
      : { top: 70, bottom: 70, left: 110, right: 110 };

    const gridLine = { style: BorderStyle.SINGLE, size: 4, color: "999999" };
    const cellBorders = { top: gridLine, bottom: gridLine, left: gridLine, right: gridLine };
    const tableBorders = {
      top: gridLine,
      bottom: gridLine,
      left: gridLine,
      right: gridLine,
      insideHorizontal: gridLine,
      insideVertical: gridLine,
    };

    const resolveCellAlign = (colIndex: number, cellText: string) => {
      const explicit = tbl.alignments[colIndex];
      if (explicit === "center") return AlignmentType.CENTER;
      if (explicit === "right") return AlignmentType.RIGHT;
      if (explicit === "left") return AlignmentType.LEFT;
      return isNumericLikeCell(cellText) ? AlignmentType.CENTER : AlignmentType.LEFT;
    };

    const makeTableRow = (cells: readonly string[], isHeader: boolean) =>
      new TableRow({
        ...(isHeader ? { tableHeader: true } : {}),
        children: cells.map((cellText, colIndex) => {
          const colWidth = colWidths[colIndex] ?? colWidths[colWidths.length - 1] ?? 1000;
          return new TableCell({
            width: { size: colWidth, type: WidthType.DXA },
            borders: cellBorders,
            margins: cellPadding,
            verticalAlign: VerticalAlign.CENTER,
            ...(isHeader
              ? {
                  shading: {
                    fill: "F3F4F6",
                    type: ShadingType.CLEAR,
                    color: "auto",
                  },
                }
              : {}),
            children: [
              new Paragraph({
                alignment: resolveCellAlign(colIndex, cellText),
                spacing: { before: 0, after: 0, line: 240 },
                children: richChildren(cellText, {
                  size: cellFontSize,
                  ...(isHeader ? { bold: true } : {}),
                }),
              }),
            ],
          });
        }),
      });

    return new Table({
      layout: TableLayoutType.FIXED,
      width: { size: 100, type: WidthType.PERCENTAGE },
      columnWidths: colWidths,
      borders: tableBorders,
      rows: [makeTableRow(tbl.headers, true), ...tbl.rows.map((r) => makeTableRow(r, false))],
    });
  }

  const center = (text: string, sz: number, bold = true, after = 40, color?: string) =>
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after },
      children: [makeRun(text, { bold, size: sz, ...(color ? { color } : {}) })],
    });

  const cell = (
    children: BodyNode[],
    w: number,
    extra: Record<string, unknown> = {},
    margins: { top: number; bottom: number; left: number; right: number } = gridCellMargins,
  ) => {
    // OOXML requires every <w:tc> to end with a <w:p> (never directly with a nested <w:tbl>).
    const safeChildren: BodyNode[] =
      children.length > 0 && children[children.length - 1] instanceof Table
        ? [...children, new Paragraph({ spacing: { before: 0, after: 20 }, children: [] })]
        : children;
    return new TableCell({
      children: safeChildren,
      width: { size: w, type: WidthType.DXA },
      borders: cellNoBorders,
      margins,
      ...extra,
    });
  };

  const isClean = data.template === "clean";
  const top: BodyNode[] = [];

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
      width: { size: 100, type: WidthType.PERCENTAGE },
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
          size: 6,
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
      const contentBlocks = parseMarkdownBlocks(q.content);
      const body: BodyNode[] = [];
      let totalTableRows = 0;
      let renderedFirstStemLine = false;

      const hasFollowUpsAfter = (blockIdx: number, lineIdx?: number, totalLines?: number) => {
        if (lineIdx !== undefined && totalLines !== undefined && lineIdx < totalLines - 1) return true;
        if (blockIdx < contentBlocks.length - 1) return true;
        return Boolean(q.diagramDataUrl || q.diagramSvgDataUrl) || data.answerKey;
      };

      contentBlocks.forEach((block, blockIdx) => {
        if (block.type === "table") {
          totalTableRows += 1 + block.rows.length;
          // Ensure clean vertical separation if two tables appear back-to-back
          if (body.length > 0 && body[body.length - 1] instanceof Table) {
            body.push(new Paragraph({ spacing: { before: 20, after: 20 }, children: [] }));
          }
          body.push(buildMarkdownDocxTable(block, bodyTableUsableWidth, size));
          // Add subtle spacing paragraph after table before following options/text
          if (blockIdx < contentBlocks.length - 1) {
            body.push(new Paragraph({ spacing: { before: 0, after: 40 }, children: [] }));
          }
          return;
        }

        const nonEmptyLines = block.lines.filter((l, idx) =>
          !renderedFirstStemLine && blockIdx === 0 && idx === 0 ? true : l.trim().length > 0,
        );

        nonEmptyLines.forEach((line, lineIdx) => {
          const isStem = !renderedFirstStemLine;
          const isLastLineInBlock = lineIdx === nonEmptyLines.length - 1;
          const nextBlockIsTable = isLastLineInBlock && contentBlocks[blockIdx + 1]?.type === "table";
          const hasMore = hasFollowUpsAfter(blockIdx, lineIdx, nonEmptyLines.length);

          if (isStem) {
            renderedFirstStemLine = true;
            body.push(
              new Paragraph({
                spacing: { before: 20, after: nextBlockIsTable ? 60 : hasMore ? 45 : 30, line: 276 },
                alignment: AlignmentType.LEFT,
                keepNext: hasMore,
                children: richChildren(line, { size }),
              }),
            );
            return;
          }

          const optCells = line.split("\t\t");
          const isOpt = optCells.length > 1 || /^\([a-hA-H]\)/.test(line.trim());

          if (isOpt && optCells.length > 1) {
            const children: (InstanceType<typeof TextRun> | InstanceType<typeof DocxMath>)[] = [];
            optCells.forEach((optText, ci) => {
              if (ci > 0) children.push(new TextRun({ children: [new Tab()], font, size }));
              children.push(...richChildren(optText.trim(), { size }));
            });
            body.push(
              new Paragraph({
                spacing: { before: 15, after: isLastLineInBlock ? 35 : 25, line: 264 },
                tabStops: optCells.length > 2 ? fourColTabs : twoColTabs,
                keepNext: hasMore && !isLastLineInBlock,
                children,
              }),
            );
          } else {
            const isYearTag = /^\[[^\]]+\]$/.test(line.trim());
            body.push(
              new Paragraph({
                spacing: { before: 15, after: nextBlockIsTable ? 60 : isLastLineInBlock ? 30 : 20, line: 264 },
                keepNext: nextBlockIsTable || (hasMore && !isLastLineInBlock),
                children: richChildren(line, {
                  size: isYearTag ? Math.max(16, size - 4) : size,
                  italics: isYearTag,
                  ...(isYearTag ? { color: "555555" } : {}),
                }),
              }),
            );
          }
        });
      });

      if (body.length === 0) {
        body.push(new Paragraph({ spacing: { before: 20, after: 30 }, children: [makeRun("", { size })] }));
      }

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
          const solBlocks = parseMarkdownBlocks(sol);
          let solLabelEmitted = false;
          solBlocks.forEach((solBlock, solBlockIdx) => {
            if (solBlock.type === "table") {
              totalTableRows += 1 + solBlock.rows.length;
              if (!solLabelEmitted) {
                solLabelEmitted = true;
                body.push(
                  new Paragraph({
                    spacing: { before: ans ? 20 : 60, after: 35, line: 260 },
                    indent: { left: 200 },
                    keepNext: true,
                    children: [makeRun(ans ? "Solution:" : "Ans.", { bold: true, size: ansSize, color: "1B5E20" })],
                  }),
                );
              } else if (body.length > 0 && body[body.length - 1] instanceof Table) {
                body.push(new Paragraph({ spacing: { before: 20, after: 20 }, children: [] }));
              }
              body.push(buildMarkdownDocxTable(solBlock, bodyTableUsableWidth, ansSize));
              if (solBlockIdx < solBlocks.length - 1) {
                body.push(new Paragraph({ spacing: { before: 0, after: 35 }, children: [] }));
              }
              return;
            }
            const lines = solBlock.lines.filter((l) => l.trim());
            lines.forEach((l, i) => {
              const isFirst = !solLabelEmitted;
              solLabelEmitted = true;
              const nextIsTable = i === lines.length - 1 && solBlocks[solBlockIdx + 1]?.type === "table";
              body.push(
                new Paragraph({
                  spacing: { before: isFirst ? (ans ? 20 : 60) : 15, after: nextIsTable ? 50 : 25, line: 260 },
                  indent: { left: 200 },
                  ...(nextIsTable ? { keepNext: true } : {}),
                  children: [
                    ...(isFirst ? [makeRun(ans ? "Solution: " : "Ans. ", { bold: true, size: ansSize, color: "1B5E20" })] : []),
                    ...richChildren(l, { size: ansSize }),
                  ],
                }),
              );
            });
          });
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

      // Keep normal questions together on one page, but allow very tall tables or long solutions to flow cleanly.
      const keepTogether = totalTableRows <= 6 && (!data.answerKey || body.length <= 12);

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
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: [NO_COL, BODY_COL, MARK_COL],
    layout: TableLayoutType.FIXED,
    borders: noBorders,
    rows,
  });

  const end: BodyNode[] = [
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
      const baseColW = Math.floor(width / cols);
      const keyColWidths = Array.from({ length: cols }, (_, c) =>
        c === cols - 1 ? width - baseColW * (cols - 1) : baseColW,
      );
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
              width: { size: keyColWidths[c]!, type: WidthType.DXA },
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
          width: { size: 100, type: WidthType.PERCENTAGE },
          columnWidths: keyColWidths,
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
