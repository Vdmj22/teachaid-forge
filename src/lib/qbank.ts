import { boardList, type Difficulty, type Question, type QuestionType } from "./types";
import { matchesClassFilter } from "./syllabus";

export function normaliseText(s: string) {
  return s
    .toLowerCase()
    .replace(/\$+/g, "")
    .replace(/\\[a-z]+/g, (m) => m)
    .replace(/[^a-z0-9\\]+/g, " ")
    .trim();
}

/** Conservative identity: never discard options, maths symbols or classification metadata. */
export function dupKey(q: Pick<Question, "content" | "classLevel" | "subject" | "board" | "chapter" | "marks" | "options" | "questionType" | "figureDescription"> & Pick<Partial<Question>, "diagramDataUrl">) {
  const text = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\$+/g, "").replace(/\s+/g, " ").trim();
  return JSON.stringify([
    text(q.content), q.classLevel, q.subject, q.board, q.chapter, q.marks, q.questionType,
    q.options.map((option) => text(option.replace(/^\s*(?:\([a-d]\)|[a-d][.)])\s*/i, ""))),
    text(q.figureDescription), q.diagramDataUrl ?? "",
  ]);
}

function questionQualityScore(q: Question): number {
  return (
    (q.diagramDataUrl ? 8 : 0) +
    (q.solution?.trim() ? 4 : 0) +
    (q.answer?.trim() ? 2 : 0) +
    (q.options.length ? 1 : 0) +
    (q.chapter.trim() ? 1 : 0)
  );
}

/**
 * Keeps the richest exact copy and every copy referenced by a saved paper or current draft.
 */
export function findDuplicateIds(bank: Question[], protectedIds: ReadonlySet<string> = new Set()): string[] {
  const groups = new Map<string, Question[]>();
  for (const q of bank) {
    const text = normaliseText(q.content);
    if (!text) continue;
    const key = dupKey(q);
    const list = groups.get(key);
    if (list) list.push(q);
    else groups.set(key, [q]);
  }
  const redundant: string[] = [];
  for (const list of groups.values()) {
    if (list.length <= 1) continue;
    const sorted = [...list].sort((a, b) => {
      const diff = questionQualityScore(b) - questionQualityScore(a);
      if (diff !== 0) return diff;
      return a.createdAt - b.createdAt;
    });
    for (const question of sorted.slice(1)) {
      if (!protectedIds.has(question.id)) redundant.push(question.id);
    }
  }
  return redundant;
}

/**
 * Returns one canonical copy per dupKey (preferring the richest, earliest question) while
 * preserving the original list order of the kept items.
 */
export function dedupeUniqueQuestions(items: Question[]): Question[] {
  const bestByKey = new Map<string, Question>();
  for (const q of items) {
    if (!normaliseText(q.content)) continue;
    const key = dupKey(q);
    const cur = bestByKey.get(key);
    if (!cur) {
      bestByKey.set(key, q);
      continue;
    }
    const diff = questionQualityScore(q) - questionQualityScore(cur);
    if (diff > 0 || (diff === 0 && q.createdAt < cur.createdAt)) {
      bestByKey.set(key, q);
    }
  }
  const keepIds = new Set(Array.from(bestByKey.values()).map((q) => q.id));
  return items.filter((q) => !normaliseText(q.content) || keepIds.has(q.id));
}

/** Collects every question ID used in any saved paper's sections. */
export function collectUsedQuestionIds(
  papers: Array<{ sections?: unknown }>,
): Set<string> {
  const used = new Set<string>();
  for (const p of papers) {
    const secs = p.sections;
    if (!secs || typeof secs !== "object") continue;
    for (const ids of Object.values(secs)) {
      if (!Array.isArray(ids)) continue;
      for (const id of ids) if (typeof id === "string" && id) used.add(id);
    }
  }
  return used;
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
  excludeIds: string[]; // e.g. already in paper or used in previous papers when repeats are not allowed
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

export const ALL_BOARDS = "All";

/** Question pickers start unfiltered so a paper's board never hides the rest of the bank. */
export function defaultQuestionPickerBoard(_paperBoard?: string): string {
  return ALL_BOARDS;
}

/** Supports single boards, All, and multi-course comma-separated labels on questions or papers. */
export function matchesBoardFilter(questionBoard: string, filter: string): boolean {
  const selected = filter.trim();
  if (!selected || selected.toLowerCase() === ALL_BOARDS.toLowerCase()) return true;
  const wanted = boardList(selected).map((b) => b.toLowerCase());
  if (!wanted.length) return true;
  const target = boardList(questionBoard).map((b) => b.toLowerCase());
  return wanted.some((w) => target.includes(w));
}

export function eligiblePool(bank: Question[], c: AutoSelectCriteria) {
  const chapters = new Set(c.chapters);
  const topics = new Set(c.topics);
  const types = new Set(c.types);
  const exclude = new Set(c.excludeIds);
  const targetSubject = c.subject.trim().toLowerCase();
  const excludeKeys = new Set<string>();
  if (exclude.size) {
    for (const q of bank) {
      if (exclude.has(q.id) && normaliseText(q.content)) excludeKeys.add(dupKey(q));
    }
  }
  return bank.filter((q) => {
    if (exclude.has(q.id) || (excludeKeys.size && normaliseText(q.content) && excludeKeys.has(dupKey(q)))) return false;
    if (!matchesBoardFilter(q.board, c.board)) return false;
    if (!matchesClassFilter(q.classLevel, c.classLevel)) return false;
    if (q.subject.trim().toLowerCase() !== targetSubject) return false;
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
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(year ?? "").split(/[,;/|]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/** Formats one or more year values into a deduplicated sorted comma-separated string. */
export function formatYearList(years: readonly (string | undefined | null)[]): string {
  return Array.from(new Set(years.flatMap((y) => yearList(y)))).sort().join(", ");
}

/** Combines existing and incoming year values without duplicating years. */
export function mergeYearLists(
  existingYear: string | undefined | null,
  incomingYear: string | undefined | null,
): string {
  return formatYearList([existingYear, incomingYear]);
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
  const usedKeys = new Set<string>();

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
          const q = queue.shift();
          if (!q) break;
          const hasText = Boolean(normaliseText(q.content));
          const t = hasText ? dupKey(q) : "";
          if (used.has(q.id) || (t && usedKeys.has(t))) continue;
          used.add(q.id);
          if (t) usedKeys.add(t);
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
export function needsFigureImage(q: {
  figureDescription?: string;
  diagramDataUrl?: string | undefined;
  hasDiagram?: boolean | undefined;
}): boolean {
  return Boolean(q.figureDescription?.trim()) && !q.diagramDataUrl && !q.hasDiagram;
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

/** True only when a question has neither an answer key nor a written solution. */
export function missingAnswer(q: { answer?: string | null | undefined; solution?: string | null | undefined }): boolean {
  return !q.answer?.trim() && !q.solution?.trim();
}

/** Resolve a saved MCQ key without guessing from partial text or numeric option indexes. */
export function mcqAnswerIndex(answer: string | undefined | null, options: string[]): number {
  const raw = answer?.trim() ?? "";
  if (!raw) return -1;
  const letter = raw.match(/^(?:\(([a-d])\)|([a-d])[.)]?)$/i);
  if (letter) {
    const index = (letter[1] ?? letter[2] ?? "").toLowerCase().charCodeAt(0) - 97;
    return index < options.length ? index : -1;
  }
  const normalise = (value: string) => value.trim().replace(/^\s*(?:\([a-d]\)|[a-d][.)])\s*/i, "")
    .replace(/\$+/g, "").replace(/\s+/g, " ").toLowerCase();
  const matches = options.map((option, index) => normalise(option) === normalise(raw) ? index : -1)
    .filter((index) => index >= 0);
  return matches.length === 1 ? matches[0] ?? -1 : -1;
}

/** Format legacy labelled and unlabelled options identically without changing their meaning. */
export function formatMcqOption(option: string, index: number): string {
  const text = option.replace(/^\s*(?:\([a-h]\)|[a-h][.)])\s*/i, "").trim();
  return `(${String.fromCharCode(97 + index)}) ${text}`;
}

/** Older saved papers lack an exam field; derive it only from their actual questions. */
export function paperBoards(config: { board?: string }, questions: Pick<Question, "board">[]): string[] {
  if (config.board?.trim() && config.board !== "All") return [...new Set(config.board.split(",").map((b) => b.trim()).filter(Boolean))];
  return [...new Set(questions.map((q) => q.board.trim()).filter(Boolean))];
}

export function matchesPaperFilters(
  paper: { title: string; createdBy?: string | undefined; config: { board?: string; classLevel: string; subject: string } },
  boards: string[],
  filters: { search: string; board: string; classLevel: string; subject: string; creator: string },
): boolean {
  return (!filters.search || paper.title.toLowerCase().includes(filters.search.trim().toLowerCase())) &&
    (!filters.board || boards.includes(filters.board)) &&
    (!filters.classLevel || paper.config.classLevel === filters.classLevel) &&
    (!filters.subject || paper.config.subject.split(",").map((s) => s.trim()).includes(filters.subject)) &&
    (!filters.creator || paper.createdBy === filters.creator);
}

export function normaliseMcqAnswer(answer: string | undefined | null, options: string[]): string {
  const index = mcqAnswerIndex(answer, options);
  return index >= 0 ? `(${String.fromCharCode(97 + index)})` : answer?.trim() ?? "";
}

// ---------------- marks-based paper planning ----------------

/** CBSE 80-mark blueprint: marks value → number of questions. */
export const CBSE_80_BLUEPRINT: Record<number, number> = { 1: 20, 2: 5, 3: 6, 4: 3, 5: 4 };

export function distributionTotal(dist: Record<number, number>) {
  return Object.entries(dist).reduce((s, [m, n]) => s + Number(m) * (n || 0), 0);
}

/** Scale a blueprint to any total marks; 1-mark count absorbs the rounding so the total is exact. */
export function scaleDistribution(target: number, base: Record<number, number> = CBSE_80_BLUEPRINT) {
  const t = Math.max(0, Math.round(target));
  const baseTotal = distributionTotal(base) || 1;
  const out: Record<number, number> = {};
  for (const [m, n] of Object.entries(base)) {
    const mk = Number(m);
    out[mk] = mk === 1 ? 0 : Math.floor((n * t) / baseTotal);
  }
  // shrink bigger questions until they fit, then fill the rest with 1-markers
  let rest = t - distributionTotal(out);
  for (const mk of Object.keys(out).map(Number).sort((a, b) => b - a)) {
    while (rest < 0 && (out[mk] ?? 0) > 0) { out[mk]!--; rest += mk; }
  }
  out[1] = rest;
  return out;
}

/** Default General Instructions describing the actual sections and marks. */
export function buildInstructions(
  sections: { key: string; count: number; marks: number[] }[],
  totalMarks: number,
  totalQuestions: number,
) {
  const used = sections.filter((s) => s.count > 0);
  const lines = [
    `This question paper contains ${totalQuestions} questions carrying ${totalMarks} marks in total.`,
  ];
  if (used.length) {
    lines.push(`It is divided into ${used.length} section${used.length > 1 ? "s" : ""}: ${used.map((s) => s.key).join(", ")}.`);
    for (const s of used) {
      const uniq = [...new Set(s.marks)].sort((a, b) => a - b);
      const each = uniq.length === 1 ? `${uniq[0]} mark${uniq[0] === 1 ? "" : "s"} each` : `${uniq.join("/")} marks`;
      lines.push(`Section ${s.key} has ${s.count} question${s.count > 1 ? "s" : ""} of ${each}.`);
    }
  }
  lines.push("All questions are compulsory. Internal choice is provided in some questions.");
  lines.push("Draw neat figures wherever required.");
  return lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
}


/** Suggested time allowed for a paper of the given total marks. */
export function timeForMarks(marks: number): string {
  if (marks <= 20) return "45 minutes";
  if (marks <= 30) return "1 hour";
  if (marks <= 40) return "1½ hours";
  if (marks <= 50) return "2 hours";
  if (marks <= 60) return "2½ hours";
  return "3 hours";
}

/** Paper title built from chosen chapters, e.g. "Class Test — Triangles & Circles". */
export function titleFromChapters(chapters: string[], marks: number): string {
  const kind = marks >= 80 ? "Examination" : marks >= 40 ? "Unit Test" : "Class Test";
  if (!chapters.length) return kind;
  const names = chapters.length > 3 ? [...chapters.slice(0, 3), `+${chapters.length - 3} more`] : chapters;
  return `${kind} — ${names.join(", ")}`;
}

/** Most common class among the paper's questions ("" when empty) — used to auto-fill the paper's class. */
export function dominantClass(qs: Pick<Question, "classLevel">[]): string {
  const counts = new Map<string, number>();
  qs.forEach((q) => q.classLevel && counts.set(q.classLevel, (counts.get(q.classLevel) ?? 0) + 1));
  let best = "";
  let n = 0;
  counts.forEach((c, k) => { if (c > n) { best = k; n = c; } });
  return best;
}
