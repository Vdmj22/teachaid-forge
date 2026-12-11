import { describe, expect, it } from "vitest";
import { scanBankDuplicates, scanPaperDuplicates } from "./similarity-scan";

describe("scanBankDuplicates", () => {
  it("flags near-duplicate questions within the same chapter & type while distinguishing algebraic differences", () => {
    const entries = scanBankDuplicates([
      {
        id: "1",
        content: "Find the unit vector in the direction of vectors a and b where a = 2i + 2j - 5k",
        questionType: "Short Answer",
        classLevel: "Class 12",
        chapter: "Vector Algebra",
      },
      {
        id: "2",
        content: "Find a unit vector in the direction of the vectors a and b, where a = 2i + 2j - 5k",
        questionType: "Short Answer",
        classLevel: "Class 12",
        chapter: "Vector Algebra",
      },
      {
        id: "3",
        content: "Solve $x^2 + 4x + 4 = 0$ for real roots",
        questionType: "Short Answer",
        classLevel: "Class 12",
        chapter: "Vector Algebra",
      },
    ]);
    const map = new Map(entries);
    expect(map.has("2")).toBe(true);
    expect(map.get("2")!.similarityPct).toBeGreaterThanOrEqual(70);
    expect(map.has("3")).toBe(false);
  });

  it("scans ordered paper questions and records 1-based prevNum for duplicates", () => {
    const map = scanPaperDuplicates([
      { id: "q1", content: "Evaluate $\\int x^2 dx$", questionType: "Short Answer" },
      { id: "q2", content: "Find the derivative of $\\sin x$", questionType: "MCQ" },
      { id: "q3", content: "Evaluate $\\int x^2 dx$", questionType: "Short Answer" },
    ]);
    expect(map.has("q1")).toBe(false);
    expect(map.has("q2")).toBe(false);
    expect(map.get("q3")).toEqual({ prevNum: 1, similarityPct: 100, isExact: true });
  });
});
