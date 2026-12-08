import { svgToDataUrl } from "./figure-roundtrip";
import { compressDiagram, needsCompression } from "./image-compress";
import { normaliseText } from "./qbank";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Question, WorksheetState, SectionKey, Difficulty, QuestionType } from "./types";
import { SECTION_KEYS } from "./types";

const QUESTIONS_KEY = "examforge.questions.v1";
const WORKSHEET_KEY = "examforge.worksheet.v1";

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
  },
  sections: { A: [], B: [], C: [], D: [], E: [] },
};

let questions: Question[] = [];
let worksheet: WorksheetState = emptyWorksheet;
let hydrated = false;
/** When set, the question bank is the school's shared cloud bank. */
let cloudSchoolId: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function readLocal(): Question[] {
  try {
    const q = window.localStorage.getItem(QUESTIONS_KEY);
    return q ? (JSON.parse(q) as Question[]) : [];
  } catch {
    return [];
  }
}

function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    if (!cloudSchoolId) questions = readLocal();
    const w = window.localStorage.getItem(WORKSHEET_KEY);
    if (w) {
      const parsed = JSON.parse(w) as WorksheetState;
      worksheet = {
        config: { ...emptyWorksheet.config, ...parsed.config },
        sections: { ...emptyWorksheet.sections, ...parsed.sections },
      };
    }
  } catch {
    /* corrupt storage is ignored */
  }
  emit();
}

function persistQuestions() {
  if (typeof window !== "undefined" && !cloudSchoolId) {
    try {
      window.localStorage.setItem(QUESTIONS_KEY, JSON.stringify(questions));
    } catch {
      toast.error("Browser storage is full. Sign in to a school bank or remove large diagrams to save more locally.");
    }
  }
  emit();
}

function persistWorksheet() {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(WORKSHEET_KEY, JSON.stringify(worksheet));
    } catch {
      toast.error("Browser storage is full. Could not save the current worksheet draft.");
    }
  }
  emit();
}

type Row = {
  id: string;
  content: string;
  options: unknown;
  figure_description: string;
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
  topic?: string;
  subtopic?: string;
  source?: string;
  syllabus?: string;
  chapter_key?: string;
  answer?: string | null;
  tags?: string[];
  import_batch?: string;
};

function fromRow(r: Row): Question {
  return {
    id: r.id,
    content: r.content,
    options: Array.isArray(r.options) ? (r.options as string[]) : [],
    figureDescription: r.figure_description,
    subject: r.subject,
    classLevel: r.class_level,
    board: r.board,
    year: r.year,
    chapter: r.chapter,
    marks: r.marks,
    difficulty: r.difficulty as Difficulty,
    questionType: r.question_type as QuestionType,
    solution: r.solution ?? undefined,
    diagramDataUrl: repairSvgDataUrl(r.diagram_data_url),
    diagramMimeType: r.diagram_mime_type ?? undefined,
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

function toRow(q: Partial<Question>) {
  const out: Record<string, unknown> = {};
  if (q.id !== undefined) out["id"] = q.id;
  if (q.content !== undefined) out["content"] = q.content;
  if (q.options !== undefined) out["options"] = q.options;
  if (q.figureDescription !== undefined) out["figure_description"] = q.figureDescription;
  if (q.subject !== undefined) out["subject"] = q.subject;
  if (q.classLevel !== undefined) out["class_level"] = q.classLevel;
  if (q.board !== undefined) out["board"] = q.board;
  if (q.year !== undefined) out["year"] = q.year;
  if (q.chapter !== undefined) out["chapter"] = q.chapter;
  if (q.marks !== undefined) out["marks"] = q.marks;
  if (q.difficulty !== undefined) out["difficulty"] = q.difficulty;
  if (q.questionType !== undefined) out["question_type"] = q.questionType;
  if ("solution" in q) out["solution"] = q.solution ?? null;
  if ("diagramDataUrl" in q) out["diagram_data_url"] = q.diagramDataUrl ?? null;
  if ("diagramMimeType" in q) out["diagram_mime_type"] = q.diagramMimeType ?? null;
  const str: [keyof Question, string][] = [["topic","topic"],["subtopic","subtopic"],["source","source"],["syllabus","syllabus"],["chapterKey","chapter_key"],["importBatch","import_batch"]];
  for (const [k, col] of str) if (k in q) out[col] = (q[k] as string | undefined) ?? "";
  if ("answer" in q) out["answer"] = q.answer ?? null;
  if (q.tags !== undefined) out["tags"] = q.tags;
  return out;
}

function cloudError(error: { message: string } | null, what: string) {
  if (error) toast.error(`Could not ${what}: ${error.message}`);
}

let questionsLoading = false;

/** Switches the bank between this device (null) and a school's shared bank. */
export async function setCloudSchool(schoolId: string | null) {
  if (typeof window === "undefined") return;
  hydrate();
  cloudSchoolId = schoolId;
  if (!schoolId) {
    questionsLoading = false;
    questions = readLocal();
    emit();
    return;
  }
  questionsLoading = true;
  emit();
  const PAGE = 1000;
  const all: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("questions")
      .select(LIST_COLUMNS)
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) {
      questionsLoading = false;
      emit();
      return cloudError(error, "load the school bank");
    }
    if (cloudSchoolId !== schoolId) return;
    all.push(...((data ?? []) as unknown as Row[]));
    if (!data || data.length < PAGE) break;
  }
  questions = all.map((r) => fromRow({ ...r, diagram_data_url: null }));
  questionsLoading = false;
  emit();
  void loadDiagrams(schoolId);
}

// Diagrams can be multi-MB images; load them separately in small batches so
// the question list never times out.
const LIST_COLUMNS =
  "id,content,options,figure_description,subject,class_level,board,year,chapter,marks,difficulty,question_type,solution,diagram_mime_type,created_at,topic,subtopic,source,syllabus,chapter_key,answer,tags,import_batch";

async function loadDiagrams(schoolId: string) {
  const ids: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("questions")
      .select("id")
      .eq("school_id", schoolId)
      .not("diagram_data_url", "is", null)
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error || cloudSchoolId !== schoolId) return;
    ids.push(...(data ?? []).map((r) => r.id as string));
    if (!data || data.length < 1000) break;
  }
  const BATCH = 4;
  for (let i = 0; i < ids.length; i += BATCH) {
    const { data, error } = await supabase
      .from("questions")
      .select("id,diagram_data_url,diagram_mime_type")
      .in("id", ids.slice(i, i + BATCH));
    if (error || cloudSchoolId !== schoolId) continue;
    const map = new Map((data ?? []).map((r) => [r.id as string, r]));
    questions = questions.map((q) => {
      const r = map.get(q.id);
      return r
        ? { ...q, diagramDataUrl: repairSvgDataUrl(r.diagram_data_url), diagramMimeType: r.diagram_mime_type ?? q.diagramMimeType }
        : q;
    });
    emit();
  }
}

export function isCloudBank() {
  return cloudSchoolId !== null;
}

export function getLocalQuestions(): Question[] {
  return typeof window === "undefined" ? [] : readLocal();
}

function subscribe(listener: () => void) {
  hydrate();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useQuestions(): Question[] {
  return useSyncExternalStore(
    subscribe,
    () => questions,
    () => questions,
  );
}

export function useQuestionsLoading(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => questionsLoading,
    () => false,
  );
}

export function useWorksheet(): WorksheetState {
  return useSyncExternalStore(
    subscribe,
    () => worksheet,
    () => worksheet,
  );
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
  for (let i = 0; i < items.length; i += 250) {
    const { error } = await supabase
      .from("questions")
      .insert(items.slice(i, i + 250).map((q) => ({ ...toRow(q), school_id: schoolId })) as never);
    if (error) {
      cloudError(error, "save questions");
      return false;
    }
  }
  return true;
}

function shrinkLater(id: string, url: string | undefined) {
  if (!needsCompression(url)) return;
  void compressDiagram(url!)
    .then((r) => {
      if (r.dataUrl !== url) updateQuestion(id, { diagramDataUrl: r.dataUrl, diagramMimeType: r.mime });
    })
    .catch(() => undefined);
}

export function addQuestions(items: Omit<Question, "id" | "createdAt">[]) {
  const created = items.map((item, i) => ({
    ...item,
    id: newId(i),
    createdAt: Date.now(),
  }));
  questions = [...created, ...questions];
  persistQuestions();
  const schoolId = cloudSchoolId;
  if (schoolId) {
    void insertCloud(created).then((ok) => {
      if (!ok) {
        if (cloudSchoolId === schoolId) void setCloudSchool(schoolId);
        return;
      }
      created.forEach((q) => shrinkLater(q.id, q.diagramDataUrl));
    });
  } else {
    created.forEach((q) => shrinkLater(q.id, q.diagramDataUrl));
  }
  return created;
}

/** Copies questions saved on this device into the school bank. */
export async function importLocalToSchool() {
  const local = readLocal();
  const copies = local.map((q, i) => ({ ...q, id: crypto.randomUUID(), createdAt: Date.now() + i }));
  for (let i = 0; i < copies.length; i += 200) {
    const ok = await insertCloud(copies.slice(i, i + 200));
    if (!ok) return 0;
  }
  if (cloudSchoolId) await setCloudSchool(cloudSchoolId);
  return copies.length;
}

export function updateQuestion(id: string, patch: Partial<Question>) {
  if (needsCompression(patch.diagramDataUrl)) {
    // Show it immediately on screen, but only save the compressed copy.
    questions = questions.map((q) => (q.id === id ? { ...q, ...patch } : q));
    emit();
    const { diagramDataUrl, diagramMimeType: _m, ...rest } = patch;
    if (Object.keys(rest).length) updateQuestion(id, rest);
    shrinkLater(id, diagramDataUrl);
    return;
  }
  questions = questions.map((q) => (q.id === id ? { ...q, ...patch } : q));
  persistQuestions();
  const schoolId = cloudSchoolId;
  if (schoolId)
    void supabase
      .from("questions")
      .update(toRow(patch) as never)
      .eq("id", id)
      .then(({ error }) => {
        if (error) {
          cloudError(error, "save the change");
          if (cloudSchoolId === schoolId) void setCloudSchool(schoolId);
        }
      });
}

export function updateMany(ids: string[], patch: Partial<Question>) {
  const set = new Set(ids);
  questions = questions.map((q) => (set.has(q.id) ? { ...q, ...patch } : q));
  persistQuestions();
  const schoolId = cloudSchoolId;
  if (schoolId && ids.length)
    void supabase
      .from("questions")
      .update(toRow(patch) as never)
      .in("id", ids)
      .then(({ error }) => {
        if (error) {
          cloudError(error, "save the changes");
          if (cloudSchoolId === schoolId) void setCloudSchool(schoolId);
        }
      });
}

export function deleteQuestions(ids: string[]) {
  const set = new Set(ids);
  const removed = questions.filter((q) => set.has(q.id));
  questions = questions.filter((q) => !set.has(q.id));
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
          void setCloudSchool(schoolId);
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
      if (!ok && cloudSchoolId === schoolId) void setCloudSchool(schoolId);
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

export function addToWorksheet(question: Question) {
  const key = sectionForMarks(question.marks);
  const existingIds = new Set(SECTION_KEYS.flatMap((s) => worksheet.sections[s]));
  if (existingIds.has(question.id)) return key;
  const targetText = normaliseText(question.content);
  if (targetText) {
    const dupInPaper = questions.some((q) => existingIds.has(q.id) && normaliseText(q.content) === targetText);
    if (dupInPaper) return key;
  }
  worksheet = {
    ...worksheet,
    sections: { ...worksheet.sections, [key]: [...worksheet.sections[key], question.id] },
  };
  persistWorksheet();
  return key;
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

export function clearWorksheet() {
  worksheet = { ...worksheet, sections: { A: [], B: [], C: [], D: [], E: [] } };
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
  } catch { return url; }
}
