import { describe, expect, it } from "vitest";
import {
  buildCbseStandard80Rows,
  buildDesignerPayloadFromSet,
  buildWorksheet20Rows,
  computeBlueprintAudit,
  computeMatrixAvailability,
  findSwapCandidates,
  generateBlueprintSets,
  type BlueprintConfig,
} from "./blueprint";
import { filterImportLogs, type ImportLogEntry } from "./import-logs";
import {
  buildInstructions,
  buildInstructionsFromSections,
  dupKey,
  eligiblePool,
  filterChaptersForStrictSubject,
  findDuplicateGroups,
  questionChaptersInScope,
  questionMatchesScope,
  resolvePaperSubject,
} from "./qbank";
import { scanBankDuplicates } from "./similarity-scan";
import type { Question } from "./types";
import {
  buildScopedUsedIndex,
  getUsedIdsForScope,
  isQuestionUsedInContext,
} from "./used-questions";

function makeQuestion(overrides: Partial<Question> & { id: string }): Question {
  return {
    content: `Solve question ${overrides.id} for $x$.`,
    options: [],
    figureDescription: "",
    subject: "Mathematics",
    classLevel: "Class 11",
    board: "CBSE",
    chapter: "Limits and Derivatives",
    chapterTags: [],
    marks: 2,
    difficulty: "Medium",
    questionType: "Short Answer",
    year: "2024",
    createdAt: 1700000000000,
    ...overrides,
  };
}

describe("Part A.1: Class + Subject Scoped Duplicate Detection", () => {
  it("never flags identical questions across Class 11 Mathematics vs Class 11 Applied Mathematics or Class 11 vs Class 12", () => {
    const math11 = makeQuestion({
      id: "m11",
      classLevel: "Class 11",
      subject: "Mathematics",
      chapter: "Probability",
      content: "Find the probability of getting a sum of 7 when two dice are thrown.",
    });
    const applied11 = makeQuestion({
      id: "am11",
      classLevel: "Class 11",
      subject: "Applied Mathematics",
      chapter: "Probability",
      content: "Find the probability of getting a sum of 7 when two dice are thrown.",
    });
    const math12 = makeQuestion({
      id: "m12",
      classLevel: "Class 12",
      subject: "Mathematics",
      chapter: "Probability",
      content: "Find the probability of getting a sum of 7 when two dice are thrown.",
    });
    const math11Dup = makeQuestion({
      id: "m11-dup",
      classLevel: "Class 11",
      subject: "Mathematics",
      chapter: "Probability",
      content: "Find the probability of getting a sum of 7 when two dice are thrown.",
    });

    expect(dupKey(math11)).not.toBe(dupKey(applied11));
    expect(dupKey(math11)).not.toBe(dupKey(math12));
    expect(dupKey(math11)).toBe(dupKey(math11Dup));

    const groups = findDuplicateGroups([math11, applied11, math12, math11Dup]);
    expect(groups.exactGroups).toHaveLength(1);
    expect(groups.exactGroups[0]!.questions.map((x) => x.id).sort()).toEqual(["m11", "m11-dup"]);
    expect(groups.crossScopeGroups).toHaveLength(0);

    const scanMap = new Map(scanBankDuplicates([math11, applied11, math12, math11Dup]));
    expect(scanMap.has("m11-dup")).toBe(true);
    expect(scanMap.has("am11")).toBe(false);
    expect(scanMap.has("m12")).toBe(false);
  });
});

describe("Part A.2 & A.4: Multi-Chapter Tags & Strict Subject Chapter Isolation", () => {
  it("matches questions across both primary chapter and additional chapterTags without leaking across subjects", () => {
    const tagged = makeQuestion({
      id: "q-cross",
      classLevel: "Class 11",
      subject: "Mathematics",
      chapter: "Limits and Derivatives",
      chapterTags: [
        {
          classLevel: "Class 12",
          subject: "Mathematics",
          chapter: "Continuity and Differentiability",
        },
        {
          classLevel: "Class 11",
          subject: "Applied Mathematics",
          chapter: "Limits and Continuity",
        },
      ],
    });

    expect(
      questionMatchesScope(tagged, {
        classLevel: "Class 11",
        subject: "Mathematics",
        chapter: "Limits and Derivatives",
      }),
    ).toBe(true);
    expect(
      questionMatchesScope(tagged, {
        classLevel: "Class 12",
        subject: "Mathematics",
        chapter: "Continuity and Differentiability",
      }),
    ).toBe(true);
    expect(
      questionMatchesScope(tagged, {
        classLevel: "Class 11",
        subject: "Applied Mathematics",
        chapter: "Limits and Continuity",
      }),
    ).toBe(true);
    // Must NOT cross-match Class 11 Mathematics with Class 12 chapter or Applied Math chapter
    expect(
      questionMatchesScope(tagged, {
        classLevel: "Class 11",
        subject: "Mathematics",
        chapter: "Limits and Continuity",
      }),
    ).toBe(false);

    expect(
      questionChaptersInScope(tagged, { classLevel: "Class 11", subject: "Mathematics" }),
    ).toEqual(["Limits and Derivatives"]);
    expect(
      questionChaptersInScope(tagged, { classLevel: "Class 11", subject: "Applied Mathematics" }),
    ).toEqual(["Limits and Continuity"]);

    const pool = eligiblePool([tagged], {
      board: "CBSE",
      classLevel: "Class 12",
      subject: "Mathematics",
      chapters: ["Continuity and Differentiability"],
      topics: [],
      types: [],
      yearFrom: "",
      yearTo: "",
      distribution: { 2: 1 },
      difficulty: null,
      excludeIds: [],
      seed: 1,
    });
    expect(pool.map((q) => q.id)).toEqual(["q-cross"]);
  });

  it("filters foreign-subject chapters strictly out of the selected (Class, Subject) chapter dropdown", () => {
    const isolatedClass11Math = filterChaptersForStrictSubject(
      [
        "Sets",
        "Basics of Financial Mathematics",
        "Numbers, Quantification and Numerical Applications",
        "Custom Coaching Sheet",
      ],
      {
        board: "CBSE",
        classLevels: ["Class 11"],
        subjects: ["Mathematics"],
      },
    );
    expect(isolatedClass11Math).toContain("Sets");
    expect(isolatedClass11Math).toContain("Custom Coaching Sheet");
    expect(isolatedClass11Math).not.toContain("Basics of Financial Mathematics");
    expect(isolatedClass11Math).not.toContain("Numbers, Quantification and Numerical Applications");

    const isolatedClass12Math = filterChaptersForStrictSubject(
      ["Matrices", "Financial Mathematics", "Inferential Statistics"],
      {
        board: "CBSE",
        classLevels: ["Class 12"],
        subjects: ["Mathematics"],
      },
    );
    expect(isolatedClass12Math).toEqual(["Matrices"]);
  });
});

describe("Part A.3: Class + Subject Scoped Used Status", () => {
  it("marks a question Used ONLY in the exact (Class, Subject) where the saved paper used it", () => {
    const qShared = makeQuestion({
      id: "q-shared",
      classLevel: "Class 11",
      subject: "Mathematics",
      chapter: "Probability",
      chapterTags: [
        { classLevel: "Class 11", subject: "Applied Mathematics", chapter: "Probability" },
      ],
    });

    const index = buildScopedUsedIndex([
      {
        config: { classLevel: "Class 11", subject: "Applied Mathematics" },
        sections: { A: ["q-shared"] },
      },
    ]);

    expect(
      getUsedIdsForScope(index, { classLevel: "Class 11", subject: "Applied Mathematics" }).has("q-shared"),
    ).toBe(true);
    expect(
      getUsedIdsForScope(index, { classLevel: "Class 11", subject: "Mathematics" }).has("q-shared"),
    ).toBe(false);

    expect(
      isQuestionUsedInContext(index, qShared, {
        classLevel: ["Class 11"],
        subject: ["Applied Mathematics"],
      }),
    ).toBe(true);
    expect(
      isQuestionUsedInContext(index, qShared, {
        classLevel: ["Class 11"],
        subject: ["Mathematics"],
      }),
    ).toBe(false);
  });
});

describe("Part A.5: Import Logs Filtering", () => {
  it("filters import logs by search query, batch type, and status", () => {
    const logs: ImportLogEntry[] = [
      {
        id: "1",
        createdAt: "2026-12-15T10:00:00.000Z",
        fileName: "class11-limits.md",
        batchType: "Questions",
        classLevel: "Class 11",
        subject: "Mathematics",
        addedCount: 25,
        updatedCount: 0,
        skippedCount: 2,
        status: "Success",
      },
      {
        id: "2",
        createdAt: "2026-12-15T11:00:00.000Z",
        fileName: "examforge-figs.json",
        batchType: "SVG Figures",
        classLevel: "Class 10",
        subject: "Mathematics",
        addedCount: 0,
        updatedCount: 12,
        skippedCount: 1,
        status: "Partial",
      },
    ];

    expect(filterImportLogs(logs, { batchType: "SVG Figures" }).map((l) => l.id)).toEqual(["2"]);
    expect(filterImportLogs(logs, { status: "Success" }).map((l) => l.id)).toEqual(["1"]);
    expect(filterImportLogs(logs, { query: "limits" }).map((l) => l.id)).toEqual(["1"]);
  });
});

describe("Part B: Blueprint Matrix, Multi-Set Generation, Lock/Swap & Audit", () => {
  function buildSampleBank(): Question[] {
    const chapters = ["Real Numbers", "Polynomials"];
    const marksBySec: Array<{ marks: number; type: Question["questionType"]; count: number }> = [
      { marks: 1, type: "MCQ", count: 8 },
      { marks: 2, type: "Short Answer", count: 6 },
      { marks: 3, type: "Short Answer", count: 6 },
      { marks: 5, type: "Long Answer", count: 4 },
      { marks: 4, type: "Case Study", count: 4 },
    ];
    const bank: Question[] = [];
    let seq = 1;
    for (const chapter of chapters) {
      for (const spec of marksBySec) {
        for (let i = 0; i < spec.count; i++) {
          bank.push(
            makeQuestion({
              id: `q-${seq++}`,
              classLevel: "Class 10",
              subject: "Mathematics",
              board: "CBSE",
              chapter,
              marks: spec.marks,
              questionType: spec.type,
              difficulty: i % 3 === 0 ? "Easy" : i % 3 === 1 ? "Medium" : "Hard",
              content: `${chapter} ${spec.marks}M question #${i + 1}`,
            }),
          );
        }
      }
    }
    return bank;
  }

  it("computes availability, prioritises unused questions, generates non-overlapping Sets A & B, preserves locks, and finds swap candidates", () => {
    const bank = buildSampleBank();
    const usedIds = new Set(["q-1", "q-2"]);
    const avail = computeMatrixAvailability(bank, {
      board: "CBSE",
      classLevel: "Class 10",
      subject: "Mathematics",
      chapters: ["Real Numbers", "Polynomials"],
      usedIds,
    });
    expect(avail["Real Numbers"]!.A.total).toBe(8);
    expect(avail["Real Numbers"]!.A.unused).toBe(6);

    const config: BlueprintConfig = {
      mode: "board",
      board: "CBSE",
      classLevel: "Class 10",
      subject: "Mathematics",
      title: "Pre-Board Math",
      timeAllowed: "3 Hours",
      difficultyMix: "balanced",
      setCount: 2,
      prioritizeUnused: true,
      autoInternalChoices: true,
      showAnswerLines: false,
      answerLineCount: 0,
      seed: 42,
      rows: [
        { chapter: "Real Numbers", counts: { A: 2, B: 1, C: 1, D: 1, E: 0 } },
        { chapter: "Polynomials", counts: { A: 2, B: 1, C: 1, D: 0, E: 1 } },
      ],
    };

    const sets = generateBlueprintSets(bank, config, { usedIds });
    expect(sets).toHaveLength(2);
    const [setA, setB] = sets;
    expect(setA!.totalQuestions).toBe(10);
    expect(setA!.totalMarks).toBe(23);
    expect(setB!.totalQuestions).toBe(10);
    expect(setA!.shortfalls).toHaveLength(0);

    // Unused questions prioritized in Set A
    expect(setA!.sections.A.some((q) => usedIds.has(q.id))).toBe(false);

    // Set A and Set B should not overlap when bank supply is ample
    const setAIds = new Set(Object.values(setA!.sections).flat().map((q) => q.id));
    const setBIds = Object.values(setB!.sections).flat().map((q) => q.id);
    expect(setBIds.some((id) => setAIds.has(id))).toBe(false);

    // Auto internal choices attached for Sections B/C/D/E
    expect(Object.keys(setA!.internalChoices).length).toBeGreaterThan(0);

    // Preserves locked questions on regenerate
    const lockedQ = setA!.sections.C[0]!;
    const regen = generateBlueprintSets(bank, { ...config, seed: 999 }, {
      usedIds,
      lockedBySet: {
        "Set A": { A: [], B: [], C: [lockedQ], D: [], E: [] },
      },
    });
    expect(regen[0]!.sections.C.some((q) => q.id === lockedQ.id)).toBe(true);

    // Swap candidates strictly match (class, subject, chapter, marks)
    const cands = findSwapCandidates(bank, lockedQ, {
      board: "CBSE",
      classLevel: "Class 10",
      subject: "Mathematics",
      chapter: lockedQ.chapter,
      excludeIds: setAIds,
      usedIds,
    });
    expect(cands.length).toBeGreaterThan(0);
    expect(cands.every((c) => c.chapter === lockedQ.chapter && c.marks === lockedQ.marks)).toBe(true);

    // Audit & Paper Designer handoff
    const audit = computeBlueprintAudit(config.rows, setA!, usedIds);
    expect(audit.grandMarks).toBe(23);
    expect(audit.unusedPct).toBe(100);

    const payload = buildDesignerPayloadFromSet(config, setA!, "Ved Sir Academy");
    expect(payload.paperConfig.classLevel).toBe("Class 10");
    expect(payload.paperConfig.subject).toBe("Mathematics");
    expect(payload.paperConfig.setLabel).toBe("Set A");
    expect(payload.sectionIds.A).toHaveLength(4);
  });

  it("builds standard 80M CBSE and 20M Practice Worksheet preset rows accurately", () => {
    const cbseRows = buildCbseStandard80Rows(["Ch 1", "Ch 2", "Ch 3", "Ch 4"]);
    const cbseAudit = computeBlueprintAudit(cbseRows, null, new Set());
    expect(cbseAudit.grandMarks).toBe(80);
    expect(cbseAudit.grandQuestions).toBe(38);

    const wsRows = buildWorksheet20Rows(["Quadratic Equations"]);
    const wsAudit = computeBlueprintAudit(wsRows, null, new Set());
    expect(wsAudit.grandMarks).toBe(20);
    expect(wsAudit.grandQuestions).toBe(11);
  });
});

describe("Paper Designer Handoff: Subject/Class Preservation & Auto-Synced General Instructions", () => {
  it("preserves single selected Applied Mathematics subject and Class 12 on Blueprint handoff without concatenating Mathematics", () => {
    const mixedSubjectBank: Question[] = [
      // Primary subject is Mathematics, cross-tagged into Class 12 Applied Mathematics
      makeQuestion({
        id: "am-1",
        classLevel: "Class 11",
        subject: "Mathematics",
        chapter: "Limits and Derivatives",
        chapterTags: [
          {
            classLevel: "Class 12",
            subject: "Applied Mathematics",
            chapter: "Matrices",
          },
        ],
        marks: 1,
        questionType: "MCQ",
      }),
      // Multi-subject tagged question ("Applied Mathematics, Mathematics")
      makeQuestion({
        id: "am-2",
        classLevel: "Class 12",
        subject: "Applied Mathematics, Mathematics",
        chapter: "Matrices",
        marks: 2,
        questionType: "Short Answer",
      }),
      makeQuestion({
        id: "am-3",
        classLevel: "Class 12",
        subject: "Applied Mathematics",
        chapter: "Matrices",
        marks: 3,
        questionType: "Short Answer",
      }),
    ];

    const config: BlueprintConfig = {
      mode: "board",
      board: "CBSE",
      classLevel: "Class 12",
      subject: "Applied Mathematics",
      title: "Applied Maths Pre-Board",
      timeAllowed: "3 Hours",
      difficultyMix: "balanced",
      setCount: 1,
      prioritizeUnused: true,
      autoInternalChoices: false,
      showAnswerLines: false,
      answerLineCount: 0,
      seed: 7,
      rows: [{ chapter: "Matrices", counts: { A: 1, B: 1, C: 1, D: 0, E: 0 } }],
    };

    const sets = generateBlueprintSets(mixedSubjectBank, config, { usedIds: new Set() });
    expect(sets).toHaveLength(1);
    const payload = buildDesignerPayloadFromSet(config, sets[0]!, "Ved Sir Academy");

    expect(payload.paperConfig.subject).toBe("Applied Mathematics");
    expect(payload.paperConfig.subject).not.toContain(", Mathematics");
    expect(payload.paperConfig.classLevel).toBe("Class 12");
    expect(payload.paperConfig.allowMultiScope).toBe(false);
    expect(payload.paperConfig.instructionsLocked).toBe(false);

    // Even when Paper Designer resolves the display subject from mixed question records,
    // explicit single subject stays intact and never turns into "Applied Mathematics, Mathematics".
    expect(resolvePaperSubject(mixedSubjectBank, payload.paperConfig.subject, false)).toBe(
      "Applied Mathematics",
    );
    // Multi-scope only combines subjects when explicitly opted in with no single override.
    expect(resolvePaperSubject(mixedSubjectBank, "", true)).toBe(
      "Mathematics, Applied Mathematics",
    );
    expect(resolvePaperSubject(mixedSubjectBank, "", false)).toBe("Mathematics");

    // Instructions match exact sections (A, B, C), 3 questions, 6 marks, and omit internal-choice line when disabled
    expect(payload.paperConfig.instructions).toContain("3 questions carrying 6 marks in total.");
    expect(payload.paperConfig.instructions).toContain("3 sections: A, B, C.");
    expect(payload.paperConfig.instructions).not.toContain("Internal choice");
  });

  it("auto-generates exact General Instructions for a 38-question 80-mark 5-section CBSE paper and updates immediately when sections change", () => {
    const makeList = (prefix: string, count: number, marks: number) =>
      Array.from({ length: count }, (_, idx) => ({ id: `${prefix}-${idx + 1}`, marks }));

    const fullPaper = {
      A: makeList("a", 20, 1),
      B: makeList("b", 5, 2),
      C: makeList("c", 6, 3),
      D: makeList("d", 4, 5),
      E: makeList("e", 3, 4),
    };

    const fullInstructions = buildInstructionsFromSections(fullPaper, { mode: "board" });
    expect(fullInstructions).toContain("This question paper contains 38 questions carrying 80 marks in total.");
    expect(fullInstructions).toContain("It is divided into 5 sections: A, B, C, D, E.");
    expect(fullInstructions).toContain("Section A has 20 questions of 1 mark each.");
    expect(fullInstructions).toContain("Section B has 5 questions of 2 marks each.");
    expect(fullInstructions).toContain("Section C has 6 questions of 3 marks each.");
    expect(fullInstructions).toContain("Section D has 4 questions of 5 marks each.");
    expect(fullInstructions).toContain("Section E has 3 questions of 4 marks each.");
    expect(fullInstructions).toContain("All questions are compulsory. Internal choice is provided in some questions.");

    // Removing Section A and E updates the instructions immediately to exact live counts
    const trimmedInstructions = buildInstructionsFromSections(
      { ...fullPaper, A: [], E: [] },
      { mode: "board" },
    );
    expect(trimmedInstructions).toContain("15 questions carrying 48 marks in total.");
    expect(trimmedInstructions).toContain("3 sections: B, C, D.");
    expect(trimmedInstructions).not.toContain("Section A");
    expect(trimmedInstructions).not.toContain("Section E");
  });

  it("uses Practice Worksheet wording and omits board-exam internal-choice boilerplate in worksheet mode", () => {
    const wsInstructions = buildInstructions(
      [
        { key: "A", count: 5, marks: [1, 1, 1, 1, 1] },
        { key: "B", count: 3, marks: [2, 2, 2] },
        { key: "C", count: 3, marks: [3, 3, 3] },
      ],
      20,
      11,
      { mode: "worksheet" },
    );

    expect(wsInstructions).toContain("This practice worksheet contains 11 questions carrying 20 marks in total.");
    expect(wsInstructions).toContain("It is divided into 3 sections: A, B, C.");
    expect(wsInstructions).toContain("Attempt all questions neatly in the space provided.");
    expect(wsInstructions).not.toContain("Internal choice");

    // Single-section practice worksheet omits the redundant "divided into 1 section" line
    const singleSecWs = buildInstructionsFromSections(
      {
        A: [],
        B: [{ marks: 2 }, { marks: 2 }, { marks: 2 }, { marks: 2 }, { marks: 2 }],
        C: [],
        D: [],
        E: [],
      },
      { mode: "worksheet" },
    );
    expect(singleSecWs).toContain("This practice worksheet contains 5 questions carrying 10 marks in total.");
    expect(singleSecWs).not.toContain("It is divided into");
    expect(singleSecWs).not.toContain("Internal choice");
  });
});

