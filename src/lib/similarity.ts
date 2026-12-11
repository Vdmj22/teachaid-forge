import type { DuplicateStatus } from "./types";

export function normalizeStem(text: string | undefined | null, questionType?: string | undefined | null): string {
  if (!text || typeof text !== "string") return "";
  try {
    let clean = text;

    // 1. Math normalization
    clean = clean
      .replace(/\\d?frac/g, "frac")
      .replace(/\\left|\\right/g, "")
      .replace(/[$]/g, "");

    // 2. Type-specific non-stem stripping
    const type = (questionType || "").toLowerCase();
    if (type.includes("mcq")) {
      clean = clean.replace(/(?:options?:)?\s*(?:[a-d][).]\s*.*)+/gi, "");
      clean = clean.replace(/(?:answer|solution|explanation):.*/gi, "");
    } else if (type.includes("assertion") || type.includes("reason")) {
      clean = clean.replace(/\b(?:assertion|reason|a|r)\s*[:.-]/gi, " ");
    } else if (type.includes("case") || type.includes("passage")) {
      clean = clean.replace(/\b(?:case|passage|read the following).*?[:.-]/gi, " ");
    } else if (type.includes("fill") || type.includes("blank")) {
      clean = clean.replace(/_{3,}|\[\s*blank\s*\]/gi, "[BLANK]");
    } else if (type.includes("true") || type.includes("false")) {
      clean = clean.replace(/\b(?:true or false|state whether true or false).*?[?.]/gi, "");
    } else {
      clean = clean.replace(/(?:answer|solution|hint|explanation):.*/gi, "");
    }

    return clean
      .toLowerCase()
      .replace(/[^a-z0-9\s[\]]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    return "";
  }
}

function tokens(text: string | undefined | null, questionType?: string | undefined | null): Set<string> {
  const norm = normalizeStem(text, questionType);
  if (!norm) return new Set();
  return new Set(norm.split(" ").filter((t) => t.length > 2 || t === "[blank]"));
}

export function similarity(
  a: string | undefined | null,
  b: string | undefined | null,
  typeA?: string | undefined | null,
  typeB?: string | undefined | null,
): number {
  try {
    const na = normalizeStem(a, typeA);
    const nb = normalizeStem(b, typeB);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    const ta = tokens(a, typeA);
    const tb = tokens(b, typeB);
    if (ta.size === 0 || tb.size === 0) return 0;
    let shared = 0;
    ta.forEach((t) => {
      if (tb.has(t)) shared += 1;
    });
    return shared / new Set([...ta, ...tb]).size;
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
