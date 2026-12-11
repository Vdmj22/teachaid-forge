import { describe, expect, it } from "vitest";
import { classify, normalizeStem, similarity } from "./similarity";

describe("Telegram near-copy skip threshold", () => {
  it("treats a slightly reworded question as a copy", () => {
    expect(
      similarity(
        "Find the unit vector in the direction of the sum of vectors a and b where a = 2i + 2j - 5k",
        "Find a unit vector in the direction of the sum of the vectors a and b, where a = 2i + 2j - 5k",
      ),
    ).toBeGreaterThanOrEqual(0.7);
  });

  it("keeps a different question", () => {
    expect(
      similarity(
        "Find the area of the triangle with vertices A, B, C",
        "Prove that the vectors are coplanar using the scalar triple product",
      ),
    ).toBeLessThan(0.7);
  });
});

describe("Math token & question-type similarity", () => {
  it("distinguishes algebraic expressions with different numbers, variables, and operators", () => {
    expect(similarity("Solve $x^2 + 4x + 4 = 0$", "Solve $y^3 - 9y - 2 = 0$")).toBeLessThan(0.45);
    expect(similarity("Solve $x + 2 = 0$", "Solve $x - 2 = 0$")).toBeLessThan(0.97);
    expect(similarity("Evaluate $\\dfrac{1}{2}$", "Evaluate $\\frac{1}{2}$")).toBe(1);
  });

  it("compares Assertion and Reason independently", () => {
    const q1 =
      "Assertion (A): The function f(x) = x^2 is continuous at x = 0.\nReason (R): Every polynomial function is continuous on R.";
    const q2 =
      "Assertion (A): The function f(x) = x^2 is continuous at x = 0.\nReason (R): Sine and cosine are bounded trigonometric ratios.";
    const score = similarity(q1, q2, "Assertion-Reasoning", "Assertion-Reasoning");
    expect(score).toBeLessThan(0.7);
    expect(classify(score)).not.toBe("EXACT");
  });

  it("compares Case Study passage and sub-questions separately", () => {
    const c1 =
      "A rectangular park has length x metres and breadth y metres with perimeter 80 m.\n(i) Express area A in terms of x.\n(ii) Find maximum area.";
    const c2 =
      "A rectangular park has length x metres and breadth y metres with perimeter 80 m.\n(i) Find the quadratic equation when breadth doubles.\n(ii) Compute diagonal length when x = 10.";
    expect(similarity(c1, c2, "Case Study", "Case Study")).toBeLessThan(0.7);
  });

  it("handles Fill in the Blanks, True/False, and null/undefined safely", () => {
    expect(normalizeStem("The derivative of sin x is _____", "Fill in the Blanks")).toContain("[blank]");
    expect(similarity(null, "hello")).toBe(0);
    expect(similarity(undefined, undefined)).toBe(0);
  });
});
