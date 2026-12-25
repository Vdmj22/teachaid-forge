import { describe, expect, it, vi } from "vitest";
import {
  buildPracticeSummary,
  classifyInteractiveQuestion,
  createInitialPracticeAttempt,
  formatPracticeDuration,
  gradeQuestionAttempt,
  isObjectiveResponseMatch,
  loadPracticeAttempt,
  mergeBoundedPracticeAttempts,
  savePracticeAttempt,
  type StoredPracticeAttempt,
} from "./parent-practice";
import type { Question, SectionKey } from "./types";

function makeQ(overrides: Partial<Question>): Question {
  return {
    id: overrides.id ?? "q1",
    content: overrides.content ?? "Evaluate 2 + 2",
    options: overrides.options ?? [],
    figureDescription: "",
    subject: "Mathematics",
    classLevel: "Class 10",
    board: "CBSE",
    year: "2024",
    chapter: overrides.chapter ?? "Algebra",
    marks: overrides.marks ?? 1,
    difficulty: "Medium",
    questionType: overrides.questionType ?? "Short Answer",
    createdAt: 1,
    ...overrides,
  };
}

describe("parent-practice", () => {
  it("classifies MCQ, True/False, 1M short objective, and multi-mark subjective questions", () => {
    expect(classifyInteractiveQuestion(makeQ({ options: ["1", "2", "3", "4"], questionType: "MCQ" }))).toBe("mcq");
    expect(classifyInteractiveQuestion(makeQ({ questionType: "True/False", content: "0 is a rational number. True or False?" }))).toBe(
      "true_false",
    );
    expect(classifyInteractiveQuestion(makeQ({ marks: 1, questionType: "Fill in the Blanks" }))).toBe("short_objective");
    expect(classifyInteractiveQuestion(makeQ({ marks: 3, questionType: "Short Answer" }))).toBe("subjective");
  });

  it("matches equivalent math/LaTeX/fraction answers cleanly", () => {
    expect(isObjectiveResponseMatch("0.5", "$\\frac{1}{2}$")).toBe(true);
    expect(isObjectiveResponseMatch("45°", "$45^\\circ$")).toBe(true);
    expect(isObjectiveResponseMatch("x = 3", "3")).toBe(true);
    expect(isObjectiveResponseMatch("\\pi/2", "$\\dfrac{\\pi}{2}$")).toBe(true);
    expect(isObjectiveResponseMatch("4", "5")).toBe(false);
  });

  it("auto-grades MCQ, True/False, and 1M objective items while keeping subjective items for review", () => {
    const mcq = makeQ({ id: "m1", options: ["1", "2", "3", "4"], answer: "(b)", marks: 1, questionType: "MCQ" });
    expect(gradeQuestionAttempt(mcq, { selectedOptionIndex: 1 }).status).toBe("correct");
    expect(gradeQuestionAttempt(mcq, { selectedOptionIndex: 0 }).status).toBe("incorrect");
    expect(gradeQuestionAttempt(mcq, undefined).status).toBe("unanswered");

    const tf = makeQ({ id: "tf1", questionType: "True/False", answer: "True", marks: 1 });
    expect(gradeQuestionAttempt(tf, { textAnswer: "true" }).status).toBe("correct");
    expect(gradeQuestionAttempt(tf, { textAnswer: "false" }).status).toBe("incorrect");

    const subj = makeQ({ id: "s1", marks: 3, questionType: "Short Answer", solution: "Full proof..." });
    expect(gradeQuestionAttempt(subj, { markedAttempted: true }).status).toBe("needs_review");
    expect(gradeQuestionAttempt(subj, { markedAttempted: true }, "partial")).toMatchObject({
      status: "partial",
      earnedMarks: 1.5,
      maxMarks: 3,
    });
  });

  it("computes chapter mastery breakdown and highlights weak chapters", () => {
    const sections: Record<SectionKey, Question[]> = {
      A: [
        makeQ({ id: "q1", chapter: "Matrices", options: ["1", "2"], answer: "(a)", marks: 1 }),
        makeQ({ id: "q2", chapter: "Integrals", options: ["x", "y"], answer: "(b)", marks: 1 }),
      ],
      B: [
        makeQ({ id: "q3", chapter: "Integrals", marks: 2, questionType: "Short Answer" }),
      ],
      C: [],
      D: [],
      E: [],
    };
    const summary = buildPracticeSummary(sections, {
      responses: {
        q1: { selectedOptionIndex: 0 }, // correct
        q2: { selectedOptionIndex: 0 }, // wrong
        q3: { markedAttempted: true },
      },
      reviewMarks: {
        q3: "incorrect",
      },
    });
    expect(summary.earnedMarks).toBe(1);
    expect(summary.gradedMaxMarks).toBe(4);
    expect(summary.objectiveCorrect).toBe(1);
    expect(summary.objectiveTotal).toBe(2);
    expect(summary.weakChapters).toEqual(["Integrals"]);
    expect(summary.missedQuestionIds).toEqual(["q2", "q3"]);
  });

  it("formats timers cleanly and enforces 25-attempt retention in localStorage", () => {
    expect(formatPracticeDuration(65)).toBe("01:05");
    expect(formatPracticeDuration(3661)).toBe("1:01:01");

    let list: StoredPracticeAttempt[] = [];
    for (let i = 1; i <= 30; i++) {
      const attempt = createInitialPracticeAttempt({
        attemptKey: `w-${i}`,
        worksheetTitle: `Sheet ${i}`,
        subject: "Mathematics",
        classLevel: "Class 12",
        studentName: "Aarav",
        questionIds: [`q-${i}`],
      });
      list = mergeBoundedPracticeAttempts(
        list,
        { ...attempt, updatedAt: new Date(1000 + i * 1000).toISOString() },
        25,
      );
    }
    expect(list).toHaveLength(25);
    expect(list[0]?.attemptKey).toBe("w-30");
    expect(list.some((a) => a.attemptKey === "w-1")).toBe(false);

    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    });
    try {
      const scope = { schoolId: "s1", userId: "u1" };
      const attempt = createInitialPracticeAttempt({
        attemptKey: "w-live",
        worksheetTitle: "Live Sheet",
        subject: "Mathematics",
        classLevel: "Class 12",
        studentName: "Aarav",
        questionIds: ["q-live"],
      });
      savePracticeAttempt(scope, attempt);
      expect(loadPracticeAttempt(scope, "w-live")?.worksheetTitle).toBe("Live Sheet");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
