import { describe, expect, it } from "vitest";
import { buildPaperLatex, escapeLatexProse, formatLatexText } from "./export-latex";
import type { PaperConfig, Question, SectionKey } from "./types";

const baseConfig: PaperConfig = {
  board: "CBSE",
  school: "Mathematics by Ved Sir",
  examTitle: "Pre-Board Examination",
  subject: "Mathematics",
  classLevel: "Class 12",
  time: "3 Hours",
  maxMarks: "80",
  instructions: "1. All questions are compulsory.\n2. Use of calculator is not permitted.",
  watermark: "Ved Sir Classes",
  showYearTag: true,
  showSections: true,
  showMarks: true,
  showTime: true,
  fontFamily: "cambria",
  fontSize: "standard",
  pageMargin: "standard",
  template: "cbse",
  academicYear: "2026-27",
  qpCode: "65/1/1",
  showRollNo: true,
  showPageNumbers: true,
  footerText: "Mathematics by Ved Sir · ExamForge Studio",
};

const sampleQ = (overrides: Partial<Question>): Question => ({
  id: "q1",
  content: "Find the value of $\\int_0^1 x^2\\,dx$ at 50% accuracy & verify #1_a.",
  options: [],
  figureDescription: "",
  subject: "Mathematics",
  classLevel: "Class 12",
  board: "CBSE",
  year: "2024",
  chapter: "Integrals",
  marks: 2,
  difficulty: "Medium",
  questionType: "Short Answer",
  createdAt: 0,
  ...overrides,
});

describe("export-latex", () => {
  it("escapes special LaTeX characters in prose while preserving inline and display math", () => {
    expect(escapeLatexProse("50% & #1_a {x}")).toBe("50\\% \\& \\#1\\_a \\{x\\}");
    const formatted = formatLatexText("Solve $x^2 + \\dfrac{1}{2} = 0$ for 100% & check **Step 1**.");
    expect(formatted).toContain("$x^2 + \\dfrac{1}{2} = 0$");
    expect(formatted).toContain("100\\% \\& check \\textbf{Step 1}.");
  });

  it("builds a complete LaTeX question paper respecting PaperConfig options and formatMcqOption", () => {
    const sectionQuestions: Record<SectionKey, Question[]> = {
      A: [
        sampleQ({
          id: "mcq1",
          marks: 1,
          questionType: "MCQ",
          content: "If $A$ is a $3 \\times 3$ matrix with $|A| = 2$, find $|2A|$.",
          options: ["(a) $4$", "8", "(c) $16$", "2"],
          answer: "(c)",
        }),
      ],
      B: [
        sampleQ({
          id: "sa1",
          marks: 2,
          figureDescription: "Right triangle ABC right-angled at B",
        }),
      ],
      C: [],
      D: [],
      E: [],
    };

    const { fileName, source } = buildPaperLatex({ config: baseConfig, sectionQuestions });
    expect(fileName).toBe("pre-board-examination.tex");
    expect(source).toContain("\\documentclass[a4paper,11pt]{article}");
    expect(source).toContain("\\usepackage{mathpazo}");
    expect(source).toContain("\\SetWatermarkText{Ved Sir Classes}");
    expect(source).toContain("Q.P. Code: 65/1/1");
    expect(source).toContain("Roll No.:");
    expect(source).toContain("SECTION A");
    expect(source).toContain("SECTION B");
    // Options formatted through formatMcqOption with no duplicate labels
    expect(source).toContain("(a) $4$");
    expect(source).toContain("(b) 8");
    expect(source).toContain("(c) $16$");
    expect(source).toContain("(d) 2");
    expect(source).not.toContain("(a) (a)");
    // Preserves math and escapes prose
    expect(source).toContain("$\\int_0^1 x^2\\,dx$");
    expect(source).toContain("50\\% accuracy \\& verify \\#1\\_a.");
    // Figure placeholder included
    expect(source).toContain("[Figure Q2]");
    expect(source).toContain("\\textit{[2024]}");
    expect(source).toContain("\\end{document}");
  });

  it("builds an Answer Key LaTeX export with answers and solutions and hides disabled display options", () => {
    const sectionQuestions: Record<SectionKey, Question[]> = {
      A: [
        sampleQ({
          id: "mcq1",
          marks: 1,
          questionType: "MCQ",
          content: "Find $\\sin 90°$.",
          options: ["0", "1"],
          answer: "(b)",
          solution: "Since $\\sin 90° = 1$, option (b) is correct.",
        }),
      ],
      B: [],
      C: [],
      D: [],
      E: [],
    };

    const { fileName, source } = buildPaperLatex({
      config: {
        ...baseConfig,
        showSections: false,
        showMarks: false,
        showTime: false,
        showYearTag: false,
        showRollNo: false,
        showPageNumbers: false,
        watermark: "",
        fontFamily: "sans",
        fontSize: "compact",
        pageMargin: "compact",
      },
      sectionQuestions,
      answerKey: true,
      includeFigurePlaceholders: false,
    });

    expect(fileName).toBe("pre-board-examination-answer-key.tex");
    expect(source).toContain("\\documentclass[a4paper,10pt]{article}");
    expect(source).toContain("margin=0.6in");
    expect(source).toContain("Answer Key \\& Marking Scheme");
    expect(source).toContain("\\textbf{Answer:} (b)");
    expect(source).toContain("\\textbf{Solution:} Since $\\sin 90^\\circ  = 1$, option (b) is correct.");
    expect(source).not.toContain("SECTION A");
    expect(source).not.toContain("\\qmarks{");
    expect(source).not.toContain("Time Allowed:");
    expect(source).not.toContain("draftwatermark");
    expect(source).not.toContain("Page \\thepage");
  });
});
