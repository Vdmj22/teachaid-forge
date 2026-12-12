import katex from "katex";
import "katex/dist/katex.min.css";
import { memo, useMemo } from "react";
import { cn } from "@/lib/utils";

function renderSegment(tex: string, display: boolean) {
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      output: "html",
      strict: false,
    });
  } catch {
    return escapeHtml(tex);
  }
}

function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInlineMath(source: string): string {
  const parts = source.split(/(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]*?\$)/g);
  return parts
    .map((part) => {
      if (part.startsWith("$$") && part.endsWith("$$") && part.length > 4)
        return renderSegment(part.slice(2, -2), true);
      if (part.startsWith("\\[") && part.endsWith("\\]") && part.length > 4)
        return renderSegment(part.slice(2, -2), true);
      if (part.startsWith("\\(") && part.endsWith("\\)") && part.length > 4)
        return renderSegment(part.slice(2, -2), false);
      if (part.startsWith("$") && part.endsWith("$") && part.length > 2)
        return renderSegment(part.slice(1, -1), false);
      return escapeHtml(part).replace(/\n/g, "<br/>");
    })
    .join("");
}

const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  let inMath = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (ch === "\\" && i + 1 < trimmed.length) {
      cur += ch + trimmed[i + 1]!;
      i++;
      continue;
    }
    if (ch === "$") {
      inMath = !inMath;
      cur += ch;
      continue;
    }
    if (ch === "|" && !inMath) {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function cellAlign(sep: string): string {
  const s = sep.trim();
  if (s.startsWith(":") && s.endsWith(":")) return "center";
  if (s.endsWith(":")) return "right";
  if (s.startsWith(":")) return "left";
  return "";
}

function renderTable(headerLine: string, sepLine: string, bodyLines: string[]): string {
  const headers = splitTableRow(headerLine);
  const aligns = splitTableRow(sepLine).map(cellAlign);
  const styleAttr = (i: number) => (aligns[i] ? ` style="text-align:${aligns[i]}"` : "");
  const thead = `<thead><tr>${headers.map((h, i) => `<th${styleAttr(i)}>${renderInlineMath(h)}</th>`).join("")}</tr></thead>`;
  const tbody = bodyLines.length
    ? `<tbody>${bodyLines
        .map((row) => {
          const cells = splitTableRow(row);
          return `<tr>${headers.map((_, i) => `<td${styleAttr(i)}>${renderInlineMath(cells[i] ?? "")}</td>`).join("")}</tr>`;
        })
        .join("")}</tbody>`
    : "";
  return `<div class="math-table-wrap"><table class="math-table">${thead}${tbody}</table></div>`;
}

const MATH_CACHE_LIMIT = 2500;
const mathHtmlCache = new Map<string, string>();

function computeMathHtml(source: string): string {
  if (!source.includes("|")) return renderInlineMath(source);
  const lines = source.split(/\r?\n/);
  const blocks: string[] = [];
  let textBuf: string[] = [];
  const flushText = () => {
    if (!textBuf.length) return;
    blocks.push(renderInlineMath(textBuf.join("\n")));
    textBuf = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const next = lines[i + 1];
    if (line.includes("|") && next !== undefined && TABLE_SEP_RE.test(next)) {
      while (textBuf.length && !textBuf[textBuf.length - 1]!.trim()) textBuf.pop();
      flushText();
      const body: string[] = [];
      let j = i + 2;
      while (j < lines.length && lines[j]!.trim() && lines[j]!.includes("|")) {
        body.push(lines[j]!);
        j++;
      }
      blocks.push(renderTable(line, next, body));
      while (j < lines.length && !lines[j]!.trim()) j++;
      i = j;
      continue;
    }
    textBuf.push(line);
    i++;
  }
  flushText();
  return blocks.join("");
}

export function mathToHtml(source: string): string {
  if (!source) return "";
  const hit = mathHtmlCache.get(source);
  if (hit !== undefined) {
    mathHtmlCache.delete(source);
    mathHtmlCache.set(source, hit);
    return hit;
  }
  const html = computeMathHtml(source);
  if (source.length <= 4000) {
    if (mathHtmlCache.size >= MATH_CACHE_LIMIT) {
      const oldestKey = mathHtmlCache.keys().next().value;
      if (oldestKey !== undefined) mathHtmlCache.delete(oldestKey);
    }
    mathHtmlCache.set(source, html);
  }
  return html;
}

export const MathText = memo(function MathText({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  const html = useMemo(() => mathToHtml(children ?? ""), [children]);
  return (
    <div
      className={cn("math-body leading-relaxed", className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
