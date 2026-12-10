import { afterEach, describe, expect, it } from "vitest";
import {
  addCustomChapters,
  chaptersFor,
  classList,
  formatClassList,
  hasBuiltInSyllabus,
  matchesClassFilter,
  renameSyllabusChapter,
  resetCustomChapters,
  setChapterSchool,
  updateChapterTopics,
} from "./syllabus";
import { boardList, formatBoardList } from "./types";

describe("multi-class & multi-course helpers", () => {
  it("parses and formats comma-separated class lists cleanly", () => {
    expect(classList("11, Class 12 / XII")).toEqual(["Class 11", "Class 12"]);
    expect(formatClassList(["Class 11", "12", "Class 11"])).toBe("Class 11, Class 12");
    expect(matchesClassFilter("Class 11, Class 12", "Class 11")).toBe(true);
    expect(matchesClassFilter("Class 11, Class 12", "Class 12")).toBe(true);
    expect(matchesClassFilter("Class 11, Class 12", "Class 10")).toBe(false);
    expect(matchesClassFilter("Class 11", "All")).toBe(true);
  });

  it("parses and formats comma-separated course/board lists cleanly", () => {
    expect(boardList("cbse, cuet / Custom Exam; cbse")).toEqual(["CBSE", "CUET", "Custom Exam"]);
    expect(formatBoardList(["cbse", "JEE", "CUET", "cbse"])).toBe("CBSE, JEE, CUET");
  });
});

describe("syllabus topics, rename & custom chapter preservation", () => {
  const ctx = { board: "CBSE", classLevel: "Class 12", subject: "Mathematics" };

  afterEach(async () => {
    await setChapterSchool(null);
    await resetCustomChapters(ctx);
  });

  it("exposes topics for built-in mathematics chapters and merges multi-scope chapters", () => {
    const c12 = chaptersFor("CBSE", "Class 12", "Mathematics");
    const matrices = c12.find((c) => c.name === "Matrices");
    expect(matrices?.topics.length).toBeGreaterThan(0);

    const combined = chaptersFor("CBSE, CUET", "Class 11, Class 12", "Mathematics");
    expect(combined.some((c) => c.name === "Sets")).toBe(true);
    expect(combined.some((c) => c.name === "Matrices")).toBe(true);
    expect(hasBuiltInSyllabus("CBSE", "Class 12", "Mathematics")).toBe(true);
  });

  it("preserves built-in chapters when adding a custom chapter, renaming, or editing topics", async () => {
    await setChapterSchool(null);
    await addCustomChapters([
      {
        ...ctx,
        session: "2025-26",
        number: 99,
        name: "Vedic Maths Revision",
        topics: [],
      },
    ]);

    let list = chaptersFor(ctx.board, ctx.classLevel, ctx.subject);
    expect(list.some((c) => c.name === "Matrices")).toBe(true);
    expect(list.some((c) => c.name === "Vedic Maths Revision")).toBe(true);

    const renamed = await renameSyllabusChapter(ctx, "Matrices", "Matrices & Linear Systems");
    expect(renamed.previousName).toBe("Matrices");
    expect(renamed.chapter.name).toBe("Matrices & Linear Systems");

    await updateChapterTopics(ctx, "Matrices & Linear Systems", ["Symmetric Matrices", "Invertible Matrices"]);
    list = chaptersFor(ctx.board, ctx.classLevel, ctx.subject);
    const updated = list.find((c) => c.name === "Matrices & Linear Systems");
    expect(updated?.topics).toEqual(["Symmetric Matrices", "Invertible Matrices"]);

    await resetCustomChapters(ctx);
    const restored = chaptersFor(ctx.board, ctx.classLevel, ctx.subject);
    expect(restored.some((c) => c.name === "Matrices")).toBe(true);
    expect(restored.some((c) => c.name === "Vedic Maths Revision")).toBe(false);
  });
});
