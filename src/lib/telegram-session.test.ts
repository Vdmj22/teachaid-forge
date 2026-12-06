import { describe, expect, it } from "vitest";
import { advanceSessionStep, CANCEL_LABEL, isCancelText, promptForStep } from "./telegram-session";

describe("Telegram guided session flow", () => {
  it("walks through course -> class -> subject -> semester -> processing in strict order", () => {
    const s1 = advanceSessionStep("awaiting_course", "cuet", "course");
    expect(s1).toEqual({
      patch: { course: "CUET", status: "awaiting_class" },
      nextStatus: "awaiting_class",
      readyToProcess: false,
    });

    const s2 = advanceSessionStep("awaiting_class", "12", "class");
    expect(s2).toEqual({
      patch: { class_level: "Class 12", status: "awaiting_subject" },
      nextStatus: "awaiting_subject",
      readyToProcess: false,
    });

    const s3 = advanceSessionStep("awaiting_subject", "physics", "subject");
    expect(s3).toEqual({
      patch: { subject: "Physics", status: "awaiting_semester" },
      nextStatus: "awaiting_semester",
      readyToProcess: false,
    });

    const s4 = advanceSessionStep("awaiting_semester", "Semester 2", "semester");
    expect(s4).toEqual({
      patch: { semester: "Semester 2", status: "processing" },
      nextStatus: "processing",
      readyToProcess: true,
    });
  });

  it("ignores stale callback taps for earlier steps", () => {
    expect(advanceSessionStep("awaiting_subject", "CBSE", "course")).toBeNull();
    expect(advanceSessionStep("completed", "Semester 1", "semester")).toBeNull();
  });

  it("normalises N/A or skip semester to empty string", () => {
    const s = advanceSessionStep("awaiting_semester", "N/A", "semester");
    expect(s?.patch.semester).toBe("");
    expect(s?.readyToProcess).toBe(true);
  });

  it("recognises cancel button and /cancel command", () => {
    expect(isCancelText(CANCEL_LABEL)).toBe(true);
    expect(isCancelText("/cancel")).toBe(true);
    expect(isCancelText("cancel")).toBe(true);
    expect(isCancelText("CBSE")).toBe(false);
  });

  it("builds reply_keyboard buttons with Cancel on every step", () => {
    const prompts = [
      promptForStep("awaiting_course"),
      promptForStep("awaiting_class", { course: "CBSE" }),
      promptForStep("awaiting_subject", { course: "CBSE", classLevel: "Class 10" }),
      promptForStep("awaiting_semester", { course: "CBSE", classLevel: "Class 10", subject: "Mathematics" }),
    ];
    for (const p of prompts) {
      expect("keyboard" in p.replyMarkup).toBe(true);
      if ("keyboard" in p.replyMarkup) {
        const flat = p.replyMarkup.keyboard.flat().map((b) => b.text);
        expect(flat).toContain(CANCEL_LABEL);
      }
    }
  });
});
