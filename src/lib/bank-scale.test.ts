import { describe, expect, it, vi } from "vitest";
import {
  buildSearchText,
  chooseSyncStrategy,
  IDB_CACHE_ROW_LIMIT,
  IDLE_DUPLICATE_SCAN_LIMIT,
  mergeQuestionDeltas,
  ON_DEMAND_DUPLICATE_SCAN_LIMIT,
} from "./bank-scale";
import { mathToHtml } from "@/components/MathText";
import { shouldAutoRunDuplicateScan } from "./use-duplicate-scan";
import type { Question } from "./types";

function makeQuestion(overrides: Partial<Question> & { id: string }): Question {
  return {
    content: "Find the roots of $x^2 - 5x + 6 = 0$.",
    options: [],
    figureDescription: "",
    subject: "Mathematics",
    classLevel: "Class 10",
    board: "CBSE",
    chapter: "Quadratic Equations",
    marks: 2,
    difficulty: "Medium",
    questionType: "Short Answer",
    year: "2024",
    createdAt: 1000,
    ...overrides,
  };
}

describe("bank-scale helpers", () => {
  it("builds a lowercase precomputed search index string across all searchable fields", () => {
    const q = makeQuestion({
      id: "q1",
      topic: "Factorisation",
      subtopic: "Splitting middle term",
      source: "NCERT Exemplar",
      tags: ["HOTS", "BoardPick"],
    });
    const text = buildSearchText(q);
    expect(text).toContain("roots");
    expect(text).toContain("quadratic equations");
    expect(text).toContain("factorisation");
    expect(text).toContain("splitting middle term");
    expect(text).toContain("ncert exemplar");
    expect(text).toContain("boardpick");
  });

  it("merges delta rows without duplicates, updates existing in place, and prepends new newest-first", () => {
    const existing = [
      makeQuestion({ id: "q2", createdAt: 2000, content: "Original q2" }),
      makeQuestion({ id: "q1", createdAt: 1000, content: "Original q1" }),
    ];
    const deltas = [
      makeQuestion({ id: "q1", createdAt: 1000, content: "Edited q1" }),
      makeQuestion({ id: "q3", createdAt: 3000, content: "Brand new q3" }),
      makeQuestion({ id: "q4", createdAt: 4000, content: "Newest q4" }),
    ];

    const merged = mergeQuestionDeltas(existing, deltas);
    expect(merged.map((q) => q.id)).toEqual(["q4", "q3", "q2", "q1"]);
    expect(merged.find((q) => q.id === "q1")?.content).toBe("Edited q1");
  });

  it("picks noop, delta, or full sync strategy accurately across edge cases", () => {
    expect(
      chooseSyncStrategy({ cachedCount: 4893, serverCount: 4893, deltaCount: 0, force: false }),
    ).toBe("noop");

    expect(
      chooseSyncStrategy({ cachedCount: 4893, serverCount: 4895, deltaCount: 4, force: false }),
    ).toBe("delta");

    expect(
      chooseSyncStrategy({ cachedCount: 4893, serverCount: 4890, deltaCount: 0, force: false }),
    ).toBe("full");

    expect(
      chooseSyncStrategy({ cachedCount: 4893, serverCount: 4893, deltaCount: 501, force: false }),
    ).toBe("full");

    expect(
      chooseSyncStrategy({ cachedCount: 0, serverCount: 100, deltaCount: 0, force: false }),
    ).toBe("full");

    expect(
      chooseSyncStrategy({ cachedCount: 4893, serverCount: 4893, deltaCount: 0, force: true }),
    ).toBe("full");

    expect(
      chooseSyncStrategy({
        cachedCount: IDB_CACHE_ROW_LIMIT,
        serverCount: IDB_CACHE_ROW_LIMIT + 1,
        deltaCount: 0,
        force: false,
      }),
    ).toBe("full");
  });
});

describe("MathText LRU cache", () => {
  it("produces consistent rendered HTML across cache hits and handles tables", () => {
    const tex = "Solve $x^2 + 2x + 1 = 0$ and verify.";
    const first = mathToHtml(tex);
    const second = mathToHtml(tex);
    expect(second).toBe(first);
    expect(first).toContain("katex");

    const table = "| x | y |\n|---|---|\n| $1$ | $2$ |";
    expect(mathToHtml(table)).toContain("math-table");
    expect(mathToHtml(table)).toBe(mathToHtml(table));
  });
});

describe("duplicate scan scale thresholds", () => {
  it("runs immediately for normal banks, idles for medium banks, and defers on-demand for huge banks", () => {
    expect(shouldAutoRunDuplicateScan(0, false)).toEqual({
      run: false,
      waitForIdle: false,
      deferred: false,
    });
    expect(shouldAutoRunDuplicateScan(IDLE_DUPLICATE_SCAN_LIMIT, false)).toEqual({
      run: true,
      waitForIdle: false,
      deferred: false,
    });
    expect(shouldAutoRunDuplicateScan(IDLE_DUPLICATE_SCAN_LIMIT + 1, false)).toEqual({
      run: true,
      waitForIdle: true,
      deferred: false,
    });
    expect(shouldAutoRunDuplicateScan(ON_DEMAND_DUPLICATE_SCAN_LIMIT + 1, false)).toEqual({
      run: false,
      waitForIdle: false,
      deferred: true,
    });
    expect(shouldAutoRunDuplicateScan(ON_DEMAND_DUPLICATE_SCAN_LIMIT + 1, true)).toEqual({
      run: true,
      waitForIdle: false,
      deferred: false,
    });
  });

  it("uses single RPC for used question IDs when available", async () => {
    vi.resetModules();
    const rpcMock = vi.fn().mockResolvedValue({ data: ["q-1", "q-2"], error: null });
    vi.doMock("./school", () => ({ useSchool: vi.fn() }));
    vi.doMock("@/integrations/supabase/client", () => ({
      supabase: {
        rpc: rpcMock,
        from: vi.fn(),
      },
    }));
    const { loadUsedQuestionIds } = await import("./used-questions");
    const ids = await loadUsedQuestionIds("school-123");
    expect(rpcMock).toHaveBeenCalledWith("get_school_used_question_ids", { _school: "school-123" });
    expect([...ids]).toEqual(["q-1", "q-2"]);
    vi.doUnmock("./school");
    vi.doUnmock("@/integrations/supabase/client");
  });
});
