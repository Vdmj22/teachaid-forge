import { afterEach, describe, expect, it } from "vitest";
import { wrapLongDisplayLatex } from "./math-format";
import { isWorksheetEditLocked, nextCopyTitle, resolveWorksheetEditPolicy } from "./paper-versioning";
import {
  formatPassageBullets,
  formatSubQuestionsOnNewLines,
  splitQuestionForSlides,
  stripDanglingTransitions,
} from "./slide-split";
import {
  clearPendingSlideTransfer,
  readInitialSlidesState,
  saveTransferredSlides,
  slidesFromWorksheetQuestions,
} from "./slide-transfer";
import type { Question } from "./types";

afterEach(() => {
  clearPendingSlideTransfer();
});

describe("wrapLongDisplayLatex", () => {
  it("leaves short display equations untouched", () => {
    expect(wrapLongDisplayLatex("a^2 + b^2 = c^2")).toBe("a^2 + b^2 = c^2");
  });

  it("wraps long equations into aligned lines at top-level binary operators", () => {
    const longEq =
      "S_n = 2x^3 + 5x^2 - 7x + 12 \\times (x - 1) + 4x^2 - 9x + 18 = 2x^3 + 9x^2 - 4x + 6";
    const wrapped = wrapLongDisplayLatex(longEq, 45);
    expect(wrapped).toContain("\\begin{aligned}");
    expect(wrapped).toContain("\\\\");
    expect(wrapped).toContain("\\end{aligned}");
  });

  it("never breaks inside nested fraction braces", () => {
    const eq =
      "\\frac{a + b + c + d + e + f + g + h}{x + y + z + w + p + q} + \\frac{1 + 2 + 3 + 4}{5 + 6 + 7 + 8} = 42";
    const wrapped = wrapLongDisplayLatex(eq, 50);
    const opens = (wrapped.match(/\{/g) ?? []).length;
    const closes = (wrapped.match(/\}/g) ?? []).length;
    expect(opens).toBe(closes);
  });

  it("leaves already multi-line environments untouched", () => {
    const existing = "\\begin{aligned} x &= 1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 \\\\ y &= 9 + 10 + 11 + 12 \\end{aligned}";
    expect(wrapLongDisplayLatex(existing, 25)).toBe(existing);
  });
});

describe("stripDanglingTransitions & formatSubQuestionsOnNewLines", () => {
  it("strips trailing transition phrases and dangling commas/colons from Slide A passages", () => {
    expect(
      stripDanglingTransitions(
        "The company sells 200 units per day, answer the following:",
      ),
    ).toBe("The company sells 200 units per day");

    expect(
      stripDanglingTransitions(
        "A bridge arch follows a parabola $y = -x^2 + 4x$. Based on the above information, answer the following:",
      ),
    ).toBe("A bridge arch follows a parabola $y = -x^2 + 4x$.");

    expect(
      stripDanglingTransitions("Total height is 45 m, on the basis of above information:"),
    ).toBe("Total height is 45 m");
  });

  it("forces inline sub-questions (i), (ii), (iii), (a), (b), and OR onto separate lines without breaking inline math", () => {
    const inline =
      "Find values for $f(a) + g(i)$: (i) Calculate the mean. (ii) Find the median. (iii) Compute the mode. OR (iv) Verify the empirical formula.";
    const formatted = formatSubQuestionsOnNewLines(inline);

    // Inline math $f(a) + g(i)$ must stay untouched
    expect(formatted).toContain("$f(a) + g(i)$");

    const lines = formatted.split(/\n\n+/);
    expect(lines.some((l) => l.startsWith("(i) Calculate the mean."))).toBe(true);
    expect(lines.some((l) => l.startsWith("(ii) Find the median."))).toBe(true);
    expect(lines.some((l) => l.startsWith("(iii) Compute the mode."))).toBe(true);
    expect(lines.some((l) => l === "**OR**")).toBe(true);
    expect(lines.some((l) => l.startsWith("(iv) Verify the empirical formula."))).toBe(true);
  });
});

describe("splitQuestionForSlides & formatPassageBullets", () => {
  it("formats dense passage prose into concise bullet points with highlighted key terms", () => {
    const passage =
      "Case Study: A lighthouse stands 60 m tall above sea level. Two ships approach from opposite directions at 30° and 45°. Based on the above information, answer the following:";
    const formatted = formatPassageBullets(passage);
    const lines = formatted.split("\n");
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.every((l) => l.startsWith("- "))).toBe(true);
    expect(formatted).toContain("**60 m**");
    expect(formatted.toLowerCase()).not.toContain("answer the following");
    expect(formatted.trimEnd().endsWith(":")).toBe(false);
    expect(formatted.trimEnd().endsWith(",")).toBe(false);
  });

  it("auto-splits a dense case-study question into clean Slide A (no dangling transitions) and Slide B (each sub-question on its own line)", () => {
    const caseStudy = `Read the following passage carefully and answer the questions:
A circular park has a radius of 25 m with a central fountain of radius 5 m. A jogging track runs around the outer boundary, and visitors pay ₹50 per entry. On Sunday, 120 visitors entered the park and walked along the track, answer the following:
(a) Find the area of the circular park excluding the fountain. (b) Calculate the total circumference of the jogging track. (c) Find the total revenue collected on Sunday. OR (c) If the radius increases by 20%, find the new area of the park.`;

    const parts = splitQuestionForSlides(caseStudy, { questionType: "Case Study" });
    expect(parts.length).toBeGreaterThanOrEqual(2);

    const slideA = parts[0]!;
    expect(slideA.role).toBe("context");
    expect(slideA.keepDiagram).toBe(true);
    expect(slideA.keepOptions).toBe(false);
    expect(slideA.content).toContain("- ");
    expect(slideA.content).toContain("**25 m**");
    expect(slideA.content.toLowerCase()).not.toContain("answer the following");
    expect(slideA.content).not.toContain("(a) Find the area");

    const slideB = parts[1]!;
    expect(slideB.role).toBe("questions");
    expect(slideB.content).toContain("Based on the above information, answer the following:");
    const blocks = slideB.content.split(/\n\n+/);
    expect(blocks.some((b) => b.startsWith("(a)"))).toBe(true);
    expect(blocks.some((b) => b.startsWith("(b)"))).toBe(true);
    expect(blocks.some((b) => b.startsWith("(c)"))).toBe(true);
    expect(blocks.some((b) => b === "**OR**")).toBe(true);
  });

  it("keeps short single-part questions on one slide", () => {
    const parts = splitQuestionForSlides("Solve for $x$: $2x + 5 = 17$.", { questionType: "Short Answer" });
    expect(parts).toHaveLength(1);
    expect(parts[0]!.role).toBe("single");
  });
});

describe("slidesFromWorksheetQuestions & transfer handoff", () => {
  it("transfers questions, diagrams, metadata, and answers directly into smartboard slides and survives StrictMode double-read", () => {
    const qs: Question[] = [
      {
        id: "q1",
        content: "Find the discriminant of $x^2 - 5x + 6 = 0$.",
        options: ["1", "2", "3", "4"],
        figureDescription: "",
        subject: "Mathematics",
        classLevel: "Class 10",
        board: "CBSE",
        year: "2024",
        chapter: "Quadratic Equations",
        marks: 1,
        difficulty: "Easy",
        questionType: "MCQ",
        answer: "(a)",
        solution: "$D = (-5)^2 - 4(1)(6) = 1$.",
        diagramDataUrl: "data:image/png;base64,AAA",
        createdAt: 1,
      },
      {
        id: "q2",
        content: `A gardener plants trees in rows forming an arithmetic progression. The first row has 12 trees, the second has 16 trees, and each subsequent row adds 4 more trees up to 15 rows in total.
(a) Find the number of trees in the 10th row.
(b) Find the total number of trees in all 15 rows.
OR
(b) Which row contains exactly 64 trees?`,
        options: [],
        figureDescription: "Tree rows diagram",
        subject: "Mathematics",
        classLevel: "Class 10",
        board: "CBSE",
        year: "2025",
        chapter: "Arithmetic Progressions",
        marks: 4,
        difficulty: "Medium",
        questionType: "Case Study",
        answer: "(a) 48, (b) 600",
        createdAt: 2,
      },
    ];

    const { slides, meta } = slidesFromWorksheetQuestions(qs, {
      board: "CBSE",
      subject: "Mathematics",
      classLevel: "Class 10",
      examTitle: "Unit Test 1",
    });

    expect(slides).toHaveLength(3);
    expect(slides[0]!.diagramDataUrl).toBe("data:image/png;base64,AAA");
    expect(slides[0]!.answer).toBe("(a)");
    expect(slides[0]!.solution).toContain("D =");
    expect(slides[1]!.partLabel).toContain("Case Study");
    expect(slides[2]!.content).toContain("Based on the above information, answer the following:");

    expect(saveTransferredSlides(slides, meta)).toBe(true);

    // Simulates React StrictMode mounting SlidesPage twice before cleanup clears pendingTransfer
    const firstRead = readInitialSlidesState();
    const secondRead = readInitialSlidesState();
    expect(firstRead.slides).toHaveLength(3);
    expect(secondRead.slides).toHaveLength(3);
    expect(secondRead.meta?.subject).toBe("Mathematics");
    expect(secondRead.meta?.classLevel).toBe("Class 10");
  });
});

describe("nextCopyTitle & role-based Admin vs. Teacher edit permissions", () => {
  it("appends (v2) and increments version suffixes without colliding case-insensitively", () => {
    expect(nextCopyTitle("Algebra Worksheet", ["Algebra Worksheet"])).toBe("Algebra Worksheet (v2)");
    expect(
      nextCopyTitle("Algebra Worksheet", ["Algebra Worksheet", "algebra worksheet (v2)"]),
    ).toBe("Algebra Worksheet (v3)");
    expect(
      nextCopyTitle("Algebra Worksheet (v2)", ["Algebra Worksheet", "Algebra Worksheet (v2)", "Algebra Worksheet (v3)"]),
    ).toBe("Algebra Worksheet (v4)");
  });

  it("gives Admins unlimited editing even if postSaveEditUsed is true", () => {
    const policy = resolveWorksheetEditPolicy({
      role: "admin",
      isPostSavePhase: true,
      postSaveEditUsed: true,
    });
    expect(policy.mode).toBe("admin_unlimited");
    expect(policy.canEditQuestions).toBe(true);
    expect(policy.isLocked).toBe(false);
  });

  it("allows Teachers normal editing during initial draft before first save", () => {
    const policy = resolveWorksheetEditPolicy({
      role: "teacher",
      isPostSavePhase: false,
      postSaveEditUsed: false,
    });
    expect(policy.mode).toBe("teacher_initial");
    expect(policy.canEditQuestions).toBe(true);
    expect(policy.isLocked).toBe(false);
  });

  it("allows Teachers 1 final post-save edit session when postSaveEditUsed is false", () => {
    const policy = resolveWorksheetEditPolicy({
      role: "teacher",
      isPostSavePhase: true,
      postSaveEditUsed: false,
    });
    expect(policy.mode).toBe("teacher_final_session");
    expect(policy.canEditQuestions).toBe(true);
    expect(policy.isLocked).toBe(false);
    expect(policy.badgeLabel).toBe("Teacher: 1 final edit session available");
  });

  it("permanently locks Teachers once postSaveEditUsed is true", () => {
    const policy = resolveWorksheetEditPolicy({
      role: "teacher",
      isPostSavePhase: true,
      postSaveEditUsed: true,
    });
    expect(policy.mode).toBe("teacher_locked");
    expect(policy.canEditQuestions).toBe(false);
    expect(policy.isLocked).toBe(true);
    expect(policy.badgeLabel).toBe("Locked for Teacher · Admin access only");
  });

  it("tracks legacy/persisted postSaveEditUsed flag via isWorksheetEditLocked", () => {
    expect(isWorksheetEditLocked({})).toBe(false);
    expect(isWorksheetEditLocked({ postSaveEditUsed: false })).toBe(false);
    expect(isWorksheetEditLocked({ postSaveEditUsed: true })).toBe(true);
    expect(isWorksheetEditLocked({ hasUsedSingleEdit: true })).toBe(true);
  });
});
