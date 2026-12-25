import { describe, expect, it } from "vitest";
import {
  deriveSolvePatch,
  isGeminiKeySetupError,
  isRateLimitOrQuotaError,
  questionsMissingSolution,
  runBatchSolveQueue,
} from "./batch-solve";

describe("batch-solve", () => {
  it("filters only questions missing a written solution", () => {
    const items = [
      { id: "1", solution: "" },
      { id: "2", solution: "   " },
      { id: "3", solution: "Step 1: Add 2 + 2 = 4." },
      { id: "4", solution: undefined },
    ];
    expect(questionsMissingSolution(items).map((i) => i.id)).toEqual(["1", "2", "4"]);
  });

  it("extracts compact MCQ and boxed answers when question answer is blank", () => {
    expect(
      deriveSolvePatch(
        { answer: "", options: ["1", "2", "3", "4"] },
        "Working...\nFinal Answer: (b)",
      ),
    ).toEqual({ solution: "Working...\nFinal Answer: (b)", answer: "(b) 2" });

    expect(
      deriveSolvePatch(
        { answer: "", options: [] },
        "Integrate from 0 to 1 to get \\boxed{\\frac{1}{2}}.",
      ),
    ).toEqual({
      solution: "Integrate from 0 to 1 to get \\boxed{\\frac{1}{2}}.",
      answer: "$\\frac{1}{2}$",
    });

    // Preserves existing answer without overwriting
    expect(
      deriveSolvePatch({ answer: "(c) 3", options: ["1", "2", "3", "4"] }, "Solution text"),
    ).toEqual({ solution: "Solution text" });
  });

  it("detects rate-limit/quota vs API key setup errors", () => {
    expect(isRateLimitOrQuotaError(new Error("gemini-4-hydrogen: Gemini free daily limit reached."))).toBe(true);
    expect(isRateLimitOrQuotaError(new Error("Rate limit exceeded (429 RESOURCE_EXHAUSTED)"))).toBe(true);
    expect(isRateLimitOrQuotaError(new Error("Network timeout"))).toBe(false);

    expect(isGeminiKeySetupError(new Error("Gemini key is not set up yet."))).toBe(true);
    expect(isGeminiKeySetupError(new Error("Gemini API key is invalid or expired."))).toBe(true);
  });

  it("pauses cleanly on rate-limit while preserving already-solved progress", async () => {
    const saved: string[] = [];
    const items = [{ id: "q1" }, { id: "q2" }, { id: "q3" }, { id: "q4" }];
    const result = await runBatchSolveQueue(items, async (item) => {
      if (item.id === "q3") {
        throw new Error("Gemini free daily limit reached.");
      }
      saved.push(item.id);
    });
    expect(saved).toEqual(["q1", "q2"]);
    expect(result.status).toBe("rate_limited");
    expect(result.solved).toBe(2);
    expect(result.remaining).toBe(2);
  });

  it("stops immediately when caller triggers abort", async () => {
    let aborted = false;
    const saved: string[] = [];
    const items = [{ id: "q1" }, { id: "q2" }, { id: "q3" }];
    const result = await runBatchSolveQueue(
      items,
      async (item) => {
        saved.push(item.id);
        if (item.id === "q1") aborted = true;
      },
      { isAborted: () => aborted },
    );
    expect(saved).toEqual(["q1"]);
    expect(result.status).toBe("stopped");
    expect(result.solved).toBe(1);
    expect(result.remaining).toBe(2);
  });
});
