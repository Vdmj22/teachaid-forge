import type { Question } from "./types";

/**
 * Round-trip for questions that need figures: export a Markdown worksheet keyed by question id,
 * let the teacher draw diagrams elsewhere (SVG/HTML/image), then import them back onto the same questions.
 */

export function figuresToMarkdown(items: Question[]): string {
  const head = [
    "# ExamForge figure requests",
    "",
    `_${items.length} questions need a figure. Keep each \`<!-- id: ... -->\` line unchanged._`,
    "",
    "Under each **Diagram:** line paste ONE of:",
    "- an inline `<svg>...</svg>` block (can be inside a ```html or ```svg code block)",
    "- a Markdown image `![figure](data:image/png;base64,...)` or `![figure](https://...)`",
    "",
  ].join("\n");
  const blocks = items.map((q, i) =>
    [
      `## Q${i + 1}`,
      `<!-- id: ${q.id} -->`,
      "",
      q.content.trim(),
      "",
      `**Figure:** ${q.figureDescription.trim()}`,
      "",
      "**Diagram:**",
      "",
    ].join("\n"),
  );
  return `${head}\n${blocks.join("\n---\n\n")}\n`;
}

export interface ImportedFigure {
  id: string;
  dataUrl: string;
  mime: string;
}

/** Removes scripts, style/SMIL/embedded elements, event handlers, and non-fragment links from SVG markup. */
export function sanitizeSvg(svg: string): string {
  let prev = "";
  let clean = svg;
  const blockedPaired =
    /<(script|foreignObject|iframe|object|embed|style|animate|animateTransform|animateMotion|set|meta|link)\b[\s\S]*?<\/\1\s*>/gi;
  const blockedSingle =
    /<\/?(script|foreignObject|iframe|object|embed|style|animate|animateTransform|animateMotion|set|meta|link)\b[^>]*\/?>/gi;
  const eventHandler = /([\s/])on[a-z0-9_-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
  const badHref =
    /([\s/])(?:xlink:)?href\s*=\s*(?:"(?!#)[^"]*"|'(?!#)[^']*'|(?!(?:#|"|'))[^\s>]+)/gi;
  const badProto = /(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi;

  // Iterate until stable so nested/reconstructed tags (e.g. <scr<script></script>ipt>) cannot survive.
  for (let pass = 0; pass < 6 && clean !== prev; pass++) {
    prev = clean;
    clean = clean
      .replace(blockedPaired, "")
      .replace(blockedSingle, "")
      .replace(eventHandler, "$1")
      .replace(badHref, "$1")
      .replace(badProto, "");
  }
  return clean;
}

function utf8ToBase64(text: string): string {
  if (typeof Buffer !== "undefined") return Buffer.from(text, "utf8").toString("base64");
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  if (typeof Buffer !== "undefined") return Buffer.from(b64, "base64").toString("utf8");
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

const RESTRICTIVE_SVG_STYLE_PROPS = new Set([
  "width",
  "min-width",
  "max-width",
  "height",
  "min-height",
  "max-height",
  "overflow",
  "overflow-x",
  "overflow-y",
  "display",
  "margin",
]);

function stripRestrictiveSvgRootStyle(rawStyle: string): string {
  const kept: string[] = [];
  for (const decl of rawStyle.split(";")) {
    const idx = decl.indexOf(":");
    if (idx === -1) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!prop || !val || RESTRICTIVE_SVG_STYLE_PROPS.has(prop)) continue;
    kept.push(`${prop}: ${val}`);
  }
  return kept.join("; ");
}

function parseViewBoxDims(openTag: string): { width: number; height: number } | null {
  const m = openTag.match(/\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const raw = (m?.[1] ?? m?.[2] ?? "").trim();
  if (!raw) return null;
  const parts = raw.split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const vbW = parts[2]!;
  const vbH = parts[3]!;
  if (vbW <= 0 || vbH <= 0) return null;
  return { width: vbW, height: vbH };
}

const MIN_READABLE_SVG_FONT_PX = 12;
const MIN_READABLE_SVG_ITALIC_FONT_PX = 12.5;
const TINY_SVG_FONT_THRESHOLD_PX = 11.5;

function parseAbsoluteSvgFontPx(raw: string): { px: number; unit: "" | "px" | "pt" } | null {
  const m = raw.trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*(px|pt)?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = (m[2]?.toLowerCase() ?? "") as "" | "px" | "pt";
  const px = unit === "pt" ? num * (4 / 3) : num;
  return { px, unit };
}

function boostTinySvgFontSizeInStyle(rawStyle: string, isItalic: boolean): string {
  const target = isItalic ? MIN_READABLE_SVG_ITALIC_FONT_PX : MIN_READABLE_SVG_FONT_PX;
  return rawStyle.replace(
    /(^|;\s*)(font-size\s*:\s*)([^;!]+?)(\s*!important)?(?=\s*;|\s*$)/gi,
    (full, prefix: string, prop: string, val: string, imp: string | undefined) => {
      const parsed = parseAbsoluteSvgFontPx(val);
      if (!parsed || parsed.px >= TINY_SVG_FONT_THRESHOLD_PX) return full;
      return `${prefix}${prop}${target}px${imp ?? ""}`;
    },
  );
}

/**
 * Scales up tiny `<svg>` text font sizes (< 11.5px) to at least 12px (or 12.5px for italic labels)
 * so axis values and equations remain legible in A4 print, PDF, and DOCX exports.
 */
export function enforceMinReadableSvgFontSizes(svg: string): string {
  return svg.replace(/<(svg|g|text|tspan)\b([^>]*)>/gi, (full, tag: string, rawAttrs: string) => {
    const isSelfClosing = rawAttrs.endsWith("/");
    const attrs = isSelfClosing ? rawAttrs.slice(0, -1) : rawAttrs;
    const isItalic =
      /\bfont-style\s*=\s*(?:"\s*(?:italic|oblique)\s*"|'\s*(?:italic|oblique)\s*'|(?:italic|oblique)\b)/i.test(attrs) ||
      /\bstyle\s*=\s*(?:"[^"]*font-style\s*:\s*(?:italic|oblique)[^"]*"|'[^']*font-style\s*:\s*(?:italic|oblique)[^']*')/i.test(attrs);
    const target = isItalic ? MIN_READABLE_SVG_ITALIC_FONT_PX : MIN_READABLE_SVG_FONT_PX;

    let nextAttrs = attrs.replace(
      /(\bfont-size\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>/]+))/gi,
      (attrMatch, prefix: string, dq: string | undefined, sq: string | undefined, uq: string | undefined) => {
        const rawVal = dq ?? sq ?? uq ?? "";
        const parsed = parseAbsoluteSvgFontPx(rawVal);
        if (!parsed || parsed.px >= TINY_SVG_FONT_THRESHOLD_PX) return attrMatch;
        const unitSuffix = parsed.unit === "px" || parsed.unit === "pt" ? "px" : "";
        return `${prefix}"${target}${unitSuffix}"`;
      },
    );

    nextAttrs = nextAttrs.replace(
      /(\bstyle\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi,
      (_m, prefix: string, dq: string | undefined, sq: string | undefined) => {
        const quote = dq !== undefined ? '"' : "'";
        const styleVal = dq ?? sq ?? "";
        return `${prefix}${quote}${boostTinySvgFontSizeInStyle(styleVal, isItalic)}${quote}`;
      },
    );

    return `<${tag}${nextAttrs}${isSelfClosing ? "/" : ""}>`;
  });
}

/**
 * Extracts, sanitizes, and normalizes an inline `<svg>...</svg>` block with xmlns,
 * a responsive viewBox, `preserveAspectRatio="xMidYMid meet"`, unclipped overflow,
 * and minimum readable text sizes so figures render crisply at any size without cropping. Returns null if invalid.
 */
export function normalizeFigureSvg(rawSvg: string | null | undefined): string | null {
  if (!rawSvg) return null;
  const lower = rawSvg.toLowerCase();
  const start = lower.indexOf("<svg");
  if (start === -1) return null;
  const afterSvg = rawSvg[start + 4];
  if (afterSvg && !/[\s>/]/.test(afterSvg)) return null;
  const closeIdx = lower.lastIndexOf("</svg>");
  if (closeIdx === -1 || closeIdx < start) return null;
  let clean = sanitizeSvg(rawSvg.slice(start, closeIdx + 6)).trim();
  if (!/^<svg\b/i.test(clean) || !/<\/svg>\s*$/i.test(clean)) return null;
  const openEnd = clean.indexOf(">");
  if (openEnd === -1) return null;
  let openTag = clean.slice(0, openEnd + 1);
  if (!/\bxmlns\s*=/i.test(openTag)) {
    openTag = openTag.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bviewBox\s*=/i.test(openTag)) {
    const wMatch = openTag.match(/\bwidth\s*=\s*["']?(\d+(?:\.\d+)?)/i);
    const hMatch = openTag.match(/\bheight\s*=\s*["']?(\d+(?:\.\d+)?)/i);
    const w = wMatch ? Math.max(10, Number(wMatch[1])) : 400;
    const h = hMatch ? Math.max(10, Number(hMatch[1])) : 300;
    openTag = openTag.replace(/^<svg\b/i, `<svg viewBox="0 0 ${w} ${h}"`);
  }

  // Strip rigid pixel width/height attributes on root <svg> so CSS scales viewBox cleanly
  openTag = openTag
    .replace(/\s+\b(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>/]+)/gi, "")
    .replace(/\s+\boverflow\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>/]+)/gi, "")
    .replace(/\s+\bpreserveAspectRatio\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>/]+)/gi, "");

  // Strip inline sizing/clipping CSS (e.g. `max-height: 145px !important`, `overflow: hidden`) from root style="..."
  openTag = openTag.replace(/\s+\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_m, dq, sq) => {
    const kept = stripRestrictiveSvgRootStyle(String(dq ?? sq ?? ""));
    return kept ? ` style="${kept}"` : "";
  });

  // Always enforce proportional scaling and visible overflow on the root <svg>
  openTag = openTag.replace(
    /\/?>$/,
    (end) => ` preserveAspectRatio="xMidYMid meet" overflow="visible"${end}`,
  );

  clean = openTag + clean.slice(openEnd + 1);
  clean = enforceMinReadableSvgFontSizes(clean);
  // Escape bare ampersands (e.g. "A & B" inside <text>) so strict XML SVG parsers never break.
  clean = clean.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, "&amp;");
  return clean;
}

export function parseSvgViewBox(svg: string): { width: number; height: number } | null {
  const openEnd = svg.indexOf(">");
  if (openEnd === -1) return null;
  const openTag = svg.slice(0, openEnd + 1);
  return parseViewBoxDims(openTag);
}

/**
 * Sets explicit `width` and `height` attributes on the root `<svg>` tag (e.g. matching viewBox
 * or a high-DPI raster target size) while preserving `viewBox` and `preserveAspectRatio`.
 */
export function withSvgIntrinsicDimensions(svg: string, width: number, height: number): string {
  const openEnd = svg.indexOf(">");
  if (openEnd === -1) return svg;
  let openTag = svg
    .slice(0, openEnd + 1)
    .replace(/\s+\b(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>/]+)/gi, "");
  openTag = openTag.replace(
    /\/?>$/,
    (end) => ` width="${Math.max(1, Math.round(width))}" height="${Math.max(1, Math.round(height))}"${end}`,
  );
  return openTag + svg.slice(openEnd + 1);
}

/**
 * Extracts, sanitizes, and normalizes inline SVG markup from a `data:image/svg+xml` URL.
 * Returns null if the input is not an SVG data URL or contains no valid `<svg>`.
 */
export function extractSvgFromDataUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const url = rawUrl.trim();
  if (!/^data:image\/svg\+xml/i.test(url)) return null;

  const svgBase64 = url.match(/^data:image\/svg\+xml(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (svgBase64) {
    try {
      const cleanB64 = svgBase64[1]!.replace(/\s+/g, "");
      if (Math.floor((cleanB64.replace(/=+$/, "").length * 3) / 4) > MAX_IMAGE_UPLOAD_BYTES) return null;
      return normalizeFigureSvg(base64ToUtf8(cleanB64));
    } catch {
      return null;
    }
  }

  const svgPlain = url.match(/^data:image\/svg\+xml(?:;charset=[^;,]+)?,([\s\S]+)$/i);
  if (svgPlain) {
    try {
      const decoded = decodeURIComponent(svgPlain[1]!);
      if (new TextEncoder().encode(decoded).length > MAX_IMAGE_UPLOAD_BYTES) return null;
      return normalizeFigureSvg(decoded);
    } catch {
      return null;
    }
  }

  return null;
}

export function svgToDataUrl(svg: string) {
  const clean = normalizeFigureSvg(svg) ?? sanitizeSvg(svg.trim());
  let withXmlns = /\bxmlns\s*=/i.test(clean)
    ? clean
    : clean.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');

  // Provide explicit intrinsic width/height matching viewBox aspect ratio for Image/Canvas rasterization (DOCX/PPTX)
  const dims = parseSvgViewBox(withXmlns);
  if (dims) {
    withXmlns = withSvgIntrinsicDimensions(withXmlns, dims.width, dims.height);
  }
  return `data:image/svg+xml;base64,${utf8ToBase64(withXmlns)}`;
}

/**
 * Resolves the renderable image data URL for a question or slide, prioritizing
 * `figureSvg` (sanitized SVG markup) and falling back to `diagramDataUrl`.
 */
export function resolveQuestionFigureUrl(q: {
  figureSvg?: string | null | undefined;
  diagramDataUrl?: string | null | undefined;
}): string | undefined {
  const normalizedSvg = normalizeFigureSvg(q.figureSvg);
  if (normalizedSvg) return svgToDataUrl(normalizedSvg);
  return q.diagramDataUrl || undefined;
}

/**
 * Resolves the renderable solution diagram data URL (for Answer Key / Marking Scheme exports),
 * prioritizing `solutionSvg` and falling back to `solutionFigureUrl`.
 */
export function resolveSolutionFigureUrl(q: {
  solutionSvg?: string | null | undefined;
  solutionFigureUrl?: string | null | undefined;
}): string | undefined {
  const normalizedSvg = normalizeFigureSvg(q.solutionSvg);
  if (normalizedSvg) return svgToDataUrl(normalizedSvg);
  return q.solutionFigureUrl?.trim() || undefined;
}

const ALLOWED_RASTER_MIMES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);
export const MAX_IMAGE_UPLOAD_BYTES = 4 * 1024 * 1024;

/**
 * Validates and sanitizes an image data URL (including uploaded/pasted/imported SVGs).
 * Returns null if the image is invalid, unsupported, or exceeds maxBytes.
 */
export function sanitizeImageDataUrl(
  rawUrl: string,
  maxBytes = MAX_IMAGE_UPLOAD_BYTES,
): { dataUrl: string; mime: string } | null {
  const url = rawUrl.trim();
  const comma = url.indexOf(",");
  if (comma === -1) return null;
  const maxEncodedChars = Math.ceil((maxBytes * 4) / 3) + 128;
  if (url.length > maxEncodedChars && !/^data:image\/svg\+xml/i.test(url)) return null;

  const svgBase64 = url.match(/^data:image\/svg\+xml(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (svgBase64) {
    try {
      const cleanB64 = svgBase64[1]!.replace(/\s+/g, "");
      if (Math.floor((cleanB64.replace(/=+$/, "").length * 3) / 4) > maxBytes) return null;
      const decoded = base64ToUtf8(cleanB64);
      const match = decoded.match(/<svg\b[\s\S]*?<\/svg>/i);
      if (!match) return null;
      return { dataUrl: svgToDataUrl(match[0]), mime: "image/svg+xml" };
    } catch {
      return null;
    }
  }

  const svgPlain = url.match(/^data:image\/svg\+xml(?:;charset=[^;,]+)?,([\s\S]+)$/i);
  if (svgPlain) {
    try {
      const decoded = decodeURIComponent(svgPlain[1]!);
      if (new TextEncoder().encode(decoded).length > maxBytes) return null;
      const match = decoded.match(/<svg\b[\s\S]*?<\/svg>/i);
      if (!match) return null;
      return { dataUrl: svgToDataUrl(match[0]), mime: "image/svg+xml" };
    } catch {
      return null;
    }
  }

  const raster = url.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (raster) {
    const mime = raster[1]!.toLowerCase();
    if (!ALLOWED_RASTER_MIMES.has(mime)) return null;
    const cleanB64 = raster[2]!.replace(/\s+/g, "");
    if (Math.floor((cleanB64.replace(/=+$/, "").length * 3) / 4) > maxBytes) return null;
    return { dataUrl: `data:${mime};base64,${cleanB64}`, mime };
  }

  return null;
}

function extractDiagram(block: string): { dataUrl: string; mime: string } | null {
  const svg = block.match(/<svg\b[\s\S]*?<\/svg>/i);
  if (svg) return { dataUrl: svgToDataUrl(svg[0]), mime: "image/svg+xml" };
  const img =
    block.match(/!\[[^\]]*\]\(\s*(data:image\/[a-z0-9.+-]+(?:;charset=[^;,]+)?(?:;base64)?,[^\s)]+)\s*\)/i) ??
    block.match(/<img\b[^>]*\bsrc=["'](data:image\/[^"']+)["']/i);
  if (img) {
    return sanitizeImageDataUrl(img[1]!);
  }
  return null;
}

/** Finds every `<!-- id: X -->` block and the diagram that follows it (up to the next id). */
export function parseFigureMarkdown(text: string): ImportedFigure[] {
  const re = /<!--\s*id:\s*([\w-]+)\s*-->/g;
  const marks = [...text.matchAll(re)];
  const out: ImportedFigure[] = [];
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1]!.index! : text.length;
    const block = text.slice(m.index! + m[0].length, end);
    const d = extractDiagram(block);
    if (d) out.push({ id: m[1]!, ...d });
  });
  return out;
}

/** Turns pasted SVG code into a safe data URL, or null when no <svg> element is found. */
export function svgCodeToDataUrl(code: string): string | null {
  const m = code.match(/<svg\b[\s\S]*?<\/svg>/i);
  return m ? svgToDataUrl(m[0]) : null;
}
