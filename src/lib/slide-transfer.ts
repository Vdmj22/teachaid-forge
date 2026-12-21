/**
 * Shared slide deck schema and direct Paper Designer -> Slide Generator
 * transfer helpers (applying smart case-study splitting, sub-question formatting,
 * metadata carry-over, and reliable in-memory + localStorage handoff).
 */
import { resolveQuestionFigureUrl, resolveSolutionFigureUrl } from "./figure-roundtrip";
import type { Difficulty, PaperConfig, Question, QuestionType } from "./types";
import type { QuestionLayout } from "./slide-layout";
import { splitQuestionForSlides } from "./slide-split";

export const SLIDES_STORAGE_KEY = "examforge.slides.v1";
export const SLIDES_META_STORAGE_KEY = "examforge.slidesMeta.v1";

export interface Slide {
  id: string;
  board?: string | undefined;
  subject?: string | undefined;
  classLevel?: string | undefined;
  year?: string | undefined;
  answer?: string | undefined;
  solution?: string | undefined;
  /** Teacher-only solution diagram markup (never rendered on student question slide or PPTX question card). */
  solutionSvg?: string | undefined;
  /** Teacher-only solution diagram URL (never rendered on student question slide or PPTX question card). */
  solutionFigureUrl?: string | undefined;
  partLabel?: string | undefined;
  content: string;
  options: string[];
  figureDescription: string;
  chapter: string;
  marks: number;
  difficulty: Difficulty;
  questionType: QuestionType;
  figureSvg?: string | undefined;
  diagramDataUrl?: string | undefined;
  diagramMimeType?: string | undefined;
  inkDataUrl?: string | undefined;
  questionLayout?: Partial<QuestionLayout> | undefined;
}

export interface SlideDeckMeta {
  board: string;
  subject: string;
  classLevel: string;
  year?: string | undefined;
  examTitle?: string | undefined;
  transferredAt: number;
}

export interface PendingSlideTransfer {
  slides: Slide[];
  meta: SlideDeckMeta;
}

/**
 * In-memory handoff buffer so navigating from Paper Designer -> /slides
 * immediately populates Slide 1 with full diagrams even in React StrictMode
 * or when diagrams exceed localStorage quota.
 */
let pendingTransfer: PendingSlideTransfer | null = null;

function makeSlideId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `slide-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Splits a single slide using smart case-study and multi-part rules. */
export function splitSlideItem(s: Slide, maxChars?: number): Slide[] {
  const parts = splitQuestionForSlides(s.content, {
    questionType: s.questionType,
    options: s.options,
    maxChars,
  });

  if (parts.length <= 1) {
    const first = parts[0];
    if (!first || first.content === s.content) return [s];
    return [{ ...s, content: first.content, partLabel: first.partLabel ?? s.partLabel }];
  }

  return parts.map((part, i) => ({
    ...s,
    id: i === 0 ? s.id : makeSlideId(),
    content: part.content,
    partLabel: part.partLabel,
    options: part.keepOptions ? s.options : [],
    figureSvg: part.keepDiagram ? s.figureSvg : undefined,
    diagramDataUrl: part.keepDiagram ? s.diagramDataUrl : undefined,
    diagramMimeType: part.keepDiagram ? s.diagramMimeType : undefined,
    figureDescription: part.keepDiagram ? s.figureDescription : "",
    inkDataUrl: i === 0 ? s.inkDataUrl : undefined,
  }));
}

/** Applies smart splitting across an array of slides. */
export function splitSlideList(list: Slide[]): Slide[] {
  return list.flatMap((s) => splitSlideItem(s));
}

/**
 * Converts a Paper Designer worksheet's ordered questions + metadata directly
 * into smartboard-ready Slide objects (preserving diagrams, answers, solutions,
 * metadata, and applying case-study auto-splitting & sub-question line breaks).
 */
export function slidesFromWorksheetQuestions(
  questions: readonly Question[],
  config: Pick<PaperConfig, "board" | "subject" | "classLevel" | "examTitle">,
): { slides: Slide[]; meta: SlideDeckMeta } {
  const fallbackBoard = config.board?.trim() || "CBSE";
  const fallbackSubject = config.subject?.trim() || "Mathematics";
  const fallbackClass = config.classLevel?.trim() || "Class 10";

  const rawSlides: Slide[] = questions.map((q) => ({
    id: makeSlideId(),
    board: q.board || fallbackBoard,
    subject: q.subject || fallbackSubject,
    classLevel: q.classLevel || fallbackClass,
    year: q.year || "",
    ...(q.answer ? { answer: q.answer } : {}),
    ...(q.solution ? { solution: q.solution } : {}),
    content: q.content,
    options: q.options ?? [],
    figureDescription: q.figureDescription ?? "",
    chapter: q.chapter || "",
    marks: q.marks,
    difficulty: q.difficulty,
    questionType: q.questionType,
    figureSvg: q.figureSvg?.trim() || undefined,
    diagramDataUrl: resolveQuestionFigureUrl(q),
    diagramMimeType: q.figureSvg?.trim() ? "image/svg+xml" : q.diagramMimeType,
    ...(q.solutionSvg?.trim() ? { solutionSvg: q.solutionSvg.trim() } : {}),
    ...(resolveSolutionFigureUrl(q) ? { solutionFigureUrl: resolveSolutionFigureUrl(q) } : {}),
  }));

  const slides = splitSlideList(rawSlides);
  const meta: SlideDeckMeta = {
    board: fallbackBoard.split(",")[0]?.trim() || "CBSE",
    subject: fallbackSubject.split(",")[0]?.trim() || "Mathematics",
    classLevel: fallbackClass,
    examTitle: config.examTitle?.trim() || undefined,
    transferredAt: Date.now(),
  };

  return { slides, meta };
}

/**
 * Stores converted slides in both the in-memory route handoff buffer AND
 * localStorage (with graceful compact fallback if large diagrams exceed quota).
 * Always returns true when slides were staged for immediate handoff.
 */
export function saveTransferredSlides(slides: Slide[], meta: SlideDeckMeta): boolean {
  pendingTransfer = { slides, meta };

  if (typeof window === "undefined") return true;
  try {
    window.localStorage.setItem(SLIDES_STORAGE_KEY, JSON.stringify(slides));
    window.localStorage.setItem(SLIDES_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Diagrams exceeded localStorage quota: keep full slides in memory handoff,
    // and persist a compact copy without base64 diagrams so reload still keeps text.
    try {
      const compact = slides.map((s) => ({
        ...s,
        diagramDataUrl: undefined,
        diagramMimeType: undefined,
        solutionFigureUrl: undefined,
      }));
      window.localStorage.setItem(SLIDES_STORAGE_KEY, JSON.stringify(compact));
      window.localStorage.setItem(SLIDES_META_STORAGE_KEY, JSON.stringify(meta));
    } catch {
      /* in-memory pendingTransfer still guarantees immediate slide rendering */
    }
  }
  return true;
}

/**
 * Reads initial slides + metadata synchronously when Slide Generator mounts.
 * Prefers the in-memory pendingTransfer (immune to StrictMode double-mount and
 * localStorage quota limits) and falls back to persisted localStorage.
 */
export function readInitialSlidesState(): { slides: Slide[]; meta: SlideDeckMeta | null } {
  if (pendingTransfer) {
    return {
      slides: pendingTransfer.slides,
      meta: pendingTransfer.meta,
    };
  }
  if (typeof window === "undefined") return { slides: [], meta: null };

  let slides: Slide[] = [];
  let meta: SlideDeckMeta | null = null;
  try {
    const raw = window.localStorage.getItem(SLIDES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) slides = parsed as Slide[];
    }
  } catch {
    slides = [];
  }
  try {
    const rawMeta = window.localStorage.getItem(SLIDES_META_STORAGE_KEY);
    if (rawMeta) meta = JSON.parse(rawMeta) as SlideDeckMeta;
  } catch {
    meta = null;
  }
  return { slides, meta };
}

/** Clears pending transfer markers after Slide Generator has mounted and hydrated. */
export function clearPendingSlideTransfer(): void {
  pendingTransfer = null;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SLIDES_META_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** Reads and clears any pending worksheet-transfer deck metadata (legacy helper). */
export function consumeTransferredSlideMeta(): SlideDeckMeta | null {
  const meta = pendingTransfer?.meta ?? null;
  if (meta) return meta;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SLIDES_META_STORAGE_KEY);
    if (!raw) return null;
    window.localStorage.removeItem(SLIDES_META_STORAGE_KEY);
    return JSON.parse(raw) as SlideDeckMeta;
  } catch {
    return null;
  }
}
