import { z } from "zod";

export const MAX_TELEGRAM_IMAGES = 10;
export const MAX_TELEGRAM_UPLOAD_BYTES = 15 * 1024 * 1024;
export const UPLOAD_DONE_LABEL = "✅ Process uploaded files";
export const TELEGRAM_PDF_GUIDANCE = "PDF limit: 15 MB. For more reliable extraction, start with 3–5 clear pages (about 15–20 questions); split dense papers and check the saved count. Accuracy is not guaranteed by file size or page count.";

export const TelegramUploadUpdate = z.object({
  message: z.object({
    message_id: z.number().int(),
    chat: z.object({ id: z.number().int() }),
    from: z.object({ username: z.string().optional() }).optional(),
    caption: z.string().max(4096).optional(),
    photo: z.array(z.object({ file_id: z.string().min(1), file_size: z.number().int().nonnegative().optional() })).min(1).optional(),
    document: z.object({ file_id: z.string().min(1), mime_type: z.string().optional(), file_size: z.number().int().nonnegative().optional() }).optional(),
  }),
});

export function isUploadDone(text: string) {
  const trimmed = text.trim();
  return trimmed === UPLOAD_DONE_LABEL || /^\/done(?:\s|$)/i.test(trimmed) || /^done$/i.test(trimmed);
}

export function validateUploadBatch(files: ReadonlyArray<{ mime: string; bytes: number }>) {
  if (!files.length) throw new Error("No files found in this upload.");
  if (files.length > MAX_TELEGRAM_IMAGES) throw new Error("Maximum 10 images per batch.");
  if (files.some((file) => !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.mime))) {
    throw new Error("Send JPEG, PNG, WebP images or a PDF.");
  }
  if (files.length > 1 && files.some((file) => file.mime === "application/pdf")) {
    throw new Error("Send one PDF or up to 10 images per batch, not both.");
  }
  if (files.some((file) => !Number.isFinite(file.bytes) || file.bytes < 0) || files.reduce((sum, file) => sum + file.bytes, 0) > MAX_TELEGRAM_UPLOAD_BYTES) {
    throw new Error("Combined upload limit is 15 MB. Please split the upload.");
  }
}