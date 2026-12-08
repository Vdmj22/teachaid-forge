import { afterEach, expect, it, vi } from "vitest";
import type { Question } from "./types";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it("adds different same-stem MCQs to a paper but skips exact copies", async () => {
  const base: Question = { id: "first", content: "Which of the following is correct?", options: ["2", "3"], figureDescription: "", subject: "Mathematics", classLevel: "Class 12", board: "CBSE", chapter: "Matrices", marks: 1, difficulty: "Medium", questionType: "MCQ", year: "2026", createdAt: 0 };
  const other = { ...base, id: "second", options: ["4", "5"] };
  const copy = { ...base, id: "copy" };
  const storage = new Map([["examforge.questions.v1", JSON.stringify([base, other, copy])]]);
  vi.stubGlobal("window", { localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) } });
  const store = await import("./store");
  store.getQuestions();
  store.addToWorksheet(base);
  store.addToWorksheet(other);
  store.addToWorksheet(copy);
  expect(store.getWorksheetSections().A).toEqual(["first", "second"]);
  expect(JSON.parse(storage.get("examforge.worksheet.v1") ?? "{}").sections.A).toEqual(["first", "second"]);
});