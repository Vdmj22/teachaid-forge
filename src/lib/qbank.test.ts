import { describe, expect, it } from "vitest";
import {
  autoSelect,
  collectUsedQuestionIds,
  defaultQuestionPickerBoard,
  dupKey,
  eligiblePool,
  findDuplicateIds,
  hasQuestionTag,
  hasRawBrMarkup,
  isPossibleSpoilerFigure,
  matchesBoardFilter,
  matchesSourceFilter,
  mcqAnswerIndex,
  needsFigureImage,
  NO_SOURCE,
  normaliseMcqAnswer,
  splitByDifficulty,
  splitForSlides,
  toggleQuestionTag,
  UNIQUE_QUESTION_TAG,
  worksheetSummary,
} from "./qbank";
import { parseMarkdown, questionsToMarkdown } from "./markdown";
import { chaptersFor } from "./syllabus";
import { formatSourceList, normaliseSource, sourceList, type Question } from "./types";

const q = (id: string, chapter: string, marks: number, difficulty: Question["difficulty"] = "Medium"): Question => ({
  id, content: `Question ${id} text`, options: [], figureDescription: "", subject: "Mathematics",
  classLevel: "Class 12", board: "CBSE", year: "2024", chapter, marks, difficulty,
  questionType: "Short Answer", createdAt: 0,
});

describe("MCQ answer matching", () => {
  it("maps the Telegram answer 6 to option (b), not a numeric index", () => {
    expect(mcqAnswerIndex("6", ["5", "6", "2", "3"])).toBe(1);
    expect(normaliseMcqAnswer("6", ["5", "6", "2", "3"])).toBe("(b)");
  });
  it("accepts old uppercase and bare letter keys", () => {
    for (const answer of ["(B)", "b", "B."]) expect(mcqAnswerIndex(answer, ["5", "6", "2", "3"])).toBe(1);
  });
  it("matches labelled math options without partial or ambiguous matches", () => {
    expect(mcqAnswerIndex("6", ["(a) $5$", "(b) $6$"])).toBe(1);
    expect(mcqAnswerIndex("6", ["16", "60"])).toBe(-1);
    expect(mcqAnswerIndex("6", ["6", "$6$"])).toBe(-1);
    expect(mcqAnswerIndex(undefined, ["5", "6"])).toBe(-1);
  });
});

describe("syllabus mapping", () => {
  it("Class 11 and Class 12 Mathematics have different chapters", () => {
    const c11 = chaptersFor("CBSE", "Class 11", "Mathematics").map((c) => c.name);
    const c12 = chaptersFor("CBSE", "Class 12", "Mathematics").map((c) => c.name);
    expect(c11).toContain("Sets");
    expect(c12).not.toContain("Sets");
    expect(c12).toContain("Matrices");
  });
  it("Applied Mathematics has its own chapter list", () => {
    const applied = chaptersFor("CBSE", "Class 12", "Applied Mathematics").map((c) => c.name);
    expect(applied).toContain("Financial Mathematics");
    expect(applied).not.toContain("Vector Algebra");
  });
});

describe("markdown import", () => {
  const md = `---\nboard: CBSE\nclass: 12\nsubject: Mathematics\n---\n## Chapter 3: Matrices\n1. Find |2A|. [1 mark]\n(a) 2\n(b) 8\nAnswer: (b)\n## Chapter 9: Nonsense\n2. No marks here.\n`;
  it("maps chapters and flags unknown chapter and missing marks", () => {
    const r = parseMarkdown(md, { board: "CBSE", classLevel: "", subject: "" });
    expect(r[0]!.chapter).toBe("Matrices");
    expect(r[0]!.marks).toBe(1);
    expect(r[0]!.issues).toEqual([]);
    expect(r[1]!.marks).toBe(0);
    expect(r[1]!.issues).toContain("Missing marks");
    expect(r[1]!.issues.some((i) => i.startsWith("Unknown chapter"))).toBe(true);
  });
  it("export then import keeps chapter, marks, options and answer", () => {
    const r = parseMarkdown(md, { board: "CBSE", classLevel: "", subject: "" });
    const back = parseMarkdown(questionsToMarkdown(r.map((x, i) => ({ ...x, id: `${i}`, createdAt: 0 }))), { board: "", classLevel: "", subject: "" });
    expect(back[0]!.chapter).toBe("Matrices");
    expect(back[0]!.options.length).toBe(2);
    expect(back[0]!.answer).toBe("(b)");
    expect(back[0]!.classLevel).toBe("Class 12");
  });
});

describe("auto select", () => {
  const bank = [q("1", "Matrices", 1), q("2", "Matrices", 1), q("3", "Determinants", 1), q("4", "Probability", 1)];
  it("never picks from unselected chapters and warns on shortfall", () => {
    const r = autoSelect(bank, { board: "All", classLevel: "Class 12", subject: "Mathematics", chapters: ["Matrices", "Determinants"], topics: [], types: [], yearFrom: "", yearTo: "", distribution: { 1: 5 }, difficulty: null, excludeIds: [], seed: 1 });
    expect(r.picked.length).toBe(3);
    expect(r.picked.some((p) => p.chapter === "Probability")).toBe(false);
    expect(r.warnings.length).toBe(1);
  });
  it("same seed gives the same selection", () => {
    const c = { board: "All", classLevel: "Class 12", subject: "Mathematics", chapters: ["Matrices", "Determinants"], topics: [], types: [], yearFrom: "", yearTo: "", distribution: { 1: 2 }, difficulty: null, excludeIds: [], seed: 42 };
    expect(autoSelect(bank, c).picked.map((p) => p.id)).toEqual(autoSelect(bank, c).picked.map((p) => p.id));
  });
  it("splits 10 questions 30/50/20 into 3/5/2 with HOTS 0", () => {
    expect(splitByDifficulty(10, { Easy: 30, Medium: 50, Hard: 20 })).toEqual({ Easy: 3, Medium: 5, Hard: 2, HOTS: 0 });
    expect(splitByDifficulty(10, { Easy: 20, Medium: 40, Hard: 20, HOTS: 20 })).toEqual({
      Easy: 2,
      Medium: 4,
      Hard: 2,
      HOTS: 2,
    });
  });
});

describe("question picker board visibility", () => {
  const mixedBank = [
    q("cbse", "Matrices", 1),
    { ...q("icse", "Matrices", 1), board: "ICSE" },
    { ...q("jee", "Matrices", 1), board: "JEE" },
  ];
  const criteria = {
    classLevel: "Class 12", subject: "Mathematics", chapters: ["Matrices"], topics: [], types: [],
    yearFrom: "", yearTo: "", distribution: { 1: 3 }, difficulty: null, excludeIds: [], seed: 1,
  };

  it("opens on All boards for CBSE and mixed-board papers", () => {
    expect(defaultQuestionPickerBoard("CBSE")).toBe("All");
    expect(defaultQuestionPickerBoard("CBSE, JEE")).toBe("All");
    expect(eligiblePool(mixedBank, { ...criteria, board: defaultQuestionPickerBoard("CBSE, JEE") }).map((item) => item.id))
      .toEqual(["cbse", "icse", "jee"]);
  });

  it("matches every board named by a mixed-paper label", () => {
    expect(matchesBoardFilter("CBSE", "CBSE, JEE")).toBe(true);
    expect(matchesBoardFilter("JEE", "CBSE, JEE")).toBe(true);
    expect(matchesBoardFilter("ICSE", "CBSE, JEE")).toBe(false);
    expect(eligiblePool(mixedBank, { ...criteria, board: "CBSE, JEE" }).map((item) => item.id)).toEqual(["cbse", "jee"]);
  });

  it("still limits results when a teacher chooses one board", () => {
    expect(eligiblePool(mixedBank, { ...criteria, board: "ICSE" }).map((item) => item.id)).toEqual(["icse"]);
  });

  it("does not exclude other diagram-only questions when an excluded question has empty normalised text", () => {
    const diagramBank = [
      { ...q("img-1", "Matrices", 1), content: "???" },
      { ...q("img-2", "Matrices", 1), content: "..." },
      { ...q("img-3", "Matrices", 1), content: "   " },
    ];
    expect(
      eligiblePool(diagramBank, { ...criteria, board: "All", excludeIds: ["img-1"] }).map((item) => item.id),
    ).toEqual(["img-2", "img-3"]);
    expect(
      autoSelect(diagramBank, { ...criteria, board: "All", excludeIds: ["img-1"], distribution: { 1: 2 } })
        .picked.map((item) => item.id)
        .sort(),
    ).toEqual(["img-2", "img-3"]);
  });
});

describe("BR markup detection", () => {
  it("finds raw break markup in question text and options", () => {
    expect(hasRawBrMarkup({ content: "First<br/>Second", options: [] })).toBe(true);
    expect(hasRawBrMarkup({ content: "Question", options: ["A<br />B"] })).toBe(true);
  });
  it("does not flag ordinary text or escaped markup", () => {
    expect(hasRawBrMarkup({ content: "A brick wall", options: [] })).toBe(false);
    expect(hasRawBrMarkup({ content: "&lt;br&gt;", options: [] })).toBe(false);
  });
});

describe("question-paper summary", () => {
  it("auto-fills subject and total marks from the selected questions", () => {
    const questions = [q("a", "Matrices", 2), q("b", "Matrices", 5)];
    expect(worksheetSummary(questions, "Mathematics", 80)).toEqual({ subject: "Mathematics", maxMarks: 7 });
  });
  it("labels a mixed-subject paper and preserves configured defaults when empty", () => {
    expect(worksheetSummary([q("a", "Matrices", 2), { ...q("b", "Electricity", 3), subject: "Physics" }], "Mathematics", 80))
      .toEqual({ subject: "Mathematics, Physics", maxMarks: 5 });
    expect(worksheetSummary([], "Mathematics", 80)).toEqual({ subject: "Mathematics", maxMarks: 80 });
  });
});


describe("needsFigureImage", () => {
  it("flags described figures without an image", () => {
    expect(needsFigureImage({ figureDescription: "triangle ABC" })).toBe(true);
    expect(needsFigureImage({ figureDescription: "triangle", diagramDataUrl: "data:x" })).toBe(false);
    expect(needsFigureImage({ figureDescription: "  " })).toBe(false);
  });
});

describe("splitForSlides", () => {
  it("keeps short questions on one slide", () => {
    expect(splitForSlides("Find x if 2x = 4.")).toHaveLength(1);
  });
  it("splits a long case study by subparts", () => {
    const passage = "A school garden is shaped like a rectangle. ".repeat(8);
    const q = `${passage}\n(i) Find the area. ${"x".repeat(150)}\n(ii) Find the perimeter. ${"y".repeat(150)}\n(iii) Find the diagonal. ${"z".repeat(150)}`;
    const parts = splitForSlides(q);
    expect(parts.length).toBeGreaterThanOrEqual(2);
    expect(parts[0]).toContain("(i)");
    expect(parts[1]).toMatch(/^\(Continued\)/);
    expect(parts.join(" ")).toContain("(iii)");
  });
});

import { figuresToMarkdown, parseFigureMarkdown } from "./figure-roundtrip";
describe("figure round-trip", () => {
  it("imports svg and image diagrams back onto the right question ids", () => {
    const md = figuresToMarkdown([
      { id: "a1", content: "Q one", figureDescription: "triangle" } as Question,
      { id: "b2", content: "Q two", figureDescription: "circle" } as Question,
    ]);
    const filled = md
      .replace("<!-- id: a1 -->", '<!-- id: a1 -->\n```html\n<svg onload="x()"><circle r="4"/></svg>\n```')
      .replace("<!-- id: b2 -->", "<!-- id: b2 -->\n![f](data:image/png;base64,AAAA)");
    const res = parseFigureMarkdown(filled);
    expect(res.map((r) => r.id)).toEqual(["a1", "b2"]);
    expect(res[0]!.mime).toBe("image/svg+xml");
    expect(atob(res[0]!.dataUrl.split(",")[1]!)).not.toContain("onload");
    expect(res[1]!.dataUrl).toBe("data:image/png;base64,AAAA");
  });
  it("skips questions with no diagram pasted", () => {
    const md = figuresToMarkdown([{ id: "a1", content: "Q", figureDescription: "x" } as Question]);
    expect(parseFigureMarkdown(md)).toEqual([]);
  });
});

import { orderSectionA } from "./qbank";
describe("orderSectionA", () => {
  it("puts Assertion-Reasoning questions last in Section A", () => {
    const out = orderSectionA([
      { content: "Assertion (A): x", questionType: "MCQ" },
      { content: "MCQ one", questionType: "MCQ" },
      { content: "AR", questionType: "Assertion-Reasoning" },
      { content: "MCQ two", questionType: "MCQ" },
    ]);
    expect(out.map((q) => q.content)).toEqual(["MCQ one", "MCQ two", "Assertion (A): x", "AR"]);
  });
});

describe("auto-select difficulty backfill", () => {
  it("fills the requested count from other difficulties when one runs short", () => {
    const bank = [q("h1", "Matrices", 2, "Hard"), q("m1", "Matrices", 2, "Medium"), q("m2", "Matrices", 2, "Medium"), q("e1", "Matrices", 2, "Easy")];
    const res = autoSelect(bank, {
      board: "All", classLevel: bank[0]!.classLevel, subject: bank[0]!.subject, chapters: ["Matrices"], topics: [], types: [],
      yearFrom: "", yearTo: "", distribution: { 2: 4 }, difficulty: { Easy: 0, Medium: 0, Hard: 100 }, excludeIds: [], seed: 1,
    });
    expect(res.picked.length).toBe(4);
    expect(res.warnings).toEqual([]);
  });
});

import { yearList as _yl, matchesYear as _my, formatYearList as _fyl, mergeYearLists as _myl } from "./qbank";
describe("multi-year questions", () => {
  it("splits comma years", () => expect(_yl("2018, 2020,2023")).toEqual(["2018", "2020", "2023"]));
  it("matches any listed year", () => expect(_my("2018, 2020", "2020")).toBe(true));
  it("No Year matches blank only", () => {
    expect(_my("", "No Year")).toBe(true);
    expect(_my("2019", "No Year")).toBe(false);
  });
  it("formats and merges years without creating duplicates", () => {
    expect(_fyl(["2026", "2023, 2026"])).toBe("2023, 2026");
    expect(_myl("2026", "2023")).toBe("2023, 2026");
    expect(_myl("2023, 2026", "2026")).toBe("2023, 2026");
    expect(_myl("2026", "")).toBe("2026");
    expect(_myl("", "2023")).toBe("2023");
  });
});

import { missingAnswer } from "./qbank";
describe("missingAnswer", () => {
  it("flags empty or blank answers only", () => {
    expect(missingAnswer({})).toBe(true);
    expect(missingAnswer({ answer: "  " })).toBe(true);
    expect(missingAnswer({ answer: "(b)" })).toBe(false);
    expect(missingAnswer({ answer: "", solution: "Step 1: x = 2" })).toBe(false);
    expect(missingAnswer({ answer: "", solution: " " })).toBe(true);
  });
});

import { scaleDistribution as _scale, distributionTotal as _tot, buildInstructions as _instr } from "./qbank";
describe("marks planning", () => {
  it("80 keeps CBSE blueprint", () => expect(_scale(80)).toEqual({ 1: 20, 2: 5, 3: 6, 4: 3, 5: 4 }));
  it("scales to exact totals", () => {
    for (const t of [10, 20, 25, 30, 40, 50, 70, 100]) expect(_tot(_scale(t))).toBe(t);
  });
  it("instructions reflect sections and marks", () => {
    const s = _instr([{ key: "A", count: 2, marks: [1, 1] }, { key: "B", count: 0, marks: [] }], 2, 2);
    expect(s).toContain("2 questions carrying 2 marks");
    expect(s).toContain("Section A has 2 questions of 1 mark each");
    expect(s).not.toContain("Section B");
  });
});


import { timeForMarks, titleFromChapters } from "./qbank";
describe("timeForMarks", () => {
  it("20 marks → 45 minutes", () => expect(timeForMarks(20)).toBe("45 minutes"));
  it("30 marks → 1 hour", () => expect(timeForMarks(30)).toBe("1 hour"));
  it("40 marks → 1½ hours", () => expect(timeForMarks(40)).toBe("1½ hours"));
  it("80 marks → 3 hours", () => expect(timeForMarks(80)).toBe("3 hours"));
});
describe("titleFromChapters", () => {
  it("uses chapter names", () => expect(titleFromChapters(["Triangles"], 30)).toBe("Class Test — Triangles"));
});

describe("dominantClass", () => {
  it("picks the class most questions belong to", async () => {
    const { dominantClass } = await import("./qbank");
    expect(dominantClass([{ classLevel: "Class 12" }, { classLevel: "Class 12" }, { classLevel: "Class 10" }])).toBe("Class 12");
    expect(dominantClass([])).toBe("");
  });
});

describe("conservative deduplication and used-question exclusion", () => {
  it("keeps copies with different marks", () => {
    const q2 = { ...q("a", "Matrices", 2), content: "Find the inverse of matrix $A$." };
    const q3 = { ...q("b", "Matrices", 3), content: "Find the inverse of matrix $A$", solution: "Step 1..." };
    expect(dupKey(q2)).not.toBe(dupKey(q3));
    expect(findDuplicateIds([q2, q3])).toEqual([]);
  });

  it("collects all used question IDs across saved papers", () => {
    const used = collectUsedQuestionIds([
      { sections: { A: ["q1", "q2"], B: ["q3"] } },
      { sections: { C: ["q2", "q4"] } },
    ]);
    expect([...used].sort()).toEqual(["q1", "q2", "q3", "q4"]);
  });

  it("excludes used IDs but allows a distinct 3-mark version", () => {
    const q2 = { ...q("used-2m", "Matrices", 2), content: "Prove that A is symmetric." };
    const q3Dup = { ...q("dup-3m", "Matrices", 3), content: "Prove that A is symmetric." };
    const q3Fresh = { ...q("fresh-3m", "Matrices", 3), content: "Find the determinant of B." };
    const res = autoSelect([q2, q3Dup, q3Fresh], {
      board: "All",
      classLevel: "Class 12",
      subject: "Mathematics",
      chapters: ["Matrices"],
      topics: [],
      types: [],
      yearFrom: "",
      yearTo: "",
      distribution: { 3: 2 },
      difficulty: null,
      excludeIds: ["used-2m"],
      seed: 1,
    });
    expect(res.picked.map((x) => x.id).sort()).toEqual(["dup-3m", "fresh-3m"]);
  });

  const mcq: Question = { ...q("mcq-a", "Matrices", 1), content: "Which of the following is correct?", questionType: "MCQ", options: ["A + B", "A - B"] };
  const other: Question = { ...mcq, id: "mcq-b", options: ["A × B", "A ÷ B"] };
  const criteria = { board: "All", classLevel: "Class 12", subject: "Mathematics", chapters: ["Matrices"], topics: [], types: [], yearFrom: "", yearTo: "", distribution: { 1: 2 }, difficulty: null, excludeIds: [], seed: 1 };

  it("never deletes same-stem MCQs with different options", () => {
    expect(findDuplicateIds([mcq, other])).toEqual([]);
    expect(dupKey(mcq)).not.toBe(dupKey(other));
  });
  it.each([
    ["board", { board: "ICSE" }], ["chapter", { chapter: "Determinants" }],
    ["class", { classLevel: "Class 11" }], ["subject", { subject: "Physics" }],
    ["type", { questionType: "Assertion-Reasoning" as const }],
    ["figure", { figureDescription: "Triangle ABC" }],
    ["diagram", { diagramDataUrl: "data:image/png;base64,AAAA" }],
  ])("keeps questions with different %s", (_name, patch) => {
    expect(findDuplicateIds([mcq, { ...mcq, ...patch, id: "variant" }])).toEqual([]);
  });
  it("preserves plus/minus maths differences and Hindi text", () => {
    expect(dupKey(mcq)).not.toBe(dupKey({ ...mcq, options: ["A - B", "A - B"] }));
    expect(dupKey({ ...mcq, content: "मान ज्ञात करें x + 1" })).not.toBe(dupKey({ ...mcq, content: "मान ज्ञात करें x - 1" }));
  });
  it("normalizes option labels for true duplicate imports", () => {
    expect(dupKey(mcq)).toBe(dupKey({ ...mcq, options: ["(a) A + B", "(b) A - B"] }));
  });
  it("keeps the richest exact copy without deleting saved-paper references", () => {
    const rich = { ...mcq, id: "rich", solution: "Working" };
    const spare = { ...mcq, id: "spare" };
    const used = collectUsedQuestionIds([{ sections: { A: [mcq.id] } }]);
    expect(findDuplicateIds([mcq, rich, spare], used)).toEqual(["spare"]);
    expect(findDuplicateIds([mcq, rich])).toEqual([mcq.id]);
    expect(findDuplicateIds([mcq, rich], new Set([mcq.id, rich.id]))).toEqual([]);
  });
  it("allows same-stem MCQs through exclusions and auto-selection, but excludes exact copies", () => {
    const copy = { ...mcq, id: "copy" };
    expect(eligiblePool([mcq, other, copy], { ...criteria, excludeIds: [mcq.id] }).map((x) => x.id)).toEqual([other.id]);
    expect(autoSelect([mcq, other, copy], criteria).picked).toHaveLength(2);
    expect(autoSelect([mcq, other], criteria).picked.map((x) => x.id).sort()).toEqual([mcq.id, other.id]);
  });
});

import { dedupeUniqueQuestions } from "./qbank";
describe("unique questions, lazy diagram metadata, and normalized pool filters", () => {
  it("dedupeUniqueQuestions keeps the richest copy for each dupKey", () => {
    const bare = { ...q("bare", "Matrices", 2), content: "Find A^2" };
    const rich = { ...q("rich", "Matrices", 2), content: "Find A^2", solution: "Step 1: multiply A by A" };
    const distinct = { ...q("distinct", "Matrices", 2), content: "Find A^3" };
    expect(dedupeUniqueQuestions([bare, rich, distinct]).map((x) => x.id)).toEqual(["rich", "distinct"]);
  });

  it("needsFigureImage treats lazy hasDiagram metadata as already having a diagram", () => {
    expect(needsFigureImage({ figureDescription: "Circle with chord AB", hasDiagram: true })).toBe(false);
    expect(needsFigureImage({ figureDescription: "Circle with chord AB", hasDiagram: false })).toBe(true);
  });

  it("eligiblePool normalizes class labels and matches subject/board case-insensitively", () => {
    const raw = { ...q("norm-1", "Matrices", 2), classLevel: "12", subject: "mathematics", board: "cbse" };
    const pool = eligiblePool([raw], {
      board: "CBSE",
      classLevel: "Class 12",
      subject: "Mathematics",
      chapters: ["Matrices"],
      topics: [],
      types: [],
      yearFrom: "",
      yearTo: "",
      distribution: { 2: 1 },
      difficulty: null,
      excludeIds: [],
      seed: 1,
    });
    expect(pool.map((x) => x.id)).toEqual(["norm-1"]);
  });

  it("matches multi-class and multi-course assigned questions under every assigned filter", () => {
    const shared = {
      ...q("multi-1", "Probability", 1),
      classLevel: "Class 11, Class 12",
      board: "CBSE, CUET",
    };
    expect(matchesBoardFilter(shared.board, "CBSE")).toBe(true);
    expect(matchesBoardFilter(shared.board, "CUET")).toBe(true);
    expect(matchesBoardFilter(shared.board, "ICSE")).toBe(false);

    const baseCriteria = {
      subject: "Mathematics",
      chapters: ["Probability"],
      topics: [],
      types: [],
      yearFrom: "",
      yearTo: "",
      distribution: { 1: 1 },
      difficulty: null,
      excludeIds: [],
      seed: 1,
    };
    expect(eligiblePool([shared], { ...baseCriteria, board: "CUET", classLevel: "Class 11" }).map((x) => x.id)).toEqual([
      "multi-1",
    ]);
    expect(eligiblePool([shared], { ...baseCriteria, board: "CBSE", classLevel: "Class 12" }).map((x) => x.id)).toEqual([
      "multi-1",
    ]);
    expect(eligiblePool([shared], { ...baseCriteria, board: "ICSE", classLevel: "Class 12" })).toEqual([]);
  });
});

import { buildMergedQuestionPatch, findDuplicateGroups, planGroupMerge } from "./qbank";

describe("bank-wide duplicate scanning and metadata-preserving merge", () => {
  it("groups exact duplicates across years and folds years, answers, solutions, diagrams and tags into the survivor", () => {
    const q2026: Question = {
      ...q("q-2026", "Matrices", 2),
      content: "Find $|2A|$ where $A$ is a $3\\times 3$ matrix with $|A|=5$.",
      year: "2026",
      answer: "",
      solution: "",
      tags: ["board"],
      createdAt: 100,
    };
    const q2023: Question = {
      ...q("q-2023", "Matrices", 2),
      content: "Find $|2A|$ where $A$ is a $3\\times 3$ matrix with $|A|=5$.",
      year: "2023",
      answer: "40",
      solution: "$|2A| = 2^3 |A| = 8 \\times 5 = 40$.",
      topic: "Properties of Determinants",
      tags: ["pyq", "Board"],
      createdAt: 200,
    };

    const scan = findDuplicateGroups([q2026, q2023]);
    expect(scan.exactGroups).toHaveLength(1);
    expect(scan.crossScopeGroups).toHaveLength(0);
    expect(scan.exactGroups[0]!.primaryId).toBe("q-2023");
    expect(scan.exactGroups[0]!.removableIds).toEqual(["q-2026"]);
    expect(scan.exactGroups[0]!.differences).toContain("Years: 2023, 2026");

    const plan = planGroupMerge([q2026, q2023], "q-2026", new Set(), { mergeScope: false });
    expect(plan).not.toBeNull();
    expect(plan!.primaryId).toBe("q-2026");
    expect(plan!.deleteIds).toEqual(["q-2023"]);
    expect(plan!.patch).toEqual({
      year: "2023, 2026",
      answer: "40",
      solution: "$|2A| = 2^3 |A| = 8 \\times 5 = 40$.",
      topic: "Properties of Determinants",
      tags: ["board", "pyq"],
    });
    expect(plan!.undoPatch).toEqual({
      year: "2026",
      answer: "",
      solution: "",
      topic: undefined,
      tags: ["board"],
    });
  });

  it("detects cross-board duplicates within the same Class + Subject while never grouping cross-class, cross-subject, or distinct MCQ options", () => {
    const cbse11: Question = {
      ...q("cbse-11", "Probability", 1),
      board: "CBSE",
      classLevel: "Class 11",
      subject: "Mathematics",
      year: "2023",
      questionType: "MCQ",
      content: "Find $P(A \\cup B)$ when $A$ and $B$ are mutually exclusive.",
      options: ["(a) $P(A)+P(B)$", "(b) $P(A)P(B)$"],
    };
    const cuet11SameScope: Question = {
      ...q("cuet-11", "Probability", 1),
      board: "CUET",
      classLevel: "Class 11",
      subject: "Mathematics",
      year: "2026",
      questionType: "MCQ",
      content: "Find $P(A \\cup B)$ when $A$ and $B$ are mutually exclusive.",
      options: ["$P(A)+P(B)$", "$P(A)P(B)$"],
      diagramDataUrl: "data:image/png;base64,AAAA",
      diagramMimeType: "image/png",
      hasDiagram: true,
    };
    const cuet12DiffClass: Question = {
      ...cuet11SameScope,
      id: "cuet-12",
      classLevel: "Class 12",
    };
    const applied11DiffSubject: Question = {
      ...cbse11,
      id: "applied-11",
      subject: "Applied Mathematics",
    };
    const differentOptions: Question = {
      ...cbse11,
      id: "distinct-opt",
      options: ["(a) $0$", "(b) $1$"],
    };

    const scan = findDuplicateGroups([cbse11, cuet11SameScope, cuet12DiffClass, applied11DiffSubject, differentOptions]);
    expect(scan.exactGroups).toHaveLength(0);
    expect(scan.crossScopeGroups).toHaveLength(1);
    expect(scan.crossScopeGroups[0]!.questions.map((x) => x.id).sort()).toEqual(["cbse-11", "cuet-11"]);

    const patch = buildMergedQuestionPatch(cbse11, [cuet11SameScope], { mergeScope: true });
    expect(patch.board).toBe("CBSE, CUET");
    expect(patch.classLevel).toBeUndefined();
    expect(patch.year).toBe("2023, 2026");
    expect(patch.diagramDataUrl).toBe("data:image/png;base64,AAAA");
    expect(patch.hasDiagram).toBe(true);
  });

  it("prefers saved-paper copies as the survivor and never deletes protected IDs", () => {
    const usedCopy: Question = { ...q("used-1", "Matrices", 2), content: "Find $A^{-1}$.", year: "2023" };
    const richUnused: Question = {
      ...q("rich-2", "Matrices", 2),
      content: "Find $A^{-1}$.",
      year: "2026",
      solution: "Use adjoint divided by determinant.",
    };
    const usedCopy2: Question = { ...q("used-3", "Matrices", 2), content: "Find $A^{-1}$.", year: "2024" };

    const protectedIds = new Set(["used-1", "used-3"]);
    const scan = findDuplicateGroups([richUnused, usedCopy, usedCopy2], protectedIds);
    expect(scan.exactGroups).toHaveLength(1);
    expect(scan.exactGroups[0]!.primaryId).toBe("used-1");
    expect(scan.exactGroups[0]!.removableIds).toEqual(["rich-2"]);

    const plan = planGroupMerge(scan.exactGroups[0]!.questions, "used-1", protectedIds, { mergeScope: false });
    expect(plan!.deleteIds).toEqual(["rich-2"]);
    expect(plan!.keptProtectedIds).toEqual(["used-3"]);
    expect(plan!.patch.year).toBe("2023, 2024, 2026");
    expect(plan!.patch.solution).toBe("Use adjoint divided by determinant.");
  });
});

describe("Unique question tagging and HOTS difficulty selection", () => {
  it("toggles the Unique tag case-insensitively without losing other tags", () => {
    const first = toggleQuestionTag(["board"], UNIQUE_QUESTION_TAG);
    expect(first).toEqual({ tags: ["board", "Unique"], added: true });
    expect(hasQuestionTag({ tags: first.tags }, "unique")).toBe(true);

    const second = toggleQuestionTag(["board", "unique"], UNIQUE_QUESTION_TAG);
    expect(second).toEqual({ tags: ["board"], added: false });
    expect(hasQuestionTag({ tags: second.tags }, UNIQUE_QUESTION_TAG)).toBe(false);
  });

  it("autoSelect picks HOTS questions according to the requested HOTS mix", () => {
    const bank = [
      q("e1", "Matrices", 2, "Easy"),
      q("m1", "Matrices", 2, "Medium"),
      q("h1", "Matrices", 2, "HOTS"),
      q("h2", "Matrices", 2, "HOTS"),
    ];
    const res = autoSelect(bank, {
      board: "All",
      classLevel: "Class 12",
      subject: "Mathematics",
      chapters: ["Matrices"],
      topics: [],
      types: [],
      yearFrom: "",
      yearTo: "",
      distribution: { 2: 2 },
      difficulty: { Easy: 0, Medium: 0, Hard: 0, HOTS: 100 },
      excludeIds: [],
      seed: 1,
    });
    expect(res.picked.map((x) => x.id).sort()).toEqual(["h1", "h2"]);
  });
});

describe("Book / Source normalization, filtering and merging", () => {
  it("canonicalises common book spellings while keeping custom books", () => {
    expect(normaliseSource("rd sharma")).toBe("RD Sharma");
    expect(normaliseSource("ML Aggrawal")).toBe("ML Aggarwal");
    expect(normaliseSource("Selina Concise")).toBe("Selina Concise");
    expect(sourceList("RD Sharma, ml aggrawal, CBSE, rd sharma")).toEqual(["RD Sharma", "ML Aggarwal", "CBSE"]);
    expect(formatSourceList(["rd sharma", "ICSE", "Selina"])).toBe("RD Sharma, ICSE, Selina");
  });

  it("matches single, multi-book, custom, and No Source filters", () => {
    expect(matchesSourceFilter("RD Sharma, CBSE", "RD Sharma")).toBe(true);
    expect(matchesSourceFilter("RD Sharma, CBSE", "CBSE")).toBe(true);
    expect(matchesSourceFilter("RD Sharma, CBSE", "ML Aggarwal")).toBe(false);
    expect(matchesSourceFilter("", NO_SOURCE)).toBe(true);
    expect(matchesSourceFilter("NCERT", NO_SOURCE)).toBe(false);
    expect(matchesSourceFilter("Selina", "All")).toBe(true);
  });

  it("filters eligiblePool by Book / Source and merges sources across duplicate copies", () => {
    const rd: Question = { ...q("rd-1", "Matrices", 2), source: "RD Sharma" };
    const ml: Question = { ...q("ml-1", "Matrices", 2), source: "ML Aggarwal" };
    const both: Question = { ...q("both-1", "Matrices", 2), source: "RD Sharma, CBSE" };
    const pool = eligiblePool([rd, ml, both], {
      board: "All",
      classLevel: "Class 12",
      subject: "Mathematics",
      chapters: ["Matrices"],
      topics: [],
      types: [],
      source: "RD Sharma",
      yearFrom: "",
      yearTo: "",
      distribution: { 2: 2 },
      difficulty: null,
      excludeIds: [],
      seed: 1,
    });
    expect(pool.map((x) => x.id)).toEqual(["rd-1", "both-1"]);

    const merged = buildMergedQuestionPatch(rd, [ml]);
    expect(merged.source).toBe("RD Sharma, ML Aggarwal");
  });
});

describe("cleanQuestionContent hygiene", () => {
  it("cleans OCR pipes, HTML <br>, and stray Options headers without breaking |x| or Markdown tables", async () => {
    const { cleanQuestionContent } = await import("./qbank");
    expect(cleanQuestionContent("Find | 2 | + lo g | e |<br/>Options:<br/>(a) 1")).toBe("Find 2 + log e\n(a) 1");
    expect(cleanQuestionContent("Solve $|x - 1| = 2$")).toBe("Solve $|x - 1| = 2$");
    const table = "| x | 1 | 2 |\n|---|---|---|\n| y | 3 | 4 |";
    expect(cleanQuestionContent(table)).toBe(table);
  });
});

describe("multi-subject, multi-topic, and missing metadata filtering", () => {
  it("normalizes and formats multi-subject lists while keeping custom subjects", async () => {
    const { formatSubjectList, subjectList } = await import("./types");
    expect(subjectList("maths, applied maths; Physics, mathematics")).toEqual([
      "Mathematics",
      "Applied Mathematics",
      "Physics",
    ]);
    expect(formatSubjectList(["maths", "Robotics", "applied mathematics"])).toBe(
      "Mathematics, Robotics, Applied Mathematics",
    );
  });

  it("splits multi-topic strings on semicolons without splitting commas or slashes inside syllabus topics", async () => {
    const { formatTopicList, topicList } = await import("./types");
    const commaTopic = "Order, Degree & Solutions";
    const slashTopic = "Increasing/Decreasing & Maxima/Minima";
    expect(topicList(`${commaTopic}; ${slashTopic}; ${commaTopic}`)).toEqual([commaTopic, slashTopic]);
    expect(formatTopicList([commaTopic, slashTopic, commaTopic])).toBe(`${commaTopic}; ${slashTopic}`);
  });

  it("matches multi-select arrays and missing metadata sentinels for class, subject, chapter, and topic", async () => {
    const {
      hasMissingMetadata,
      matchesChapterFilter,
      matchesSubjectFilter,
      matchesTopicFilter,
      NO_CHAPTER,
      NO_CLASS,
      NO_SUBJECT,
      NO_TOPIC,
    } = await import("./qbank");
    const { matchesClassFilter } = await import("./syllabus");

    expect(matchesClassFilter("Class 11, Class 12", ["Class 10", "Class 12"])).toBe(true);
    expect(matchesClassFilter("", [NO_CLASS])).toBe(true);
    expect(matchesClassFilter("Class 12", [NO_CLASS])).toBe(false);

    expect(matchesSubjectFilter("Mathematics, Applied Mathematics", ["Applied Mathematics"])).toBe(true);
    expect(matchesSubjectFilter("", [NO_SUBJECT])).toBe(true);
    expect(matchesSubjectFilter("Mathematics", [NO_SUBJECT])).toBe(false);

    expect(matchesChapterFilter("", NO_CHAPTER)).toBe(true);
    expect(matchesChapterFilter("Matrices", NO_CHAPTER)).toBe(false);

    expect(matchesTopicFilter("Order, Degree & Solutions; Variable Separable", ["Variable Separable"])).toBe(true);
    expect(matchesTopicFilter("", [NO_TOPIC])).toBe(true);
    expect(matchesTopicFilter("Bayes' Theorem", [NO_TOPIC])).toBe(false);

    expect(hasMissingMetadata(q("ok", "Matrices", 2))).toBe(true); // topic is missing
    expect(hasMissingMetadata({ ...q("full", "Matrices", 2), topic: "Inverse of a Matrix" })).toBe(false);
    expect(hasMissingMetadata({ ...q("nocls", "Matrices", 2), classLevel: "", topic: "Inverse" })).toBe(true);
    expect(hasMissingMetadata({ ...q("nosub", "Matrices", 2), subject: "", topic: "Inverse" })).toBe(true);
    expect(hasMissingMetadata({ ...q("nochap", "", 2), topic: "Inverse" })).toBe(true);
  });

  it("collects chapters across multi-subject selections and filters eligiblePool & worksheetSummary", () => {
    const combined = chaptersFor("CBSE", "Class 12", "Mathematics, Applied Mathematics");
    const names = combined.map((c) => c.name);
    expect(names).toContain("Vector Algebra");
    expect(names).toContain("Financial Mathematics");

    const multiQ: Question = {
      ...q("m-1", "Probability", 2),
      subject: "Mathematics, Applied Mathematics",
      topic: "Conditional Probability; Bayes' Theorem",
    };
    const pool = eligiblePool([multiQ], {
      board: "CBSE",
      classLevel: "Class 12",
      subject: "Applied Mathematics",
      chapters: ["Probability"],
      topics: ["Bayes' Theorem"],
      types: [],
      yearFrom: "",
      yearTo: "",
      distribution: { 2: 1 },
      difficulty: null,
      excludeIds: [],
      seed: 1,
    });
    expect(pool.map((x) => x.id)).toEqual(["m-1"]);
    expect(worksheetSummary([multiQ], "Mathematics", 80)).toEqual({
      subject: "Mathematics, Applied Mathematics",
      maxMarks: 2,
    });
  });

  it("merges multi-subjects and multi-topics in scope merge and preserves them in taxonomy normalization", async () => {
    const { canonicalizeQuestionMetadata } = await import("./taxonomy");
    const base: Question = {
      ...q("b-1", "Matrices", 2),
      subject: "Mathematics",
      topic: "Types & Operations",
    };
    const extra: Question = {
      ...q("b-2", "Matrices", 2),
      subject: "Applied Mathematics",
      topic: "Transpose & Symmetric Matrices",
    };
    const merged = buildMergedQuestionPatch(base, [extra], { mergeScope: true });
    expect(merged.subject).toBe("Mathematics, Applied Mathematics");
    expect(merged.topic).toBe("Types & Operations; Transpose & Symmetric Matrices");

    const canon = canonicalizeQuestionMetadata({
      ...base,
      subject: "maths, applied maths",
      topic: "Order, Degree & Solutions; Variable Separable",
      chapter: "Differential Equations",
    });
    expect(canon.subject).toBe("Mathematics, Applied Mathematics");
    expect(canon.topic).toBe("Order, Degree & Solutions; Variable Separable");
  });
});

describe("Possible Spoiler Figure detection & solution figure separation", () => {
  const svg = '<svg viewBox="0 0 200 150"><line x1="0" y1="0" x2="200" y2="150"/></svg>';

  it("flags questions with a question figure whose text asks students to draw/sketch/plot/construct/graph/shade", () => {
    const spoilers = [
      "Draw the graph of y = sin x on [-pi, pi].",
      "Sketch the rough graph of f(x) = |x - 2|.",
      "Plot the points A(1, 2), B(3, 4) on graph paper.",
      "Construct a triangle ABC with AB = 5 cm and BC = 6 cm.",
      "Represent on the number line: sqrt(5).",
      "Graph the linear inequality 2x + 3y <= 6.",
      "Shade the feasible region for the given LPP.",
    ];
    for (const content of spoilers) {
      expect(isPossibleSpoilerFigure({ content, figureSvg: svg }), content).toBe(true);
    }
  });

  it("excludes questions referencing a given/adjoining/shown figure, probability draws, or questions without a question figure", () => {
    const safeCases = [
      { content: "In the given figure, find angle ABC and draw a perpendicular.", figureSvg: svg },
      { content: "In the adjoining figure, shade the triangle area.", figureSvg: svg },
      { content: "From the graph, sketch the derivative.", figureSvg: svg },
      { content: "In the diagram shown below, plot the midpoint.", figureSvg: svg },
      { content: "Find the probability to draw a red ball from a bag.", figureSvg: svg },
      { content: "A card is drawn at random from a deck of 52 cards.", figureSvg: svg },
      { content: "Draw the graph of y = cos x.", figureSvg: undefined, diagramDataUrl: undefined, hasDiagram: false },
    ];
    for (const item of safeCases) {
      expect(isPossibleSpoilerFigure(item), item.content).toBe(false);
    }
  });

  it("treats questions with a moved solutionSvg/solutionFigureUrl as no longer needing a figure", () => {
    expect(
      needsFigureImage({
        figureDescription: "Graph of y = sin x",
        figureSvg: undefined,
        solutionSvg: svg,
      }),
    ).toBe(false);
    expect(
      needsFigureImage({
        figureDescription: "Graph of y = sin x",
        figureSvg: undefined,
        solutionFigureUrl: "data:image/png;base64,AAAA",
      }),
    ).toBe(false);
  });
});

describe("1M Non-MCQ separation, Deleted Syllabus gating, and solution slide isolation", () => {
  it("normalizes legacy vsa / assertion_reason / fill_blank / true_false types and isolates 1M Non-MCQ", async () => {
    const {
      ONE_MARK_NON_MCQ_FILTER,
      formatQuestionTypeLabel,
      isOneMarkNonMcq,
      matchesQuestionTypeFilter,
      normalizeQuestionType,
    } = await import("./qbank");

    expect(normalizeQuestionType("vsa", 1)).toBe("Short Answer");
    expect(normalizeQuestionType("assertion_reason", 1)).toBe("Assertion-Reasoning");
    expect(normalizeQuestionType("fill_blank", 1)).toBe("Fill in the Blanks");
    expect(normalizeQuestionType("true_false", 1)).toBe("True/False");
    expect(normalizeQuestionType("mcq", 1, ["a", "b"])).toBe("MCQ");
    // Unlabelled 1M question with no options stays Short Answer (VSA), never misclassified as MCQ
    expect(normalizeQuestionType("", 1, [])).toBe("Short Answer");

    const oneMcq: Question = { ...q("m1", "Matrices", 1), questionType: "MCQ", options: ["1", "2"] };
    const oneVsa: Question = { ...q("v1", "Matrices", 1), questionType: "Short Answer", options: [] };
    const oneAr: Question = { ...q("ar1", "Matrices", 1), questionType: "Assertion-Reasoning", options: [] };
    const twoSa: Question = { ...q("s2", "Matrices", 2), questionType: "Short Answer", options: [] };

    expect(formatQuestionTypeLabel(oneVsa)).toBe("VSA");
    expect(formatQuestionTypeLabel(twoSa)).toBe("Short Answer");
    expect(formatQuestionTypeLabel(oneMcq)).toBe("MCQ");

    expect(isOneMarkNonMcq(oneMcq)).toBe(false);
    expect(isOneMarkNonMcq(oneVsa)).toBe(true);
    expect(isOneMarkNonMcq(oneAr)).toBe(true);
    expect(isOneMarkNonMcq(twoSa)).toBe(false);

    expect(matchesQuestionTypeFilter(oneVsa, ONE_MARK_NON_MCQ_FILTER)).toBe(true);
    expect(matchesQuestionTypeFilter(oneAr, ONE_MARK_NON_MCQ_FILTER)).toBe(true);
    expect(matchesQuestionTypeFilter(oneMcq, ONE_MARK_NON_MCQ_FILTER)).toBe(false);
    expect(matchesQuestionTypeFilter(twoSa, ONE_MARK_NON_MCQ_FILTER)).toBe(false);
    expect(matchesQuestionTypeFilter(oneVsa, "MCQ")).toBe(false);
  });

  it("excludes DELETED (RD SHARMA) and Deleted(Syllabus) questions from eligiblePool unless explicitly opted in", async () => {
    const { isDeletedSyllabusQuestion } = await import("./qbank");
    const active: Question = { ...q("ok", "Matrices", 2), tags: ["CBSE 2024"] };
    const delTag: Question = { ...q("d1", "Matrices", 2), tags: ["DELETED (RD SHARMA)"] };
    const delSyl: Question = { ...q("d2", "Matrices", 2), syllabus: "Deleted(Syllabus)" };

    expect(isDeletedSyllabusQuestion(active)).toBe(false);
    expect(isDeletedSyllabusQuestion(delTag)).toBe(true);
    expect(isDeletedSyllabusQuestion(delSyl)).toBe(true);

    const baseCriteria = {
      board: "CBSE",
      classLevel: "Class 12",
      subject: "Mathematics",
      chapters: ["Matrices"],
      topics: [],
      types: [],
      yearFrom: "",
      yearTo: "",
      distribution: { 2: 5 },
      difficulty: null,
      excludeIds: [],
      seed: 1,
    };

    expect(eligiblePool([active, delTag, delSyl], baseCriteria).map((x) => x.id)).toEqual(["ok"]);
    expect(
      eligiblePool([active, delTag, delSyl], { ...baseCriteria, includeDeletedSyllabus: true }).map((x) => x.id),
    ).toEqual(["ok", "d1", "d2"]);
  });

  it("keeps solutionSvg and solutionFigureUrl strictly isolated from question slide figures", async () => {
    const { slidesFromWorksheetQuestions } = await import("./slide-transfer");
    const solOnly: Question = {
      ...q("sol-1", "Matrices", 3),
      figureSvg: undefined,
      diagramDataUrl: undefined,
      solutionSvg: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="20"/></svg>',
    };
    const { slides } = slidesFromWorksheetQuestions([solOnly], {
      board: "CBSE",
      subject: "Mathematics",
      classLevel: "Class 12",
      examTitle: "Test",
    });
    expect(slides).toHaveLength(1);
    expect(slides[0]!.figureSvg).toBeUndefined();
    expect(slides[0]!.diagramDataUrl).toBeUndefined();
    expect(slides[0]!.solutionSvg).toContain("<svg");
  });

  it("matches numbered chapter prefixes cleanly in matchesChapterFilter and Blueprint Section A uses 1M MCQ / VSA", async () => {
    const { matchesChapterFilter } = await import("./qbank");
    const { SECTION_SHORT_LABEL } = await import("./blueprint");
    expect(matchesChapterFilter("Chapter 3: Matrices", "Matrices")).toBe(true);
    expect(matchesChapterFilter("3. Matrices", "Matrices")).toBe(true);
    expect(SECTION_SHORT_LABEL.A.label).toBe("1M MCQ / VSA");
  });
});



