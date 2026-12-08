import { afterEach, describe, expect, it, vi } from "vitest";

const queryState = vi.hoisted(() => ({ pages: [] as Array<{ data: Array<{ sections: Record<string, string[]> }> | null; error: object | null }>, ranges: [] as number[][] }));
vi.mock("./school", () => ({ useSchool: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const query = { select: () => query, eq: () => query, order: () => query,
    range: async (from: number, to: number) => {
      queryState.ranges.push([from, to]);
      return queryState.pages.shift() ?? { data: [], error: null };
    },
  };
  return query;
} } }));

import { loadUsedQuestionIds } from "./used-questions";
afterEach(() => { vi.unstubAllGlobals(); queryState.pages = []; queryState.ranges = []; });

describe("fresh saved-paper protection", () => {
  it("reads school papers past the first 500 rows", async () => {
    queryState.pages = [
      { data: Array.from({ length: 500 }, (_, i) => ({ sections: { A: [`q-${i}`] } })), error: null },
      { data: [{ sections: { B: ["last-question"] } }], error: null },
    ];
    const used = await loadUsedQuestionIds("school");
    expect(used.size).toBe(501);
    expect(used.has("last-question")).toBe(true);
    expect(queryState.ranges).toEqual([[0, 499], [500, 999]]);
  });
  it("refuses cleanup when school paper lookup fails", async () => {
    queryState.pages = [{ data: null, error: { message: "offline" } }];
    await expect(loadUsedQuestionIds("school")).rejects.toThrow("Nothing was deleted");
  });
  it("protects guest saved-paper references", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => JSON.stringify([{ sections: { A: ["guest-question"] } }]) } });
    expect([...await loadUsedQuestionIds(null)]).toEqual(["guest-question"]);
  });
  it("refuses cleanup when guest paper storage is corrupt", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => "corrupt" } });
    await expect(loadUsedQuestionIds(null)).rejects.toThrow();
  });
});