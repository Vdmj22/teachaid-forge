import { describe, expect, it } from "vitest";
import { extractYearAndCleanSource, planTaxonomyBackfill, resolveChapterCanonical } from "./taxonomy";
import type { Question } from "./types";

function makeQ(overrides: Partial<Question>): Question {
  return {
    id: "q1",
    content: "Find the maximum value of $x$.",
    options: [],
    figureDescription: "",
    subject: "Mathematics",
    classLevel: "Class 12",
    board: "CBSE",
    year: "",
    chapter: "Application of Derivatives",
    marks: 2,
    difficulty: "Medium",
    questionType: "Short Answer",
    createdAt: 0,
    ...overrides,
  };
}

describe("taxonomy normalization & backfill", () => {
  it("extracts embedded exam years from Book / Source without losing clean book names", () => {
    expect(extractYearAndCleanSource("CBSE 2021", "")).toEqual({ source: "CBSE", year: "2021" });
    expect(extractYearAndCleanSource("2023 C", "")).toEqual({ source: "", year: "2023" });
    expect(extractYearAndCleanSource("sqp 2024, ml aggrawal", "2020")).toEqual({
      source: "Sample Paper, ML Aggarwal",
      year: "2020, 2024",
    });
  });

  it("maps chapter shorthands and legacy prefixes to canonical syllabus chapters and keys", () => {
    const res = resolveChapterCanonical({
      board: "CBSE",
      classLevel: "Class 12",
      subject: "Mathematics",
      chapter: "AOD",
      topic: "maxima & minima",
    });
    expect(res.chapter).toBe("Application of Derivatives");
    expect(res.chapterKey).toBe("cbse-class-12-mathematics-6");
  });

  it("plans non-destructive backfill patches only for non-canonical questions", () => {
    const dirty = makeQ({
      id: "dirty",
      content: "Find | 2 |<br/>Options:<br/>(a) 1",
      classLevel: "12",
      board: "cbse",
      chapter: "Chapter 6: Application of Derivatives",
      source: "CBSE 2021, pyq",
      year: "",
    });
    const clean = makeQ({
      id: "clean",
      chapterKey: "cbse-class-12-mathematics-6",
      source: "NCERT",
      year: "2022",
    });
    const plan = planTaxonomyBackfill([dirty, clean]);
    expect(plan.summary.questionsToUpdate).toBe(1);
    expect(plan.patches[0]?.id).toBe("dirty");
    expect(plan.patches[0]?.patch).toMatchObject({
      content: "Find 2\n(a) 1",
      classLevel: "Class 12",
      board: "CBSE",
      chapter: "Application of Derivatives",
      chapterKey: "cbse-class-12-mathematics-6",
      source: "CBSE, Previous Year Paper",
      year: "2021",
    });
  });
});
