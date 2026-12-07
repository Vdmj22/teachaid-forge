import { BOARDS, CLASS_LEVELS, SUBJECTS, normaliseBoard } from "./types";
import { normaliseClass } from "./syllabus";
import { TELEGRAM_PDF_GUIDANCE, UPLOAD_DONE_LABEL } from "./telegram-upload";

export type PendingSessionStatus =
  | "awaiting_course"
  | "awaiting_class"
  | "awaiting_subject"
  | "awaiting_semester"
  | "awaiting_mode"
  | "awaiting_upload"
  | "awaiting_topic";

export type TelegramSessionStatus =
  | PendingSessionStatus
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export const PENDING_STATUSES: PendingSessionStatus[] = [
  "awaiting_course",
  "awaiting_class",
  "awaiting_subject",
  "awaiting_semester",
  "awaiting_mode",
  "awaiting_upload",
  "awaiting_topic",
];

export const SEMESTERS = [
  "Session 1",
  "Session 2",
  "Skip",
] as const;

/** Only JEE has multi-session/semester exams; all other courses skip this step. */
export function requiresSemester(course: string): boolean {
  return course.trim().toUpperCase() === "JEE";
}

export const CANCEL_LABEL = "❌ Cancel";
export const MODE_UPLOAD_LABEL = "📎 Upload PDF / Image";
export const MODE_GENERATE_LABEL = "✨ Generate by Topic";
export const MODE_USE_TEXT_LABEL = "✅ Use my pasted text";
export const PRESET_PREFIX = "⚡ ";

export interface SessionPreset {
  course: string;
  classLevel: string;
  subject: string;
  semester: string;
}

export function formatPresetLabel(p: SessionPreset): string {
  const parts = [p.course, p.classLevel, p.subject, requiresSemester(p.course) ? p.semester : ""].filter(Boolean);
  return `${PRESET_PREFIX}${parts.join(" · ")}`;
}

export function parsePresetLabel(text: string): SessionPreset | null {
  const clean = text.trim();
  if (!clean.startsWith(PRESET_PREFIX)) return null;
  const parts = clean
    .slice(PRESET_PREFIX.length)
    .split("·")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 3) return null;
  const [course, classLevel, subject, semester = ""] = parts;
  const normCourse = normaliseBoard(course!, course!);
  return {
    course: normCourse,
    classLevel: normaliseClass(classLevel!),
    subject: SUBJECTS.find((s) => s.toLowerCase() === subject!.toLowerCase()) ?? subject!,
    semester: requiresSemester(normCourse) && !/^n\/?a$|^none$|^skip$/i.test(semester) ? semester : "",
  };
}

export function extractRecentPresets(
  rows: Array<{ course?: string | null; class_level?: string | null; subject?: string | null; semester?: string | null }>,
  limit = 3,
): SessionPreset[] {
  const seen = new Set<string>();
  const out: SessionPreset[] = [];
  for (const r of rows) {
    const course = (r.course ?? "").trim();
    const classLevel = (r.class_level ?? "").trim();
    const subject = (r.subject ?? "").trim();
    const semester = requiresSemester(course) ? (r.semester ?? "").trim() : "";
    if (!course || !classLevel || !subject) continue;
    const key = `${course}|${classLevel}|${subject}|${semester}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ course, classLevel, subject, semester });
    if (out.length >= limit) break;
  }
  return out;
}

export interface ReplyKeyboardButton {
  text: string;
}

export type TelegramReplyMarkup =
  | {
      keyboard: ReplyKeyboardButton[][];
      resize_keyboard: true;
      one_time_keyboard: true;
      input_field_placeholder?: string;
    }
  | { remove_keyboard: true };

export interface StepPrompt {
  text: string;
  replyMarkup: TelegramReplyMarkup;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

const CANCEL_ROW: ReplyKeyboardButton[] = [{ text: CANCEL_LABEL }];

export interface PromptContext {
  course?: string;
  classLevel?: string;
  subject?: string;
  semester?: string;
  hasFile?: boolean;
  hasSubstantialText?: boolean;
  presets?: SessionPreset[];
}

export function promptForStep(status: PendingSessionStatus, ctx: PromptContext = {}): StepPrompt {
  const hasSem = requiresSemester(ctx.course ?? "");
  const total = (hasSem ? 4 : 3) + (ctx.hasFile ? 0 : 1);
  const summary = [ctx.course, ctx.classLevel, ctx.subject, hasSem ? ctx.semester : ""].filter(Boolean).join(" · ");

  if (status === "awaiting_course") {
    const presetRows: ReplyKeyboardButton[][] = (ctx.presets ?? []).map((p) => [{ text: formatPresetLabel(p) }]);
    const hint = presetRows.length
      ? "⚡ Tap a recent setup for 1-click start, or pick a new Course / Board:"
      : `1️⃣ Step 1 of ${total} — Tap or type Course / Board:`;
    return {
      text: hint,
      replyMarkup: {
        keyboard: [...presetRows, ...chunk(BOARDS.map((text) => ({ text })), 3), CANCEL_ROW],
        resize_keyboard: true,
        one_time_keyboard: true,
        input_field_placeholder: presetRows.length ? "Tap a ⚡ preset or a course…" : "Tap a course or type one…",
      },
    };
  }
  if (status === "awaiting_class") {
    return {
      text: `${summary}\n\n2️⃣ Step 2 of ${total} — Tap or type Class:`,
      replyMarkup: {
        keyboard: [...chunk(CLASS_LEVELS.map((text) => ({ text })), 3), CANCEL_ROW],
        resize_keyboard: true,
        one_time_keyboard: true,
        input_field_placeholder: "Tap a class or type one…",
      },
    };
  }
  if (status === "awaiting_subject") {
    return {
      text: `${summary}\n\n3️⃣ Step 3 of ${total} — Tap or type Subject:`,
      replyMarkup: {
        keyboard: [...chunk(SUBJECTS.map((text) => ({ text })), 2), CANCEL_ROW],
        resize_keyboard: true,
        one_time_keyboard: true,
        input_field_placeholder: "Tap a subject or type one…",
      },
    };
  }
  if (status === "awaiting_semester") {
    return {
      text: `${summary}\n\n4️⃣ Step 4 of ${total} — Tap JEE Session:`,
      replyMarkup: {
        keyboard: [SEMESTERS.map((text) => ({ text })), CANCEL_ROW],
        resize_keyboard: true,
        one_time_keyboard: true,
        input_field_placeholder: "Tap Session 1, Session 2, or Skip…",
      },
    };
  }
  if (status === "awaiting_mode") {
    const rows: ReplyKeyboardButton[][] = [
      [{ text: MODE_UPLOAD_LABEL }, { text: MODE_GENERATE_LABEL }],
    ];
    if (ctx.hasSubstantialText) rows.push([{ text: MODE_USE_TEXT_LABEL }]);
    rows.push(CANCEL_ROW);
    return {
      text: `${summary}\n\nHow would you like to add questions?`,
      replyMarkup: {
        keyboard: rows,
        resize_keyboard: true,
        one_time_keyboard: true,
        input_field_placeholder: "Choose Upload PDF/Image or Generate by Topic…",
      },
    };
  }
  if (status === "awaiting_upload") {
    return {
      text: `${summary}\n\n📎 Send up to 10 images together as an album or separately, or one PDF. When all files have arrived, tap “${UPLOAD_DONE_LABEL}” or send /done.\n\n${TELEGRAM_PDF_GUIDANCE}`,
      replyMarkup: {
        keyboard: [[{ text: UPLOAD_DONE_LABEL }], CANCEL_ROW],
        resize_keyboard: true,
        one_time_keyboard: true,
        input_field_placeholder: "Attach a PDF/image or paste questions…",
      },
    };
  }
  return {
    text: `${summary}\n\n✨ Type the topic/chapter and number of questions to generate (e.g. "Matrices, 10 MCQs" or "Electrostatics, 5 questions"):`,
    replyMarkup: {
      keyboard: [CANCEL_ROW],
      resize_keyboard: true,
      one_time_keyboard: true,
      input_field_placeholder: 'e.g. "Quadratic Equations, 10 MCQs"',
    },
  };
}

export function isCancelText(text: string): boolean {
  const clean = text.trim();
  return clean === CANCEL_LABEL || /^\/cancel\b/i.test(clean) || /^cancel$/i.test(clean);
}

export type ParsedCallback =
  | { kind: "cancel" }
  | { kind: "answer"; step: "course" | "class" | "subject" | "semester"; value: string }
  | null;

export function parseCallbackData(data: string): ParsedCallback {
  if (data === "tg:cancel") return { kind: "cancel" };
  const m = data.match(/^tg:(course|class|subject|semester):(.+)$/);
  if (!m) return null;
  return { kind: "answer", step: m[1] as "course" | "class" | "subject" | "semester", value: m[2]!.trim() };
}

export interface StepTransition {
  patch: Partial<{
    course: string;
    class_level: string;
    subject: string;
    semester: string;
    input_text: string;
    file_id: string | null;
    file_mime: string | null;
    status: TelegramSessionStatus;
  }>;
  nextStatus: TelegramSessionStatus;
  readyToProcess: boolean;
}

/**
 * Advances a pending Telegram session one step:
 * course -> class -> subject -> semester -> (processing if file already attached, else awaiting_mode -> awaiting_upload / awaiting_topic -> processing).
 */
export function advanceSessionStep(
  currentStatus: TelegramSessionStatus,
  rawAnswer: string,
  options: {
    expectedStep?: "course" | "class" | "subject" | "semester" | undefined;
    course?: string | undefined;
    hasFile?: boolean | undefined;
    fileId?: string | undefined;
    fileMime?: string | null | undefined;
    collectFiles?: boolean;
  } = {},
): StepTransition | null {
  const clean = rawAnswer.trim();
  const attachedStatus: TelegramSessionStatus = options.collectFiles ? "awaiting_upload" : "processing";

  if (currentStatus === "awaiting_course") {
    if (!clean || (options.expectedStep && options.expectedStep !== "course")) return null;
    const preset = parsePresetLabel(clean);
    if (preset) {
      const nextStatus: TelegramSessionStatus = options.hasFile ? attachedStatus : "awaiting_mode";
      return {
        patch: {
          course: preset.course,
          class_level: preset.classLevel,
          subject: preset.subject,
          semester: preset.semester,
          status: nextStatus,
        },
        nextStatus,
        readyToProcess: nextStatus === "processing",
      };
    }
    const course = normaliseBoard(clean, clean);
    return { patch: { course, status: "awaiting_class" }, nextStatus: "awaiting_class", readyToProcess: false };
  }
  if (currentStatus === "awaiting_class") {
    if (!clean || (options.expectedStep && options.expectedStep !== "class")) return null;
    const class_level = normaliseClass(clean);
    return { patch: { class_level, status: "awaiting_subject" }, nextStatus: "awaiting_subject", readyToProcess: false };
  }
  if (currentStatus === "awaiting_subject") {
    if (!clean || (options.expectedStep && options.expectedStep !== "subject")) return null;
    const matched = SUBJECTS.find((s) => s.toLowerCase() === clean.toLowerCase()) ?? clean;
    if (requiresSemester(options.course ?? "")) {
      return { patch: { subject: matched, status: "awaiting_semester" }, nextStatus: "awaiting_semester", readyToProcess: false };
    }
    const nextStatus: TelegramSessionStatus = options.hasFile ? attachedStatus : "awaiting_mode";
    return {
      patch: { subject: matched, semester: "", status: nextStatus },
      nextStatus,
      readyToProcess: nextStatus === "processing",
    };
  }
  if (currentStatus === "awaiting_semester") {
    if (!clean || (options.expectedStep && options.expectedStep !== "semester")) return null;
    const semester = /^n\/?a$|^none$|^skip$/i.test(clean) ? "" : clean;
    if (options.hasFile) {
      return { patch: { semester, status: attachedStatus }, nextStatus: attachedStatus, readyToProcess: attachedStatus === "processing" };
    }
    return { patch: { semester, status: "awaiting_mode" }, nextStatus: "awaiting_mode", readyToProcess: false };
  }
  if (currentStatus === "awaiting_mode") {
    if (options.fileId) {
      return {
        patch: {
          file_id: options.fileId,
          file_mime: options.fileMime ?? null,
          ...(clean ? { input_text: clean } : {}),
          status: "processing",
        },
        nextStatus: "processing",
        readyToProcess: true,
      };
    }
    if (!clean) return null;
    if (clean === MODE_UPLOAD_LABEL || /upload|pdf|image|photo/i.test(clean)) {
      return { patch: { status: "awaiting_upload" }, nextStatus: "awaiting_upload", readyToProcess: false };
    }
    if (clean === MODE_GENERATE_LABEL || /generate|topic|own/i.test(clean)) {
      return { patch: { status: "awaiting_topic" }, nextStatus: "awaiting_topic", readyToProcess: false };
    }
    if (clean === MODE_USE_TEXT_LABEL) {
      return { patch: { status: "processing" }, nextStatus: "processing", readyToProcess: true };
    }
    // If user typed a topic directly instead of tapping a button, generate from it.
    return {
      patch: { input_text: `Generate fresh practice questions on topic: ${clean}`, status: "processing" },
      nextStatus: "processing",
      readyToProcess: true,
    };
  }
  if (currentStatus === "awaiting_upload") {
    if (!options.fileId && !clean) return null;
    return {
      patch: {
        file_id: options.fileId ?? null,
        file_mime: options.fileMime ?? null,
        input_text: clean,
        status: "processing",
      },
      nextStatus: "processing",
      readyToProcess: true,
    };
  }
  if (currentStatus === "awaiting_topic") {
    if (!clean) return null;
    return {
      patch: {
        file_id: null,
        file_mime: null,
        input_text: `Generate fresh practice questions on topic: ${clean}`,
        status: "processing",
      },
      nextStatus: "processing",
      readyToProcess: true,
    };
  }
  return null;
}

export function isPendingStatus(status: string): status is PendingSessionStatus {
  return (PENDING_STATUSES as string[]).includes(status);
}
