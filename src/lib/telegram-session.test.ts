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
} from "./telegram-session";

describe("Telegram guided session flow", () => {
  it("asks Upload vs Generate after Semester when no file was uploaded upfront", () => {
    const s1 = advanceSessionStep("awaiting_course", "cuet");
    expect(s1?.nextStatus).toBe("awaiting_class");

    const s2 = advanceSessionStep("awaiting_class", "12");
    expect(s2?.nextStatus).toBe("awaiting_subject");

    const s3 = advanceSessionStep("awaiting_subject", "physics");
    expect(s3?.nextStatus).toBe("awaiting_semester");

    const s4 = advanceSessionStep("awaiting_semester", "Semester 2", { hasFile: false });
    expect(s4).toEqual({
      patch: { semester: "Semester 2", status: "awaiting_mode" },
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

  it("proceeds straight to processing after Semester when a PDF/photo was already attached", () => {
    const s4 = advanceSessionStep("awaiting_semester", "Term 1", { hasFile: true });
    expect(s4).toEqual({
      patch: { semester: "Term 1", status: "processing" },
      nextStatus: "processing",
      readyToProcess: true,
    });
  });

  it("ignores stale callback taps for earlier steps", () => {
    expect(advanceSessionStep("awaiting_subject", "CBSE", { expectedStep: "course" })).toBeNull();
    expect(advanceSessionStep("completed", "Semester 1")).toBeNull();
  });

  it("normalises N/A or skip semester to empty string", () => {
    const s = advanceSessionStep("awaiting_semester", "N/A", { hasFile: true });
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
      promptForStep("awaiting_mode", { course: "CBSE", classLevel: "Class 10", subject: "Mathematics", semester: "Semester 1" }),
      promptForStep("awaiting_upload", { course: "CBSE", classLevel: "Class 10", subject: "Mathematics", semester: "Semester 1" }),
      promptForStep("awaiting_topic", { course: "CBSE", classLevel: "Class 10", subject: "Mathematics", semester: "Semester 1" }),
    ];
    for (const p of prompts) {
      expect("keyboard" in p.replyMarkup).toBe(true);
      if ("keyboard" in p.replyMarkup) {
        const flat = p.replyMarkup.keyboard.flat().map((b) => b.text);
        expect(flat).toContain(CANCEL_LABEL);
      }
    }
  });

  it("supports 1-click recent presets to skip Course/Class/Subject/Semester", () => {
    const presets = extractRecentPresets([
      { course: "CUET", class_level: "Class 12", subject: "Mathematics", semester: "Semester 1" },
      { course: "CUET", class_level: "Class 12", subject: "Mathematics", semester: "Semester 1" },
      { course: "CBSE", class_level: "Class 10", subject: "Science", semester: "" },
    ]);
    expect(presets).toHaveLength(2);
    const label = formatPresetLabel(presets[0]!);
    expect(label).toBe("⚡ CUET · Class 12 · Mathematics · Semester 1");

    const withoutFile = advanceSessionStep("awaiting_course", label, { hasFile: false });
    expect(withoutFile).toEqual({
      patch: { course: "CUET", class_level: "Class 12", subject: "Mathematics", semester: "Semester 1", status: "awaiting_mode" },
      nextStatus: "awaiting_mode",
      readyToProcess: false,
    });

    const withFile = advanceSessionStep("awaiting_course", label, { hasFile: true });
    expect(withFile?.readyToProcess).toBe(true);
    expect(withFile?.nextStatus).toBe("processing");
  });
});
