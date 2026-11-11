import type { Difficulty, Question, QuestionType } from "./types";

export function normaliseText(s: string) {
  return s
    .toLowerCase()
    .replace(/\$+/g, "")
    .replace(/\\[a-z]+/g, (m) => m)
    .replace(/[^a-z0-9\\]+/g, " ")
    .trim();
}

/** Duplicate key: normalised text + class + subject + chapter + marks. */
export function dupKey(q: Pick<Question, "content" | "classLevel" | "subject" | "chapter" | "marks">) {
  return [normaliseText(q.content), q.classLevel, q.subject, q.chapter.toLowerCase(), q.marks].join("|");
}

/** Detect raw HTML line-break markup that MathText displays as literal text. */
export function hasRawBrMarkup(q: Pick<Question, "content" | "options">) {
  return /<\/?br\b[^>]*>?/i.test([q.content, ...q.options].join("\n"));
}

/** Derive question-paper subject and total marks from its current question set. */
export function worksheetSummary(
  questions: Question[],
  fallbackSubject: string,
  fallbackMarks: number,
) {
  const subjects = [...new Set(questions.map((q) => q.subject.trim()).filter(Boolean))];
  return {
    subject: subjects.length ? subjects.join(", ") : fallbackSubject,
    maxMarks: questions.length ? questions.reduce((total, q) => total + q.marks, 0) : fallbackMarks,
  };
}

// ---------------- auto selection ----------------

export interface AutoSelectCriteria {
  board: string; // "All" allowed
  classLevel: string;
  subject: string;
  chapters: string[]; // chapter names; must be non-empty
  topics: string[]; // optional
  types: QuestionType[]; // optional
  yearFrom: string;
  yearTo: string;
  /** marks value → number of questions wanted */
  distribution: Record<number, number>;
  /** Easy/Medium/Hard percentages (sum 100) or null to ignore */
  difficulty: Record<Difficulty, number> | null;
  excludeIds: string[]; // e.g. already in paper when repeats are not allowed
  seed: number;
}

export interface AutoSelectResult {
  picked: Question[];
  warnings: string[];
  pool: Question[];
}

/** Deterministic PRNG so a seed reproduces the same paper. */
export function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rand: () => number) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export function eligiblePool(bank: Question[], c: AutoSelectCriteria) {
  const chapters = new Set(c.chapters);
  const topics = new Set(c.topics);
  const types = new Set(c.types);
  const exclude = new Set(c.excludeIds);
  return bank.filter((q) => {
    if (exclude.has(q.id)) return false;
    if (c.board !== "All" && q.board !== c.board) return false;
    if (q.classLevel !== c.classLevel || q.subject !== c.subject) return false;
    if (!chapters.has(q.chapter)) return false;
    if (topics.size && !topics.has(q.topic ?? "")) return false;
    if (types.size && !types.has(q.questionType)) return false;
    if (c.yearFrom || c.yearTo) {
      const ys = yearList(q.year);
      if (!ys.some((y) => (!c.yearFrom || y >= c.yearFrom) && (!c.yearTo || y <= c.yearTo))) return false;
    }
    return true;
  });
}

/** Splits a year field like "2018, 2020 / 2023" into clean individual years. */
export function yearList(year: string | undefined | null): string[] {
  return Array.from(new Set(String(year ?? "").split(/[,;/|]+/).map((y) => y.trim()).filter(Boolean)));
}

/** Year-filter match: "All", "No Year" (blank), or any one of the question's years. */
export function matchesYear(year: string | undefined | null, filter: string): boolean {
  if (filter === "All") return true;
  const ys = yearList(year);
  if (filter === NO_YEAR) return ys.length === 0;
  return ys.includes(filter.trim());
}
export const NO_YEAR = "No Year";

/** Splits n into Easy/Medium/Hard counts by largest remainder. */
export function splitByDifficulty(n: number, pct: Record<Difficulty, number>) {
  const keys: Difficulty[] = ["Easy", "Medium", "Hard"];
  const total = keys.reduce((s, k) => s + pct[k], 0) || 1;
  const raw = keys.map((k) => (n * pct[k]) / total);
  const out = raw.map(Math.floor);
  let left = n - out.reduce((s, v) => s + v, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) if (left-- > 0) out[i]! += 1;
  return Object.fromEntries(keys.map((k, i) => [k, out[i]!])) as Record<Difficulty, number>;
}

/**
 * Picks questions strictly from the selected class/subject/chapters. Never substitutes from other
 * chapters; shortfalls are reported as warnings. Chapters are rotated so coverage is spread evenly.
 */
export function autoSelect(bank: Question[], c: AutoSelectCriteria): AutoSelectResult {
  const rand = rng(c.seed);
  const pool = eligiblePool(bank, c);
  const warnings: string[] = [];
  const picked: Question[] = [];
  const used = new Set<string>();
  const usedText = new Set<string>();

  const take = (cands: Question[], n: number) => {
    // Round-robin across chapters for spread.
    const byChapter = new Map<string, Question[]>();
    for (const q of shuffle(cands, rand)) byChapter.set(q.chapter, [...(byChapter.get(q.chapter) ?? []), q]);
    const queues = shuffle([...byChapter.values()], rand);
    const out: Question[] = [];
    while (out.length < n && queues.some((q) => q.length)) {
      for (const queue of queues) {
        if (out.length >= n) break;
        while (queue.length) {
          const q = queue.shift()!;
          const t = normaliseText(q.content);
          if (used.has(q.id) || usedText.has(t)) continue;
          used.add(q.id);
          usedText.add(t);
          out.push(q);
          break;
        }
      }
    }
    return out;
  };

  for (const [mk, want] of Object.entries(c.distribution)) {
    const marks = Number(mk);
    if (!want) continue;
    const cands = pool.filter((q) => q.marks === marks);
    if (c.difficulty) {
      const plan = splitByDifficulty(want, c.difficulty);
      let count = 0;
      for (const d of ["Easy", "Medium", "Hard"] as Difficulty[]) {
        if (!plan[d]) continue;
        const got = take(cands.filter((q) => q.difficulty === d), plan[d]);
        picked.push(...got);
        count += got.length;
      }
      // Backfill from other difficulties of the same marks so the target total is still met.
      if (count < want) {
        const extra = take(cands, want - count);
        picked.push(...extra);
        count += extra.length;
      }
      if (count < want)
        warnings.push(`${marks}-mark: wanted ${want}, only ${count} available in the selected chapters.`);
    } else {
      const got = take(cands, want);
      picked.push(...got);
      if (got.length < want)
        warnings.push(`${marks}-mark: wanted ${want}, only ${got.length} available in the selected chapters.`);
    }
  }
  return { picked, warnings, pool };
}

/** True when a question describes a figure but has no image attached yet. */
export function needsFigureImage(q: { figureDescription?: string; diagramDataUrl?: string | undefined }): boolean {
  return Boolean(q.figureDescription?.trim()) && !q.diagramDataUrl;
}

const SUBPART = /(?:^|\n)\s*(?=\((?:i{1,3}|iv|v|vi{0,3}|ix|x|[a-h])\)\s)/;

/**
 * Splits a long or multi-part question into consecutive slide texts.
 * The first part keeps the full passage; later parts get a short "continued" header.
 */
export function splitForSlides(content: string, maxChars = 600): string[] {
  const text = content.trim();
  const pieces = text.split(new RegExp(SUBPART.source, "g")).map((p) => p.trim()).filter(Boolean);
  let context = "";
  let parts: string[] = [];
  if (pieces.length > 1 && /^\(/.test(pieces[1]!)) {
    if (/^\(/.test(pieces[0]!)) parts = pieces;
    else { context = pieces[0]!; parts = pieces.slice(1); }
  }
  if (parts.length < 2) {
    if (text.length <= maxChars) return [text];
    const paras = text.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
    const chunks: string[] = [];
    let cur = "";
    for (const p of paras) {
      if (cur && cur.length + p.length > maxChars) {
        chunks.push(cur);
        cur = p;
      } else cur = cur ? `${cur}\n\n${p}` : p;
    }
    if (cur) chunks.push(cur);
    return chunks.length > 1 ? chunks.map((c, i) => (i ? `(Continued)\n\n${c}` : c)) : [text];
  }
  const short = context.length > 140 ? `${context.slice(0, 140).trimEnd()}…` : context;
  // Group subparts so each slide stays under maxChars.
  const groups: string[] = [];
  let cur = "";
  for (const p of parts) {
    if (cur && cur.length + p.length > maxChars / 2) {
      groups.push(cur);
      cur = p;
    } else cur = cur ? `${cur}\n\n${p}` : p;
  }
  if (cur) groups.push(cur);
  if (groups.length === 1 && text.length <= maxChars) return [text];
  return groups.map((g, i) =>
    i === 0 ? (context ? `${context}\n\n${g}` : g) : short ? `(Continued) ${short}\n\n${g}` : `(Continued)\n\n${g}`,
  );
}

/** True when a question is Assertion-Reasoning (by type or by "Assertion (A)" text). */
export function isAssertionReason(q: { questionType?: string; content: string }): boolean {
  return q.questionType === "Assertion-Reasoning" || /assertion\s*\(a\)/i.test(q.content);
}

/** Section A ordering: regular questions first, Assertion-Reasoning last (stable). */
export function orderSectionA<T extends { questionType?: string; content: string }>(items: T[]): T[] {
  return [...items.filter((q) => !isAssertionReason(q)), ...items.filter((q) => isAssertionReason(q))];
}

/** True when a question has no answer key saved yet. */
export function missingAnswer(q: { answer?: string | undefined }): boolean {
  return !q.answer?.trim();
}
