import { describe, expect, it } from "vitest";
import { advanceSessionStep, formatPresetLabel } from "./telegram-session";
import { isUploadDone, MAX_TELEGRAM_UPLOAD_BYTES, TelegramUploadUpdate, validateUploadBatch } from "./telegram-upload";

describe("Telegram multi-file uploads", () => {
  it("accepts 10 images but rejects the eleventh", () => {
    const images = Array.from({ length: 10 }, () => ({ mime: "image/jpeg", bytes: 1000 }));
    expect(() => validateUploadBatch(images)).not.toThrow();
    expect(() => validateUploadBatch([...images, { mime: "image/png", bytes: 1000 }])).toThrow("Maximum 10");
  });
  it("enforces the 15 MB combined limit, including a single PDF", () => {
    expect(MAX_TELEGRAM_UPLOAD_BYTES).toBe(15728640);
    expect(() => validateUploadBatch([{ mime: "application/pdf", bytes: 15728640 }])).not.toThrow();
    expect(() => validateUploadBatch([{ mime: "application/pdf", bytes: 15728641 }])).toThrow("15 MB");
    expect(() => validateUploadBatch([{ mime: "image/png", bytes: 8000000 }, { mime: "image/jpeg", bytes: 8000000 }])).toThrow("15 MB");
  });
  it("rejects mixed PDF/image batches and multiple PDFs", () => {
    expect(() => validateUploadBatch([{ mime: "application/pdf", bytes: 10 }, { mime: "image/jpeg", bytes: 10 }])).toThrow("one PDF");
    expect(() => validateUploadBatch([{ mime: "application/pdf", bytes: 10 }, { mime: "application/pdf", bytes: 10 }])).toThrow("one PDF");
  });
  it("collects files after CBSE subject, JEE session and recent-preset selections without starting inference", () => {
    for (const step of [
      advanceSessionStep("awaiting_subject", "Physics", { course: "CBSE", hasFile: true, collectFiles: true }),
      advanceSessionStep("awaiting_semester", "Session 1", { course: "JEE", hasFile: true, collectFiles: true }),
      advanceSessionStep("awaiting_course", formatPresetLabel({ course: "CBSE", classLevel: "Class 12", subject: "Physics", semester: "" }), { hasFile: true, collectFiles: true }),
    ]) {
      expect(step?.nextStatus).toBe("awaiting_upload");
      expect(step?.readyToProcess).toBe(false);
    }
    expect(isUploadDone("/done")).toBe(true);
    expect(isUploadDone("/done later")).toBe(true);
    expect(isUploadDone("/donewrong")).toBe(false);
  });
  it("requires message identity for safe album retry deduplication", () => {
    expect(TelegramUploadUpdate.safeParse({ message: { chat: { id: 12 }, photo: [{ file_id: "photo-a" }] } }).success).toBe(false);
    expect(TelegramUploadUpdate.safeParse({ message: { message_id: 1, chat: { id: 12 }, photo: [{ file_id: "photo-a" }] } }).success).toBe(true);
  });
});