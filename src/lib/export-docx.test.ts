import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { DocxInput } from "./export-docx.schema";
import { buildDocx } from "./export-docx.server";

describe("word export", () => {
  it("builds question paper and answer key files", async () => {
    const base = { title: "Half Yearly", school: "Ved Sir", subject: "Mathematics", classLevel: "Class 12", time: "3 hours", maxMarks: "80", instructions: "1. All compulsory",
      sections: [{ heading: "SECTION A (x)", questions: [{ number: 1, content: "Find $x \\in \\mathbb{R}$\n(a) 1\t\t(b) 2\t\t(c) 3\t\t(d) 4", marks: 1, solution: "Step 1: $\\dfrac{1}{2}$" }] }] };
    const fn = (x: { data: unknown }) => buildDocx(DocxInput.parse(x.data));
    const qp = await fn({ data: base });
    const key = await fn({ data: { ...base, answerKey: true } });
    expect(qp.fileName).toBe("Half Yearly.docx");
    expect(key.fileName).toBe("Half Yearly - Answer Key.docx");
    writeFileSync("/tmp/dx/key.docx", Buffer.from(key.base64, "base64"));
  });
});
