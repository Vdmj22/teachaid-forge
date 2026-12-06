import { describe, expect, it } from "vitest";
import { BOARDS, normaliseBoard } from "./types";
import { formatMcqOption, matchesPaperFilters, paperBoards } from "./qbank";
import { parseMarkdown } from "./markdown";
import { parseTelegramExtraction } from "./telegram-extraction";

describe("real exam metadata", () => {
  it("offers CUET alongside existing exams without relabelling them CBSE", () => {
    expect(BOARDS).toContain("CUET");
    expect(normaliseBoard("cuet", "CBSE")).toBe("CUET");
    expect(normaliseBoard("NEET", "CBSE")).toBe("NEET");
    expect(normaliseBoard("", "CBSE")).toBe("CBSE");
  });
  it("imports CUET from real document headings and preserves the question year", () => {
    const rows = parseMarkdown("# Class 12 Mathematics CUET\n1. Find the determinant of the identity matrix. [1 mark]\n(a) 0\n(b) 1\n(c) 2\n(d) 3\nYear: 2024\nAnswer: (b)", { board: "CBSE", classLevel: "Class 12", subject: "Mathematics" });
    expect(rows[0]?.board).toBe("CUET");
    expect(rows[0]?.year).toBe("2024");
    expect(rows[0]?.options).toHaveLength(4);
    expect(rows[0]?.answer).toBe("(b)");
  });
  it("keeps per-question exam and year in mixed Telegram uploads", () => {
    const result = parseTelegramExtraction(JSON.stringify({ board: "CUET", questions: [{ content: "Find x", board: "NEET", year: "2023", marks: 4 }, { content: "Find y" }] }), "STOP");
    expect(result.board).toBe("CUET");
    expect(result.questions[0]?.board).toBe("NEET");
    expect(result.questions[0]?.year).toBe("2023");
    expect(result.questions[0]?.marks).toBe(4);
    expect(result.questions[1]?.board).toBe("CUET");
    expect(result.questions[1]?.year).toBe("");
  });
});

describe("MCQ option identity", () => {
  it("assigns a through d to unlabelled options without altering option text", () => {
    expect(["5", "6", "2", "3"].map(formatMcqOption)).toEqual(["(a) 5", "(b) 6", "(c) 2", "(d) 3"]);
  });
  it("does not double-label existing options", () => {
    expect(["(A) $5$", "b. $6$", "(c) 2", "D) 3"].map(formatMcqOption)).toEqual(["(a) $5$", "(b) $6$", "(c) 2", "(d) 3"]);
    expect(formatMcqOption("cos x", 2)).toBe("(c) cos x");
  });
});

describe("saved-paper filters", () => {
  const paper = { title: "CUET practice", createdBy: "teacher-1", config: { board: "CUET", classLevel: "Class 12", subject: "Mathematics" } };
  const filters = { search: "", board: "", classLevel: "", subject: "", creator: "" };
  it("matches the selected Board/Exam only", () => {
    expect(matchesPaperFilters(paper, ["CUET"], { ...filters, board: "CUET" })).toBe(true);
    expect(matchesPaperFilters(paper, ["CUET"], { ...filters, board: "CBSE" })).toBe(false);
  });
  it("matches the selected class only", () => {
    expect(matchesPaperFilters(paper, ["CUET"], { ...filters, classLevel: "Class 12" })).toBe(true);
    expect(matchesPaperFilters(paper, ["CUET"], { ...filters, classLevel: "Class 11" })).toBe(false);
  });
  it("matches the selected subject only", () => {
    expect(matchesPaperFilters(paper, ["CUET"], { ...filters, subject: "Mathematics" })).toBe(true);
    expect(matchesPaperFilters(paper, ["CUET"], { ...filters, subject: "Physics" })).toBe(false);
  });
  it("matches the selected creator only", () => {
    expect(matchesPaperFilters(paper, ["CUET"], { ...filters, creator: "teacher-1" })).toBe(true);
    expect(matchesPaperFilters(paper, ["CUET"], { ...filters, creator: "teacher-2" })).toBe(false);
  });
  it("derives legacy exams from saved question references without assuming CBSE", () => {
    expect(paperBoards({}, [{ board: "CUET" }, { board: "CUET" }])).toEqual(["CUET"]);
    expect(paperBoards({}, [])).toEqual([]);
    expect(paperBoards({ board: "NEET" }, [{ board: "CBSE" }])).toEqual(["NEET"]);
    expect(paperBoards({ board: "CUET, NEET" }, [])).toEqual(["CUET", "NEET"]);
  });
});