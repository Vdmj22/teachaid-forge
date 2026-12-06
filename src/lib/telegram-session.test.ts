import { describe, expect, it } from "vitest";
import { advanceSessionStep, parseCallbackData, promptForStep } from "./telegram-session";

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

  it("keeps all inline keyboard callback_data within Telegram 64-byte limit", () => {
    const prompts = [
      promptForStep("awaiting_course"),
      promptForStep("awaiting_class", { course: "CBSE" }),
      promptForStep("awaiting_subject", { course: "CBSE", classLevel: "Class 10" }),
      promptForStep("awaiting_semester", { course: "CBSE", classLevel: "Class 10", subject: "Mathematics" }),
    ];
    for (const p of prompts) {
      for (const row of p.replyMarkup.inline_keyboard) {
        for (const btn of row) {
          expect(Buffer.byteLength(btn.callback_data, "utf8")).toBeLessThanOrEqual(64);
          expect(parseCallbackData(btn.callback_data)).not.toBeNull();
        }
      }
    }
  });
});
