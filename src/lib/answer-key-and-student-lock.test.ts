import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import {
  buildCompactAnswerKeyEntries,
  canToggleAnswerKey,
  defaultIncludeAnswerKeyAtEnd,
  extractCompactAnswer,
  normaliseAnswerKeyPolicy,
} from "./answer-key-policy";
import { buildDocx } from "./export-docx.server";
import { DocxInput } from "./export-docx.schema";
import { buildPaperLatex } from "./export-latex";
import {
  findPendingStudentWorksheet,
  hashStudentPin,
  isValidStudentPin,
  MAX_COMPLETED_WORKSHEETS_PER_STUDENT,
  pruneCompletedWorksheets,
  verifyStudentPin,
  type StudentWorksheetRecord,
} from "./student-worksheets";
import type { PaperConfig, Question, SectionKey } from "./types";

function makeQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: overrides.id ?? "11111111-1111-1111-1111-111111111111",
    qCode: overrides.qCode ?? "EF-99001",
    content: overrides.content ?? "Evaluate $\\int_0^1 x^2 \\, dx$.",
    options: overrides.options ?? [],
    figureDescription: overrides.figureDescription ?? "",
    subject: overrides.subject ?? "Mathematics",
    classLevel: overrides.classLevel ?? "Class 12",
    board: overrides.board ?? "CBSE",
    year: overrides.year ?? "2026",
    chapter: overrides.chapter ?? "Integrals",
    chapterKey: overrides.chapterKey ?? "integrals",
    marks: overrides.marks ?? 2,
    difficulty: overrides.difficulty ?? "Medium",
    questionType: overrides.questionType ?? "Short Answer",
    answer: overrides.answer ?? "$\\frac{1}{3}$",
    solution:
      overrides.solution ??
      "Step 1: Compute antiderivative $x^3/3$. Step 2: Evaluate from 0 to 1 to obtain 1/3.",
    createdAt: overrides.createdAt ?? 1735689600000,
  };
}

function emptySections(): Record<SectionKey, Question[]> {
  return { A: [], B: [], C: [], D: [], E: [] };
}

describe("answer-key-policy", () => {
  it("normalises policy values safely", () => {
    expect(normaliseAnswerKeyPolicy("allow_all")).toBe("allow_all");
    expect(normaliseAnswerKeyPolicy("parents_only")).toBe("parents_only");
    expect(normaliseAnswerKeyPolicy("staff_only")).toBe("staff_only");
    expect(normaliseAnswerKeyPolicy("unknown")).toBe("allow_all");
    expect(normaliseAnswerKeyPolicy(null)).toBe("allow_all");
  });

  it("enforces role permissions for allow_all, parents_only, and staff_only", () => {
    expect(canToggleAnswerKey("student", "allow_all")).toBe(true);
    expect(canToggleAnswerKey("parent", "allow_all")).toBe(true);
    expect(canToggleAnswerKey("teacher", "allow_all")).toBe(true);
    expect(canToggleAnswerKey("admin", "allow_all")).toBe(true);

    expect(canToggleAnswerKey("student", "parents_only")).toBe(false);
    expect(canToggleAnswerKey("parent", "parents_only")).toBe(true);
    expect(canToggleAnswerKey("teacher", "parents_only")).toBe(true);

    expect(canToggleAnswerKey("student", "staff_only")).toBe(false);
    expect(canToggleAnswerKey("parent", "staff_only")).toBe(false);
    expect(canToggleAnswerKey("teacher", "staff_only")).toBe(true);
    expect(canToggleAnswerKey("admin", "staff_only")).toBe(true);
  });

  it("defaults Include Answer Key at end OFF for students/parents and ON for teachers/admins", () => {
    expect(defaultIncludeAnswerKeyAtEnd("student", "allow_all")).toBe(false);
    expect(defaultIncludeAnswerKeyAtEnd("parent", "allow_all")).toBe(false);
    expect(defaultIncludeAnswerKeyAtEnd("teacher", "allow_all")).toBe(true);
    expect(defaultIncludeAnswerKeyAtEnd("admin", "staff_only")).toBe(true);
    expect(defaultIncludeAnswerKeyAtEnd("student", "staff_only")).toBe(false);
  });

  it("extracts compact MCQ option labels and strips step-by-step solutions", () => {
    const mcq = makeQuestion({
      questionType: "MCQ",
      marks: 1,
      options: ["30°", "45°", "60°", "90°"],
      answer: "b",
      solution: "Step 1: Since sin x = cos x, tan x = 1. Step 2: x = 45°.",
    });
    expect(extractCompactAnswer(mcq)).toBe("(b) 45°");

    const withSolutionInAnswer = makeQuestion({
      answer: "Answer: $x = 5$\nSolution: First subtract 3 from both sides...",
    });
    expect(extractCompactAnswer(withSolutionInAnswer)).toBe("$x = 5$");

    const boxedOnly = makeQuestion({
      answer: "",
      solution: "Using integration by parts we get \\boxed{\\frac{\\pi}{4}}.",
    });
    expect(extractCompactAnswer(boxedOnly)).toBe("$\\frac{\\pi}{4}$");

    const multiStepWithoutExplicitFinal = makeQuestion({
      answer: "",
      solution: "Consider triangle ABC. By Pythagoras theorem AB^2 + BC^2 = AC^2.",
    });
    expect(extractCompactAnswer(multiStepWithoutExplicitFinal)).toBe("—");
  });

  it("builds sequentially numbered compact entries including OR choices without leaking IDs", () => {
    const q1 = makeQuestion({ id: "q1", qCode: "EF-10001", options: ["1", "2"], answer: "a" });
    const q2 = makeQuestion({ id: "q2", qCode: "EF-10002", answer: "$42$" });
    const q2Or = makeQuestion({ id: "q2-or", qCode: "EF-10003", answer: "$99$" });
    const sections = { ...emptySections(), A: [q1], B: [q2] };

    const entries = buildCompactAnswerKeyEntries(sections, { q2: q2Or });
    expect(entries).toEqual([
      { number: 1, section: "A", answer: "(a) 1" },
      { number: 2, section: "B", answer: "$42$", orAnswer: "$99$" },
    ]);
    expect(JSON.stringify(entries)).not.toContain("EF-10001");
    expect(JSON.stringify(entries)).not.toContain("Step 1");
  });
});

describe("compact Answer Key in LaTeX and DOCX exports", () => {
  const baseConfig: PaperConfig = {
    examTitle: "Practice Sheet 1",
    school: "Ved Sir Academy",
    subject: "Mathematics",
    classLevel: "Class 12",
    time: "1 Hour",
    maxMarks: "3",
    instructions: "Attempt all questions.",
    watermark: "",
    showYearTag: false,
    showMarks: true,
    showSections: true,
    showTime: true,
    includeAnswerKeyAtEnd: true,
  };

  it("appends compact ANSWER KEY on final page of LaTeX export without solutions or q_code", () => {
    const q1 = makeQuestion({
      id: "q-lat-1",
      qCode: "EF-77777",
      questionType: "MCQ",
      marks: 1,
      options: ["0", "1", "2", "3"],
      answer: "c",
      solution: "UNIQUE_STEP_BY_STEP_SOLUTION_DO_NOT_LEAK",
    });
    const q2 = makeQuestion({
      id: "q-lat-2",
      qCode: "EF-88888",
      marks: 2,
      answer: "$\\frac{1}{3}$",
      solution: "ANOTHER_LONG_SOLUTION_BLOCK",
    });

    const out = buildPaperLatex({
      config: baseConfig,
      sectionQuestions: { ...emptySections(), A: [q1], B: [q2] },
      answerKey: false,
      includeAnswerKeyAtEnd: true,
    });

    expect(out.source).toContain("\\newpage");
    expect(out.source).toContain("ANSWER KEY");
    expect(out.source).toContain("(c) 2");
    expect(out.source).not.toContain("UNIQUE_STEP_BY_STEP_SOLUTION_DO_NOT_LEAK");
    expect(out.source).not.toContain("ANOTHER_LONG_SOLUTION_BLOCK");
    expect(out.source).not.toContain("EF-77777");
    expect(out.source).not.toContain("EF-88888");

    const withoutKey = buildPaperLatex({
      config: { ...baseConfig, includeAnswerKeyAtEnd: false },
      sectionQuestions: { ...emptySections(), A: [q1], B: [q2] },
      answerKey: false,
      includeAnswerKeyAtEnd: false,
    });
    expect(withoutKey.source).not.toContain("ANSWER KEY");
  });

  it("appends compact ANSWER KEY on final page of DOCX export without full solution text", async () => {
    const parsed = DocxInput.parse({
      title: "Unit Test",
      school: "Ved Sir Academy",
      subject: "Mathematics",
      classLevel: "Class 12",
      time: "1 Hour",
      maxMarks: "3",
      instructions: "Attempt all questions.",
      answerKey: false,
      includeAnswerKeyAtEnd: true,
      sections: [
        {
          heading: "SECTION A",
          questions: [
            {
              number: 1,
              content: "Find the value of 2 + 2.",
              marks: 1,
              answer: "(b) 4",
              compactAnswer: "(b) 4",
              solution: "SECRET_STEP_BY_STEP_WORKING_LINE",
            },
          ],
        },
      ],
    });

    const result = await buildDocx(parsed);
    const zip = await JSZip.loadAsync(Buffer.from(result.base64, "base64"));
    const xml = (await zip.file("word/document.xml")?.async("string")) ?? "";

    expect(xml).toContain("ANSWER KEY");
    expect(xml).toContain("(b) 4");
    expect(xml).not.toContain("SECRET_STEP_BY_STEP_WORKING_LINE");
  });
});

describe("student-worksheets lock, PIN hashing, and 25-record retention", () => {
  it("validates, hashes, and verifies 4-digit Student PINs without storing plaintext", async () => {
    expect(isValidStudentPin("1234")).toBe(true);
    expect(isValidStudentPin("123")).toBe(false);
    expect(isValidStudentPin("12a4")).toBe(false);
    expect(isValidStudentPin("12345")).toBe(false);

    const salt = "school-1:parent-1";
    const hash = await hashStudentPin("4829", salt);
    expect(hash).not.toContain("4829");
    expect(hash.length).toBeGreaterThanOrEqual(16);

    expect(await verifyStudentPin("4829", salt, hash)).toBe(true);
    expect(await verifyStudentPin("4820", salt, hash)).toBe(false);
    expect(await verifyStudentPin("4829", "school-1:other-parent", hash)).toBe(false);
    expect(await verifyStudentPin("", salt, null)).toBe(true);
  });

  it("identifies active pending_review worksheet for lock enforcement", () => {
    const doneRow: StudentWorksheetRecord = {
      id: "w-done",
      schoolId: "s1",
      parentUserId: "p1",
      studentName: "Aarav",
      title: "Sheet 1",
      classLevel: "Class 12",
      subject: "Mathematics",
      board: "CBSE",
      totalMarks: 20,
      questionIds: ["q1", "q2"],
      includeAnswerKey: false,
      status: "done",
      createdAt: "2026-01-01T10:00:00.000Z",
      completedAt: "2026-01-01T12:00:00.000Z",
      reviewedBy: "p1",
    };
    const pendingRow: StudentWorksheetRecord = {
      ...doneRow,
      id: "w-pending",
      title: "Sheet 2",
      status: "pending_review",
      completedAt: null,
      reviewedBy: null,
      createdAt: "2026-01-02T10:00:00.000Z",
    };

    expect(findPendingStudentWorksheet([doneRow])).toBeNull();
    expect(findPendingStudentWorksheet([doneRow, pendingRow])?.id).toBe("w-pending");
  });

  it("retains only the latest 25 completed worksheets per student while keeping all pending rows", () => {
    expect(MAX_COMPLETED_WORKSHEETS_PER_STUDENT).toBe(25);

    const records: StudentWorksheetRecord[] = [];
    for (let i = 1; i <= 30; i++) {
      const day = String(i).padStart(2, "0");
      records.push({
        id: `p1-done-${day}`,
        schoolId: "s1",
        parentUserId: "p1",
        studentName: "Aarav",
        title: `Sheet ${i}`,
        classLevel: "Class 12",
        subject: "Mathematics",
        board: "CBSE",
        totalMarks: 20,
        questionIds: ["q1"],
        includeAnswerKey: false,
        status: "done",
        createdAt: `2026-01-${day}T08:00:00.000Z`,
        completedAt: `2026-01-${day}T09:00:00.000Z`,
        reviewedBy: "p1",
      });
    }
    records.push({
      id: "p1-pending",
      schoolId: "s1",
      parentUserId: "p1",
      studentName: "Aarav",
      title: "Active Sheet",
      classLevel: "Class 12",
      subject: "Mathematics",
      board: "CBSE",
      totalMarks: 20,
      questionIds: ["q2"],
      includeAnswerKey: false,
      status: "pending_review",
      createdAt: "2026-02-01T08:00:00.000Z",
      completedAt: null,
      reviewedBy: null,
    });
    for (let i = 1; i <= 3; i++) {
      records.push({
        id: `p2-done-0${i}`,
        schoolId: "s1",
        parentUserId: "p2",
        studentName: "Diya",
        title: `Diya Sheet ${i}`,
        classLevel: "Class 11",
        subject: "Mathematics",
        board: "CBSE",
        totalMarks: 15,
        questionIds: ["q3"],
        includeAnswerKey: false,
        status: "done",
        createdAt: `2026-01-0${i}T08:00:00.000Z`,
        completedAt: `2026-01-0${i}T09:00:00.000Z`,
        reviewedBy: "p2",
      });
    }

    const { kept, pruneIds } = pruneCompletedWorksheets(records);
    expect(pruneIds).toEqual(["p1-done-05", "p1-done-04", "p1-done-03", "p1-done-02", "p1-done-01"]);
    expect(kept.filter((r) => r.parentUserId === "p1" && r.status === "done")).toHaveLength(25);
    expect(kept.some((r) => r.id === "p1-pending")).toBe(true);
    expect(kept.filter((r) => r.parentUserId === "p2" && r.status === "done")).toHaveLength(3);
  });
});
