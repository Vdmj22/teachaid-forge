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

/** Removes scripts, embedded objects, event handlers, and non-fragment links from SVG markup. */
export function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<script\b[^>]*\/?>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<(?:iframe|object|embed)\b[\s\S]*?(?:<\/(?:iframe|object|embed)>|\/>)/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*(?:"(?!#)[^"]*"|'(?!#)[^']*'|(?!(?:#|"|'))[^\s>]+)/gi, "");
}

function utf8ToBase64(text: string): string {
  if (typeof Buffer !== "undefined") return Buffer.from(text, "utf8").toString("base64");
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

export function svgToDataUrl(svg: string) {
  let clean = sanitizeSvg(svg.trim());
  if (!/xmlns=/.test(clean)) clean = clean.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;base64,${utf8ToBase64(clean)}`;
}

function extractDiagram(block: string): { dataUrl: string; mime: string } | null {
  const svg = block.match(/<svg\b[\s\S]*?<\/svg>/i);
  if (svg) return { dataUrl: svgToDataUrl(svg[0]), mime: "image/svg+xml" };
  const img =
    block.match(/!\[[^\]]*\]\(\s*(data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+|https?:\/\/[^\s)]+)\s*\)/i) ??
    block.match(/<img\b[^>]*\bsrc=["'](data:image\/[^"']+|https?:\/\/[^"']+)["']/i);
  if (img) {
    const url = img[1]!.replace(/\s+/g, "");
    const mime = url.match(/^data:(image\/[a-z0-9.+-]+)/i)?.[1] ?? "image/png";
    return { dataUrl: url, mime };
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
