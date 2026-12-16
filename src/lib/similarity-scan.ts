import { normalizeStem, similarity, tokenizeNormalized } from "./similarity";

export interface DuplicateBadgeEntry {
  similarityPct: number;
  isExact: boolean;
}

export interface ScanQuestionInput {
  id: string;
  content: string;
  questionType: string;
  classLevel: string;
  subject?: string | undefined;
  chapter: string;
}

interface PreparedItem {
  raw: ScanQuestionInput;
  norm: string;
  tokens: Set<string>;
  exactKey: string;
  isSpecialType: boolean;
}

function jaccardPrepared(a: PreparedItem, b: PreparedItem): number {
  if (a.isSpecialType || b.isSpecialType) {
    return similarity(a.raw.content, b.raw.content, a.raw.questionType, b.raw.questionType);
  }
  if (!a.norm || !b.norm) return 0;
  if (a.norm === b.norm) return 1;
  if (a.tokens.size === 0 || b.tokens.size === 0) return 0;
  let shared = 0;
  const [smaller, larger] = a.tokens.size <= b.tokens.size ? [a.tokens, b.tokens] : [b.tokens, a.tokens];
  for (const t of smaller) {
    if (larger.has(t)) shared += 1;
  }
  const union = a.tokens.size + b.tokens.size - shared;
  return union > 0 ? shared / union : 0;
}

/**
 * Scans bank questions strictly within the exact same (classLevel, subject) scope
 * (case-insensitive trimmed match), grouped by (classLevel, subject, questionType, chapter)
 * so identical questions across different classes or subjects are never flagged as duplicates.
 */
export function scanBankDuplicates(
  questions: readonly ScanQuestionInput[],
): Array<[string, DuplicateBadgeEntry]> {
  const entries: Array<[string, DuplicateBadgeEntry]> = [];
  if (!Array.isArray(questions) || questions.length <= 1) return entries;

  const groups = new Map<string, ScanQuestionInput[]>();
  for (const q of questions) {
    if (!q?.id || !q?.content) continue;
    const normClass = (q.classLevel ?? "").trim().toLowerCase();
    const normSubject = (q.subject ?? "").trim().toLowerCase();
    const normType = (q.questionType ?? "Other").trim().toLowerCase();
    const normChapter = (q.chapter ?? "Uncategorised").trim().toLowerCase();
    const key = `${normClass}||${normSubject}||${normType}||${normChapter}`;
    const list = groups.get(key);
    if (list) list.push(q);
    else groups.set(key, [q]);
  }

  for (const list of groups.values()) {
    if (list.length <= 1) continue;
    const limit = Math.min(list.length, 300);
    const prepared: PreparedItem[] = new Array(limit);
    for (let i = 0; i < limit; i++) {
      const q = list[i]!;
      const norm = normalizeStem(q.content, q.questionType);
      const t = (q.questionType || "").toLowerCase();
      prepared[i] = {
        raw: q,
        norm,
        tokens: tokenizeNormalized(norm),
        exactKey: q.content.trim().toLowerCase(),
        isSpecialType: t.includes("assertion") || t.includes("reason") || t.includes("case") || t.includes("passage"),
      };
    }

    const seen = new Set<string>();
    for (let i = 0; i < limit; i++) {
      const qi = prepared[i]!;
      if (seen.has(qi.raw.id)) continue;
      for (let j = 0; j < i; j++) {
        const qj = prepared[j]!;
        const score = jaccardPrepared(qi, qj);
        if (score >= 0.6) {
          const pct = Math.round(score * 100);
          seen.add(qi.raw.id);
          entries.push([
            qi.raw.id,
            {
              similarityPct: pct,
              isExact: pct >= 95 || qi.exactKey === qj.exactKey,
            },
          ]);
          break;
        }
      }
    }
  }

  return entries;
}

export interface PaperDuplicateBadgeEntry extends DuplicateBadgeEntry {
  prevNum: number;
}

/**
 * Scans ordered questions within a single paper using pre-tokenized stems,
 * avoiding repeated O(n^2) re-tokenizations on Paper Designer renders.
 */
export function scanPaperDuplicates(
  questions: ReadonlyArray<Pick<ScanQuestionInput, "id" | "content" | "questionType">>,
): Map<string, PaperDuplicateBadgeEntry> {
  const map = new Map<string, PaperDuplicateBadgeEntry>();
  if (!Array.isArray(questions) || questions.length <= 1) return map;

  const prepared: PreparedItem[] = questions.map((q) => {
    const type = q?.questionType ?? "";
    const content = q?.content ?? "";
    const norm = content ? normalizeStem(content, type) : "";
    const t = type.toLowerCase();
    return {
      raw: { id: q?.id ?? "", content, questionType: type, classLevel: "", chapter: "" },
      norm,
      tokens: norm ? tokenizeNormalized(norm) : new Set(),
      exactKey: content.trim().toLowerCase(),
      isSpecialType: t.includes("assertion") || t.includes("reason") || t.includes("case") || t.includes("passage"),
    };
  });

  for (let i = 0; i < prepared.length; i++) {
    const qi = prepared[i]!;
    if (!qi.raw.id || !qi.raw.content) continue;
    for (let j = 0; j < i; j++) {
      const qj = prepared[j]!;
      if (!qj.raw.id || !qj.raw.content) continue;
      const score = jaccardPrepared(qi, qj);
      if (score >= 0.6) {
        const pct = Math.round(score * 100);
        map.set(qi.raw.id, {
          prevNum: j + 1,
          similarityPct: pct,
          isExact: pct >= 95 || qi.exactKey === qj.exactKey,
        });
        break;
      }
    }
  }
  return map;
}
