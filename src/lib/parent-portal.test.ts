import { describe, expect, it } from "vitest";
import {
  bucketParentQuestions,
  buildParentWorksheetConfig,
  filterParentEligibleBank,
  generateFreshParentSeed,
  PARENT_DEFAULT_INSTITUTION,
  PARENT_DEFAULT_WATERMARK,
  parentAssignedClassList,
  parentWorksheetTitle,
} from "./parent-portal";
import type { Question } from "./types";

function makeQ(id: string, overrides: Partial<Question> = {}): Question {
  return {
    id,
    content: `Question ${id}`,
    options: [],
    figureDescription: "",
    subject: "Mathematics",
    classLevel: "Class 12",
    board: "CBSE",
    year: "2024",
    chapter: "Matrices",
    marks: 2,
    difficulty: "Medium",
    questionType: "Short Answer",
    createdAt: 0,
    ...overrides,
  };
}

describe("parent portal policy", () => {
  it("includes multi-class questions for either assigned class without allowing unrelated classes", () => {
    const bank = [
      makeQ("shared", { classLevel: "Class 11, Class 12" }),
      makeQ("roman", { classLevel: "Class XI; Class XII" }),
      makeQ("only-11", { classLevel: "Class 11" }),
      makeQ("only-12", { classLevel: "Class 12" }),
      makeQ("unrelated", { classLevel: "Class 10" }),
      makeQ("wrong-board", { classLevel: "Class 11, Class 12", board: "ICSE" }),
      makeQ("wrong-subject", { classLevel: "Class 11, Class 12", subject: "Physics" }),
    ];
    const scope = { assignedBoard: "CBSE", subjects: ["Mathematics"] };
    expect(filterParentEligibleBank(bank, { ...scope, assignedClass: "Class 11" }).map((q) => q.id))
      .toEqual(["shared", "roman", "only-11"]);
    expect(filterParentEligibleBank(bank, { ...scope, assignedClass: "Class 12" }).map((q) => q.id))
      .toEqual(["shared", "roman", "only-12"]);
    expect(filterParentEligibleBank(bank, { ...scope, assignedClass: "Class 11, Class 12" }).map((q) => q.id))
      .toEqual(["shared", "roman", "only-11", "only-12"]);
    expect(filterParentEligibleBank(bank, { ...scope, assignedClass: "11 / 12" }).map((q) => q.id))
      .toEqual(["shared", "roman", "only-11", "only-12"]);
    expect(parentAssignedClassList("Class XI; Class XII")).toEqual(["Class 11", "Class 12"]);
  });

  it("restricts eligible questions strictly to the parent's assigned class, board, and subjects", () => {
    const bank = [
      makeQ("ok", { classLevel: "Class 12", board: "CBSE", subject: "Mathematics" }),
      makeQ("roman-class", { classLevel: "Class XII", board: "CBSE", subject: "Mathematics" }),
      makeQ("wrong-class", { classLevel: "Class 10", board: "CBSE", subject: "Mathematics" }),
      makeQ("wrong-board", { classLevel: "Class 12", board: "ICSE", subject: "Mathematics" }),
      makeQ("wrong-subj", { classLevel: "Class 12", board: "CBSE", subject: "Physics" }),
    ];
    const filtered = filterParentEligibleBank(bank, {
      assignedClass: "Class 12",
      assignedBoard: "CBSE",
      subjects: ["Mathematics"],
    });
    expect(filtered.map((q) => q.id)).toEqual(["ok", "roman-class"]);
    expect(filterParentEligibleBank(bank, { assignedClass: "", assignedBoard: "CBSE", subjects: [] })).toEqual([]);
  });

  it("locks institution branding, watermark, topic-derived title, max marks, and signed footer", () => {
    const cfg = buildParentWorksheetConfig({
      childName: "Aarav Sharma",
      classLevel: "Class 12",
      board: "CBSE",
      subject: "Mathematics",
      chapters: ["Matrices", "Determinants"],
      totalMarks: 32,
      signedBy: "Ved Sir",
    });
    expect(cfg.school).toBe(PARENT_DEFAULT_INSTITUTION);
    expect(cfg.examTitle).toBe("Practice Worksheet — Matrices, Determinants");
    expect(cfg.classLevel).toBe("Class 12");
    expect(cfg.board).toBe("CBSE");
    expect(cfg.maxMarks).toBe("32");
    expect(cfg.watermark).toBe(PARENT_DEFAULT_WATERMARK);
    expect(cfg.qpCode).toBe("");
    expect(cfg.showRollNo).toBe(false);
    expect(cfg.footerText).toBe("Student: Aarav Sharma · Signed by: Ved Sir");
  });

  it("summarises long chapter lists cleanly in the Practice Worksheet title", () => {
    expect(parentWorksheetTitle(["A", "B", "C", "D", "E"])).toBe("Practice Worksheet — A, B, C, +2 more");
    expect(parentWorksheetTitle([])).toBe("Practice Worksheet");
  });

  it("buckets questions into Sections A–E by marks and produces positive random seeds", () => {
    const sections = bucketParentQuestions([
      makeQ("q1", { marks: 1 }),
      makeQ("q2", { marks: 2 }),
      makeQ("q3", { marks: 3 }),
      makeQ("q4", { marks: 4 }),
      makeQ("q5", { marks: 5 }),
    ]);
    expect(sections).toEqual({ A: ["q1"], B: ["q2"], C: ["q3"], D: ["q5"], E: ["q4"] });
    expect(generateFreshParentSeed()).toBeGreaterThan(0);
  });

  it("matches multi-subject strings, aliases, and cross-grade chapterTags while excluding deleted syllabus items", () => {
    const bank = [
      makeQ("alias-subj", { classLevel: "Class 12", board: "CBSE", subject: "Maths, Applied Maths" }),
      makeQ("tag-match", {
        classLevel: "Class 11",
        board: "CBSE",
        subject: "Physics",
        chapter: "Kinematics",
        chapterTags: [{ classLevel: "Class 12", subject: "Mathematics", chapter: "Vectors" }],
      }),
      makeQ("deleted-tag", {
        classLevel: "Class 12",
        board: "CBSE",
        subject: "Mathematics",
        tags: ["DELETED (RD SHARMA)"],
      }),
      makeQ("deleted-syl", {
        classLevel: "Class 12",
        board: "CBSE",
        subject: "Mathematics",
        syllabus: "Deleted(Syllabus)",
      }),
    ];
    const filtered = filterParentEligibleBank(bank, {
      assignedClass: "Class 12",
      assignedBoard: "CBSE",
      subjects: ["Mathematics"],
    });
    expect(filtered.map((q) => q.id)).toEqual(["alias-subj", "tag-match"]);
  });
});
