import { useSyncExternalStore } from "react";
import type { Question, WorksheetState, SectionKey } from "./types";
import { SECTION_KEYS } from "./types";

const QUESTIONS_KEY = "examforge.questions.v1";
const WORKSHEET_KEY = "examforge.worksheet.v1";

const emptyWorksheet: WorksheetState = {
  config: {
    school: "",
    examTitle: "Half-Yearly Examination 2026-27",
    subject: "Mathematics",
    classLevel: "Class 10",
    time: "3 Hours",
    maxMarks: "80",
    instructions:
      "1. This question paper contains 5 sections A to E.\n2. All questions are compulsory. Internal choice is provided in some questions.\n3. Draw neat figures wherever required.\n4. Use of a calculator is not permitted.",
    watermark: "",
  },
  sections: { A: [], B: [], C: [], D: [], E: [] },
};

let questions: Question[] = [];
let worksheet: WorksheetState = emptyWorksheet;
let hydrated = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    const q = window.localStorage.getItem(QUESTIONS_KEY);
    if (q) questions = JSON.parse(q) as Question[];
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
  if (typeof window !== "undefined")
    window.localStorage.setItem(QUESTIONS_KEY, JSON.stringify(questions));
  emit();
}

function persistWorksheet() {
  if (typeof window !== "undefined")
    window.localStorage.setItem(WORKSHEET_KEY, JSON.stringify(worksheet));
  emit();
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

export function addQuestions(items: Omit<Question, "id" | "createdAt">[]) {
  const created = items.map((item, i) => ({
    ...item,
    id: `${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
  }));
  questions = [...created, ...questions];
  persistQuestions();
  return created;
}

export function updateQuestion(id: string, patch: Partial<Question>) {
  questions = questions.map((q) => (q.id === id ? { ...q, ...patch } : q));
  persistQuestions();
}

export function updateMany(ids: string[], patch: Partial<Question>) {
  const set = new Set(ids);
  questions = questions.map((q) => (set.has(q.id) ? { ...q, ...patch } : q));
  persistQuestions();
}

export function deleteQuestions(ids: string[]) {
  const set = new Set(ids);
  const removed = questions.filter((q) => set.has(q.id));
  questions = questions.filter((q) => !set.has(q.id));
  persistQuestions();
  return removed;
}

export function restoreQuestions(items: Question[]) {
  questions = [...items, ...questions];
  persistQuestions();
}

export function setPaperConfig(patch: Partial<WorksheetState["config"]>) {
  worksheet = { ...worksheet, config: { ...worksheet.config, ...patch } };
  persistWorksheet();
}

export function sectionForMarks(marks: number): SectionKey {
  if (marks <= 1) return "A";
  if (marks === 2) return "B";
  if (marks === 3) return "C";
  if (marks === 4) return "E";
  return "D";
}

export function addToWorksheet(question: Question) {
  const key = sectionForMarks(question.marks);
  if (SECTION_KEYS.some((s) => worksheet.sections[s].includes(question.id))) return key;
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
