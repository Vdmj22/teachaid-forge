/**
 * Pure LaTeX display-math formatting helpers so long equations wrap cleanly at
 * binary operators instead of triggering horizontal scrollbars on slides.
 */

const MULTILINE_ENV_RE =
  /\\\\|\\begin\{\s*(?:aligned|align\*?|gather\*?|multline\*?|cases|dcases|array|matrix|pmatrix|bmatrix|vmatrix|Bmatrix|Vmatrix|split)\s*\}/;

const BREAK_COMMANDS = [
  "\\times",
  "\\cdot",
  "\\implies",
  "\\Rightarrow",
  "\\iff",
  "\\Leftrightarrow",
  "\\le",
  "\\leq",
  "\\ge",
  "\\geq",
  "\\approx",
  "\\equiv",
  "\\pm",
  "\\mp",
] as const;

interface BreakPoint {
  index: number;
  length: number;
  op: string;
}

/**
 * Finds top-level binary operators (=, +, -, \times, etc.) outside nested
 * braces, \left...\right pairs, and \begin...\end environments.
 */
function findTopLevelBreakPoints(tex: string): BreakPoint[] {
  const points: BreakPoint[] = [];
  let braceDepth = 0;
  let leftRightDepth = 0;
  let envDepth = 0;

  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i]!;

    if (ch === "\\") {
      // Check \begin{...} / \end{...}
      if (tex.startsWith("\\begin{", i)) {
        envDepth++;
        const close = tex.indexOf("}", i + 7);
        if (close > i) i = close;
        continue;
      }
      if (tex.startsWith("\\end{", i)) {
        envDepth = Math.max(0, envDepth - 1);
        const close = tex.indexOf("}", i + 5);
        if (close > i) i = close;
        continue;
      }
      if (tex.startsWith("\\left", i) && !/[a-zA-Z]/.test(tex[i + 5] ?? "")) {
        leftRightDepth++;
        i += 4;
        continue;
      }
      if (tex.startsWith("\\right", i) && !/[a-zA-Z]/.test(tex[i + 6] ?? "")) {
        leftRightDepth = Math.max(0, leftRightDepth - 1);
        i += 5;
        continue;
      }

      if (braceDepth === 0 && leftRightDepth === 0 && envDepth === 0) {
        const matched = BREAK_COMMANDS.find(
          (cmd) => tex.startsWith(cmd, i) && !/[a-zA-Z]/.test(tex[i + cmd.length] ?? ""),
        );
        if (matched) {
          points.push({ index: i, length: matched.length, op: matched });
          i += matched.length - 1;
          continue;
        }
      }

      // Skip escaped character / command name
      let j = i + 1;
      if (j < tex.length && /[a-zA-Z]/.test(tex[j]!)) {
        while (j < tex.length && /[a-zA-Z]/.test(tex[j]!)) j++;
        i = j - 1;
      } else if (j < tex.length) {
        i = j;
      }
      continue;
    }

    if (ch === "{") {
      braceDepth++;
      continue;
    }
    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      continue;
    }

    if (braceDepth === 0 && leftRightDepth === 0 && envDepth === 0) {
      if (ch === "=" || ch === "+" || ch === "-") {
        // Skip unary leading +/- right after start or another operator
        const prev = tex.slice(0, i).trimEnd();
        const prevChar = prev[prev.length - 1] ?? "";
        const isUnary = (ch === "+" || ch === "-") && (!prev || /[=+\-(,<>^_]/.test(prevChar));
        if (!isUnary) {
          points.push({ index: i, length: 1, op: ch });
        }
      }
    }
  }

  return points;
}

/**
 * Wraps long single-line display LaTeX expressions into a KaTeX `aligned`
 * environment at top-level binary operators (=, +, -, \times, etc.).
 * Leaves short or already multi-line equations untouched.
 */
export function wrapLongDisplayLatex(rawTex: string, maxChars = 60): string {
  const tex = rawTex.trim();
  if (!tex || tex.length <= maxChars || MULTILINE_ENV_RE.test(tex)) {
    return rawTex;
  }

  const points = findTopLevelBreakPoints(tex);
  if (points.length === 0) return rawTex;

  const segments: string[] = [];
  let lineStart = 0;

  while (tex.length - lineStart > maxChars) {
    const target = lineStart + maxChars;
    const candidates = points.filter((p) => p.index > lineStart + 10 && p.index <= target + 12);
    const preferred =
      candidates.filter((p) => p.index <= target).pop() ??
      candidates[0] ??
      points.find((p) => p.index > lineStart + 10);

    if (!preferred || preferred.index <= lineStart) break;

    const head = tex.slice(lineStart, preferred.index).trim();
    if (head) segments.push(head);
    lineStart = preferred.index;
  }

  const tail = tex.slice(lineStart).trim();
  if (tail) segments.push(tail);

  if (segments.length <= 1) return rawTex;

  // Format into aligned lines; align on leading operator for continuation lines
  const alignedLines = segments.map((seg, idx) => {
    if (idx === 0) return `& ${seg}`;
    return `&\\quad ${seg}`;
  });

  return `\\begin{aligned}${alignedLines.join(" \\\\ ")}\\end{aligned}`;
}
