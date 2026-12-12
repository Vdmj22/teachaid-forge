import { cleanQuestionContent, formatYearList, mergeYearLists } from "./qbank";
import {
  chaptersFor,
  classList,
  formatClassList,
  matchChapter,
  normaliseChapterName,
  resolveExtractedChapterTopic,
  type Chapter,
} from "./syllabus";
import {
  boardList,
  formatBoardList,
  formatSourceList,
  formatSubjectList,
  formatTopicList,
  normaliseSource,
  subjectList,
  topicList,
  type Question,
} from "./types";

const CHAPTER_SHORTHANDS: Record<string, string[]> = {
  aod: ["Application of Derivatives"],
  aoi: ["Application of Integrals"],
  itf: ["Inverse Trigonometric Functions"],
  lpp: ["Linear Programming"],
  ap: ["Arithmetic Progressions", "Arithmetic and Geometric Progression"],
  pnc: ["Permutations and Combinations"],
  "p c": ["Permutations and Combinations"],
  "3d": ["Three Dimensional Geometry", "Introduction to Three Dimensional Geometry"],
  "3d geometry": ["Three Dimensional Geometry", "Introduction to Three Dimensional Geometry"],
  vectors: ["Vector Algebra", "Vectors"],
  differentiation: ["Continuity and Differentiability", "Continuity, Differentiability and Differentiation"],
  integration: ["Integrals", "Indefinite Integrals", "Definite Integrals"],
  trig: ["Introduction to Trigonometry", "Trigonometric Functions", "Trigonometry"],
  "trig functions": ["Trigonometric Functions"],
  "quadratic": ["Quadratic Equations"],
  "complex numbers": ["Complex Numbers and Quadratic Equations", "Complex Numbers"],
};

const YEAR_TOKEN_RE = /\b(19\d{2}|20\d{2})\b/g;

/**
 * Separates embedded exam years / compartment markers out of Book/Source tags
 * (e.g. `"CBSE 2021"` -> source `"CBSE"`, year `"2021"`; `"2023 C"` -> source `""`, year `"2023"`).
 */
export function extractYearAndCleanSource(
  rawSource: string | undefined | null,
  rawYear: string | undefined | null,
): { source: string; year: string } {
  const parts = String(rawSource ?? "")
    .split(/[,;|]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const cleanedSources: string[] = [];
  const extractedYears: string[] = [];

  for (const part of parts) {
    const yearsInPart = part.match(YEAR_TOKEN_RE) ?? [];
    for (const y of yearsInPart) extractedYears.push(y);

    // Remove embedded 4-digit years and stray compartment/set/term suffixes left next to years.
    const stripped = part
      .replace(/\((?:compartment|comp\.?|set\s*[0-9ivx]+|term\s*[12]|foreign|delhi|outside\s*delhi)\)/gi, " ")
      .replace(/\b(?:19\d{2}|20\d{2})(?:\s*-\s*\d{2,4})?\b/g, " ")
      .replace(/\b(?:comp\.?|compartment|set\s*[0-9ivx]+|c)\b/gi, (match, offset, full) => {
        // Only strip standalone "C" or compartment marker if a year was in this same token.
        if (yearsInPart.length > 0) return " ";
        void offset;
        void full;
        return match;
      })
      .replace(/[-–/]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (stripped) {
      cleanedSources.push(normaliseSource(stripped));
    }
  }

  const nextSource = formatSourceList(cleanedSources);
  const nextYear = extractedYears.length
    ? mergeYearLists(rawYear, extractedYears.join(", "))
    : formatYearList([rawYear]);

  return { source: nextSource, year: nextYear };
}

export function resolveChapterCanonical(
  item: {
    board: string;
    classLevel: string;
    subject: string;
    chapter: string;
    topic?: string | undefined;
  },
  customChapters: Chapter[] = [],
): { chapter: string; chapterKey?: string | undefined; topic?: string | undefined } {
  const list = chaptersFor(item.board || "CBSE", item.classLevel, item.subject, customChapters);
  const norm = normaliseChapterName(item.chapter);
  const shorthandTargets = CHAPTER_SHORTHANDS[norm];
  if (shorthandTargets && list.length) {
    for (const target of shorthandTargets) {
      const hit = matchChapter(target, null, list);
      if (hit) {
        return resolveExtractedChapterTopic(
          { ...item, chapter: hit.name },
          customChapters,
        );
      }
    }
  }
  return resolveExtractedChapterTopic(item, customChapters);
}

export function canonicalizeQuestionMetadata(
  q: Pick<
    Question,
    | "content"
    | "options"
    | "board"
    | "classLevel"
    | "subject"
    | "chapter"
    | "chapterKey"
    | "topic"
    | "source"
    | "year"
  >,
  customChapters: Chapter[] = [],
): Partial<Question> {
  const normBoard = formatBoardList(boardList(q.board)) || q.board.trim();
  const normClass = formatClassList(classList(q.classLevel)) || q.classLevel.trim();
  const normSubject = formatSubjectList(subjectList(q.subject)) || q.subject.trim();
  const { source, year } = extractYearAndCleanSource(q.source, q.year);
  const tax = resolveChapterCanonical(
    {
      board: normBoard || "CBSE",
      classLevel: normClass,
      subject: normSubject,
      chapter: q.chapter ?? "",
      topic: q.topic,
    },
    customChapters,
  );
  const cleanContent = cleanQuestionContent(q.content);
  const cleanOptions = (q.options ?? []).map((o) => o.replace(/<br\s*\/?>/gi, "\n").trim());

  return {
    content: cleanContent,
    options: cleanOptions,
    board: normBoard,
    classLevel: normClass,
    subject: normSubject,
    source: source || undefined,
    year,
    chapter: tax.chapter.trim(),
    chapterKey: tax.chapterKey ?? q.chapterKey,
    topic: formatTopicList(topicList(tax.topic)) || undefined,
  };
}

export interface TaxonomyBackfillSummary {
  totalScanned: number;
  questionsToUpdate: number;
  chaptersFixed: number;
  chapterKeysBackfilled: number;
  sourcesCleaned: number;
  yearsExtracted: number;
  classesNormalized: number;
  contentCleaned: number;
}

export function planTaxonomyBackfill(
  questions: Question[],
  customChapters: Chapter[] = [],
): {
  patches: Array<{ id: string; patch: Partial<Question> }>;
  summary: TaxonomyBackfillSummary;
} {
  const patches: Array<{ id: string; patch: Partial<Question> }> = [];
  const summary: TaxonomyBackfillSummary = {
    totalScanned: questions.length,
    questionsToUpdate: 0,
    chaptersFixed: 0,
    chapterKeysBackfilled: 0,
    sourcesCleaned: 0,
    yearsExtracted: 0,
    classesNormalized: 0,
    contentCleaned: 0,
  };

  for (const q of questions) {
    const next = canonicalizeQuestionMetadata(q, customChapters);
    const patch: Partial<Question> = {};

    if (next.content !== undefined && next.content !== q.content) {
      patch.content = next.content;
      summary.contentCleaned++;
    }
    if (
      next.options !== undefined &&
      JSON.stringify(next.options) !== JSON.stringify(q.options ?? [])
    ) {
      patch.options = next.options;
    }
    if (next.board !== undefined && next.board !== q.board) {
      patch.board = next.board;
    }
    if (next.classLevel !== undefined && next.classLevel !== q.classLevel) {
      patch.classLevel = next.classLevel;
      summary.classesNormalized++;
    }
    if (next.subject !== undefined && next.subject !== q.subject) {
      patch.subject = next.subject;
    }
    if ((next.source ?? "") !== (q.source ?? "")) {
      patch.source = next.source ?? "";
      summary.sourcesCleaned++;
    }
    if (next.year !== undefined && next.year !== q.year) {
      patch.year = next.year;
      summary.yearsExtracted++;
    }
    if (next.chapter !== undefined && next.chapter !== q.chapter) {
      patch.chapter = next.chapter;
      summary.chaptersFixed++;
    }
    if ((next.chapterKey ?? "") !== (q.chapterKey ?? "")) {
      patch.chapterKey = next.chapterKey ?? "";
      summary.chapterKeysBackfilled++;
    }
    if ((next.topic ?? "") !== (q.topic ?? "")) {
      patch.topic = next.topic ?? "";
    }

    if (Object.keys(patch).length > 0) {
      patches.push({ id: q.id, patch });
      summary.questionsToUpdate++;
    }
  }

  return { patches, summary };
}
