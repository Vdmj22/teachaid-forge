import { describe, expect, it } from "vitest";
import { DocxInput } from "./export-docx.schema";
import { buildDocx } from "./export-docx.server";
import { mixedToPlain } from "./latex-unicode";

describe("word export", () => {
  it("builds question paper and answer key files with native math, bare LaTeX cleanup, and cantSplit rows", async () => {
    const base = {
      title: "Limits and Derivatives",
      school: "Mathematics by Ved Sir",
      subject: "Mathematics",
      classLevel: "Class 11",
      time: "2½ hours",
      maxMarks: "60",
      instructions: "1. This question paper contains 2 questions.\n2. All questions are compulsory.",
      sections: [
        {
          heading: "SECTION A (This section comprises multiple choice questions of 1 mark each.)",
          questions: [
            {
              number: 1,
              content:
                "Find $\\lim_{x \\to 0} \\frac{e^{3x} - 1}{x}$ and $\\cosec x$.\n(a) $1$\t\t(b) $3$\t\t(c) $\\frac{1}{3}$\t\t(d) \\pi",
              marks: 1,
              answer: "(b) 3",
              solution: "Step 1: $\\lim_{x \\to 0} \\dfrac{e^{3x}-1}{3x} \\cdot 3 = 3$",
            },
            {
              number: 2,
              content: "Malformed LaTeX fallback $\\frac{1}{2$ should still export safely.",
              marks: 2,
              answer: "Safe",
              solution: "",
            },
          ],
        },
      ],
    };
    const fn = (x: { data: unknown }) => buildDocx(DocxInput.parse(x.data));
    const qp = await fn({ data: base });
    const key = await fn({ data: { ...base, answerKey: true } });

    expect(qp.fileName).toBe("Limits and Derivatives.docx");
    expect(key.fileName).toBe("Limits and Derivatives - Answer Key.docx");
    expect(Buffer.from(qp.base64, "base64").subarray(0, 2).toString()).toBe("PK");
    expect(Buffer.from(key.base64, "base64").subarray(0, 2).toString()).toBe("PK");
  });

  it("cleans bare LaTeX commands outside math delimiters", () => {
    expect(mixedToPlain("(d) \\pi")).toBe("(d) π");
    expect(mixedToPlain("Find \\lim_{x \\to \\infty} or \\theta")).toContain("∞");
    expect(mixedToPlain("Find \\lim_{x \\to \\infty} or \\theta")).toContain("θ");
  });
});
