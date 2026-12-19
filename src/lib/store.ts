import { clearCachedBank, readCachedBank, writeCachedBank } from "./bank-cache";
import { chooseSyncStrategy, IDB_CACHE_ROW_LIMIT, mergeQuestionDeltas } from "./bank-scale";
import { normalizeFigureSvg, svgToDataUrl } from "./figure-roundtrip";
import { compressDiagram, needsCompression } from "./image-compress";
import { cleanQuestionContent, dupKey, normalizeChapterTags } from "./qbank";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { ChapterTag, Question, WorksheetState, SectionKey, Difficulty, QuestionType } from "./types";
import { SECTION_KEYS } from "./types";

const QUESTIONS_KEY = "examforge.questions.v1";
const WORKSHEET_KEY = "examforge.worksheet.v1";
const FAVORITES_KEY_PREFIX = "examforge.favorites.v1:";
const CHAPTER_TAGS_SIDECAR_KEY = "examforge.chapterTags.v1";
let cloudChapterTagsSupported = true;

function readChapterTagsSidecar(): Record<string, ChapterTag[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(CHAPTER_TAGS_SIDECAR_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, ChapterTag[]> = {};
    for (const [id, val] of Object.entries(parsed)) {
      const tags = normalizeChapterTags(val);
      if (tags.length) out[id] = tags;
    }
    return out;
  } catch {
    return {};
  }
}

function writeChapterTagsSidecar(updates: ReadonlyArray<{ id: string; chapterTags: ChapterTag[] | undefined }>) {
  if (typeof window === "undefined" || !updates.length) return;
  try {
    const cur = readChapterTagsSidecar();
    for (const u of updates) {
      const clean = normalizeChapterTags(u.chapterTags);
      if (clean.length) cur[u.id] = clean;
      else delete cur[u.id];
    }
    window.localStorage.setItem(CHAPTER_TAGS_SIDECAR_KEY, JSON.stringify(cur));
  } catch {
    /* ignore storage quota */
  }
}

const emptyWorksheet: WorksheetState = {
  config: {
    board: "CBSE",
    school: "",
    examTitle: "Half-Yearly Examination 2026-27",
    subject: "Mathematics",
    classLevel: "Class 10",
    time: "3 Hours",
    maxMarks: "80",
    instructions:
      "1. This question paper contains 5 sections A to E.\n2. All questions are compulsory. Internal choice is provided in some questions.\n3. Draw neat figures wherever required.\n4. Use of a calculator is not permitted.",
    watermark: "",
    showYearTag: false,
    showSections: true,
    showMarks: true,
    showTime: true,
    fontFamily: "cambria",
    fontSize: "standard",
    pageMargin: "standard",
    template: "cbse",
    academicYear: "",
    qpCode: "",
    showRollNo: true,
    showPageNumbers: true,
    footerText: "",
    allowMultiScope: false,
    instructionsLocked: false,
    includeAnswerKeyAtEnd: true,
    isGenerated: false,
    postSaveEditUsed: false,
    hasUsedSingleEdit: false,
  },
  sections: { A: [], B: [], C: [], D: [], E: [] },
  activePaperId: null,
};

let questions: Question[] = [];
let worksheet: WorksheetState = emptyWorksheet;
let favoriteIds: ReadonlySet<string> = new Set();
let hydrated = false;
/** When set, the question bank is the school's shared cloud bank. */
let cloudSchoolId: string | null = null;
let currentUserId: string | null = null;
let loadSeq = 0;
let cloudFavoritesSupported = true;
const diagramFetchInFlight = new Set<string>();
const diagramCheckedEmpty = new Set<string>();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function favoritesStorageKey(userId: string | null) {
  return `${FAVORITES_KEY_PREFIX}${userId || "guest"}`;
}

function worksheetStorageKey(userId: string | null) {
  return userId ? `${WORKSHEET_KEY}:${userId}` : WORKSHEET_KEY;
}

function readLocalWorksheet(userId: string | null): WorksheetState {
  if (typeof window === "undefined") return emptyWorksheet;
  try {
    const w = window.localStorage.getItem(worksheetStorageKey(userId));
    if (!w) return emptyWorksheet;
    const parsed = JSON.parse(w) as WorksheetState;
    return {
      config: { ...emptyWorksheet.config, ...parsed.config },
      sections: { ...emptyWorksheet.sections, ...parsed.sections },
      activePaperId: parsed.activePaperId ?? null,
    };
  } catch {
    return emptyWorksheet;
  }
}

function readLocalFavorites(userId: string | null): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(favoritesStorageKey(userId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function writeLocalFavorites(userId: string | null, set: ReadonlySet<string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(favoritesStorageKey(userId), JSON.stringify(Array.from(set)));
  } catch {
    /* ignore storage quota for favorites */
  }
}

function readLocal(): Question[] {
  try {
    const q = window.localStorage.getItem(QUESTIONS_KEY);
    const parsed = q ? (JSON.parse(q) as Question[]) : [];
    const sidecar = readChapterTagsSidecar();
    return parsed.map((item) => {
      const tags = normalizeChapterTags(item.chapterTags ?? sidecar[item.id]);
      return {
        ...item,
        chapterTags: tags.length ? tags : undefined,
        hasDiagram: Boolean(item.figureSvg?.trim() || item.diagramDataUrl || item.diagramMimeType || item.hasDiagram),
      };
    });
  } catch {
    return [];
  }
}

function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    if (!cloudSchoolId) questions = readLocal();
    favoriteIds = readLocalFavorites(currentUserId);
    worksheet = readLocalWorksheet(currentUserId);
  } catch {
    /* corrupt storage is ignored */
  }
  emit();
}

let bankSyncTimer: ReturnType<typeof setTimeout> | null = null;
let lastSyncedAt: string | null = null;
let lastServerCount: number | null = null;

function scheduleBankCacheWrite() {
  if (typeof window === "undefined" || !cloudSchoolId) return;
  if (questions.length > IDB_CACHE_ROW_LIMIT) return;
  const schoolId = cloudSchoolId;
  const userId = currentUserId;
  const snapshot = questions;
  const syncedAt = lastSyncedAt ?? new Date().toISOString();
  const serverCount = lastServerCount ?? snapshot.length;
  if (bankSyncTimer) clearTimeout(bankSyncTimer);
  bankSyncTimer = setTimeout(() => {
    bankSyncTimer = null;
    if (cloudSchoolId !== schoolId) return;
    void writeCachedBank(schoolId, userId, snapshot, syncedAt, serverCount);
  }, 400);
}

function persistQuestions() {
  if (typeof window !== "undefined") {
    if (!cloudSchoolId) {
      try {
        window.localStorage.setItem(QUESTIONS_KEY, JSON.stringify(questions));
      } catch {
        toast.error("Browser storage is full. Sign in to a school bank or remove large diagrams to save more locally.");
      }
    } else {
      scheduleBankCacheWrite();
    }
  }
  emit();
}

function persistWorksheet() {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(worksheetStorageKey(currentUserId), JSON.stringify(worksheet));
    } catch {
      toast.error("Browser storage is full. Could not save the current worksheet draft.");
    }
  }
  emit();
}

type Row = {
  id: string;
  q_code?: string | null;
  content: string;
  options: unknown;
  figure_description: string;
  figure_svg?: string | null;
  needs_figure?: boolean | null;
  subject: string;
  class_level: string;
  board: string;
  year: string;
  chapter: string;
  marks: number;
  difficulty: string;
  question_type: string;
  solution: string | null;
  diagram_data_url: string | null;
  diagram_mime_type: string | null;
  created_at: string;
  updated_at?: string;
  topic?: string;
  subtopic?: string;
  source?: string;
  syllabus?: string;
  chapter_key?: string;
  chapter_tags?: unknown;
  answer?: string | null;
  tags?: string[];
  import_batch?: string;
};

function fromRow(r: Row): Question {
  const diagramDataUrl = repairSvgDataUrl(r.diagram_data_url);
  const figureSvg = r.figure_svg?.trim() ? (normalizeFigureSvg(r.figure_svg) ?? r.figure_svg.trim()) : undefined;
  const sidecarTags = !cloudChapterTagsSupported || r.chapter_tags === undefined ? readChapterTagsSidecar()[r.id] : undefined;
  const chapterTags = normalizeChapterTags(r.chapter_tags !== undefined ? r.chapter_tags : sidecarTags);
  return {
    id: r.id,
    qCode: r.q_code?.trim() || undefined,
    content: r.content,
    options: Array.isArray(r.options) ? (r.options as string[]) : [],
    figureDescription: r.figure_description,
    figureSvg,
    needsFigure: typeof r.needs_figure === "boolean" ? r.needs_figure : undefined,
    subject: r.subject,
    classLevel: r.class_level,
    board: r.board,
    year: r.year,
    chapter: r.chapter,
    chapterTags: chapterTags.length ? chapterTags : undefined,
    marks: r.marks,
    difficulty: r.difficulty as Difficulty,
    questionType: r.question_type as QuestionType,
    solution: r.solution ?? undefined,
    diagramDataUrl,
    diagramMimeType: r.diagram_mime_type ?? undefined,
    hasDiagram: Boolean(figureSvg || diagramDataUrl || r.diagram_mime_type),
    topic: r.topic || undefined,
    subtopic: r.subtopic || undefined,
    source: r.source || undefined,
    syllabus: r.syllabus || undefined,
    chapterKey: r.chapter_key || undefined,
    answer: r.answer ?? undefined,
    tags: r.tags ?? [],
    importBatch: r.import_batch || undefined,
    createdAt: new Date(r.created_at).getTime(),
  };
}

function toRow(q: Partial<Question>, includeChapterTags = cloudChapterTagsSupported) {
  const out: Record<string, unknown> = {};
  if (q.id !== undefined) out["id"] = q.id;
  if ("qCode" in q) out["q_code"] = q.qCode ?? null;
  if (q.content !== undefined) out["content"] = q.content;
  if (q.options !== undefined) out["options"] = q.options;
  if (q.figureDescription !== undefined) out["figure_description"] = q.figureDescription;
  if ("figureSvg" in q) out["figure_svg"] = q.figureSvg ?? null;
  if ("needsFigure" in q) out["needs_figure"] = q.needsFigure ?? false;
  if (q.subject !== undefined) out["subject"] = q.subject;
  if (q.classLevel !== undefined) out["class_level"] = q.classLevel;
  if (q.board !== undefined) out["board"] = q.board;
  if (q.year !== undefined) out["year"] = q.year;
  if (q.chapter !== undefined) out["chapter"] = q.chapter;
  if (includeChapterTags && "chapterTags" in q) out["chapter_tags"] = normalizeChapterTags(q.chapterTags);
  if (q.marks !== undefined) out["marks"] = q.marks;
  if (q.difficulty !== undefined) out["difficulty"] = q.difficulty;
  if (q.questionType !== undefined) out["question_type"] = q.questionType;
  if ("solution" in q) out["solution"] = q.solution ?? null;
  if ("diagramDataUrl" in q) out["diagram_data_url"] = q.diagramDataUrl ?? null;
  if ("diagramMimeType" in q) out["diagram_mime_type"] = q.diagramMimeType ?? null;
  const str: [keyof Question, string][] = [
    ["topic", "topic"],
    ["subtopic", "subtopic"],
    ["source", "source"],
    ["syllabus", "syllabus"],
    ["chapterKey", "chapter_key"],
    ["importBatch", "import_batch"],
  ];
  for (const [k, col] of str) if (k in q) out[col] = (q[k] as string | undefined) ?? "";
  if ("answer" in q) out["answer"] = q.answer ?? null;
  if (q.tags !== undefined) out["tags"] = q.tags;
  return out;
}

function cloudError(error: { message: string } | null, what: string) {
  if (error) toast.error(`Could not ${what}: ${error.message}`);
}

export interface BankSyncStatus {
  syncing: boolean;
  fromCache: boolean;
  serverTotalCount: number | null;
}

const SERVER_SYNC_STATUS: BankSyncStatus = {
  syncing: false,
  fromCache: false,
  serverTotalCount: null,
};

let questionsLoading = false;
let bankSyncStatus: BankSyncStatus = SERVER_SYNC_STATUS;
const legacyDiagramCheckedSchools = new Set<string>();

function setSyncStatus(next: BankSyncStatus) {
  bankSyncStatus = next;
}

function maxUpdatedAtFromRows(rows: readonly Row[], fallback: string): string {
  let max = fallback;
  for (const r of rows) {
    const ts = r.updated_at || r.created_at;
    if (ts && ts > max) max = ts;
  }
  return max;
}

async function syncFavoritesFromCloud(schoolId: string | null, userId: string | null, seq: number) {
  const local = readLocalFavorites(userId);
  favoriteIds = local;
  emit();

  if (!schoolId || !userId || !cloudFavoritesSupported) return;
  try {
    const { data, error } = await supabase
      .from("favorite_questions")
      .select("question_id")
      .eq("school_id", schoolId)
      .eq("user_id", userId);
    if (error) {
      // Gracefully fall back to localStorage if migration 0012 has not been pushed yet.
      if (/favorite_questions|relation|does not exist|schema cache/i.test(error.message)) {
        cloudFavoritesSupported = false;
      }
      return;
    }
    if (seq !== loadSeq || cloudSchoolId !== schoolId) return;
    const merged = new Set(local);
    for (const row of data ?? []) {
      if (row.question_id) merged.add(row.question_id);
    }
    favoriteIds = merged;
    writeLocalFavorites(userId, merged);
    emit();
  } catch {
    /* keep local favorites */
  }
}

function scheduleLegacyDiagramCheck(schoolId: string, seq: number) {
  if (legacyDiagramCheckedSchools.has(schoolId)) return;
  window.setTimeout(() => {
    if (seq === loadSeq && cloudSchoolId === schoolId) {
      legacyDiagramCheckedSchools.add(schoolId);
      void markLegacyDiagramIds(schoolId, seq);
    }
  }, 1500);
}

let cloudCanReadBank = true;

/** Switches the bank between this device (null) and a school's shared bank. */
export async function setCloudSchool(
  schoolId: string | null,
  userId?: string | null,
  force = false,
  allowReadBank = true,
) {
  if (typeof window === "undefined") return;
  hydrate();
  const nextUserId = userId ?? null;
  if (
    !force &&
    schoolId === cloudSchoolId &&
    allowReadBank === cloudCanReadBank &&
    (schoolId === null ? true : !allowReadBank || questions.length > 0 || questionsLoading)
  ) {
    if (nextUserId !== currentUserId) {
      currentUserId = nextUserId;
      worksheet = readLocalWorksheet(currentUserId);
      void syncFavoritesFromCloud(schoolId, currentUserId, loadSeq);
      emit();
    }
    return;
  }

  const seq = ++loadSeq;
  const userChanged = nextUserId !== currentUserId;
  cloudSchoolId = schoolId;
  cloudCanReadBank = allowReadBank;
  currentUserId = nextUserId;
  if (userChanged) worksheet = readLocalWorksheet(currentUserId);
  diagramFetchInFlight.clear();
  diagramCheckedEmpty.clear();

  void syncFavoritesFromCloud(schoolId, currentUserId, seq);

  if (!schoolId) {
    questionsLoading = false;
    lastSyncedAt = null;
    lastServerCount = null;
    setSyncStatus(SERVER_SYNC_STATUS);
    questions = readLocal();
    emit();
    return;
  }

  if (!allowReadBank) {
    questionsLoading = false;
    lastSyncedAt = null;
    lastServerCount = 0;
    questions = [];
    setSyncStatus({ syncing: false, fromCache: false, serverTotalCount: 0 });
    void clearCachedBank(schoolId, nextUserId);
    emit();
    return;
  }

  // Stage 1: Instant SWR hydrate from browser IndexedDB cache before any network wait.
  const cached = !force ? await readCachedBank(schoolId, nextUserId) : null;
  if (seq !== loadSeq || cloudSchoolId !== schoolId) return;

  const hasWarmCache = Boolean(cached && cached.questions.length > 0);
  if (hasWarmCache && cached) {
    questions = cached.questions;
    questionsLoading = false;
    lastSyncedAt = cached.syncedAt;
    lastServerCount = cached.serverCount;
    setSyncStatus({ syncing: true, fromCache: true, serverTotalCount: cached.serverCount });
    emit();
  } else {
    questionsLoading = true;
    setSyncStatus({ syncing: true, fromCache: false, serverTotalCount: null });
    emit();
  }

  // Stage 2: Check exact server count + incremental delta in parallel when cache is warm.
  const countPromise = supabase
    .from("questions")
    .select("id", { count: "exact", head: true })
    .eq("school_id", schoolId);

  const deltaPromise =
    hasWarmCache && cached?.syncedAt
      ? supabase
          .from("questions")
          .select(activeListColumns)
          .eq("school_id", schoolId)
          .gt("updated_at", cached.syncedAt)
          .order("updated_at", { ascending: false })
          .limit(501)
      : Promise.resolve({ data: null, error: null });

  const [countRes, deltaRes] = await Promise.all([countPromise, deltaPromise]);
  if (seq !== loadSeq || cloudSchoolId !== schoolId) return;

  const serverCount = countRes.error ? null : (countRes.count ?? null);
  const deltaFailed = Boolean(deltaRes.error);
  const deltaRows = ((deltaRes.data ?? []) as unknown as Row[]);
  const strategy = deltaFailed
    ? "full"
    : chooseSyncStrategy({
        cachedCount: cached?.questions.length ?? 0,
        serverCount,
        deltaCount: deltaRows.length,
        force,
      });

  if (strategy === "noop" && cached) {
    lastSyncedAt = cached.syncedAt;
    lastServerCount = serverCount ?? cached.questions.length;
    setSyncStatus({ syncing: false, fromCache: true, serverTotalCount: lastServerCount });
    emit();
    scheduleLegacyDiagramCheck(schoolId, seq);
    return;
  }

  if (strategy === "delta" && cached) {
    const mappedDeltas = deltaRows.map((r) => fromRow({ ...r, diagram_data_url: null }));
    const merged = mergeQuestionDeltas(cached.questions, mappedDeltas);
    const nextSyncedAt = maxUpdatedAtFromRows(deltaRows, cached.syncedAt);
    lastSyncedAt = nextSyncedAt;
    lastServerCount = serverCount ?? merged.length;
    questions = merged;
    questionsLoading = false;
    setSyncStatus({ syncing: false, fromCache: false, serverTotalCount: lastServerCount });
    emit();
    void writeCachedBank(schoolId, nextUserId, merged, nextSyncedAt, lastServerCount);
    scheduleLegacyDiagramCheck(schoolId, seq);
    return;
  }

  // Stage 3: Full sync — fetch page 0 immediately so cold users see first 1,000 cards fast,
  // then fetch remaining pages in 4-concurrent windows and commit once atomically.
  const PAGE = 1000;
  const MAX_CLIENT_ROWS = IDB_CACHE_ROW_LIMIT;
  const fetchPage = async (from: number) => {
    const res = await supabase
      .from("questions")
      .select(activeListColumns)
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (res.error && activeListColumns === LIST_COLUMNS && /chapter_tags|column|schema cache/i.test(res.error.message)) {
      cloudChapterTagsSupported = false;
      activeListColumns = LIST_COLUMNS_NO_CHAPTER_TAGS;
      const retry = await supabase
        .from("questions")
        .select(activeListColumns)
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (!retry.error) return retry;
      if (/q_code|figure_svg|needs_figure|column|schema cache/i.test(retry.error.message)) {
        activeListColumns = LEGACY_LIST_COLUMNS;
        return supabase
          .from("questions")
          .select(activeListColumns)
          .eq("school_id", schoolId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, from + PAGE - 1);
      }
      return retry;
    }
    if (res.error && activeListColumns !== LEGACY_LIST_COLUMNS && /q_code|figure_svg|needs_figure|column|schema cache/i.test(res.error.message)) {
      activeListColumns = LEGACY_LIST_COLUMNS;
      return supabase
        .from("questions")
        .select(activeListColumns)
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
    }
    return res;
  };

  const first = await fetchPage(0);
  if (seq !== loadSeq || cloudSchoolId !== schoolId) return;
  if (first.error) {
    questionsLoading = false;
    setSyncStatus({ syncing: false, fromCache: hasWarmCache, serverTotalCount: serverCount });
    emit();
    if (!hasWarmCache) cloudError(first.error, "load the school bank");
    return;
  }

  const page0Rows = (first.data ?? []) as unknown as Row[];
  const page0Mapped = page0Rows.map((r) => fromRow({ ...r, diagram_data_url: null }));
  let maxTs = maxUpdatedAtFromRows(page0Rows, "");

  if (!hasWarmCache) {
    questions = page0Mapped;
    questionsLoading = false;
    setSyncStatus({
      syncing: page0Rows.length === PAGE,
      fromCache: false,
      serverTotalCount: serverCount ?? page0Mapped.length,
    });
    emit();
  }

  if (page0Rows.length < PAGE) {
    const finalSyncedAt = maxTs || new Date().toISOString();
    lastSyncedAt = finalSyncedAt;
    lastServerCount = serverCount ?? page0Mapped.length;
    if (hasWarmCache) {
      questions = page0Mapped;
      questionsLoading = false;
    }
    setSyncStatus({ syncing: false, fromCache: false, serverTotalCount: lastServerCount });
    emit();
    void writeCachedBank(schoolId, nextUserId, page0Mapped, finalSyncedAt, lastServerCount);
    scheduleLegacyDiagramCheck(schoolId, seq);
    return;
  }

  const allRows: Question[] = [...page0Mapped];
  const seen = new Set(page0Mapped.map((q) => q.id));

  if (serverCount !== null) {
    const targetRows = Math.min(serverCount, MAX_CLIENT_ROWS);
    const offsets: number[] = [];
    for (let from = PAGE; from < targetRows; from += PAGE) offsets.push(from);

    const CONCURRENCY = 4;
    for (let i = 0; i < offsets.length; i += CONCURRENCY) {
      const batchOffsets = offsets.slice(i, i + CONCURRENCY);
      const batchResults = await Promise.all(batchOffsets.map((off) => fetchPage(off)));
      if (seq !== loadSeq || cloudSchoolId !== schoolId) return;
      for (const res of batchResults) {
        if (res.error) {
          setSyncStatus({ syncing: false, fromCache: hasWarmCache, serverTotalCount: serverCount });
          emit();
          if (!hasWarmCache) cloudError(res.error, "load the school bank");
          return;
        }
        const rows = (res.data ?? []) as unknown as Row[];
        maxTs = maxUpdatedAtFromRows(rows, maxTs);
        for (const r of rows) {
          if (seen.has(r.id)) continue;
          seen.add(r.id);
          allRows.push(fromRow({ ...r, diagram_data_url: null }));
        }
      }
    }
  } else {
    // Unknown server count fallback: fetch in parallel 4-page windows until a short page arrives.
    const CONCURRENCY = 4;
    for (let base = PAGE; allRows.length < MAX_CLIENT_ROWS; base += PAGE * CONCURRENCY) {
      const batchOffsets = Array.from({ length: CONCURRENCY }, (_, idx) => base + idx * PAGE);
      const batchResults = await Promise.all(batchOffsets.map((off) => fetchPage(off)));
      if (seq !== loadSeq || cloudSchoolId !== schoolId) return;
      let done = false;
      for (const res of batchResults) {
        if (res.error) {
          setSyncStatus({ syncing: false, fromCache: hasWarmCache, serverTotalCount: null });
          emit();
          if (!hasWarmCache) cloudError(res.error, "load the school bank");
          return;
        }
        const rows = (res.data ?? []) as unknown as Row[];
        maxTs = maxUpdatedAtFromRows(rows, maxTs);
        for (const r of rows) {
          if (seen.has(r.id)) continue;
          seen.add(r.id);
          allRows.push(fromRow({ ...r, diagram_data_url: null }));
        }
        if (rows.length < PAGE) done = true;
      }
      if (done) break;
    }
  }

  if (seq !== loadSeq || cloudSchoolId !== schoolId) return;
  const finalSyncedAt = maxTs || new Date().toISOString();
  lastSyncedAt = finalSyncedAt;
  lastServerCount = serverCount ?? allRows.length;
  questions = allRows;
  questionsLoading = false;
  setSyncStatus({ syncing: false, fromCache: false, serverTotalCount: lastServerCount });
  emit();
  void writeCachedBank(schoolId, nextUserId, allRows, finalSyncedAt, lastServerCount);
  scheduleLegacyDiagramCheck(schoolId, seq);
}

// Diagrams can be multi-MB images; load metadata (including lightweight SVG figures, q_code & chapter_tags) first and fetch raster payloads lazily on demand.
const LIST_COLUMNS =
  "id,q_code,content,options,figure_description,figure_svg,needs_figure,subject,class_level,board,year,chapter,chapter_tags,marks,difficulty,question_type,solution,diagram_mime_type,created_at,updated_at,topic,subtopic,source,syllabus,chapter_key,answer,tags,import_batch";
const LIST_COLUMNS_NO_CHAPTER_TAGS =
  "id,q_code,content,options,figure_description,figure_svg,needs_figure,subject,class_level,board,year,chapter,marks,difficulty,question_type,solution,diagram_mime_type,created_at,updated_at,topic,subtopic,source,syllabus,chapter_key,answer,tags,import_batch";
const LEGACY_LIST_COLUMNS =
  "id,content,options,figure_description,subject,class_level,board,year,chapter,marks,difficulty,question_type,solution,diagram_mime_type,created_at,updated_at,topic,subtopic,source,syllabus,chapter_key,answer,tags,import_batch";
let activeListColumns = LIST_COLUMNS;

async function markLegacyDiagramIds(schoolId: string, seq: number) {
  const missingMimeIds = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("questions")
      .select("id")
      .eq("school_id", schoolId)
      .not("diagram_data_url", "is", null)
      .is("diagram_mime_type", null)
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error || seq !== loadSeq || cloudSchoolId !== schoolId) return;
    for (const r of data ?? []) missingMimeIds.add(r.id as string);
    if (!data || data.length < 1000) break;
  }
  if (!missingMimeIds.size || seq !== loadSeq || cloudSchoolId !== schoolId) return;
  let changed = false;
  const next = questions.map((q) => {
    if (!q.hasDiagram && missingMimeIds.has(q.id)) {
      changed = true;
      return { ...q, hasDiagram: true };
    }
    return q;
  });
  if (changed) {
    questions = next;
    emit();
  }
}

/**
 * Lazily fetches `diagram_data_url` only for the requested visible/exported question IDs
 * that are known to have a diagram (`hasDiagram`) and aren't already loaded.
 * Emits at most once per call so views never flicker or re-render repeatedly.
 */
export async function ensureDiagramsLoaded(ids: string[]): Promise<void> {
  const schoolId = cloudSchoolId;
  if (!schoolId || !ids.length) return;
  const seq = loadSeq;

  const byId = new Map(questions.map((q) => [q.id, q]));
  const needed = Array.from(new Set(ids)).filter((id) => {
    const q = byId.get(id);
    return (
      q &&
      q.hasDiagram &&
      !q.figureSvg?.trim() &&
      !q.diagramDataUrl &&
      !diagramFetchInFlight.has(id) &&
      !diagramCheckedEmpty.has(id)
    );
  });
  if (!needed.length) return;

  needed.forEach((id) => diagramFetchInFlight.add(id));
  const CHUNK = 12;
  const fetched = new Map<string, { diagram_data_url: string | null; diagram_mime_type: string | null }>();
  try {
    const batches: string[][] = [];
    for (let i = 0; i < needed.length; i += CHUNK) batches.push(needed.slice(i, i + CHUNK));
    const results = await Promise.all(
      batches.map((batch) =>
        supabase
          .from("questions")
          .select("id,diagram_data_url,diagram_mime_type")
          .eq("school_id", schoolId)
          .in("id", batch),
      ),
    );
    if (seq !== loadSeq || cloudSchoolId !== schoolId) return;
    for (const { data, error } of results) {
      if (error || !data) continue;
      for (const r of data) {
        fetched.set(r.id as string, {
          diagram_data_url: r.diagram_data_url,
          diagram_mime_type: r.diagram_mime_type,
        });
      }
    }
    let changed = false;
    const next = questions.map((q) => {
      const r = fetched.get(q.id);
      if (!r) return q;
      const repaired = repairSvgDataUrl(r.diagram_data_url);
      if (!repaired) {
        diagramCheckedEmpty.add(q.id);
        if (q.hasDiagram) {
          changed = true;
          return { ...q, hasDiagram: false };
        }
        return q;
      }
      changed = true;
      return {
        ...q,
        diagramDataUrl: repaired,
        diagramMimeType: r.diagram_mime_type ?? q.diagramMimeType,
        hasDiagram: true,
      };
    });
    if (changed) {
      questions = next;
      emit();
    }
  } finally {
    needed.forEach((id) => diagramFetchInFlight.delete(id));
  }
}

export function isCloudBank() {
  return cloudSchoolId !== null;
}

export function getLocalQuestions(): Question[] {
  return typeof window === "undefined" ? [] : readLocal();
}

const SERVER_QUESTIONS: Question[] = [];
const SERVER_FAVORITES: ReadonlySet<string> = new Set();

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!hydrated && typeof window !== "undefined") {
    queueMicrotask(() => hydrate());
  }
  return () => listeners.delete(listener);
}

export function useQuestions(): Question[] {
  return useSyncExternalStore(
    subscribe,
    () => questions,
    () => SERVER_QUESTIONS,
  );
}

export function useQuestionsLoading(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => questionsLoading,
    () => false,
  );
}

export function useBankSyncStatus(): BankSyncStatus {
  return useSyncExternalStore(
    subscribe,
    () => bankSyncStatus,
    () => SERVER_SYNC_STATUS,
  );
}

export function useWorksheet(): WorksheetState {
  return useSyncExternalStore(
    subscribe,
    () => worksheet,
    () => emptyWorksheet,
  );
}

export function useFavorites(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribe,
    () => favoriteIds,
    () => SERVER_FAVORITES,
  );
}

export function isFavorite(id: string): boolean {
  hydrate();
  return favoriteIds.has(id);
}

export function toggleFavorite(id: string): boolean {
  hydrate();
  const next = new Set(favoriteIds);
  const nowFav = !next.has(id);
  if (nowFav) next.add(id);
  else next.delete(id);
  favoriteIds = next;
  writeLocalFavorites(currentUserId, next);
  emit();

  const schoolId = cloudSchoolId;
  const userId = currentUserId;
  if (schoolId && userId && cloudFavoritesSupported) {
    if (nowFav) {
      void supabase
        .from("favorite_questions")
        .upsert({ school_id: schoolId, user_id: userId, question_id: id }, { onConflict: "user_id,question_id" })
        .then(({ error }) => {
          if (error && /favorite_questions|relation|does not exist|schema cache/i.test(error.message)) {
            cloudFavoritesSupported = false;
          }
        });
    } else {
      void supabase
        .from("favorite_questions")
        .delete()
        .eq("school_id", schoolId)
        .eq("user_id", userId)
        .eq("question_id", id)
        .then(({ error }) => {
          if (error && /favorite_questions|relation|does not exist|schema cache/i.test(error.message)) {
            cloudFavoritesSupported = false;
          }
        });
    }
  }
  return nowFav;
}

export function getQuestions() {
  hydrate();
  return questions;
}

function newId(i: number) {
  if (cloudSchoolId) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 8)}`;
}

async function insertCloud(items: Question[]) {
  const schoolId = cloudSchoolId;
  if (!schoolId || items.length === 0) return true;
  writeChapterTagsSidecar(
    items.filter((q) => (q.chapterTags?.length ?? 0) > 0).map((q) => ({ id: q.id, chapterTags: q.chapterTags })),
  );
  for (let i = 0; i < items.length; i += 250) {
    const slice = items.slice(i, i + 250);
    let { error } = await supabase
      .from("questions")
      .insert(slice.map((q) => ({ ...toRow(q), school_id: schoolId })) as never);
    if (error && cloudChapterTagsSupported && /chapter_tags|column|schema cache/i.test(error.message)) {
      cloudChapterTagsSupported = false;
      ({ error } = await supabase
        .from("questions")
        .insert(slice.map((q) => ({ ...toRow(q, false), school_id: schoolId })) as never));
    }
    if (error) {
      cloudError(error, "save questions");
      return false;
    }
  }
  return true;
}

function persistDiagramUpdate(id: string, dataUrl: string, mime?: string) {
  const patch: Partial<Question> = {
    diagramDataUrl: dataUrl,
    diagramMimeType: mime,
    hasDiagram: true,
  };
  questions = questions.map((q) => (q.id === id ? { ...q, ...patch } : q));
  persistQuestions();
  const schoolId = cloudSchoolId;
  if (schoolId) {
    void supabase
      .from("questions")
      .update(toRow(patch) as never)
      .eq("id", id)
      .then(({ error }) => {
        if (error) {
          cloudError(error, "save the diagram");
          if (cloudSchoolId === schoolId) void setCloudSchool(schoolId, currentUserId, true);
        }
      });
  }
}

function shrinkLater(id: string, url: string | undefined, mime?: string, mustPersist = false) {
  if (!url) return;
  if (!needsCompression(url)) {
    if (mustPersist) persistDiagramUpdate(id, url, mime);
    return;
  }
  void compressDiagram(url)
    .then((r) => {
      if (mustPersist || r.dataUrl !== url) {
        persistDiagramUpdate(id, r.dataUrl, r.mime);
      }
    })
    .catch(() => {
      if (mustPersist) persistDiagramUpdate(id, url, mime);
    });
}

function sanitiseOptions(options: unknown): string[] {
  if (!Array.isArray(options)) return [];
  return options.map((opt) => (typeof opt === "string" ? opt.replace(/<br\s*\/?>/gi, "\n").trim() : String(opt ?? "")));
}

export async function addQuestionsAsync(
  items: Omit<Question, "id" | "createdAt">[],
): Promise<{ ok: boolean; created: Question[] }> {
  const created: Question[] = items.map((item, i) => ({
    ...item,
    content: cleanQuestionContent(item.content),
    options: sanitiseOptions(item.options),
    hasDiagram: Boolean(item.diagramDataUrl || item.diagramMimeType || item.hasDiagram),
    id: newId(i),
    createdAt: Date.now() + i,
  }));
  if (!created.length) return { ok: true, created: [] };

  questions = [...created, ...questions];
  persistQuestions();
  const schoolId = cloudSchoolId;
  if (schoolId) {
    const ok = await insertCloud(created);
    if (!ok) {
      const createdIds = new Set(created.map((q) => q.id));
      questions = questions.filter((q) => !createdIds.has(q.id));
      emit();
      return { ok: false, created: [] };
    }
    created.forEach((q) => shrinkLater(q.id, q.diagramDataUrl, q.diagramMimeType, false));
    return { ok: true, created };
  }
  created.forEach((q) => shrinkLater(q.id, q.diagramDataUrl, q.diagramMimeType, false));
  return { ok: true, created };
}

export function addQuestions(items: Omit<Question, "id" | "createdAt">[]) {
  const created: Question[] = items.map((item, i) => ({
    ...item,
    content: cleanQuestionContent(item.content),
    options: sanitiseOptions(item.options),
    hasDiagram: Boolean(item.diagramDataUrl || item.diagramMimeType || item.hasDiagram),
    id: newId(i),
    createdAt: Date.now() + i,
  }));
  questions = [...created, ...questions];
  persistQuestions();
  const schoolId = cloudSchoolId;
  if (schoolId) {
    void insertCloud(created).then((ok) => {
      if (!ok) {
        const createdIds = new Set(created.map((q) => q.id));
        questions = questions.filter((q) => !createdIds.has(q.id));
        emit();
        return;
      }
      created.forEach((q) => shrinkLater(q.id, q.diagramDataUrl, q.diagramMimeType, false));
    });
  } else {
    created.forEach((q) => shrinkLater(q.id, q.diagramDataUrl, q.diagramMimeType, false));
  }
  return created;
}

/** Copies unique questions saved on this device into the school bank. */
export async function importLocalToSchool() {
  const local = readLocal();
  const existingKeys = new Set(questions.map((q) => dupKey(q)));
  const uniqueLocal: Question[] = [];
  for (const q of local) {
    const key = dupKey(q);
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    uniqueLocal.push(q);
  }
  if (!uniqueLocal.length) return 0;

  const copies = uniqueLocal.map((q, i) => ({
    ...q,
    id: crypto.randomUUID(),
    createdAt: Date.now() + i,
  }));
  let inserted = 0;
  for (let i = 0; i < copies.length; i += 200) {
    const batch = copies.slice(i, i + 200);
    const ok = await insertCloud(batch);
    if (!ok) break;
    inserted += batch.length;
  }
  if (cloudSchoolId) await setCloudSchool(cloudSchoolId, currentUserId, true);
  return inserted;
}

export function updateQuestion(id: string, patch: Partial<Question>) {
  const normalizedPatch: Partial<Question> = { ...patch };
  if (typeof normalizedPatch.content === "string") {
    normalizedPatch.content = cleanQuestionContent(normalizedPatch.content);
  }
  if ("options" in normalizedPatch && normalizedPatch.options !== undefined) {
    normalizedPatch.options = sanitiseOptions(normalizedPatch.options);
  }
  if ("diagramDataUrl" in normalizedPatch || "figureSvg" in normalizedPatch) {
    const existing = questions.find((q) => q.id === id);
    const nextDiagram = "diagramDataUrl" in normalizedPatch ? normalizedPatch.diagramDataUrl : existing?.diagramDataUrl;
    const nextSvg = "figureSvg" in normalizedPatch ? normalizedPatch.figureSvg : existing?.figureSvg;
    normalizedPatch.hasDiagram = Boolean(nextSvg?.trim() || nextDiagram);
    if (nextSvg?.trim() || nextDiagram) {
      normalizedPatch.needsFigure = false;
      diagramCheckedEmpty.delete(id);
    }
  }
  if (needsCompression(normalizedPatch.diagramDataUrl)) {
    // Show immediately on screen, save non-diagram fields now, and ALWAYS persist compressed or original diagram.
    questions = questions.map((q) => (q.id === id ? { ...q, ...normalizedPatch } : q));
    emit();
    const { diagramDataUrl, diagramMimeType, hasDiagram: _h, ...rest } = normalizedPatch;
    if (Object.keys(rest).length) updateQuestion(id, rest);
    shrinkLater(id, diagramDataUrl, diagramMimeType, true);
    return;
  }
  if ("chapterTags" in normalizedPatch) {
    const cleanTags = normalizeChapterTags(normalizedPatch.chapterTags);
    normalizedPatch.chapterTags = cleanTags.length ? cleanTags : undefined;
    writeChapterTagsSidecar([{ id, chapterTags: normalizedPatch.chapterTags }]);
  }
  questions = questions.map((q) => (q.id === id ? { ...q, ...normalizedPatch } : q));
  persistQuestions();
  const schoolId = cloudSchoolId;
  if (schoolId) {
    const rowPayload = toRow(normalizedPatch);
    if (Object.keys(rowPayload).length > 0) {
      void supabase
        .from("questions")
        .update(rowPayload as never)
        .eq("id", id)
        .then(async ({ error }) => {
          if (error && cloudChapterTagsSupported && /chapter_tags|column|schema cache/i.test(error.message)) {
            cloudChapterTagsSupported = false;
            const fallbackRow = toRow(normalizedPatch, false);
            if (Object.keys(fallbackRow).length === 0) return;
            const retry = await supabase.from("questions").update(fallbackRow as never).eq("id", id);
            if (!retry.error) return;
            cloudError(retry.error, "save the change");
            if (cloudSchoolId === schoolId) void setCloudSchool(schoolId, currentUserId, true);
            return;
          }
          if (error) {
            cloudError(error, "save the change");
            if (cloudSchoolId === schoolId) void setCloudSchool(schoolId, currentUserId, true);
          }
        });
    }
  }
}

export function updateMany(ids: string[], patch: Partial<Question>) {
  const normalizedPatch: Partial<Question> = { ...patch };
  if ("diagramDataUrl" in normalizedPatch) {
    normalizedPatch.hasDiagram = Boolean(normalizedPatch.diagramDataUrl);
  }
  if ("chapterTags" in normalizedPatch) {
    const cleanTags = normalizeChapterTags(normalizedPatch.chapterTags);
    normalizedPatch.chapterTags = cleanTags.length ? cleanTags : undefined;
    writeChapterTagsSidecar(ids.map((id) => ({ id, chapterTags: normalizedPatch.chapterTags })));
  }
  const set = new Set(ids);
  questions = questions.map((q) => (set.has(q.id) ? { ...q, ...normalizedPatch } : q));
  persistQuestions();
  const schoolId = cloudSchoolId;
  if (schoolId && ids.length) {
    const rowPayload = toRow(normalizedPatch);
    if (Object.keys(rowPayload).length > 0) {
      void supabase
        .from("questions")
        .update(rowPayload as never)
        .in("id", ids)
        .then(async ({ error }) => {
          if (error && cloudChapterTagsSupported && /chapter_tags|column|schema cache/i.test(error.message)) {
            cloudChapterTagsSupported = false;
            const fallbackRow = toRow(normalizedPatch, false);
            if (Object.keys(fallbackRow).length === 0) return;
            const retry = await supabase.from("questions").update(fallbackRow as never).in("id", ids);
            if (!retry.error) return;
            cloudError(retry.error, "save the changes");
            if (cloudSchoolId === schoolId) void setCloudSchool(schoolId, currentUserId, true);
            return;
          }
          if (error) {
            cloudError(error, "save the changes");
            if (cloudSchoolId === schoolId) void setCloudSchool(schoolId, currentUserId, true);
          }
        });
    }
  }
}

export async function bulkPatchQuestions(patches: Array<{ id: string; patch: Partial<Question> }>): Promise<number> {
  if (!patches.length) return 0;
  const sidecarUpdates: Array<{ id: string; chapterTags: ChapterTag[] | undefined }> = [];
  const normalizedPatches = patches.map(({ id, patch }) => {
    if (!("chapterTags" in patch)) return { id, patch };
    const cleanTags = normalizeChapterTags(patch.chapterTags);
    const nextPatch: Partial<Question> = { ...patch, chapterTags: cleanTags.length ? cleanTags : undefined };
    sidecarUpdates.push({ id, chapterTags: nextPatch.chapterTags });
    return { id, patch: nextPatch };
  });
  writeChapterTagsSidecar(sidecarUpdates);

  const byId = new Map(normalizedPatches.map((p) => [p.id, p.patch]));
  let updated = 0;
  questions = questions.map((q) => {
    const rawPatch = byId.get(q.id);
    if (!rawPatch) return q;
    updated++;
    return { ...q, ...rawPatch };
  });
  if (!updated) return 0;
  persistQuestions();

  const schoolId = cloudSchoolId;
  if (schoolId) {
    const CONCURRENCY = 8;
    let failed = false;
    for (let i = 0; i < normalizedPatches.length; i += CONCURRENCY) {
      const slice = normalizedPatches.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        slice.map(async (item) => {
          const payload = toRow(item.patch);
          if (Object.keys(payload).length === 0) return { error: null };
          const res = await supabase.from("questions").update(payload as never).eq("id", item.id);
          if (res.error && cloudChapterTagsSupported && /chapter_tags|column|schema cache/i.test(res.error.message)) {
            cloudChapterTagsSupported = false;
            const fallback = toRow(item.patch, false);
            if (Object.keys(fallback).length === 0) return { error: null };
            return supabase.from("questions").update(fallback as never).eq("id", item.id);
          }
          return res;
        }),
      );
      for (const { error } of results) {
        if (error) {
          failed = true;
          cloudError(error, "save the changes");
          break;
        }
      }
      if (failed) break;
    }
    if (failed && cloudSchoolId === schoolId) {
      void setCloudSchool(schoolId, currentUserId, true);
    }
  }
  return updated;
}

/**
 * Saves bulk sanitized SVG figures to `figure_svg` (and sets `needs_figure = false`)
 * in safe batches of 25 rows per batch, updating local Question Bank state immediately.
 */
export async function bulkUpdateFigureSvgs(
  entries: ReadonlyArray<{ id: string; figureSvg: string }>,
  onProgress?: (done: number, total: number) => void,
): Promise<{ updated: number; failed: number }> {
  if (!entries.length) return { updated: 0, failed: 0 };

  const BATCH_SIZE = 25;
  const schoolId = cloudSchoolId;
  let updated = 0;
  let failed = 0;
  const appliedById = new Map<string, string>();

  if (!schoolId) {
    for (const item of entries) {
      appliedById.set(item.id, item.figureSvg);
    }
    questions = questions.map((q) => {
      const svg = appliedById.get(q.id);
      if (!svg) return q;
      updated++;
      return { ...q, figureSvg: svg, needsFigure: false, hasDiagram: true };
    });
    persistQuestions();
    onProgress?.(entries.length, entries.length);
    return { updated, failed: 0 };
  }

  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const batch = entries.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (entry) => {
        const { error } = await supabase
          .from("questions")
          .update({ figure_svg: entry.figureSvg, needs_figure: false } as never)
          .eq("id", entry.id);
        return { entry, error };
      }),
    );

    const batchApplied = new Map<string, string>();
    for (const { entry, error } of results) {
      if (error) {
        failed++;
      } else {
        updated++;
        appliedById.set(entry.id, entry.figureSvg);
        batchApplied.set(entry.id, entry.figureSvg);
      }
    }

    if (batchApplied.size > 0) {
      questions = questions.map((q) => {
        const svg = batchApplied.get(q.id);
        return svg ? { ...q, figureSvg: svg, needsFigure: false, hasDiagram: true } : q;
      });
      persistQuestions();
    }

    onProgress?.(Math.min(i + batch.length, entries.length), entries.length);
  }

  return { updated, failed };
}

export function deleteQuestions(ids: string[]) {
  const set = new Set(ids);
  const removed = questions.filter((q) => set.has(q.id));
  questions = questions.filter((q) => !set.has(q.id));

  // Prune deleted IDs from the current worksheet draft so no orphan IDs remain.
  let worksheetChanged = false;
  const nextSections = { ...worksheet.sections };
  for (const s of SECTION_KEYS) {
    const filtered = nextSections[s].filter((qid) => !set.has(qid));
    if (filtered.length !== nextSections[s].length) {
      nextSections[s] = filtered;
      worksheetChanged = true;
    }
  }
  if (worksheetChanged) {
    worksheet = { ...worksheet, sections: nextSections };
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(worksheetStorageKey(currentUserId), JSON.stringify(worksheet));
      } catch {
        /* ignore */
      }
    }
  }

  // Also prune removed questions from local favorites.
  let favChanged = false;
  const nextFavs = new Set(favoriteIds);
  for (const id of ids) {
    if (nextFavs.delete(id)) favChanged = true;
  }
  if (favChanged) {
    favoriteIds = nextFavs;
    writeLocalFavorites(currentUserId, nextFavs);
  }

  persistQuestions();
  if (cloudSchoolId && ids.length) {
    const schoolId = cloudSchoolId;
    void supabase
      .from("questions")
      .delete()
      .in("id", ids)
      .select("id")
      .then(({ data, error }) => {
        if (error || (data?.length ?? 0) < ids.length) {
          toast.error(error ? error.message : "Only school admins can delete questions.");
          void setCloudSchool(schoolId, currentUserId, true);
        }
      });
  }
  return removed;
}

export function restoreQuestions(items: Question[]) {
  questions = [...items, ...questions];
  persistQuestions();
  const schoolId = cloudSchoolId;
  if (schoolId) {
    void insertCloud(items).then((ok) => {
      if (!ok && cloudSchoolId === schoolId) void setCloudSchool(schoolId, currentUserId, true);
    });
  }
}

export function setPaperConfig(patch: Partial<WorksheetState["config"]>) {
  worksheet = { ...worksheet, config: { ...worksheet.config, ...patch } };
  persistWorksheet();
}

/** Replaces the whole section layout, e.g. when loading a saved paper. */
export function setWorksheetSections(sections: Record<SectionKey, string[]>) {
  const clean = { ...worksheet.sections };
  SECTION_KEYS.forEach((s) => {
    clean[s] = sections[s] ?? [];
  });
  worksheet = { ...worksheet, sections: clean };
  persistWorksheet();
}

export function sectionForMarks(marks: number): SectionKey {
  if (marks <= 1) return "A";
  if (marks === 2) return "B";
  if (marks === 3) return "C";
  if (marks === 4) return "E";
  return "D";
}

export function getWorksheetSections(): Record<SectionKey, string[]> {
  return worksheet.sections;
}

export function addToWorksheetChecked(question: Question): { section: SectionKey; added: boolean } {
  const key = sectionForMarks(question.marks);
  const existingIds = new Set(SECTION_KEYS.flatMap((s) => worksheet.sections[s]));
  if (existingIds.has(question.id)) return { section: key, added: false };
  const targetKey = dupKey(question);
  if (questions.some((q) => existingIds.has(q.id) && dupKey(q) === targetKey)) {
    return { section: key, added: false };
  }
  worksheet = {
    ...worksheet,
    sections: { ...worksheet.sections, [key]: [...worksheet.sections[key], question.id] },
  };
  persistWorksheet();
  return { section: key, added: true };
}

export function addToWorksheet(question: Question): SectionKey {
  return addToWorksheetChecked(question).section;
}

export function removeFromWorksheet(id: string) {
  const sections = { ...worksheet.sections };
  SECTION_KEYS.forEach((s) => {
    sections[s] = sections[s].filter((qid) => qid !== id);
  });
  worksheet = { ...worksheet, sections };
  persistWorksheet();
}

export function moveInSection(section: SectionKey, index: number, direction: -1 | 1) {
  const list = [...worksheet.sections[section]];
  const target = index + direction;
  if (target < 0 || target >= list.length) return;
  const item = list[index]!;
  list[index] = list[target]!;
  list[target] = item;
  worksheet = { ...worksheet, sections: { ...worksheet.sections, [section]: list } };
  persistWorksheet();
}

export function moveToSection(id: string, section: SectionKey) {
  const sections = { ...worksheet.sections };
  SECTION_KEYS.forEach((s) => {
    sections[s] = sections[s].filter((qid) => qid !== id);
  });
  sections[section] = [...sections[section], id];
  worksheet = { ...worksheet, sections };
  persistWorksheet();
}

export function setActiveWorksheetPaperId(id: string | null) {
  if (worksheet.activePaperId === id) return;
  worksheet = { ...worksheet, activePaperId: id };
  persistWorksheet();
}

export function replaceInWorksheet(section: SectionKey, oldId: string, newId: string): boolean {
  if (!oldId || !newId || oldId === newId) return false;
  const currentIds = new Set(SECTION_KEYS.flatMap((s) => worksheet.sections[s]));
  if (currentIds.has(newId)) return false;
  const list = [...worksheet.sections[section]];
  const idx = list.indexOf(oldId);
  if (idx < 0) return false;
  list[idx] = newId;
  worksheet = { ...worksheet, sections: { ...worksheet.sections, [section]: list } };
  persistWorksheet();
  return true;
}

export function clearWorksheet() {
  worksheet = {
    ...worksheet,
    sections: { A: [], B: [], C: [], D: [], E: [] },
    activePaperId: null,
  };
  persistWorksheet();
}

/** Old SVG figures saved without xmlns render as a broken image in browsers; fix them on load. */
export function repairSvgDataUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  const m = url.match(/^data:image\/svg\+xml;base64,(.*)$/);
  if (!m) return url;
  try {
    const binary = atob(m[1]!);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const svg = new TextDecoder().decode(bytes);
    return /xmlns=/.test(svg) ? url : svgToDataUrl(svg);
  } catch {
    return url;
  }
}
