import { extractCompactAnswer } from "./answer-key-policy";
import { mcqAnswerIndex, normalizeQuestionType } from "./qbank";
import { SECTION_KEYS, type Question, type SectionKey } from "./types";

export type InteractiveInputKind = "mcq" | "true_false" | "short_objective" | "subjective";
export type SelfReviewMark = "correct" | "partial" | "incorrect";
export type GradedQuestionStatus = "correct" | "partial" | "incorrect" | "needs_review" | "unanswered";

export interface QuestionAttemptResponse {
  selectedOptionIndex?: number | undefined;
  textAnswer?: string | undefined;
  markedAttempted?: boolean | undefined;
  notes?: string | undefined;
}

export interface StoredPracticeAttempt {
  attemptKey: string;
  worksheetTitle: string;
  subject: string;
  classLevel: string;
  studentName: string;
  questionIds: string[];
  responses: Record<string, QuestionAttemptResponse>;
  reviewMarks: Record<string, SelfReviewMark>;
  submitted: boolean;
  startedAt: string;
  submittedAt?: string | undefined;
  elapsedSeconds: number;
  updatedAt: string;
}

export interface GradedQuestionResult {
  questionId: string;
  status: GradedQuestionStatus;
  kind: InteractiveInputKind;
  earnedMarks: number;
  maxMarks: number;
  expectedDisplay: string;
  isAutoGraded: boolean;
  answered: boolean;
}

export interface ChapterPracticeStat {
  chapter: string;
  totalQuestions: number;
  gradedCount: number;
  correctCount: number;
  missedCount: number;
  earnedMarks: number;
  maxMarks: number;
  gradedMaxMarks: number;
  accuracyPct: number;
  isWeak: boolean;
}

export interface PracticeAttemptSummary {
  totalQuestions: number;
  answeredCount: number;
  totalMarks: number;
  earnedMarks: number;
  gradedMaxMarks: number;
  ungradedCount: number;
  objectiveTotal: number;
  objectiveCorrect: number;
  objectiveEarnedMarks: number;
  objectiveTotalMarks: number;
  accuracyPct: number;
  byQuestionId: Record<string, GradedQuestionResult>;
  chapterBreakdown: ChapterPracticeStat[];
  weakChapters: string[];
  missedQuestionIds: string[];
}

export const MAX_STORED_PRACTICE_ATTEMPTS = 25;
const STORAGE_KEY_PREFIX = "examforge.parentPractice.v1:";

export function practiceStorageKey(schoolId: string | undefined, userId: string | undefined): string {
  return `${STORAGE_KEY_PREFIX}${schoolId?.trim() || "guest"}:${userId?.trim() || "anon"}`;
}

export function buildFallbackAttemptKey(questionIds: readonly string[]): string {
  return `qs:${questionIds.join(",")}`;
}

export function createInitialPracticeAttempt(params: {
  attemptKey: string;
  worksheetTitle: string;
  subject: string;
  classLevel: string;
  studentName: string;
  questionIds: string[];
}): StoredPracticeAttempt {
  const now = new Date().toISOString();
  return {
    attemptKey: params.attemptKey,
    worksheetTitle: params.worksheetTitle,
    subject: params.subject,
    classLevel: params.classLevel,
    studentName: params.studentName,
    questionIds: [...params.questionIds],
    responses: {},
    reviewMarks: {},
    submitted: false,
    startedAt: now,
    elapsedSeconds: 0,
    updatedAt: now,
  };
}

/** Formats duration seconds into mm:ss or h:mm:ss for worksheet timers. */
export function formatPracticeDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

/** Classifies how a question is rendered & graded inside Interactive Practice. */
export function classifyInteractiveQuestion(
  q: Pick<Question, "options" | "marks" | "questionType" | "content">,
): InteractiveInputKind {
  if (Array.isArray(q.options) && q.options.length > 0) return "mcq";
  const normalizedType = normalizeQuestionType(q.questionType, q.marks, q.options ?? []);
  if (normalizedType === "True/False" || /\btrue\s*(?:or|\/)\s*false\b/i.test(q.content)) {
    return "true_false";
  }
  if (q.marks <= 1 || normalizedType === "Fill in the Blanks") {
    return "short_objective";
  }
  return "subjective";
}

function stripLastBoxed(raw: string): string {
  const m = raw.match(/\\boxed\{([^{}]+)\}/);
  return m?.[1] ?? raw;
}

/**
 * Normalizes student and answer-key strings (LaTeX fractions, pi, degree symbols,
 * whitespace, `$...$`) so minor formatting variations grade fairly.
 */
export function normalizeObjectiveAnswerText(raw: string): string {
  let s = raw.trim();
  if (!s) return "";
  s = stripLastBoxed(s);
  s = s
    .replace(/^\s*(?:ans(?:wer)?\.?|correct\s+(?:option|answer))\s*[:-]?\s*/i, "")
    .replace(/^\$+|\$+$/g, "")
    .replace(/\\dfrac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "$1/$2")
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "$1/$2")
    .replace(/\\sqrt\s*\{([^{}]+)\}/g, "sqrt($1)")
    .replace(/\\pi\b/gi, "pi")
    .replace(/\\theta\b/gi, "theta")
    .replace(/\\alpha\b/gi, "alpha")
    .replace(/\\beta\b/gi, "beta")
    .replace(/\\times/gi, "*")
    .replace(/\\cdot/gi, "*")
    .replace(/\^?\\circ|°/g, "deg")
    .replace(/\\left|\\right/g, "")
    .replace(/\\,|\\;|\\!/g, "")
    .replace(/[{}]/g, "")
    .replace(/\.+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  // Normalize simple equality forms like "x = 5" vs "5" only when exact spaces differ around "="
  s = s.replace(/\s*=\s*/g, "=").replace(/\s*\/\s*/g, "/").replace(/\s*,\s*/g, ",");
  return s;
}

function parseNumericValue(normalized: string): number | null {
  const clean = normalized.replace(/deg$/i, "").replace(/^[a-z]\s*=\s*/i, "").trim();
  if (!clean) return null;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(clean)) {
    const val = Number(clean);
    return Number.isFinite(val) ? val : null;
  }
  const frac = clean.match(/^([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)$/);
  if (frac) {
    const num = Number(frac[1]);
    const den = Number(frac[2]);
    if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
      return num / den;
    }
  }
  return null;
}

export function isObjectiveResponseMatch(studentRaw: string, expectedRaw: string): boolean {
  const a = normalizeObjectiveAnswerText(studentRaw);
  const b = normalizeObjectiveAnswerText(expectedRaw);
  if (!a || !b) return false;
  if (a === b) return true;

  // Allow numeric equivalence (e.g. "0.5" vs "\\frac{1}{2}", "45" vs "45°")
  const na = parseNumericValue(a);
  const nb = parseNumericValue(b);
  if (na !== null && nb !== null && Math.abs(na - nb) <= 1e-6) {
    return true;
  }

  // Strip a trailing degree marker on both or single variable assignment ("x=5" vs "5")
  const stripVar = (v: string) => v.replace(/^[a-z]=/i, "");
  if (stripVar(a) === stripVar(b) && stripVar(a).length > 0) return true;

  return false;
}

function normalizeTrueFalseToken(raw: string): "true" | "false" | null {
  const clean = normalizeObjectiveAnswerText(raw).replace(/[^a-z]/g, "");
  if (clean === "true" || clean === "t") return "true";
  if (clean === "false" || clean === "f") return "false";
  return null;
}

export function hasQuestionResponse(
  q: Pick<Question, "options" | "marks" | "questionType" | "content">,
  response: QuestionAttemptResponse | undefined,
): boolean {
  if (!response) return false;
  const kind = classifyInteractiveQuestion(q);
  if (kind === "mcq") {
    return typeof response.selectedOptionIndex === "number" && response.selectedOptionIndex >= 0;
  }
  if (kind === "true_false") {
    return Boolean(response.textAnswer?.trim());
  }
  if (kind === "short_objective") {
    return Boolean(response.textAnswer?.trim() || response.markedAttempted);
  }
  return Boolean(response.markedAttempted || response.textAnswer?.trim() || response.notes?.trim());
}

/**
 * Grades a single question response, combining deterministic objective matching
 * with optional Parent/Self review grading for subjective or overridden items.
 */
export function gradeQuestionAttempt(
  q: Pick<Question, "id" | "content" | "options" | "marks" | "questionType" | "answer" | "solution">,
  response: QuestionAttemptResponse | undefined,
  reviewOverride?: SelfReviewMark | undefined,
): GradedQuestionResult {
  const kind = classifyInteractiveQuestion(q);
  const maxMarks = Math.max(0, q.marks || 1);
  const answered = hasQuestionResponse(q, response);
  const compactExpected = extractCompactAnswer(q);
  const expectedDisplay = compactExpected !== "—" ? compactExpected : q.answer?.trim() || "See step-by-step solution";

  if (reviewOverride) {
    const earnedMarks =
      reviewOverride === "correct"
        ? maxMarks
        : reviewOverride === "partial"
          ? Math.round(maxMarks * 0.5 * 10) / 10
          : 0;
    return {
      questionId: q.id,
      status: reviewOverride,
      kind,
      earnedMarks,
      maxMarks,
      expectedDisplay,
      isAutoGraded: false,
      answered,
    };
  }

  if (kind === "mcq") {
    let correctIdx = mcqAnswerIndex(q.answer, q.options);
    if (correctIdx < 0 && compactExpected !== "—") {
      correctIdx = mcqAnswerIndex(compactExpected, q.options);
    }
    if (!answered) {
      return {
        questionId: q.id,
        status: "unanswered",
        kind,
        earnedMarks: 0,
        maxMarks,
        expectedDisplay,
        isAutoGraded: correctIdx >= 0,
        answered: false,
      };
    }
    if (correctIdx >= 0) {
      const correct = response?.selectedOptionIndex === correctIdx;
      return {
        questionId: q.id,
        status: correct ? "correct" : "incorrect",
        kind,
        earnedMarks: correct ? maxMarks : 0,
        maxMarks,
        expectedDisplay,
        isAutoGraded: true,
        answered: true,
      };
    }
    return {
      questionId: q.id,
      status: "needs_review",
      kind,
      earnedMarks: 0,
      maxMarks,
      expectedDisplay,
      isAutoGraded: false,
      answered: true,
    };
  }

  if (kind === "true_false") {
    const expectedTf = normalizeTrueFalseToken(compactExpected !== "—" ? compactExpected : q.answer ?? "");
    if (!answered) {
      return {
        questionId: q.id,
        status: "unanswered",
        kind,
        earnedMarks: 0,
        maxMarks,
        expectedDisplay: expectedTf ? (expectedTf === "true" ? "True" : "False") : expectedDisplay,
        isAutoGraded: Boolean(expectedTf),
        answered: false,
      };
    }
    if (expectedTf) {
      const studentTf = normalizeTrueFalseToken(response?.textAnswer ?? "");
      const correct = studentTf === expectedTf;
      return {
        questionId: q.id,
        status: correct ? "correct" : "incorrect",
        kind,
        earnedMarks: correct ? maxMarks : 0,
        maxMarks,
        expectedDisplay: expectedTf === "true" ? "True" : "False",
        isAutoGraded: true,
        answered: true,
      };
    }
    return {
      questionId: q.id,
      status: "needs_review",
      kind,
      earnedMarks: 0,
      maxMarks,
      expectedDisplay,
      isAutoGraded: false,
      answered: true,
    };
  }

  if (kind === "short_objective") {
    const hasCompactKey =
      compactExpected !== "—" &&
      compactExpected.length <= 48 &&
      !/\b(?:prove|show\s+that|because|since|therefore)\b/i.test(compactExpected);
    if (!answered) {
      return {
        questionId: q.id,
        status: "unanswered",
        kind,
        earnedMarks: 0,
        maxMarks,
        expectedDisplay,
        isAutoGraded: hasCompactKey,
        answered: false,
      };
    }
    if (hasCompactKey && response?.textAnswer?.trim()) {
      const correct = isObjectiveResponseMatch(response.textAnswer, compactExpected);
      return {
        questionId: q.id,
        status: correct ? "correct" : "incorrect",
        kind,
        earnedMarks: correct ? maxMarks : 0,
        maxMarks,
        expectedDisplay,
        isAutoGraded: true,
        answered: true,
      };
    }
    return {
      questionId: q.id,
      status: "needs_review",
      kind,
      earnedMarks: 0,
      maxMarks,
      expectedDisplay,
      isAutoGraded: false,
      answered: true,
    };
  }

  return {
    questionId: q.id,
    status: answered ? "needs_review" : "unanswered",
    kind,
    earnedMarks: 0,
    maxMarks,
    expectedDisplay,
    isAutoGraded: false,
    answered,
  };
}

/** Computes aggregate score, objective accuracy, weak chapters (< 70% or missed items), and missed IDs. */
export function buildPracticeSummary(
  sections: Record<SectionKey, ReadonlyArray<Question>>,
  attempt: Pick<StoredPracticeAttempt, "responses" | "reviewMarks">,
): PracticeAttemptSummary {
  const ordered = SECTION_KEYS.flatMap((k) => sections[k] ?? []);
  const byQuestionId: Record<string, GradedQuestionResult> = {};
  const missedQuestionIds: string[] = [];

  let answeredCount = 0;
  let totalMarks = 0;
  let earnedMarks = 0;
  let gradedMaxMarks = 0;
  let ungradedCount = 0;
  let objectiveTotal = 0;
  let objectiveCorrect = 0;
  let objectiveEarnedMarks = 0;
  let objectiveTotalMarks = 0;

  const chapterMap = new Map<
    string,
    {
      totalQuestions: number;
      gradedCount: number;
      correctCount: number;
      missedCount: number;
      earnedMarks: number;
      maxMarks: number;
      gradedMaxMarks: number;
    }
  >();

  for (const q of ordered) {
    const res = gradeQuestionAttempt(q, attempt.responses[q.id], attempt.reviewMarks[q.id]);
    byQuestionId[q.id] = res;

    totalMarks += res.maxMarks;
    if (res.answered) answeredCount += 1;

    const isGraded = res.status === "correct" || res.status === "partial" || res.status === "incorrect";
    if (isGraded) {
      earnedMarks += res.earnedMarks;
      gradedMaxMarks += res.maxMarks;
    } else {
      ungradedCount += 1;
    }

    if (res.isAutoGraded) {
      objectiveTotal += 1;
      objectiveTotalMarks += res.maxMarks;
      if (res.status === "correct") {
        objectiveCorrect += 1;
        objectiveEarnedMarks += res.earnedMarks;
      }
    }

    if (res.status === "incorrect" || res.status === "partial") {
      missedQuestionIds.push(q.id);
    }

    const chName = q.chapter.trim() || "General";
    const entry = chapterMap.get(chName) ?? {
      totalQuestions: 0,
      gradedCount: 0,
      correctCount: 0,
      missedCount: 0,
      earnedMarks: 0,
      maxMarks: 0,
      gradedMaxMarks: 0,
    };
    entry.totalQuestions += 1;
    entry.maxMarks += res.maxMarks;
    if (isGraded) {
      entry.gradedCount += 1;
      entry.gradedMaxMarks += res.maxMarks;
      entry.earnedMarks += res.earnedMarks;
      if (res.status === "correct") entry.correctCount += 1;
      if (res.status === "incorrect" || res.status === "partial") entry.missedCount += 1;
    }
    chapterMap.set(chName, entry);
  }

  const chapterBreakdown: ChapterPracticeStat[] = Array.from(chapterMap.entries())
    .map(([chapter, c]) => {
      const denom = c.gradedMaxMarks > 0 ? c.gradedMaxMarks : c.maxMarks;
      const accuracyPct = denom > 0 ? Math.round((c.earnedMarks / denom) * 100) : 0;
      const isWeak = c.gradedCount > 0 && (accuracyPct < 70 || c.missedCount > 0);
      return {
        chapter,
        ...c,
        accuracyPct,
        isWeak,
      };
    })
    .sort((a, b) => a.accuracyPct - b.accuracyPct || b.missedCount - a.missedCount);

  const weakChapters = chapterBreakdown.filter((c) => c.isWeak).map((c) => c.chapter);
  const accuracyPct = gradedMaxMarks > 0 ? Math.round((earnedMarks / gradedMaxMarks) * 100) : 0;

  return {
    totalQuestions: ordered.length,
    answeredCount,
    totalMarks,
    earnedMarks: Math.round(earnedMarks * 10) / 10,
    gradedMaxMarks,
    ungradedCount,
    objectiveTotal,
    objectiveCorrect,
    objectiveEarnedMarks: Math.round(objectiveEarnedMarks * 10) / 10,
    objectiveTotalMarks,
    accuracyPct,
    byQuestionId,
    chapterBreakdown,
    weakChapters,
    missedQuestionIds,
  };
}

// ---------------- Local persistence (bounded latest 25 attempts) ----------------

export function listPracticeAttempts(scope: { schoolId?: string | undefined; userId?: string | undefined }): StoredPracticeAttempt[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(practiceStorageKey(scope.schoolId, scope.userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredPracticeAttempt =>
        Boolean(item && typeof item === "object" && typeof (item as StoredPracticeAttempt).attemptKey === "string"),
    );
  } catch {
    return [];
  }
}

export function loadPracticeAttempt(
  scope: { schoolId?: string | undefined; userId?: string | undefined },
  attemptKey: string,
): StoredPracticeAttempt | null {
  return listPracticeAttempts(scope).find((a) => a.attemptKey === attemptKey) ?? null;
}

export function mergeBoundedPracticeAttempts(
  existing: readonly StoredPracticeAttempt[],
  attempt: StoredPracticeAttempt,
  keepMax = MAX_STORED_PRACTICE_ATTEMPTS,
): StoredPracticeAttempt[] {
  const updated: StoredPracticeAttempt = {
    ...attempt,
    updatedAt: attempt.updatedAt || new Date().toISOString(),
  };
  return [updated, ...existing.filter((a) => a.attemptKey !== attempt.attemptKey)]
    .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
    .slice(0, Math.max(1, keepMax));
}

export function savePracticeAttempt(
  scope: { schoolId?: string | undefined; userId?: string | undefined },
  attempt: StoredPracticeAttempt,
  keepMax = MAX_STORED_PRACTICE_ATTEMPTS,
): StoredPracticeAttempt[] {
  const existing = listPracticeAttempts(scope);
  const next = mergeBoundedPracticeAttempts(
    existing,
    { ...attempt, updatedAt: new Date().toISOString() },
    keepMax,
  );

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(practiceStorageKey(scope.schoolId, scope.userId), JSON.stringify(next));
    } catch {
      /* ignore browser storage quota issues */
    }
  }
  return next;
}
