import katex from "katex";
import "katex/dist/katex.min.css";
import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { wrapLongDisplayLatex } from "@/lib/math-format";
import { formatSubQuestionsOnNewLines } from "@/lib/slide-split";
import { cn } from "@/lib/utils";

function renderSegment(tex: string, display: boolean) {
  const prepared = display ? wrapLongDisplayLatex(tex) : tex;
  try {
    return katex.renderToString(prepared, {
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

function renderPlainWithHighlights(text: string): string {
  const escaped = escapeHtml(text);
  // Highlight **key terms** safely without raw HTML injection
  const highlighted = escaped.replace(
    /\*\*([^*\n]+?)\*\*/g,
    '<strong class="math-key-term">$1</strong>',
  );
  return highlighted.replace(/\n/g, "<br/>");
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
      return renderPlainWithHighlights(part);
    })
    .join("");
}

const BULLET_LINE_RE = /^\s*(?:[-•])\s+(.+)$/;
const SUBQ_START_RE = /^\s*(?:\((?:i{1,3}|iv|v|vi{0,3}|ix|x|[a-h])\)|[a-h]\))\s+/i;
const OR_ONLY_RE = /^\s*(?:\*{0,2})OR(?:\*{0,2})\s*$/;

function renderParagraphs(text: string): string {
  const paras = text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paras.length <= 1) {
    const only = paras[0] ?? "";
    if (!only) return "";
    if (OR_ONLY_RE.test(only)) return `<div class="math-or-line">${renderInlineMath(only)}</div>`;
    if (SUBQ_START_RE.test(only)) return `<div class="math-subq">${renderInlineMath(only)}</div>`;
    return renderInlineMath(text);
  }
  return paras
    .map((p) => {
      if (OR_ONLY_RE.test(p)) return `<div class="math-or-line">${renderInlineMath(p)}</div>`;
      if (SUBQ_START_RE.test(p)) return `<div class="math-subq">${renderInlineMath(p)}</div>`;
      return `<div class="math-para">${renderInlineMath(p)}</div>`;
    })
    .join("");
}

function renderBlocksWithBullets(text: string): string {
  const lines = text.split(/\r?\n/);
  const hasBullet = lines.some((l) => BULLET_LINE_RE.test(l));
  if (!hasBullet) return renderParagraphs(text);

  const blocks: string[] = [];
  let textBuf: string[] = [];
  let bulletBuf: string[] = [];

  const flushText = () => {
    if (!textBuf.length) return;
    blocks.push(renderParagraphs(textBuf.join("\n")));
    textBuf = [];
  };
  const flushBullets = () => {
    if (!bulletBuf.length) return;
    blocks.push(
      `<ul class="math-bullet-list">${bulletBuf
        .map((item) => `<li>${renderInlineMath(item)}</li>`)
        .join("")}</ul>`,
    );
    bulletBuf = [];
  };

  for (const line of lines) {
    const m = line.match(BULLET_LINE_RE);
    if (m) {
      flushText();
      bulletBuf.push(m[1]!.trim());
    } else if (!line.trim() && bulletBuf.length) {
      flushBullets();
    } else {
      flushBullets();
      textBuf.push(line);
    }
  }
  flushBullets();
  flushText();
  return blocks.join("");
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
  if (!source.includes("|")) return renderBlocksWithBullets(source);
  const lines = source.split(/\r?\n/);
  const blocks: string[] = [];
  let textBuf: string[] = [];
  const flushText = () => {
    if (!textBuf.length) return;
    blocks.push(renderBlocksWithBullets(textBuf.join("\n")));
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

/**
 * Scales down any wide display equation that still exceeds its container width
 * (e.g. wide matrices or nested fractions) so it stays fully visible with zero
 * horizontal scrollbars.
 */
function fitDisplayEquations(container: HTMLElement) {
  const displays = container.querySelectorAll<HTMLElement>(".katex-display");
  if (!displays.length) return;
  const maxWidth = container.clientWidth;
  if (!maxWidth) return;

  for (const displayEl of displays) {
    const katexEl = displayEl.querySelector<HTMLElement>(":scope > .katex");
    if (!katexEl) continue;

    katexEl.style.transform = "";
    katexEl.style.transformOrigin = "";
    displayEl.style.height = "";

    const naturalW = katexEl.scrollWidth;
    const naturalH = katexEl.offsetHeight;
    if (naturalW > maxWidth + 2 && naturalW > 0) {
      const ratio = Math.max(0.5, (maxWidth - 2) / naturalW);
      katexEl.style.transformOrigin = "left top";
      katexEl.style.transform = `scale(${ratio.toFixed(4)})`;
      if (naturalH > 0) {
        displayEl.style.height = `${Math.ceil(naturalH * ratio)}px`;
      }
    }
  }
}

export const MathText = memo(function MathText({
  children,
  className,
  breakSubQuestions = false,
}: {
  children: string;
  className?: string;
  breakSubQuestions?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const preparedSource = useMemo(
    () => (breakSubQuestions ? formatSubQuestionsOnNewLines(children ?? "") : (children ?? "")),
    [children, breakSubQuestions],
  );
  const html = useMemo(() => mathToHtml(preparedSource), [preparedSource]);
  const hasDisplayMath = html.includes("katex-display");

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !hasDisplayMath) return;
    fitDisplayEquations(el);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => fitDisplayEquations(el));
    observer.observe(el);
    return () => observer.disconnect();
  }, [html, hasDisplayMath]);

  return (
    <div
      ref={ref}
      className={cn("math-body leading-relaxed", className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
