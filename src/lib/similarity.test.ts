import { describe, expect, it } from "vitest";
import { similarity } from "./similarity";

describe("Telegram near-copy skip threshold", () => {
  it("treats a slightly reworded question as a copy", () => {
    expect(similarity("Find the unit vector in the direction of the sum of vectors a and b where a = 2i + 2j - 5k",
      "Find a unit vector in the direction of the sum of the vectors a and b, where a = 2i + 2j - 5k")).toBeGreaterThanOrEqual(0.7);
  });
  it("keeps a different question", () => {
    expect(similarity("Find the area of the triangle with vertices A, B, C", "Prove that the vectors are coplanar using the scalar triple product")).toBeLessThan(0.7);
  });
});
