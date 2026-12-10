import { describe, expect, it } from "vitest";
import { loginHome, ownPaperSummary } from "./teacher-dashboard";

describe("teacher dashboard", () => {
  it("sends teachers to their dashboard after login", () => {
    expect(loginHome("teacher", "admin")).toBe("/dashboard");
  });
  it("preserves the parent worksheet destination", () => {
    expect(loginHome("parent", "teacher")).toBe("/designer");
  });
  it("preserves the admin destination", () => {
    expect(loginHome("admin", "teacher")).toBe("/school");
  });
  it("counts only the teacher's own papers and worksheets", () => {
    const result = ownPaperSummary([
      { id: "a", created_by: "teacher-a", kind: "paper" },
      { id: "b", created_by: "teacher-a", kind: "worksheet" },
      { id: "c", created_by: "teacher-b", kind: "paper" },
    ], "teacher-a");
    expect(result.papers.map((paper) => paper.id)).toEqual(["a", "b"]);
    expect(result.paperCount).toBe(1);
    expect(result.worksheetCount).toBe(1);
  });
});