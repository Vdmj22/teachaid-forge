import type { DuplicateStatus } from "./types";

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/\\dfrac|\\frac|\\left|\\right/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(text: string): Set<string> {
  return new Set(normalize(text).split(" ").filter((t) => t.length > 2));
}

export function similarity(a: string, b: string): number {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  ta.forEach((t) => {
    if (tb.has(t)) shared += 1;
  });
  return shared / new Set([...ta, ...tb]).size;
}

export function classify(score: number): DuplicateStatus {
  if (score >= 0.97) return "EXACT";
  if (score >= 0.7) return "SIMILAR";
  if (score >= 0.45) return "VARIANT";
  return "UNIQUE";
}
