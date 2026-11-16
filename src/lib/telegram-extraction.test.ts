import { describe, expect, it } from "vitest";
import { parseTelegramExtraction, TELEGRAM_GENERATION_CONFIG } from "./telegram-extraction";

const paper = (count: number) => JSON.stringify({
  subject: "Mathematics", classLevel: "Class 12", board: "CBSE", sourceQuestionCount: 33,
  questions: Array.from({ length: count }, (_, i) => ({ content: `Find x in question ${i + 1}.`, options: [], questionType: "Short Answer", marks: 2, difficulty: "Medium", chapter: "Calculus" })),
});

describe("Telegram full-paper extraction", () => {
  it("preserves all 33 questions in their original order", () => {
    const out = parseTelegramExtraction(paper(33), "STOP");
    expect(out.questions).toHaveLength(33);
    expect(out.questions[32]?.content).toBe("Find x in question 33.");
  });
  it("rejects a ten-question sample from a 33-question paper before saving", () => {
    expect(() => parseTelegramExtraction(paper(10), "STOP")).toThrow("Only 10 of 33 questions");
  });
  it("rejects token-truncated output even if its JSON is valid", () => {
    expect(() => parseTelegramExtraction(paper(33), "MAX_TOKENS")).toThrow("No questions saved");
    expect(() => parseTelegramExtraction('{"questions":[')).toThrow("No questions saved");
  });
  it("allows enough output for questions with solutions and figures", () => {
    expect(TELEGRAM_GENERATION_CONFIG.maxOutputTokens).toBe(32768);
  });
});
import { parseTelegramExtraction as _pte } from "./telegram-extraction";
describe("telegram year tag", () => {
  it("keeps the year Gemini reads from the paper", () => {
    const raw = JSON.stringify({ subject: "Maths", classLevel: "Class 10", board: "CBSE", sourceQuestionCount: null,
      questions: [{ content: "Q", options: [], questionType: "Short Answer", marks: 2, difficulty: "Easy", chapter: "X", year: 2023 }] });
    expect(_pte(raw).questions[0]!.year).toBe("2023");
  });
});
describe("telegram forgiving parse", () => {
  it("keeps good questions when one is malformed and coerces string marks", () => {
    const raw = JSON.stringify({ subject: "Physics", classLevel: "Class 12", board: "CBSE", sourceQuestionCount: null,
      questions: [{ content: "Q1", marks: "2", options: null }, { content: "" }, { content: "Q3", marks: 1 }] });
    const out = _pte(raw, "STOP");
    expect(out.questions.map((q) => q.content)).toEqual(["Q1", "Q3"]);
    expect(out.questions[0]!.marks).toBe(2);
  });
});
