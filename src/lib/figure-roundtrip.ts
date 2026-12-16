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

/**
 * Extracts, sanitizes, and normalizes an inline `<svg>...</svg>` block with xmlns and
 * a responsive viewBox so figures render crisply at any size. Returns null if invalid.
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
  clean = openTag + clean.slice(openEnd + 1);
  // Escape bare ampersands (e.g. "A & B" inside <text>) so strict XML SVG parsers never break.
  clean = clean.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, "&amp;");
  return clean;
}

export function svgToDataUrl(svg: string) {
  const clean = normalizeFigureSvg(svg) ?? sanitizeSvg(svg.trim());
  const withXmlns = /\bxmlns\s*=/i.test(clean)
    ? clean
    : clean.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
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
