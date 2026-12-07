import { describe, expect, it } from "vitest";
import { canReadBank, canReadPapers, restrictPaperOwner } from "./access";
const teacher = { role: "teacher", status: "active", can_bank: true, subjects: ["Mathematics"] };
describe("assistant access boundaries", () => {
  it("requires admin approval", () => { expect(canReadBank({ ...teacher, status: "pending" })).toBe(false); expect(canReadPapers({ ...teacher, status: "rejected" })).toBe(false); });
  it("preserves teacher bank permission", () => { expect(canReadBank(teacher)).toBe(true); expect(canReadBank({ ...teacher, can_bank: false })).toBe(false); });
  it("keeps teacher papers private and allows school admin visibility", () => { expect(restrictPaperOwner(teacher)).toBe(true); expect(restrictPaperOwner({ ...teacher, role: "admin" })).toBe(false); });
  it("does not grant parent access", () => { expect(canReadBank({ ...teacher, role: "parent" })).toBe(false); expect(canReadPapers({ ...teacher, role: "parent" })).toBe(false); });
});
