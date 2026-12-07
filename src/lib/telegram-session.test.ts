import { describe, expect, it } from "vitest";
import {
  advanceSessionStep,
  CANCEL_LABEL,
  extractRecentPresets,
  formatPresetLabel,
  isCancelText,
  MODE_GENERATE_LABEL,
  MODE_UPLOAD_LABEL,
  promptForStep,
  requiresSemester,
} from "./telegram-session";

describe("Telegram guided session flow", () => {
  it("skips semester for non-JEE courses and asks Upload vs Generate directly after Subject", () => {
    expect(requiresSemester("CBSE")).toBe(false);
    expect(requiresSemester("CUET")).toBe(false);
    expect(requiresSemester("JEE")).toBe(true);

    const s1 = advanceSessionStep("awaiting_course", "cuet");
    expect(s1?.nextStatus).toBe("awaiting_class");

    const s2 = advanceSessionStep("awaiting_class", "12");
    expect(s2?.nextStatus).toBe("awaiting_subject");

    const s3 = advanceSessionStep("awaiting_subject", "physics", { course: "CUET", hasFile: false });
    expect(s3).toEqual({
      patch: { subject: "Physics", semester: "", status: "awaiting_mode" },
      nextStatus: "awaiting_mode",
      readyToProcess: false,
    });

    // Branch 1: Upload PDF / Image
    const upMode = advanceSessionStep("awaiting_mode", MODE_UPLOAD_LABEL);
    expect(upMode?.nextStatus).toBe("awaiting_upload");
    const uploaded = advanceSessionStep("awaiting_upload", "", { fileId: "pdf-123", fileMime: "application/pdf" });
    expect(uploaded?.readyToProcess).toBe(true);
    expect(uploaded?.patch.file_id).toBe("pdf-123");

    // Branch 2: Generate by Topic
    const genMode = advanceSessionStep("awaiting_mode", MODE_GENERATE_LABEL);
    expect(genMode?.nextStatus).toBe("awaiting_topic");
    const topic = advanceSessionStep("awaiting_topic", "Electrostatics, 10 MCQs");
    expect(topic?.readyToProcess).toBe(true);
    expect(topic?.patch.input_text).toContain("Electrostatics, 10 MCQs");
  });

  it("asks Session only for JEE", () => {
    const s3 = advanceSessionStep("awaiting_subject", "Physics", { course: "JEE", hasFile: false });
    expect(s3?.nextStatus).toBe("awaiting_semester");
    const s4 = advanceSessionStep("awaiting_semester", "Session 1", { course: "JEE", hasFile: false });
    expect(s4).toEqual({
      patch: { semester: "Session 1", status: "awaiting_mode" },
      nextStatus: "awaiting_mode",
      readyToProcess: false,
    });
  });

  it("proceeds straight to processing after Subject for non-JEE when a PDF/photo was already attached", () => {
    const s3 = advanceSessionStep("awaiting_subject", "Mathematics", { course: "CBSE", hasFile: true });
    expect(s3).toEqual({
      patch: { subject: "Mathematics", semester: "", status: "processing" },
      nextStatus: "processing",
      readyToProcess: true,
    });
  });

  it("ignores stale callback taps for earlier steps", () => {
    expect(advanceSessionStep("awaiting_subject", "CBSE", { expectedStep: "course" })).toBeNull();
    expect(advanceSessionStep("completed", "Session 1")).toBeNull();
  });

  it("normalises Skip/N/A semester to empty string", () => {
    const s = advanceSessionStep("awaiting_semester", "Skip", { course: "JEE", hasFile: true });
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
      promptForStep("awaiting_semester", { course: "JEE", classLevel: "Class 12", subject: "Physics" }),
      promptForStep("awaiting_mode", { course: "CBSE", classLevel: "Class 10", subject: "Mathematics" }),
      promptForStep("awaiting_upload", { course: "CBSE", classLevel: "Class 10", subject: "Mathematics" }),
      promptForStep("awaiting_topic", { course: "CBSE", classLevel: "Class 10", subject: "Mathematics" }),
    ];
    for (const p of prompts) {
      expect("keyboard" in p.replyMarkup).toBe(true);
      if ("keyboard" in p.replyMarkup) {
        const flat = p.replyMarkup.keyboard.flat().map((b) => b.text);
        expect(flat).toContain(CANCEL_LABEL);
      }
    }
  });

  it("supports 1-click recent presets without semester for non-JEE and with session for JEE", () => {
    const presets = extractRecentPresets([
      { course: "CUET", class_level: "Class 12", subject: "Mathematics", semester: "Semester 1" },
      { course: "CUET", class_level: "Class 12", subject: "Mathematics", semester: "" },
      { course: "JEE", class_level: "Class 12", subject: "Physics", semester: "Session 1" },
    ]);
    expect(presets).toHaveLength(2);
    expect(formatPresetLabel(presets[0]!)).toBe("⚡ CUET · Class 12 · Mathematics");
    expect(formatPresetLabel(presets[1]!)).toBe("⚡ JEE · Class 12 · Physics · Session 1");

    const withoutFile = advanceSessionStep("awaiting_course", formatPresetLabel(presets[0]!), { hasFile: false });
    expect(withoutFile).toEqual({
      patch: { course: "CUET", class_level: "Class 12", subject: "Mathematics", semester: "", status: "awaiting_mode" },
      nextStatus: "awaiting_mode",
      readyToProcess: false,
    });

    const withFile = advanceSessionStep("awaiting_course", formatPresetLabel(presets[1]!), { hasFile: true });
    expect(withFile?.readyToProcess).toBe(true);
    expect(withFile?.nextStatus).toBe("processing");
  });
});
