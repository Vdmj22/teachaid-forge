export type Difficulty = "Easy" | "Medium" | "Hard" | "HOTS";

export type QuestionType =
  | "MCQ"
  | "Assertion-Reasoning"
  | "Short Answer"
  | "Long Answer"
  | "Case Study"
  | "Fill in the Blanks"
  | "True/False";

export interface ChapterTag {
  classLevel: string;
  subject: string;
  chapter: string;
}

export interface Question {
  id: string;
  qCode?: string | undefined;
  content: string;
  options: string[];
  figureDescription: string;
  figureSvg?: string | undefined;
  needsFigure?: boolean | undefined;
  subject: string;
  classLevel: string;
  board: string;
  year: string;
  chapter: string;
  /** Additional cross-class / cross-subject / multi-chapter mappings for this question. */
  chapterTags?: ChapterTag[] | undefined;
  marks: number;
  difficulty: Difficulty;
  questionType: QuestionType;
  solution?: string | undefined;
  /** Optional SVG markup attached strictly to the solution / marking scheme (never shown on student question). */
  solutionSvg?: string | undefined;
  /** Optional raster/image data URL attached strictly to the solution / marking scheme. */
  solutionFigureUrl?: string | undefined;
  diagramDataUrl?: string | undefined;
  diagramMimeType?: string | undefined;
  hasDiagram?: boolean | undefined;
  topic?: string | undefined;
  subtopic?: string | undefined;
  source?: string | undefined;
  syllabus?: string | undefined;
  chapterKey?: string | undefined;
  answer?: string | undefined;
  tags?: string[] | undefined;
  importBatch?: string | undefined;
  createdAt: number;
}

export interface ExtractedQuestion {
  board?: string;
  classLevel?: string;
  subject?: string;
  year?: string;
  source?: string | undefined;
  answer?: string;
  solution?: string;
  content: string;
  options: string[];
  figureDescription: string;
  chapter: string;
  topic?: string | undefined;
  marks: number;
  difficulty: Difficulty;
  questionType: QuestionType;
}

export type DuplicateStatus = "EXACT" | "SIMILAR" | "VARIANT" | "UNIQUE";

export interface ReviewItem extends ExtractedQuestion {
  tempId: string;
  selected: boolean;
  status: DuplicateStatus;
  chapterKey?: string | undefined;
  matchId?: string | undefined;
  matchPreview?: string | undefined;
}

export type SectionKey = "A" | "B" | "C" | "D" | "E";

export interface PaperConfig {
  board?: string;
  school: string;
  examTitle: string;
  subject: string;
  classLevel: string;
  time: string;
  maxMarks: string;
  instructions: string;
  watermark: string;
  watermarkLogoDataUrl?: string | undefined;
  watermarkPosition?: "center_diagonal" | "bottom_right" | "top_right" | "tiled" | undefined;
  watermarkOpacity?: number | undefined;
  watermarkScale?: number | undefined;
  watermarkRotation?: number | undefined;
  showYearTag: boolean;
  showSections: boolean;
  showMarks: boolean;
  showTime: boolean;
  fontFamily?: "cambria" | "times" | "sans";
  fontSize?: "compact" | "standard" | "large";
  pageMargin?: "compact" | "standard" | "wide";
  template?: "cbse" | "clean";
  academicYear?: string;
  qpCode?: string;
  showRollNo?: boolean;
  showPageNumbers?: boolean;
  footerText?: string;
  /** Board Exam Paper (Sections A-E) vs. compact Practice Worksheet layout. */
  paperMode?: "board" | "worksheet" | undefined;
  /** Optional lined student answer space below each question in Practice Worksheet mode. */
  showAnswerLines?: boolean | undefined;
  /** Number of blank writing lines per question when showAnswerLines is enabled (default scales by marks). */
  answerLineCount?: number | undefined;
  /** Optional set identifier when generated via Blueprint Builder (e.g. "Set A", "Set B", "Set C"). */
  setLabel?: string | undefined;
  /** Explicit opt-in allowing mixed subjects/classes in Paper Designer (OFF by default). */
  allowMultiScope?: boolean | undefined;
  /** True when the teacher manually edited/locked custom General Instructions (disables auto-sync). */
  instructionsLocked?: boolean | undefined;
  /** Appends a compact "Answer Key" block (Q# + final answer only, no solutions) on the final page. */
  includeAnswerKeyAtEnd?: boolean | undefined;
  /** True once a worksheet has been generated. */
  isGenerated?: boolean | undefined;
  /** Persistent Teacher lock flag: true once the teacher has used their 1 post-save edit session. */
  postSaveEditUsed?: boolean | undefined;
  /** Legacy flag retained for backwards compatibility with older saved records. */
  hasUsedSingleEdit?: boolean | undefined;
}

export interface WorksheetState {
  config: PaperConfig;
  sections: Record<SectionKey, string[]>;
  activePaperId?: string | null | undefined;
}

export const SECTION_META: Record<SectionKey, { title: string; hint: string; marks: number[] }> = {
  A: { title: "Section A", hint: "1-Mark MCQ & Assertion-Reasoning", marks: [1] },
  B: { title: "Section B", hint: "2-Mark Short Answer", marks: [2] },
  C: { title: "Section C", hint: "3-Mark Short Answer", marks: [3] },
  D: { title: "Section D", hint: "5-Mark Long Answer", marks: [5] },
  E: { title: "Section E", hint: "4-Mark Case-based Integrated", marks: [4] },
};

/** Formal CBSE board-paper banner text for each section (used in print and Word export). */
export const SECTION_BANNER: Record<SectionKey, string> = {
  A: "This section comprises multiple choice questions (MCQs) and Assertion-Reason based questions of 1 mark each.",
  B: "This section comprises very short answer (VSA) type questions of 2 marks each.",
  C: "This section comprises short answer (SA) type questions of 3 marks each.",
  D: "This section comprises long answer (LA) type questions of 5 marks each.",
  E: "This section comprises case study based questions of 4 marks each.",
};

export const SECTION_KEYS: SectionKey[] = ["A", "B", "C", "D", "E"];

export const SUBJECTS = [
  "Mathematics",
  "Applied Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Science",
  "English",
  "Social Science",
  "Computer Science",
  "Economics",
  "Hindi",
  "Accountancy",
  "Business Studies",
];

export const CLASS_LEVELS = Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`);

export const BOARDS = ["CBSE", "ICSE", "ISC", "State Board", "CUET", "JEE", "NEET"];

/** Preserve exam labels from real uploads; only canonicalise known spellings. */
export function normaliseBoard(value: string, fallback = ""): string {
  const clean = value.trim();
  return BOARDS.find((board) => board.toLowerCase() === clean.toLowerCase()) ?? (clean || fallback);
}

/** Splits a single or comma-separated course/board value into canonical unique names. */
export function boardList(value: string | undefined | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(value ?? "").split(/[,;/|]+/)) {
    const norm = normaliseBoard(part);
    if (!norm) continue;
    const key = norm.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

export function formatBoardList(boards: readonly string[]): string {
  return boardList(boards.join(", ")).join(", ");
}

const SUBJECT_ALIASES: Record<string, string> = {
  math: "Mathematics",
  maths: "Mathematics",
  "applied math": "Applied Mathematics",
  "applied maths": "Applied Mathematics",
  "core mathematics": "Mathematics",
  "core maths": "Mathematics",
};

/** Preserves custom subject names while canonicalising known SUBJECTS and common aliases. */
export function normaliseSubject(value: string, fallback = ""): string {
  const clean = value.trim().replace(/\s+/g, " ");
  if (!clean) return fallback;
  const lower = clean.toLowerCase();
  const alias = SUBJECT_ALIASES[lower];
  if (alias) return alias;
  return SUBJECTS.find((subject) => subject.toLowerCase() === lower) ?? clean;
}

/** Splits a single or comma-separated subject value into canonical unique names. */
export function subjectList(value: string | undefined | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(value ?? "").split(/[,;/|]+/)) {
    const norm = normaliseSubject(part);
    if (!norm || norm.toLowerCase() === "all") continue;
    const key = norm.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

export function formatSubjectList(subjects: readonly (string | undefined | null)[]): string {
  return subjectList(subjects.filter(Boolean).join(", ")).join(", ");
}

/**
 * Splits a single or multi-topic string into unique clean topic names.
 * Uses `;`, `|`, or newlines as delimiters so commas/slashes inside syllabus topic names
 * (such as "Order, Degree & Solutions" or "Congruence Criteria (SAS, ASA, SSS, RHS)") remain intact.
 */
export function topicList(value: string | undefined | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(value ?? "").split(/[;|\n]+/)) {
    const clean = part.trim().replace(/\s+/g, " ");
    if (!clean || clean.toLowerCase() === "all") continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function formatTopicList(topics: readonly (string | undefined | null)[]): string {
  return topicList(topics.filter(Boolean).join("; ")).join("; ");
}

export const DIFFICULTIES: Difficulty[] = ["Easy", "Medium", "Hard", "HOTS"];

export const BOOK_SOURCES = [
  "RD Sharma",
  "ML Aggarwal",
  "NCERT",
  "NCERT Exemplar",
  "RS Aggarwal",
  "CBSE",
  "ICSE",
  "ISC",
  "Oswaal",
  "Arihant",
  "Cengage",
  "Previous Year Paper",
  "Sample Paper",
] as const;

const SOURCE_ALIASES: Record<string, string> = {
  "rd sharma": "RD Sharma",
  "r.d. sharma": "RD Sharma",
  "r d sharma": "RD Sharma",
  "ml aggarwal": "ML Aggarwal",
  "ml aggrawal": "ML Aggarwal",
  "m.l. aggarwal": "ML Aggarwal",
  "m.l. aggrawal": "ML Aggarwal",
  "m l aggarwal": "ML Aggarwal",
  "m l aggrawal": "ML Aggarwal",
  "rs aggarwal": "RS Aggarwal",
  "rs aggrawal": "RS Aggarwal",
  "r.s. aggarwal": "RS Aggarwal",
  "r.s. aggrawal": "RS Aggarwal",
  "r s aggarwal": "RS Aggarwal",
  "r s aggrawal": "RS Aggarwal",
  ncert: "NCERT",
  "ncert exemplar": "NCERT Exemplar",
  "ncert ex": "NCERT Exemplar",
  "ncert ex.": "NCERT Exemplar",
  exemplar: "NCERT Exemplar",
  cbse: "CBSE",
  "cbse board": "CBSE",
  icse: "ICSE",
  "icse board": "ICSE",
  isc: "ISC",
  "isc board": "ISC",
  oswaal: "Oswaal",
  arihant: "Arihant",
  cengage: "Cengage",
  "selina concise": "Selina Concise",
  sqp: "Sample Paper",
  "cbse sqp": "Sample Paper",
  "cbse sample paper": "Sample Paper",
  pyq: "Previous Year Paper",
  pyqs: "Previous Year Paper",
  "previous year": "Previous Year Paper",
  "previous years": "Previous Year Paper",
};

/** Preserve custom book/source names while canonicalising common spellings. */
export function normaliseSource(value: string, fallback = ""): string {
  const clean = value.trim().replace(/\s+/g, " ");
  if (!clean) return fallback;
  const lower = clean.toLowerCase();
  if (SOURCE_ALIASES[lower]) return SOURCE_ALIASES[lower]!;
  return BOOK_SOURCES.find((src) => src.toLowerCase() === lower) ?? clean;
}

/** Splits a single or comma-separated book/source value into canonical unique names. */
export function sourceList(value: string | undefined | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(value ?? "").split(/[,;|]+/)) {
    const norm = normaliseSource(part);
    if (!norm) continue;
    const key = norm.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

export function formatSourceList(sources: readonly (string | undefined | null)[]): string {
  return sourceList(sources.filter(Boolean).join(", ")).join(", ");
}

