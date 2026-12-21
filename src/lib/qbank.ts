import {
  boardList,
  DIFFICULTIES,
  formatBoardList,
  formatSourceList,
  formatSubjectList,
  formatTopicList,
  SECTION_KEYS,
  sourceList,
  subjectList,
  SUBJECTS,
  topicList,
  type ChapterTag,
  type Difficulty,
  type Question,
  type QuestionType,
  type SectionKey,
} from "./types";
import {
  chaptersFor,
  classList,
  formatClassList,
  matchesClassFilter,
  NO_CLASS,
  normaliseClass,
  type Chapter,
} from "./syllabus";

export { NO_CLASS };

export const UNIQUE_QUESTION_TAG = "Unique";

/** Case-insensitive tag lookup on a question. */
export function hasQuestionTag(
  q: Pick<Question, "tags"> | undefined | null,
  tag: string,
): boolean {
  const needle = tag.trim().toLowerCase();
  if (!needle) return false;
  return (q?.tags ?? []).some((t) => t.trim().toLowerCase() === needle);
}

/** Toggles a named tag on a question's tag list without duplicating existing tags. */
export function toggleQuestionTag(
  tags: readonly string[] | undefined | null,
  tag: string,
): { tags: string[]; added: boolean } {
  const clean = tag.trim();
  const needle = clean.toLowerCase();
  const current = (tags ?? []).map((t) => t.trim()).filter(Boolean);
  if (!needle) return { tags: current, added: false };
  if (current.some((t) => t.toLowerCase() === needle)) {
    return {
      tags: current.filter((t) => t.toLowerCase() !== needle),
      added: false,
    };
  }
  return { tags: [...current, clean], added: true };
}

export function normaliseText(s: string) {
  return s
    .toLowerCase()
    .replace(/\$+/g, "")
    .replace(/\\[a-z]+/g, (m) => m)
    .replace(/[^a-z0-9\\]+/g, " ")
    .trim();
}

function normaliseDuplicateFragment(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\\dfrac\b/g, "\\frac")
    .replace(/\\tfrac\b/g, "\\frac")
    .replace(/\$+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Strict case-insensitive trimmed (class_level, subject) scope key for duplicate & usage isolation. */
export function questionScopeKey(
  classLevel: string | undefined | null,
  subject: string | undefined | null,
): string {
  return `${(classLevel ?? "").trim().toLowerCase()}||${(subject ?? "").trim().toLowerCase()}`;
}

/** Conservative identity: never discard options, maths symbols or classification metadata. */
export function dupKey(q: Pick<Question, "content" | "classLevel" | "subject" | "board" | "chapter" | "marks" | "options" | "questionType" | "figureDescription"> & Pick<Partial<Question>, "diagramDataUrl">) {
  const text = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\$+/g, "").replace(/\s+/g, " ").trim();
  return JSON.stringify([
    text(q.content), text(q.classLevel), text(q.subject), q.board, q.chapter, q.marks, q.questionType,
    q.options.map((option) => text(option.replace(/^\s*(?:\([a-d]\)|[a-d][.)])\s*/i, ""))),
    text(q.figureDescription), q.diagramDataUrl ?? "",
  ]);
}

/**
 * Content-level identity strictly scoped to (classLevel, subject) (case-insensitive trimmed match).
 * Finds the same question stored across different boards/courses, years, chapters, or marks
 * ONLY within the exact same Class and Subject — never flagging cross-class or cross-subject copies.
 */
export function sameQuestionContentKey(
  q: Pick<Question, "content" | "options" | "figureDescription" | "classLevel" | "subject">,
): string {
  if (!normaliseText(q.content)) return "";
  return JSON.stringify([
    questionScopeKey(q.classLevel, q.subject),
    normaliseDuplicateFragment(q.content),
    q.options.map((option) =>
      normaliseDuplicateFragment(option.replace(/^\s*(?:\([a-h]\)|[a-h][.)])\s*/i, "")),
    ),
    normaliseDuplicateFragment(q.figureDescription),
  ]);
}

function questionQualityScore(q: Question): number {
  return (
    (q.diagramDataUrl || q.hasDiagram ? 8 : 0) +
    (q.solution?.trim() ? 4 : 0) +
    (q.answer?.trim() ? 2 : 0) +
    (q.options.length ? 1 : 0) +
    (q.chapter.trim() ? 1 : 0)
  );
}

function duplicateSurvivorRank(q: Question): number {
  return (
    questionQualityScore(q) * 4 +
    (q.year?.trim() ? 2 : 0) +
    (q.topic?.trim() ? 1 : 0)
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

export type DuplicateMatchKind = "exact" | "cross-scope";

export interface DuplicateGroup {
  key: string;
  kind: DuplicateMatchKind;
  questions: Question[];
  primaryId: string;
  removableIds: string[];
  protectedIds: string[];
  differences: string[];
}

export interface DuplicateScanResult {
  exactGroups: DuplicateGroup[];
  crossScopeGroups: DuplicateGroup[];
  totalExactRemovable: number;
  totalCrossScopeRemovable: number;
  totalGroups: number;
  totalRedundant: number;
}

export interface MergeGroupPlan {
  primaryId: string;
  patch: Partial<Question>;
  undoPatch: Partial<Question>;
  deleteIds: string[];
  keptProtectedIds: string[];
}

function rankGroupCopies(list: Question[], protectedIds: ReadonlySet<string>): Question[] {
  return [...list].sort((a, b) => {
    const aProtected = protectedIds.has(a.id) ? 1 : 0;
    const bProtected = protectedIds.has(b.id) ? 1 : 0;
    if (bProtected !== aProtected) return bProtected - aProtected;
    const rankDiff = duplicateSurvivorRank(b) - duplicateSurvivorRank(a);
    if (rankDiff !== 0) return rankDiff;
    const solDiff = (b.solution?.trim().length ?? 0) - (a.solution?.trim().length ?? 0);
    if (solDiff !== 0) return solDiff;
    return a.createdAt - b.createdAt;
  });
}

function describeGroupDifferences(list: Question[]): string[] {
  const diffs: string[] = [];
  const rawBoards = new Set(list.map((q) => formatBoardList([q.board])));
  const allBoards = formatBoardList(list.map((q) => q.board));
  if (rawBoards.size > 1 && allBoards) diffs.push(`Courses: ${allBoards}`);

  const rawClasses = new Set(list.map((q) => formatClassList([q.classLevel])));
  const allClasses = formatClassList(list.map((q) => q.classLevel));
  if (rawClasses.size > 1 && allClasses) diffs.push(`Classes: ${allClasses}`);

  const rawYears = new Set(list.map((q) => formatYearList([q.year])));
  const allYears = formatYearList(list.map((q) => q.year));
  if (rawYears.size > 1 && allYears) diffs.push(`Years: ${allYears}`);

  const rawSources = new Set(list.map((q) => formatSourceList([q.source])));
  const allSources = formatSourceList(list.map((q) => q.source));
  if (rawSources.size > 1 && allSources) diffs.push(`Books / Sources: ${allSources}`);

  const subjects = [...new Set(list.map((q) => q.subject.trim()).filter(Boolean))];
  if (subjects.length > 1) diffs.push(`Subjects: ${subjects.join(", ")}`);

  const chapters = [...new Set(list.map((q) => q.chapter.trim()).filter(Boolean))];
  if (chapters.length > 1) diffs.push(`Chapters: ${chapters.join(" / ")}`);

  const marks = [...new Set(list.map((q) => q.marks))].sort((a, b) => a - b);
  if (marks.length > 1) diffs.push(`Marks: ${marks.join(", ")}`);

  const types = [...new Set(list.map((q) => q.questionType))];
  if (types.length > 1) diffs.push(`Types: ${types.join(", ")}`);

  const diagramCount = list.filter((q) => Boolean(q.diagramDataUrl || q.hasDiagram)).length;
  if (diagramCount > 0 && diagramCount < list.length) diffs.push("Diagram on some copies");

  const solutionCount = list.filter((q) => Boolean(q.solution?.trim())).length;
  if (solutionCount > 0 && solutionCount < list.length) diffs.push("Solution on some copies");

  const answerCount = list.filter((q) => Boolean(q.answer?.trim())).length;
  if (answerCount > 0 && answerCount < list.length) diffs.push("Answer on some copies");

  return diffs.length ? diffs : ["Identical copies"];
}

function buildDuplicateGroup(
  key: string,
  kind: DuplicateMatchKind,
  list: Question[],
  protectedIds: ReadonlySet<string>,
): DuplicateGroup {
  const ordered = rankGroupCopies(list, protectedIds);
  const primary = ordered[0]!;
  const removableIds = ordered.slice(1).filter((q) => !protectedIds.has(q.id)).map((q) => q.id);
  const groupProtected = ordered.filter((q) => protectedIds.has(q.id)).map((q) => q.id);
  return {
    key,
    kind,
    questions: ordered,
    primaryId: primary.id,
    removableIds,
    protectedIds: groupProtected,
    differences: describeGroupDifferences(ordered),
  };
}

/**
 * Scans the entire question bank for:
 * 1. `exactGroups`: strict `dupKey` matches (safe for one-click merge + cleanup).
 * 2. `crossScopeGroups`: same question text/options/figure across different courses,
 *    classes, chapters, marks, or diagrams (for interactive review & merge).
 */
export function findDuplicateGroups(
  bank: Question[],
  protectedIds: ReadonlySet<string> = new Set(),
): DuplicateScanResult {
  const exactBuckets = new Map<string, Question[]>();
  const contentBuckets = new Map<string, Question[]>();
  const exactKeyById = new Map<string, string>();

  for (const q of bank) {
    if (!normaliseText(q.content)) continue;
    const eKey = dupKey(q);
    exactKeyById.set(q.id, eKey);
    const eList = exactBuckets.get(eKey);
    if (eList) eList.push(q);
    else exactBuckets.set(eKey, [q]);

    const cKey = sameQuestionContentKey(q);
    if (!cKey) continue;
    const cList = contentBuckets.get(cKey);
    if (cList) cList.push(q);
    else contentBuckets.set(cKey, [q]);
  }

  const exactGroups: DuplicateGroup[] = [];
  for (const [key, list] of exactBuckets) {
    if (list.length <= 1) continue;
    exactGroups.push(buildDuplicateGroup(`exact:${key}`, "exact", list, protectedIds));
  }
  exactGroups.sort((a, b) => b.questions.length - a.questions.length || a.questions[0]!.createdAt - b.questions[0]!.createdAt);

  const crossScopeGroups: DuplicateGroup[] = [];
  for (const [key, list] of contentBuckets) {
    if (list.length <= 1) continue;
    const distinctExactKeys = new Set(list.map((q) => exactKeyById.get(q.id)));
    if (distinctExactKeys.size <= 1) continue;
    crossScopeGroups.push(buildDuplicateGroup(`cross:${key}`, "cross-scope", list, protectedIds));
  }
  crossScopeGroups.sort((a, b) => b.questions.length - a.questions.length || a.questions[0]!.createdAt - b.questions[0]!.createdAt);

  const uniqueRemovable = new Set<string>();
  let totalExactRemovable = 0;
  let totalCrossScopeRemovable = 0;
  for (const g of exactGroups) {
    totalExactRemovable += g.removableIds.length;
    for (const id of g.removableIds) uniqueRemovable.add(id);
  }
  for (const g of crossScopeGroups) {
    totalCrossScopeRemovable += g.removableIds.length;
    for (const id of g.removableIds) uniqueRemovable.add(id);
  }

  return {
    exactGroups,
    crossScopeGroups,
    totalExactRemovable,
    totalCrossScopeRemovable,
    totalGroups: exactGroups.length + crossScopeGroups.length,
    totalRedundant: uniqueRemovable.size,
  };
}

/**
 * Builds the minimal field patch needed to fold metadata from duplicate copies into `primary`
 * without discarding years, answers, solutions, diagrams, topics, or tags.
 * When `mergeScope` is true, also combines multi-class and multi-course assignments.
 */
export function buildMergedQuestionPatch(
  primary: Question,
  copies: Question[],
  options?: { mergeScope?: boolean },
): Partial<Question> {
  const others = copies.filter((c) => c.id !== primary.id);
  if (!others.length) return {};
  const all = [primary, ...others];
  const patch: Partial<Question> = {};

  const mergedYears = formatYearList(all.map((q) => q.year));
  if (mergedYears && mergedYears !== primary.year.trim()) {
    patch.year = mergedYears;
  }

  if (options?.mergeScope) {
    const mergedClasses = formatClassList(all.flatMap((q) => classList(q.classLevel)));
    if (mergedClasses && mergedClasses !== formatClassList(classList(primary.classLevel))) {
      patch.classLevel = mergedClasses;
    }
    const mergedBoards = formatBoardList(all.flatMap((q) => boardList(q.board)));
    if (mergedBoards && mergedBoards !== formatBoardList(boardList(primary.board))) {
      patch.board = mergedBoards;
    }
    const mergedSubjects = formatSubjectList(all.flatMap((q) => subjectList(q.subject)));
    if (mergedSubjects && mergedSubjects !== formatSubjectList(subjectList(primary.subject))) {
      patch.subject = mergedSubjects;
    }
    const mergedTopics = formatTopicList(all.flatMap((q) => topicList(q.topic)));
    if (mergedTopics && mergedTopics !== formatTopicList(topicList(primary.topic))) {
      patch.topic = mergedTopics;
    }
  }

  if (!primary.answer?.trim()) {
    const bestAnswer = others.map((q) => q.answer?.trim()).find(Boolean);
    if (bestAnswer) patch.answer = bestAnswer;
  }

  const primarySol = primary.solution?.trim() ?? "";
  let bestSol = primarySol;
  for (const q of others) {
    const sol = q.solution?.trim() ?? "";
    if (sol.length > bestSol.length) bestSol = sol;
  }
  if (bestSol && bestSol !== primarySol) {
    patch.solution = bestSol;
  }

  if (!primary.diagramDataUrl) {
    const withDiagram = others.find((q) => Boolean(q.diagramDataUrl));
    if (withDiagram?.diagramDataUrl) {
      patch.diagramDataUrl = withDiagram.diagramDataUrl;
      if (withDiagram.diagramMimeType) patch.diagramMimeType = withDiagram.diagramMimeType;
      patch.hasDiagram = true;
    }
  }

  if (!primary.figureDescription.trim()) {
    const figDesc = others.map((q) => q.figureDescription.trim()).find(Boolean);
    if (figDesc) patch.figureDescription = figDesc;
  }

  if (!primary.chapter.trim()) {
    const withChapter = others.find((q) => Boolean(q.chapter.trim()));
    if (withChapter) {
      patch.chapter = withChapter.chapter.trim();
      if (withChapter.chapterKey) patch.chapterKey = withChapter.chapterKey;
    }
  } else if (!primary.chapterKey) {
    const matchingKey = others.find(
      (q) => q.chapterKey && q.chapter.trim().toLowerCase() === primary.chapter.trim().toLowerCase(),
    )?.chapterKey;
    if (matchingKey) patch.chapterKey = matchingKey;
  }

  if (!primary.topic?.trim()) {
    const topic = others.map((q) => q.topic?.trim()).find(Boolean);
    if (topic) patch.topic = topic;
  }

  if (!primary.subtopic?.trim()) {
    const subtopic = others.map((q) => q.subtopic?.trim()).find(Boolean);
    if (subtopic) patch.subtopic = subtopic;
  }

  const mergedSources = formatSourceList(all.map((q) => q.source));
  if (mergedSources && mergedSources !== formatSourceList([primary.source])) {
    patch.source = mergedSources;
  }

  if (!primary.syllabus?.trim()) {
    const syllabus = others.map((q) => q.syllabus?.trim()).find(Boolean);
    if (syllabus) patch.syllabus = syllabus;
  }

  const seenTags = new Set<string>();
  const mergedTags: string[] = [];
  for (const q of all) {
    for (const raw of q.tags ?? []) {
      const clean = raw.trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seenTags.has(lower)) continue;
      seenTags.add(lower);
      mergedTags.push(clean);
    }
  }
  const existingTags = (primary.tags ?? []).map((t) => t.trim()).filter(Boolean);
  if (mergedTags.length > existingTags.length) {
    patch.tags = mergedTags;
  }

  const mergedChapterTags = mergeChapterTags(
    primary.chapterTags,
    others.flatMap((q) => q.chapterTags ?? []),
  );
  if (mergedChapterTags.length > normalizeChapterTags(primary.chapterTags).length) {
    patch.chapterTags = mergedChapterTags;
  }

  return patch;
}

/**
 * Plans a safe merge for one duplicate group: computes the survivor patch, its exact undo
 * patch, and the unreferenced duplicate IDs that can be removed without breaking saved papers.
 */
export function planGroupMerge(
  groupQuestions: Question[],
  primaryId: string,
  protectedIds: ReadonlySet<string> = new Set(),
  options?: { mergeScope?: boolean },
): MergeGroupPlan | null {
  if (groupQuestions.length < 2) return null;
  const primary = groupQuestions.find((q) => q.id === primaryId) ?? groupQuestions[0]!;
  const others = groupQuestions.filter((q) => q.id !== primary.id);
  const patch = buildMergedQuestionPatch(primary, others, options);
  const undoPatch: Partial<Question> = {};
  for (const key of Object.keys(patch) as Array<keyof Question>) {
    (undoPatch as Record<string, unknown>)[key] = primary[key];
  }
  const deleteIds = others.filter((q) => !protectedIds.has(q.id)).map((q) => q.id);
  const keptProtectedIds = others.filter((q) => protectedIds.has(q.id)).map((q) => q.id);
  return {
    primaryId: primary.id,
    patch,
    undoPatch,
    deleteIds,
    keptProtectedIds,
  };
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
  const subjects = Array.from(new Set(questions.flatMap((q) => subjectList(q.subject))));
  return {
    subject: subjects.length ? subjects.join(", ") : fallbackSubject,
    maxMarks: questions.length ? questions.reduce((total, q) => total + q.marks, 0) : fallbackMarks,
  };
}

/**
 * Resolves the display/export subject for Paper Designer without silently concatenating
 * multiple subjects from individual question records (e.g. "Applied Mathematics, Mathematics").
 * - Always preserves a non-empty teacher-selected / Blueprint-handed-off subject.
 * - Falls back to the single dominant subject when empty and multi-scope is OFF.
 * - Only joins all distinct question subjects when `allowMultiScope` is explicitly enabled.
 */
export function resolvePaperSubject(
  questions: ReadonlyArray<Pick<Question, "subject">>,
  explicitSubject: string | undefined | null,
  allowMultiScope = false,
): string {
  const explicit = (explicitSubject ?? "").trim();
  if (explicit) return explicit;
  if (!questions.length) return "";
  if (allowMultiScope) {
    return Array.from(new Set(questions.flatMap((q) => subjectList(q.subject)))).join(", ");
  }
  const counts = new Map<string, number>();
  for (const q of questions) {
    for (const s of subjectList(q.subject)) {
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
  }
  let best = "";
  let bestCount = 0;
  counts.forEach((count, name) => {
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  });
  return best;
}

export const ONE_MARK_NON_MCQ_FILTER = "__1m_non_mcq__";
export const ONE_MARK_NON_MCQ_LABEL = "1M Non-MCQ";

const TYPE_ALIAS_MAP: Record<string, QuestionType> = {
  mcq: "MCQ",
  "multiple choice": "MCQ",
  "multiple-choice": "MCQ",
  "single choice": "MCQ",
  vsa: "Short Answer",
  "very short answer": "Short Answer",
  "very-short answer": "Short Answer",
  "short answer": "Short Answer",
  sa: "Short Answer",
  subjective: "Short Answer",
  numerical: "Short Answer",
  "assertion-reasoning": "Assertion-Reasoning",
  "assertion reasoning": "Assertion-Reasoning",
  assertion_reason: "Assertion-Reasoning",
  "assertion reason": "Assertion-Reasoning",
  ar: "Assertion-Reasoning",
  "a/r": "Assertion-Reasoning",
  "long answer": "Long Answer",
  la: "Long Answer",
  "case study": "Case Study",
  "case-study": "Case Study",
  case_study: "Case Study",
  "source based": "Case Study",
  "fill in the blanks": "Fill in the Blanks",
  "fill in the blank": "Fill in the Blanks",
  "fill-in-the-blanks": "Fill in the Blanks",
  fill_blank: "Fill in the Blanks",
  fib: "Fill in the Blanks",
  "true/false": "True/False",
  "true or false": "True/False",
  true_false: "True/False",
  "t/f": "True/False",
};

/** Maps legacy / snake_case / abbreviated question types (vsa, mcq, assertion_reason, fill_blank, true_false) to canonical QuestionType. */
export function tryNormalizeQuestionType(raw: string | undefined | null): QuestionType | undefined {
  const key = (raw ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return undefined;
  return TYPE_ALIAS_MAP[key];
}

/** Normalizes a question's type, falling back safely from marks/options without misclassifying 1M VSA as MCQ. */
export function normalizeQuestionType(
  raw: string | undefined | null,
  marks?: number,
  options?: readonly string[],
): QuestionType {
  const matched = tryNormalizeQuestionType(raw);
  if (matched) return matched;
  if ((options?.length ?? 0) >= 2) return "MCQ";
  if (marks === 4) return "Case Study";
  if ((marks ?? 0) >= 5) return "Long Answer";
  return "Short Answer";
}

/** True when a 1-mark question is non-MCQ (VSA / Assertion-Reasoning / Fill in the Blanks / True/False). */
export function isOneMarkNonMcq(
  q: Pick<Question, "marks" | "questionType"> & Partial<Pick<Question, "options">>,
): boolean {
  if (q.marks !== 1) return false;
  return normalizeQuestionType(q.questionType, q.marks, q.options) !== "MCQ";
}

/** Distinct display label separating 1-mark VSA from MCQ and other question types. */
export function formatQuestionTypeLabel(
  q: Pick<Question, "questionType" | "marks"> & Partial<Pick<Question, "options">>,
): string {
  const canonical = normalizeQuestionType(q.questionType, q.marks, q.options);
  if (canonical === "Short Answer" && q.marks === 1) return "VSA";
  return canonical;
}

/** Matches a question type filter ("All", ONE_MARK_NON_MCQ_FILTER, or any canonical/legacy type). */
export function matchesQuestionTypeFilter(
  q: Pick<Question, "questionType" | "marks"> & Partial<Pick<Question, "options">>,
  filter: string | undefined | null,
): boolean {
  const clean = (filter ?? "").trim();
  if (!clean || clean.toLowerCase() === "all") return true;
  if (clean === ONE_MARK_NON_MCQ_FILTER) return isOneMarkNonMcq(q);
  const wanted = tryNormalizeQuestionType(clean);
  if (!wanted) return (q.questionType ?? "").trim().toLowerCase() === clean.toLowerCase();
  return normalizeQuestionType(q.questionType, q.marks, q.options) === wanted;
}

const DELETED_SYLLABUS_TAG_RE = /\bdeleted\b|\bout\s+of\s+syllabus\b|\brationali[sz]ed\s+out\b/i;

/**
 * True when a question's metadata (`tags`, `syllabus`, `source`, `topic`) explicitly marks it
 * as deleted/rationalised from syllabus (e.g. "DELETED (RD SHARMA)", "Deleted(Syllabus)").
 */
export function isDeletedSyllabusQuestion(
  q: Partial<Pick<Question, "tags" | "syllabus" | "source" | "topic">> | null | undefined,
): boolean {
  if (!q) return false;
  const fields = [...(q.tags ?? []), q.syllabus ?? "", q.source ?? "", q.topic ?? ""];
  return fields.some((value) => {
    const clean = typeof value === "string" ? value.trim() : "";
    return clean.length > 0 && DELETED_SYLLABUS_TAG_RE.test(clean);
  });
}

// ---------------- auto selection ----------------

export interface AutoSelectCriteria {
  board: string; // "All" allowed
  classLevel: string;
  subject: string;
  chapters: string[]; // chapter names; must be non-empty
  topics: string[]; // optional
  types: string[]; // optional (canonical QuestionType or ONE_MARK_NON_MCQ_FILTER)
  source?: string; // "All" or "" allowed
  yearFrom: string;
  yearTo: string;
  /** marks value → number of questions wanted */
  distribution: Record<number, number>;
  /** Easy/Medium/Hard/HOTS percentages (sum 100) or null to ignore */
  difficulty: Partial<Record<Difficulty, number>> | null;
  excludeIds: string[]; // e.g. already in paper or used in previous papers when repeats are not allowed
  seed: number;
  /** Opt-in override (only when unlocked & explicitly requested per run) to include Deleted-Syllabus items. */
  includeDeletedSyllabus?: boolean | undefined;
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

export const NO_SOURCE = "No Source";
export const NO_SUBJECT = "No Subject";
export const NO_CHAPTER = "No Chapter";
export const NO_TOPIC = "No Topic";

/** Book/Source filter match: "", "All", "No Source", or any assigned book/source on the question. */
export function matchesSourceFilter(
  questionSource: string | undefined | null,
  filter: string | undefined | null,
): boolean {
  const selected = (filter ?? "").trim();
  if (!selected || selected.toLowerCase() === ALL_BOARDS.toLowerCase()) return true;
  const target = sourceList(questionSource);
  if (selected.toLowerCase() === NO_SOURCE.toLowerCase()) return target.length === 0;
  const wanted = sourceList(selected).map((s) => s.toLowerCase());
  if (!wanted.length) return true;
  const targetLower = target.map((s) => s.toLowerCase());
  return wanted.some((w) => targetLower.includes(w));
}

/** Subject filter match: "", "All", "No Subject", single subject, comma-separated subjects, or string[]. */
export function matchesSubjectFilter(
  questionSubject: string | undefined | null,
  filter: string | readonly string[] | undefined | null,
): boolean {
  const rawTokens = Array.isArray(filter)
    ? filter.flatMap((part) => (part.trim().toLowerCase() === NO_SUBJECT.toLowerCase() ? [NO_SUBJECT] : subjectList(part)))
    : typeof filter === "string" && filter.trim().toLowerCase() === NO_SUBJECT.toLowerCase()
      ? [NO_SUBJECT]
      : subjectList(typeof filter === "string" ? filter : undefined);
  const wanted = rawTokens.map((s) => s.trim().toLowerCase()).filter((s) => s && s !== "all");
  if (!wanted.length) return true;
  const target = subjectList(questionSubject).map((s) => s.toLowerCase());
  if (wanted.includes(NO_SUBJECT.toLowerCase()) && target.length === 0) return true;
  return wanted.some((w) => w !== NO_SUBJECT.toLowerCase() && target.includes(w));
}

export function normalizeChapterForComparison(raw: string | undefined | null): string {
  return (raw ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/^(?:chapter|ch\.?)\s*\d+\s*[:.\-–—]?\s*/i, "")
    .replace(/^\d+\s*[.)\-–—:]\s*/, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Chapter filter match: "", "All", "No Chapter", exact match, or normalized chapter-number-agnostic match. */
export function matchesChapterFilter(
  questionChapter: string | undefined | null,
  filter: string | readonly string[] | undefined | null,
): boolean {
  const rawTokens = Array.isArray(filter) ? filter : [typeof filter === "string" ? filter : ""];
  const wanted = rawTokens
    .map((c) => c.trim().toLowerCase())
    .filter((c) => c && c !== "all");
  if (!wanted.length) return true;
  const target = (questionChapter ?? "").trim().toLowerCase();
  if (wanted.includes(NO_CHAPTER.toLowerCase()) && !target) return true;
  const targetNorm = normalizeChapterForComparison(questionChapter);
  return wanted.some((w) => {
    if (w === NO_CHAPTER.toLowerCase()) return false;
    if (target === w) return true;
    const wNorm = normalizeChapterForComparison(w);
    return Boolean(targetNorm && wNorm && targetNorm === wNorm);
  });
}

/** Topic filter match: "", "All", "No Topic", delimited topic list, or string[]. */
export function matchesTopicFilter(
  questionTopic: string | undefined | null,
  filter: string | readonly string[] | undefined | null,
): boolean {
  const rawTokens = Array.isArray(filter)
    ? filter.flatMap((part) => (part.trim().toLowerCase() === NO_TOPIC.toLowerCase() ? [NO_TOPIC] : topicList(part)))
    : typeof filter === "string" && filter.trim().toLowerCase() === NO_TOPIC.toLowerCase()
      ? [NO_TOPIC]
      : topicList(typeof filter === "string" ? filter : undefined);
  const wanted = rawTokens.map((t) => t.trim().toLowerCase()).filter((t) => t && t !== "all");
  if (!wanted.length) return true;
  const target = topicList(questionTopic).map((t) => t.toLowerCase());
  if (wanted.includes(NO_TOPIC.toLowerCase()) && target.length === 0) return true;
  return wanted.some((w) => w !== NO_TOPIC.toLowerCase() && target.includes(w));
}

/** True when a question is missing any core taxonomy field (class, subject, chapter, or topic). */
export function hasMissingMetadata(
  q: Pick<Question, "classLevel" | "subject" | "chapter" | "topic">,
): boolean {
  return (
    classList(q.classLevel).length === 0 ||
    subjectList(q.subject).length === 0 ||
    !q.chapter?.trim() ||
    topicList(q.topic).length === 0
  );
}

/** Canonical deduplication key for a cross-grade / multi-chapter tag. */
export function chapterTagKey(tag: ChapterTag): string {
  return `${tag.classLevel.trim().toLowerCase()}||${tag.subject.trim().toLowerCase()}||${tag.chapter.trim().toLowerCase()}`;
}

/** Sanitises and deduplicates raw chapter_tags arrays from storage or form inputs. */
export function normalizeChapterTags(raw: unknown): ChapterTag[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ChapterTag[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const rawClass = typeof obj["classLevel"] === "string"
      ? obj["classLevel"]
      : typeof obj["class_level"] === "string"
        ? obj["class_level"]
        : "";
    const rawSubject = typeof obj["subject"] === "string" ? obj["subject"] : "";
    const rawChapter = typeof obj["chapter"] === "string" ? obj["chapter"] : "";
    const classLevel = normaliseClass(rawClass).trim();
    const subject = formatSubjectList([rawSubject]).trim();
    const chapter = rawChapter.trim();
    if (!classLevel || !subject || !chapter) continue;
    const clean: ChapterTag = { classLevel, subject, chapter };
    const key = chapterTagKey(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/** Merges two chapter tag arrays without duplicates. */
export function mergeChapterTags(
  existing: readonly ChapterTag[] | undefined | null,
  incoming: readonly ChapterTag[] | undefined | null,
): ChapterTag[] {
  return normalizeChapterTags([...(existing ?? []), ...(incoming ?? [])]);
}

/**
 * Matches a question against (board, classLevel, subject, chapter) filters, checking BOTH
 * its primary (classLevel, subject, chapter) AND every entry in `chapterTags` so a question
 * tagged across grades or subjects appears cleanly in every tagged syllabus view without
 * cross-matching mismatched class/subject/chapter combinations.
 */
export function questionMatchesScope(
  q: Pick<Question, "board" | "classLevel" | "subject" | "chapter" | "chapterTags">,
  scope: {
    board?: string | undefined;
    classLevel?: string | readonly string[] | undefined;
    subject?: string | readonly string[] | undefined;
    chapter?: string | readonly string[] | undefined;
  },
): boolean {
  if (scope.board && !matchesBoardFilter(q.board, scope.board)) return false;

  const classFilter = scope.classLevel ?? "";
  const subjectFilter = scope.subject ?? "";
  const chapterFilter = scope.chapter ?? "";

  const matchesPrimary =
    matchesClassFilter(q.classLevel, classFilter) &&
    matchesSubjectFilter(q.subject, subjectFilter) &&
    matchesChapterFilter(q.chapter, chapterFilter);
  if (matchesPrimary) return true;

  const tags = q.chapterTags;
  if (!tags?.length) return false;
  return tags.some(
    (tag) =>
      matchesClassFilter(tag.classLevel, classFilter) &&
      matchesSubjectFilter(tag.subject, subjectFilter) &&
      matchesChapterFilter(tag.chapter, chapterFilter),
  );
}

/**
 * Returns every chapter name on a question whose (classLevel, subject) strictly matches
 * the active class/subject filter — enforcing subject isolation (e.g. Applied Mathematics
 * chapters never leak into Mathematics dropdowns).
 */
export function questionChaptersInScope(
  q: Pick<Question, "classLevel" | "subject" | "chapter" | "chapterTags">,
  scope: {
    classLevel?: string | readonly string[] | undefined;
    subject?: string | readonly string[] | undefined;
  },
): string[] {
  const classFilter = scope.classLevel ?? "";
  const subjectFilter = scope.subject ?? "";
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  if (
    q.chapter.trim() &&
    matchesClassFilter(q.classLevel, classFilter) &&
    matchesSubjectFilter(q.subject, subjectFilter)
  ) {
    push(q.chapter);
  }
  for (const tag of q.chapterTags ?? []) {
    if (
      tag.chapter.trim() &&
      matchesClassFilter(tag.classLevel, classFilter) &&
      matchesSubjectFilter(tag.subject, subjectFilter)
    ) {
      push(tag.chapter);
    }
  }
  return out;
}

/**
 * Strictly isolates chapter dropdown options to the selected (class, subject) pair.
 * Prevents chapters that belong exclusively to a different subject's syllabus for the
 * same class (e.g., Applied Mathematics chapters when Mathematics is selected) from
 * leaking into the chapter selector via legacy multi-subject questions.
 */
export function filterChaptersForStrictSubject(
  candidateChapters: readonly string[],
  scope: {
    board?: string | undefined;
    classLevels: readonly string[];
    subjects: readonly string[];
    custom?: Chapter[] | undefined;
  },
): string[] {
  const realClasses = scope.classLevels.map((c) => c.trim()).filter((c) => c && c !== NO_CLASS);
  const realSubjects = scope.subjects.map((s) => s.trim()).filter((s) => s && s !== NO_SUBJECT);
  if (!realClasses.length || !realSubjects.length) return [...candidateChapters];

  const board = scope.board && scope.board !== "All" ? scope.board : "All";
  const classStr = formatClassList(realClasses);
  const selectedSubjectSet = new Set(realSubjects.map((s) => s.toLowerCase()));
  const allowedLower = new Set(
    chaptersFor(board, classStr, formatSubjectList(realSubjects), scope.custom).map((c) =>
      c.name.trim().toLowerCase(),
    ),
  );

  const foreignOnlyLower = new Set<string>();
  for (const otherSub of SUBJECTS) {
    if (selectedSubjectSet.has(otherSub.toLowerCase())) continue;
    for (const ch of chaptersFor(board, classStr, otherSub, scope.custom)) {
      const key = ch.name.trim().toLowerCase();
      if (key && !allowedLower.has(key)) foreignOnlyLower.add(key);
    }
  }

  return candidateChapters.filter((name) => !foreignOnlyLower.has(name.trim().toLowerCase()));
}

export function eligiblePool(bank: Question[], c: AutoSelectCriteria) {
  const topics = c.topics.filter(Boolean);
  const selectedTypes = c.types.filter(Boolean);
  const exclude = new Set(c.excludeIds);
  const excludeKeys = new Set<string>();
  if (exclude.size) {
    for (const q of bank) {
      if (exclude.has(q.id) && normaliseText(q.content)) excludeKeys.add(dupKey(q));
    }
  }
  return bank.filter((q) => {
    if (!c.includeDeletedSyllabus && isDeletedSyllabusQuestion(q)) return false;
    if (exclude.has(q.id) || (excludeKeys.size && normaliseText(q.content) && excludeKeys.has(dupKey(q)))) return false;
    if (
      !questionMatchesScope(q, {
        board: c.board,
        classLevel: c.classLevel,
        subject: c.subject,
        chapter: c.chapters,
      })
    ) {
      return false;
    }
    if (topics.length && !matchesTopicFilter(q.topic, topics)) return false;
    if (selectedTypes.length && !selectedTypes.some((t) => matchesQuestionTypeFilter(q, t))) return false;
    if (c.source && !matchesSourceFilter(q.source, c.source)) return false;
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

/** Splits n into Easy/Medium/Hard/HOTS counts by largest remainder. */
export function splitByDifficulty(n: number, pct: Partial<Record<Difficulty, number>>) {
  const keys: Difficulty[] = DIFFICULTIES;
  const total = keys.reduce((s, k) => s + (pct[k] ?? 0), 0) || 1;
  const raw = keys.map((k) => (n * (pct[k] ?? 0)) / total);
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
      for (const d of DIFFICULTIES) {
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

/** Formats the staff-only Question ID badge (prefers q_code, falls back to shortened id). */
/** Returns the 8-character uppercase ID prefix for staff matching (e.g. "09EEB741"). */
export function formatShortQuestionId(id: string): string {
  return id.trim().slice(0, 8).toUpperCase();
}

/** Primary Question Code for JSON exports: prefers q_code, falls back to 8-character uppercase ID prefix. */
export function formatQuestionCode(q: { id: string; qCode?: string | null | undefined }): string {
  const code = q.qCode?.trim();
  if (code) return code;
  return formatShortQuestionId(q.id);
}

/**
 * Staff-only display label combining q_code and 8-character uppercase ID prefix
 * (e.g. "EF-14704 · 09EEB741") so staff can match either format effortlessly.
 */
export function formatStaffQuestionId(q: { id: string; qCode?: string | null | undefined }): string {
  const code = q.qCode?.trim();
  const shortId = formatShortQuestionId(q.id);
  if (code && shortId && code.toUpperCase() !== shortId) {
    return `${code} · ${shortId}`;
  }
  return code || shortId;
}

/** True when a question needs a figure and has neither a question figure nor a solution figure attached yet. */
export function needsFigureImage(q: {
  figureDescription?: string;
  figureSvg?: string | undefined;
  solutionSvg?: string | undefined;
  solutionFigureUrl?: string | undefined;
  needsFigure?: boolean | undefined;
  diagramDataUrl?: string | undefined;
  hasDiagram?: boolean | undefined;
}): boolean {
  if (q.figureSvg?.trim() || q.diagramDataUrl || q.hasDiagram) return false;
  if (q.solutionSvg?.trim() || q.solutionFigureUrl?.trim()) return false;
  if (q.needsFigure === true) return true;
  return Boolean(q.figureDescription?.trim());
}

const SPOILER_DRAW_ACTION_RE =
  /\b(?:draw|sketch|plot|construct|represent\s+(?:it\s+|them\s+|the\s+[a-z0-9-]+\s+)?on|graph\s+the|shade\s+the)\b/i;

const SPOILER_PROBABILITY_DRAW_RE =
  /\bdraw\s+(?:a\s+|an\s+|one\s+|two\s+|three\s+|\d+\s+)?(?:[a-z]+\s+)?(?:card|cards|ball|balls|marble|marbles|ticket|tickets|coin|coins|dice|die|lot|lots)\b/i;

const SPOILER_GIVEN_FIGURE_EXCLUDE_RE =
  /\b(?:given\s+(?:figure|fig\.?|graph|diagram)|adjoining\s+(?:figure|fig\.?|graph|diagram)|from\s+the\s+(?:graph|figure|fig\.?|diagram)|shown\s+(?:below|above|in\s+(?:the\s+)?(?:figure|fig\.?|graph|diagram))|as\s+shown)\b/i;

/**
 * Flags questions that currently have a question figure attached AND ask the student to
 * draw/sketch/plot/construct/graph/shade something — excluding questions referencing a
 * given/adjoining/shown figure — so teachers can audit and move spoiler diagrams to Solutions.
 */
export function isPossibleSpoilerFigure(q: {
  content: string;
  figureSvg?: string | undefined;
  diagramDataUrl?: string | undefined;
  hasDiagram?: boolean | undefined;
}): boolean {
  const hasQuestionFigure = Boolean(q.figureSvg?.trim() || q.diagramDataUrl?.trim() || q.hasDiagram);
  if (!hasQuestionFigure) return false;
  const text = (q.content || "").trim();
  if (!text) return false;
  if (SPOILER_GIVEN_FIGURE_EXCLUDE_RE.test(text)) return false;
  // Strip probability idioms like "draw a red ball" / "draw a card" before checking drawing verbs.
  const withoutProbDraw = text.replace(SPOILER_PROBABILITY_DRAW_RE, " ");
  return SPOILER_DRAW_ACTION_RE.test(withoutProbDraw);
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

export interface BuildInstructionsOptions {
  mode?: "board" | "worksheet" | undefined;
  hasInternalChoices?: boolean | undefined;
}

/** Default General Instructions describing the actual live sections, question counts, and marks. */
export function buildInstructions(
  sections: { key: string; count: number; marks: number[] }[],
  totalMarks: number,
  totalQuestions: number,
  opts?: BuildInstructionsOptions,
) {
  const used = sections.filter((s) => s.count > 0);
  const isWorksheet = opts?.mode === "worksheet";
  const qWord = totalQuestions === 1 ? "question" : "questions";
  const mWord = totalMarks === 1 ? "mark" : "marks";
  const lines = [
    isWorksheet
      ? `This practice worksheet contains ${totalQuestions} ${qWord} carrying ${totalMarks} ${mWord} in total.`
      : `This question paper contains ${totalQuestions} ${qWord} carrying ${totalMarks} ${mWord} in total.`,
  ];
  if (used.length) {
    if (!isWorksheet || used.length > 1) {
      lines.push(
        `It is divided into ${used.length} section${used.length > 1 ? "s" : ""}: ${used.map((s) => s.key).join(", ")}.`,
      );
    }
    for (const s of used) {
      const uniq = [...new Set(s.marks)].sort((a, b) => a - b);
      const each =
        uniq.length === 1
          ? `${uniq[0]} mark${uniq[0] === 1 ? "" : "s"} each`
          : `${uniq.join("/")} marks`;
      lines.push(`Section ${s.key} has ${s.count} question${s.count > 1 ? "s" : ""} of ${each}.`);
    }
  }
  if (isWorksheet) {
    lines.push("Attempt all questions neatly in the space provided.");
    lines.push("Show all necessary steps and draw neat diagrams wherever required.");
  } else {
    lines.push(
      opts?.hasInternalChoices === false
        ? "All questions are compulsory."
        : "All questions are compulsory. Internal choice is provided in some questions.",
    );
    lines.push("Draw neat figures wherever required.");
  }
  return lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
}

/** Builds live General Instructions directly from the active Paper Designer section map (A–E). */
export function buildInstructionsFromSections(
  sectionQuestions: Record<SectionKey, ReadonlyArray<Pick<Question, "marks">>>,
  opts?: BuildInstructionsOptions,
): string {
  const summaries = SECTION_KEYS.map((key) => {
    const qs = sectionQuestions[key] ?? [];
    return {
      key,
      count: qs.length,
      marks: qs.map((q) => q.marks),
    };
  });
  const totalQuestions = summaries.reduce((sum, s) => sum + s.count, 0);
  const totalMarks = summaries.reduce(
    (sum, s) => sum + s.marks.reduce((acc, m) => acc + m, 0),
    0,
  );
  return buildInstructions(summaries, totalMarks, totalQuestions, opts);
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

/** Cleans up malformed math tokens/pipes, HTML line breaks, and stray inline Options: labels from OCR / imported text. */
export function cleanQuestionContent(content: string | undefined | null): string {
  if (!content || typeof content !== "string") return "";
  let s = content.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/(?:^|\n)\s*\*{0,2}options?\*{0,2}\s*[:-]?\s*\*{0,2}\s*(?=\n|$|\([a-d]\))/gi, "\n");
  s = s.replace(/lo\s*g\s*\|\s*e\s*\|/gi, "log e");
  const hasMarkdownTable = /(?:^|\n)\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*(?:\n|$)/.test(s);
  s = s
    .split("\n")
    .map((line) => {
      if (hasMarkdownTable && (line.match(/\|/g)?.length ?? 0) >= 2) return line;
      return line
        .replace(/\|\s+([0-9a-z])\s+\|/gi, "$1")
        .replace(/\|\s+([a-z0-9\s+\-*/=<>]{1,14}?)\s+\|/gi, (match, inner) => {
          const trimmed = String(inner).trim();
          if (trimmed && !trimmed.toLowerCase().includes("det")) return trimmed;
          return match;
        });
    })
    .join("\n");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

/** Detects if question content is a placeholder or omitted subpart note. */
export function isPlaceholderQuestion(content: string | undefined | null): string {
  if (!content || typeof content !== "string") return "";
  const lower = content.toLowerCase();
  if (lower.includes("omitted") || lower.includes("placeholder") || lower.includes("source paper") || lower.includes("subpart text")) {
    return content.trim();
  }
  return "";
}

