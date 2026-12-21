import {
  buildInstructions,
  dupKey,
  isDeletedSyllabusQuestion,
  normaliseText,
  orderSectionA,
  questionMatchesScope,
  rng,
  splitByDifficulty,
  timeForMarks,
} from "./qbank";
import {
  DIFFICULTIES,
  SECTION_KEYS,
  type Difficulty,
  type PaperConfig,
  type Question,
  type SectionKey,
} from "./types";

export type BlueprintMode = "board" | "worksheet";
export type DifficultyMixKey = "balanced" | "foundation" | "rigorous" | "hots" | "any";
export type SetLabel = "Set A" | "Set B" | "Set C";
export const SET_LABELS: readonly SetLabel[] = ["Set A", "Set B", "Set C"] as const;

export const SECTION_MARKS: Record<SectionKey, number> = {
  A: 1,
  B: 2,
  C: 3,
  D: 5,
  E: 4,
};

export const SECTION_SHORT_LABEL: Record<SectionKey, { code: string; label: string; marks: number }> = {
  A: { code: "Sec A", label: "1M MCQ / VSA", marks: 1 },
  B: { code: "Sec B", label: "2M VSA", marks: 2 },
  C: { code: "Sec C", label: "3M SA", marks: 3 },
  D: { code: "Sec D", label: "5M LA", marks: 5 },
  E: { code: "Sec E", label: "4M Case", marks: 4 },
};

export const DIFFICULTY_PRESETS: Record<
  DifficultyMixKey,
  { label: string; hint: string; mix: Partial<Record<Difficulty, number>> | null }
> = {
  balanced: {
    label: "CBSE Balanced",
    hint: "30% Easy · 50% Medium · 15% Hard · 5% HOTS",
    mix: { Easy: 30, Medium: 50, Hard: 15, HOTS: 5 },
  },
  foundation: {
    label: "Foundation / Practice",
    hint: "55% Easy · 35% Medium · 10% Hard",
    mix: { Easy: 55, Medium: 35, Hard: 10, HOTS: 0 },
  },
  rigorous: {
    label: "Pre-Board / Rigorous",
    hint: "15% Easy · 40% Medium · 30% Hard · 15% HOTS",
    mix: { Easy: 15, Medium: 40, Hard: 30, HOTS: 15 },
  },
  hots: {
    label: "Challenge / HOTS",
    hint: "10% Easy · 25% Medium · 35% Hard · 30% HOTS",
    mix: { Easy: 10, Medium: 25, Hard: 35, HOTS: 30 },
  },
  any: {
    label: "Any Difficulty",
    hint: "Draw freely from available pool",
    mix: null,
  },
};

export interface BlueprintRow {
  chapter: string;
  counts: Record<SectionKey, number>;
}

export interface BlueprintConfig {
  mode: BlueprintMode;
  board: string;
  classLevel: string;
  subject: string;
  title: string;
  timeAllowed: string;
  difficultyMix: DifficultyMixKey;
  setCount: 1 | 2 | 3;
  prioritizeUnused: boolean;
  autoInternalChoices: boolean;
  showAnswerLines: boolean;
  answerLineCount: number;
  includeAnswerKeyAtEnd?: boolean | undefined;
  includeDeletedSyllabus?: boolean | undefined;
  rows: BlueprintRow[];
  seed: number;
}

export interface BlueprintPreset {
  id: string;
  name: string;
  builtIn?: boolean | undefined;
  mode: BlueprintMode;
  board: string;
  classLevel: string;
  subject: string;
  title: string;
  timeAllowed: string;
  difficultyMix: DifficultyMixKey;
  setCount: 1 | 2 | 3;
  prioritizeUnused: boolean;
  autoInternalChoices: boolean;
  showAnswerLines: boolean;
  answerLineCount: number;
  rows: BlueprintRow[];
  savedAt?: string | undefined;
}

export interface CellAvailability {
  total: number;
  unused: number;
  pool: Question[];
}

export type AvailabilityMatrix = Record<string, Record<SectionKey, CellAvailability>>;

export interface BlueprintShortfall {
  setLabel: SetLabel;
  chapter: string;
  section: SectionKey;
  requested: number;
  picked: number;
}

export interface GeneratedBlueprintSet {
  label: SetLabel;
  sections: Record<SectionKey, Question[]>;
  /** Maps primary question ID -> assigned internal choice ("OR") question from same chapter & marks. */
  internalChoices: Record<string, Question>;
  shortfalls: BlueprintShortfall[];
  totalQuestions: number;
  totalMarks: number;
}

export interface BlueprintAudit {
  rows: Array<{
    chapter: string;
    counts: Record<SectionKey, number>;
    totalQuestions: number;
    totalMarks: number;
    weightagePct: number;
  }>;
  columnQuestions: Record<SectionKey, number>;
  columnMarks: Record<SectionKey, number>;
  grandQuestions: number;
  grandMarks: number;
  difficultyCounts: Record<Difficulty, number>;
  unusedCount: number;
  generatedCount: number;
  unusedPct: number;
}

export function emptyCounts(): Record<SectionKey, number> {
  return { A: 0, B: 0, C: 0, D: 0, E: 0 };
}

function distributeAcrossChapters(
  chapters: readonly string[],
  totals: Record<SectionKey, number>,
): BlueprintRow[] {
  if (!chapters.length) return [];
  const rows: BlueprintRow[] = chapters.map((chapter) => ({
    chapter,
    counts: emptyCounts(),
  }));
  // Spread section counts round-robin with staggered starts so every chapter gets balanced weightage.
  let cursor = 0;
  for (const sec of SECTION_KEYS) {
    const count = totals[sec] ?? 0;
    for (let i = 0; i < count; i++) {
      rows[cursor % rows.length]!.counts[sec] += 1;
      cursor++;
    }
  }
  return rows;
}

/** Built-in preset: CBSE Class 10/12 Standard 80-Mark Blueprint (Sections A–E). */
export function buildCbseStandard80Rows(chapters: readonly string[]): BlueprintRow[] {
  return distributeAcrossChapters(chapters, { A: 20, B: 5, C: 6, D: 4, E: 3 });
}

/** Built-in preset: 40-Mark Unit Test (Sections A–D). */
export function buildUnitTest40Rows(chapters: readonly string[]): BlueprintRow[] {
  return distributeAcrossChapters(chapters, { A: 10, B: 4, C: 4, D: 2, E: 0 });
}

/** Built-in preset: 20-Mark Chapter Practice Worksheet (1M, 2M, 3M). */
export function buildWorksheet20Rows(chapters: readonly string[]): BlueprintRow[] {
  return distributeAcrossChapters(chapters, { A: 5, B: 3, C: 3, D: 0, E: 0 });
}

export function rowTotalQuestions(counts: Record<SectionKey, number>): number {
  return SECTION_KEYS.reduce((sum, s) => sum + (counts[s] || 0), 0);
}

export function rowTotalMarks(counts: Record<SectionKey, number>): number {
  return SECTION_KEYS.reduce((sum, s) => sum + (counts[s] || 0) * SECTION_MARKS[s], 0);
}

export function matrixTotals(rows: readonly BlueprintRow[]): {
  columnQuestions: Record<SectionKey, number>;
  columnMarks: Record<SectionKey, number>;
  grandQuestions: number;
  grandMarks: number;
} {
  const columnQuestions = emptyCounts();
  const columnMarks = emptyCounts();
  let grandQuestions = 0;
  let grandMarks = 0;
  for (const row of rows) {
    for (const sec of SECTION_KEYS) {
      const n = Math.max(0, Math.round(row.counts[sec] || 0));
      columnQuestions[sec] += n;
      columnMarks[sec] += n * SECTION_MARKS[sec];
      grandQuestions += n;
      grandMarks += n * SECTION_MARKS[sec];
    }
  }
  return { columnQuestions, columnMarks, grandQuestions, grandMarks };
}

/**
 * Computes per-cell availability (total matching & unused in active Class+Subject scope)
 * strictly respecting multi-chapter `chapterTags` and subject isolation.
 */
export function computeMatrixAvailability(
  bank: readonly Question[],
  params: {
    board: string;
    classLevel: string;
    subject: string;
    chapters: readonly string[];
    usedIds: ReadonlySet<string>;
    includeDeletedSyllabus?: boolean | undefined;
  },
): AvailabilityMatrix {
  const matrix: AvailabilityMatrix = {};
  const chapterList = params.chapters.filter((c) => c.trim().length > 0);
  for (const ch of chapterList) {
    matrix[ch] = {
      A: { total: 0, unused: 0, pool: [] },
      B: { total: 0, unused: 0, pool: [] },
      C: { total: 0, unused: 0, pool: [] },
      D: { total: 0, unused: 0, pool: [] },
      E: { total: 0, unused: 0, pool: [] },
    };
  }

  for (const q of bank) {
    if (!params.includeDeletedSyllabus && isDeletedSyllabusQuestion(q)) continue;
    const sec = SECTION_KEYS.find((k) => SECTION_MARKS[k] === q.marks);
    if (!sec) continue;
    for (const ch of chapterList) {
      if (
        !questionMatchesScope(q, {
          board: params.board,
          classLevel: params.classLevel,
          subject: params.subject,
          chapter: ch,
        })
      ) {
        continue;
      }
      const cell = matrix[ch]![sec];
      cell.pool.push(q);
      cell.total += 1;
      if (!params.usedIds.has(q.id)) cell.unused += 1;
    }
  }

  return matrix;
}

function shuffleWithRng<T>(items: readonly T[], rand: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}

const INTERNAL_CHOICE_LIMITS: Record<SectionKey, number> = {
  A: 0,
  B: 2,
  C: 2,
  D: 2,
  E: 1,
};

/**
 * Generates 1–3 blueprint sets (Set A, Set B, Set C) from the question bank.
 * - Preserves locked questions per set when regenerating unlocked slots.
 * - Minimises overlap across sets when bank supply permits.
 * - Prioritises unused questions in the active `(classLevel, subject)` scope when enabled.
 * - Respects the selected difficulty mix preset and auto-attaches internal `OR` choices.
 */
export function generateBlueprintSets(
  bank: readonly Question[],
  config: BlueprintConfig,
  opts?: {
    usedIds?: ReadonlySet<string> | undefined;
    lockedBySet?: Partial<Record<SetLabel, Record<SectionKey, Question[]>>> | undefined;
  },
): GeneratedBlueprintSet[] {
  const usedIds = opts?.usedIds ?? new Set<string>();
  const lockedBySet = opts?.lockedBySet ?? {};
  const activeRows = config.rows.filter((r) => rowTotalQuestions(r.counts) > 0);
  const chapters = activeRows.map((r) => r.chapter);
  const availability = computeMatrixAvailability(bank, {
    board: config.board,
    classLevel: config.classLevel,
    subject: config.subject,
    chapters,
    usedIds,
    includeDeletedSyllabus: config.includeDeletedSyllabus,
  });

  const preset = DIFFICULTY_PRESETS[config.difficultyMix] ?? DIFFICULTY_PRESETS.balanced;
  const setLabels = SET_LABELS.slice(0, config.setCount);
  const crossSetIds = new Set<string>();
  const results: GeneratedBlueprintSet[] = [];

  for (let setIdx = 0; setIdx < setLabels.length; setIdx++) {
    const setLabel = setLabels[setIdx]!;
    const rand = rng((config.seed || 1) + setIdx * 9973);
    const sections: Record<SectionKey, Question[]> = { A: [], B: [], C: [], D: [], E: [] };
    const internalChoices: Record<string, Question> = {};
    const shortfalls: BlueprintShortfall[] = [];
    const inSetIds = new Set<string>();
    const inSetDupKeys = new Set<string>();

    const markPicked = (q: Question) => {
      inSetIds.add(q.id);
      crossSetIds.add(q.id);
      if (normaliseText(q.content)) inSetDupKeys.add(dupKey(q));
    };

    // 1. Seed locked questions for this set first.
    const lockedSections = lockedBySet[setLabel];
    const lockedCountByCell = new Map<string, number>();
    if (lockedSections) {
      for (const sec of SECTION_KEYS) {
        for (const q of lockedSections[sec] ?? []) {
          if (inSetIds.has(q.id)) continue;
          sections[sec].push(q);
          markPicked(q);
          // Credit the matching blueprint row so locked questions count toward that chapter's quota.
          const matchedRow = activeRows.find((r) =>
            questionMatchesScope(q, {
              board: config.board,
              classLevel: config.classLevel,
              subject: config.subject,
              chapter: r.chapter,
            }),
          );
          if (matchedRow) {
            const cellKey = `${matchedRow.chapter}||${sec}`;
            lockedCountByCell.set(cellKey, (lockedCountByCell.get(cellKey) ?? 0) + 1);
          }
        }
      }
    }

    // Compute per-section difficulty targets for this set.
    const { columnQuestions } = matrixTotals(activeRows);
    const remainingDifficultyQuota: Record<SectionKey, Record<Difficulty, number> | null> = {
      A: null,
      B: null,
      C: null,
      D: null,
      E: null,
    };
    if (preset.mix) {
      for (const sec of SECTION_KEYS) {
        const target = splitByDifficulty(columnQuestions[sec], preset.mix);
        for (const q of sections[sec]) {
          if (target[q.difficulty] > 0) target[q.difficulty] -= 1;
        }
        remainingDifficultyQuota[sec] = target;
      }
    }

    const pickFromPool = (pool: readonly Question[], sec: SectionKey, want: number): Question[] => {
      if (want <= 0) return [];
      const available = pool.filter((q) => {
        if (inSetIds.has(q.id)) return false;
        const k = normaliseText(q.content) ? dupKey(q) : "";
        if (k && inSetDupKeys.has(k)) return false;
        return true;
      });
      if (!available.length) return [];

      // Partition into priority tiers:
      // Tier 0: not in other sets AND (unused if prioritizeUnused)
      // Tier 1: not in other sets (used)
      // Tier 2: in other sets AND unused
      // Tier 3: in other sets (used)
      const rankCandidate = (q: Question): number => {
        const inOtherSet = crossSetIds.has(q.id) ? 2 : 0;
        const isUsed = config.prioritizeUnused && usedIds.has(q.id) ? 1 : 0;
        return inOtherSet + isUsed;
      };

      const tiers: Question[][] = [[], [], [], []];
      for (const q of shuffleWithRng(available, rand)) {
        tiers[rankCandidate(q)]!.push(q);
      }
      const nonOverlapping = [...tiers[0]!, ...tiers[1]!];
      const overlapping = [...tiers[2]!, ...tiers[3]!];
      const quota = remainingDifficultyQuota[sec];
      const chosen: Question[] = [];

      const pickPass = (candidates: readonly Question[], requireQuota: boolean) => {
        for (const q of candidates) {
          if (chosen.length >= want) break;
          if (inSetIds.has(q.id)) continue;
          const k = normaliseText(q.content) ? dupKey(q) : "";
          if (k && inSetDupKeys.has(k)) continue;
          if (requireQuota && quota) {
            if (quota[q.difficulty] <= 0) continue;
            quota[q.difficulty] -= 1;
          }
          markPicked(q);
          chosen.push(q);
        }
      };

      // Strictly prefer questions not already used in another set before any cross-set overlap.
      if (quota) pickPass(nonOverlapping, true);
      pickPass(nonOverlapping, false);
      if (chosen.length < want) {
        if (quota) pickPass(overlapping, true);
        pickPass(overlapping, false);
      }

      return chosen;
    };

    // 2. Fill each (chapter, section) cell.
    for (const row of activeRows) {
      for (const sec of SECTION_KEYS) {
        const requested = Math.max(0, Math.round(row.counts[sec] || 0));
        if (requested === 0) continue;
        const lockedInCell = lockedCountByCell.get(`${row.chapter}||${sec}`) ?? 0;
        const needed = Math.max(0, requested - lockedInCell);
        const cell = availability[row.chapter]?.[sec];
        const picked = cell ? pickFromPool(cell.pool, sec, needed) : [];
        sections[sec].push(...picked);
        const totalInCell = lockedInCell + picked.length;
        if (totalInCell < requested) {
          shortfalls.push({
            setLabel,
            chapter: row.chapter,
            section: sec,
            requested,
            picked: totalInCell,
          });
        }
      }
    }

    // Order Section A with Assertion-Reasoning at the end (CBSE convention).
    sections.A = orderSectionA(sections.A);

    // 3. Optional Auto Internal Choices ("OR") from the same (class, subject, chapter, marks).
    if (config.autoInternalChoices) {
      for (const sec of SECTION_KEYS) {
        const limit = INTERNAL_CHOICE_LIMITS[sec];
        if (limit <= 0 || sections[sec].length === 0) continue;
        let attached = 0;
        for (const primary of sections[sec]) {
          if (attached >= limit) break;
          const matchedRow = activeRows.find((r) =>
            questionMatchesScope(primary, {
              board: config.board,
              classLevel: config.classLevel,
              subject: config.subject,
              chapter: r.chapter,
            }),
          );
          const cellPool = matchedRow ? availability[matchedRow.chapter]?.[sec]?.pool ?? [] : [];
          const alt = pickFromPool(cellPool, sec, 1)[0];
          if (alt) {
            internalChoices[primary.id] = alt;
            attached++;
          }
        }
      }
    }

    const totalQuestions = SECTION_KEYS.reduce((sum, s) => sum + sections[s].length, 0);
    const totalMarks = SECTION_KEYS.reduce(
      (sum, s) => sum + sections[s].reduce((m, q) => m + q.marks, 0),
      0,
    );

    results.push({
      label: setLabel,
      sections,
      internalChoices,
      shortfalls,
      totalQuestions,
      totalMarks,
    });
  }

  return results;
}

/**
 * Finds valid replacement candidates from the bank matching the exact same
 * `(board, classLevel, subject, chapter, marks)` while excluding questions already in the set.
 */
export function findSwapCandidates(
  bank: readonly Question[],
  targetQuestion: Question,
  params: {
    board: string;
    classLevel: string;
    subject: string;
    chapter?: string | undefined;
    excludeIds: ReadonlySet<string>;
    usedIds?: ReadonlySet<string> | undefined;
    includeDeletedSyllabus?: boolean | undefined;
  },
): Question[] {
  const effectiveChapter = params.chapter?.trim() || targetQuestion.chapter;
  const usedIds = params.usedIds ?? new Set<string>();
  const targetKey = normaliseText(targetQuestion.content) ? dupKey(targetQuestion) : "";

  const candidates = bank.filter((q) => {
    if (!params.includeDeletedSyllabus && isDeletedSyllabusQuestion(q)) return false;
    if (q.id === targetQuestion.id || params.excludeIds.has(q.id)) return false;
    if (q.marks !== targetQuestion.marks) return false;
    if (targetKey && normaliseText(q.content) && dupKey(q) === targetKey) return false;
    return questionMatchesScope(q, {
      board: params.board,
      classLevel: params.classLevel,
      subject: params.subject,
      chapter: effectiveChapter,
    });
  });

  // Unused in active (class, subject) scope first, then same difficulty, then newest.
  return candidates.sort((a, b) => {
    const aUsed = usedIds.has(a.id) ? 1 : 0;
    const bUsed = usedIds.has(b.id) ? 1 : 0;
    if (aUsed !== bUsed) return aUsed - bUsed;
    const aDiff = a.difficulty === targetQuestion.difficulty ? 0 : 1;
    const bDiff = b.difficulty === targetQuestion.difficulty ? 0 : 1;
    if (aDiff !== bDiff) return aDiff - bDiff;
    return b.createdAt - a.createdAt;
  });
}

/** Computes live chapter weightage, section totals, difficulty mix, and unused ratio. */
export function computeBlueprintAudit(
  rows: readonly BlueprintRow[],
  generatedSet: GeneratedBlueprintSet | null,
  usedIds: ReadonlySet<string>,
): BlueprintAudit {
  const totals = matrixTotals(rows);
  const auditRows = rows.map((row) => {
    const tq = rowTotalQuestions(row.counts);
    const tm = rowTotalMarks(row.counts);
    return {
      chapter: row.chapter,
      counts: row.counts,
      totalQuestions: tq,
      totalMarks: tm,
      weightagePct: totals.grandMarks > 0 ? Math.round((tm / totals.grandMarks) * 1000) / 10 : 0,
    };
  });

  const difficultyCounts: Record<Difficulty, number> = { Easy: 0, Medium: 0, Hard: 0, HOTS: 0 };
  let generatedCount = 0;
  let unusedCount = 0;
  if (generatedSet) {
    for (const sec of SECTION_KEYS) {
      for (const q of generatedSet.sections[sec]) {
        generatedCount++;
        if (DIFFICULTIES.includes(q.difficulty)) {
          difficultyCounts[q.difficulty] += 1;
        }
        if (!usedIds.has(q.id)) unusedCount++;
      }
    }
  }

  return {
    rows: auditRows,
    ...totals,
    difficultyCounts,
    unusedCount,
    generatedCount,
    unusedPct: generatedCount > 0 ? Math.round((unusedCount / generatedCount) * 100) : 100,
  };
}

/** Converts a generated Blueprint set into PaperConfig + section ID arrays for Paper Designer handoff. */
export function buildDesignerPayloadFromSet(
  config: BlueprintConfig,
  set: GeneratedBlueprintSet,
  existingSchoolName: string,
): {
  paperConfig: Partial<PaperConfig>;
  sectionIds: Record<SectionKey, string[]>;
} {
  const sectionIds: Record<SectionKey, string[]> = { A: [], B: [], C: [], D: [], E: [] };
  const sectionSummaries: { key: string; count: number; marks: number[] }[] = [];

  for (const sec of SECTION_KEYS) {
    sectionIds[sec] = set.sections[sec].map((q) => q.id);
    if (set.sections[sec].length > 0) {
      sectionSummaries.push({
        key: sec,
        count: set.sections[sec].length,
        marks: set.sections[sec].map((q) => q.marks),
      });
    }
  }

  const isWorksheet = config.mode === "worksheet";
  const setSuffix = config.setCount > 1 ? ` (${set.label})` : "";
  const titleBase = config.title.trim() || (isWorksheet ? "Practice Worksheet" : "Board Examination Paper");
  const examTitle = titleBase.includes(set.label) ? titleBase : `${titleBase}${setSuffix}`;
  const timeAllowed = config.timeAllowed.trim() || timeForMarks(set.totalMarks);

  const instructions = buildInstructions(sectionSummaries, set.totalMarks, set.totalQuestions, {
    mode: config.mode,
    hasInternalChoices: config.autoInternalChoices && Object.keys(set.internalChoices).length > 0,
  });

  return {
    paperConfig: {
      board: config.board === "All" ? "CBSE" : config.board,
      school: existingSchoolName,
      examTitle,
      classLevel: config.classLevel.trim(),
      subject: config.subject.trim(),
      allowMultiScope: false,
      time: timeAllowed,
      maxMarks: String(set.totalMarks),
      instructions,
      instructionsLocked: false,
      paperMode: config.mode,
      showAnswerLines: isWorksheet ? config.showAnswerLines : false,
      answerLineCount: isWorksheet ? config.answerLineCount : undefined,
      setLabel: config.setCount > 1 ? set.label : undefined,
      showSections: !isWorksheet || sectionSummaries.length > 1,
      showMarks: true,
      showTime: !isWorksheet || Boolean(config.timeAllowed.trim()),
      template: isWorksheet ? "clean" : "cbse",
      showRollNo: !isWorksheet,
      includeAnswerKeyAtEnd: config.includeAnswerKeyAtEnd ?? true,
      isGenerated: true,
      postSaveEditUsed: false,
      hasUsedSingleEdit: false,
    },
    sectionIds,
  };
}

// ---------------- Local Preset Persistence ----------------

const PRESETS_KEY = "examforge.blueprints.v1";

export function loadSavedBlueprintPresets(): BlueprintPreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((p): p is BlueprintPreset => Boolean(p && typeof p === "object" && typeof (p as BlueprintPreset).id === "string"))
      : [];
  } catch {
    return [];
  }
}

export function saveBlueprintPreset(preset: Omit<BlueprintPreset, "id" | "savedAt"> & { id?: string }): BlueprintPreset[] {
  const existing = loadSavedBlueprintPresets();
  const id = preset.id ?? `bp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const entry: BlueprintPreset = {
    ...preset,
    id,
    savedAt: new Date().toISOString(),
  };
  const next = [entry, ...existing.filter((p) => p.id !== id && p.name.toLowerCase() !== entry.name.toLowerCase())];
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PRESETS_KEY, JSON.stringify(next.slice(0, 50)));
    } catch {
      /* ignore quota */
    }
  }
  return next;
}

export function deleteBlueprintPreset(id: string): BlueprintPreset[] {
  const next = loadSavedBlueprintPresets().filter((p) => p.id !== id);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
    } catch {
      /* ignore quota */
    }
  }
  return next;
}
