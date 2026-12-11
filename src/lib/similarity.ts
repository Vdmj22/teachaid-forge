import type { DuplicateStatus } from "./types";

const STOPWORDS = new Set([
  "the",
  "and",
  "of",
  "to",
  "in",
  "is",
  "on",
  "at",
  "by",
  "an",
  "or",
  "as",
  "if",
  "it",
  "for",
  "are",
  "was",
  "were",
  "be",
  "with",
  "that",
  "this",
  "from",
  "which",
  "following",
]);

function normalizeMathFragment(raw: string): string {
  return raw
    .replace(/\\(?:d|t|c)?frac\b/g, " frac ")
    .replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, " ")
    .replace(/\\\(|\\\)|\\\[|\\\]|\$\$/g, " ")
    .replace(/[$]/g, " ")
    .replace(/\\times\b|\\cdot\b/g, " * ")
    .replace(/\\div\b/g, " / ")
    .replace(/\\pm\b/g, " +- ")
    .replace(/\\le(?:q)?\b/g, " <= ")
    .replace(/\\ge(?:q)?\b/g, " >= ")
    .replace(/\\ne(?:q)?\b/g, " != ")
    .replace(/\\/g, " ")
    .replace(/([+\-=^*<>])/g, " $1 ")
    .replace(/([a-z0-9])\//gi, "$1 / ")
    .replace(/\/([a-z0-9])/gi, " / $1");
}

function finalizeNormalized(raw: string): string {
  return normalizeMathFragment(raw)
    .toLowerCase()
    .replace(/[^a-z0-9+\-=^*<>[\]/\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeStem(
  text: string | undefined | null,
  questionType?: string | undefined | null,
): string {
  if (!text || typeof text !== "string") return "";
  try {
    let clean = text;
    const type = (questionType || "").toLowerCase();

    if (type.includes("mcq")) {
      clean = clean.replace(/(?:^|\n)\s*\*{0,2}options?\*{0,2}\s*[:-]?\s*(?=[\n(]|$)/gi, "\n");
      clean = clean.replace(/(?:^|\n|\s)(?:\([a-d]\)|(?:^|\n)\s*[a-d][).])\s+[\s\S]*$/i, "");
      clean = clean.replace(/(?:^|\n)\s*(?:answer|solution|explanation)\s*[:-][\s\S]*$/i, "");
    } else if (type.includes("assertion") || type.includes("reason")) {
      clean = clean.replace(/\b(?:assertion|reason)\s*(?:\([ar]\))?\s*[:.-]/gi, " ");
      clean = clean.replace(/(?:^|\n)\s*[ar]\s*[:.-]/gi, " ");
    } else if (type.includes("case") || type.includes("passage")) {
      clean = clean.replace(/^\s*(?:case\s*(?:study)?|passage)\s*[:-]?\s*/i, " ");
      clean = clean.replace(/\b(?:read the following(?: passage| case study)?(?: and answer[^.\n]*)?[.:]?)/gi, " ");
    } else if (type.includes("fill") || type.includes("blank")) {
      clean = clean.replace(/_{2,}|\[\s*blank\s*\]/gi, " [blank] ");
    } else if (type.includes("true") || type.includes("false")) {
      clean = clean.replace(/\b(?:state whether(?: the following statement is)? true or false|true\s*\/\s*false)\s*[:-]?/gi, " ");
    } else {
      clean = clean.replace(/(?:^|\n)\s*(?:answer|solution|hint|explanation)\s*[:-][\s\S]*$/i, "");
    }

    return finalizeNormalized(clean);
  } catch {
    return "";
  }
}

export function tokenizeNormalized(norm: string): Set<string> {
  if (!norm) return new Set();
  const out = new Set<string>();
  for (const tok of norm.split(" ")) {
    if (!tok || STOPWORDS.has(tok)) continue;
    out.add(tok);
  }
  return out;
}

function jaccardSets(ta: Set<string>, tb: Set<string>): number {
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) {
    if (tb.has(t)) shared += 1;
  }
  const union = ta.size + tb.size - shared;
  return union > 0 ? shared / union : 0;
}

function splitAssertionReason(text: string): { assertion: string; reason: string } | null {
  const m = text.match(
    /(?:assertion(?:\s*\([ar]\))?|statement\s*1|\bA)\s*[:.-]\s*([\s\S]+?)\s+(?:reason(?:\s*\([ar]\))?|statement\s*2|\bR)\s*[:.-]\s*([\s\S]+)/i,
  );
  if (!m?.[1] || !m[2]) return null;
  return { assertion: m[1].trim(), reason: m[2].trim() };
}

function splitCaseStudy(text: string): { passage: string; subquestions: string } | null {
  const m = text.match(
    /^([\s\S]{30,}?)(?:\n\s*|\s+)(?:\(i\)|\(1\)|\(a\)|q\.?\s*1[.)]|sub-?questions?\s*[:-]?)([\s\S]+)$/i,
  );
  if (!m?.[1] || !m[2]) return null;
  return { passage: m[1].trim(), subquestions: m[2].trim() };
}

function textSimilarity(
  a: string,
  b: string,
  typeA?: string | null,
  typeB?: string | null,
): number {
  const na = normalizeStem(a, typeA);
  const nb = normalizeStem(b, typeB);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  return jaccardSets(tokenizeNormalized(na), tokenizeNormalized(nb));
}

export function similarity(
  a: string | undefined | null,
  b: string | undefined | null,
  typeA?: string | undefined | null,
  typeB?: string | undefined | null,
): number {
  if (!a || !b || typeof a !== "string" || typeof b !== "string") return 0;
  try {
    const tA = (typeA || "").toLowerCase();
    const tB = (typeB || "").toLowerCase();

    if (
      (tA.includes("assertion") || tA.includes("reason")) &&
      (tB.includes("assertion") || tB.includes("reason"))
    ) {
      const arA = splitAssertionReason(a);
      const arB = splitAssertionReason(b);
      if (arA && arB) {
        const aScore = textSimilarity(arA.assertion, arB.assertion);
        const rScore = textSimilarity(arA.reason, arB.reason);
        return 0.5 * aScore + 0.5 * rScore;
      }
    }

    if (
      (tA.includes("case") || tA.includes("passage")) &&
      (tB.includes("case") || tB.includes("passage"))
    ) {
      const csA = splitCaseStudy(a);
      const csB = splitCaseStudy(b);
      if (csA && csB) {
        const pScore = textSimilarity(csA.passage, csB.passage, typeA, typeB);
        const sScore = textSimilarity(csA.subquestions, csB.subquestions);
        return 0.5 * pScore + 0.5 * sScore;
      }
    }

    return textSimilarity(a, b, typeA, typeB);
  } catch (e) {
    console.error("Similarity calculation error:", e);
    return 0;
  }
}

export function classify(score: number): DuplicateStatus {
  if (score >= 0.97) return "EXACT";
  if (score >= 0.7) return "SIMILAR";
  if (score >= 0.45) return "VARIANT";
  return "UNIQUE";
}
