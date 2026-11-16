import { describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({ inputValidator: (v: (x: unknown) => unknown) => ({ handler: (h: (a: { data: unknown }) => unknown) => (x: { data: unknown }) => h({ data: v(x.data) }) }) }),
}));
import { exportDocx } from "./export.functions";

describe("word export", () => {
  it("builds question paper and answer key files", async () => {
    const base = { title: "Half Yearly", school: "Ved Sir", subject: "Mathematics", classLevel: "Class 12", time: "3 hours", maxMarks: "80", instructions: "1. All compulsory",
      sections: [{ heading: "SECTION A (x)", questions: [{ number: 1, content: "Find $x \\in \\mathbb{R}$\n(a) 1\t\t(b) 2\t\t(c) 3\t\t(d) 4", marks: 1, solution: "Step 1: $\\dfrac{1}{2}$" }] }] };
    const fn = exportDocx as unknown as (x: { data: unknown }) => Promise<{ fileName: string; base64: string }>;
    const qp = await fn({ data: base });
    const key = await fn({ data: { ...base, answerKey: true } });
    expect(qp.fileName).toBe("Half Yearly.docx");
    expect(key.fileName).toBe("Half Yearly - Answer Key.docx");
    require("fs").writeFileSync("/tmp/dx/key.docx", Buffer.from(key.base64, "base64"));
  });
});
