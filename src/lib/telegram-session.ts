import { BOARDS, CLASS_LEVELS, SUBJECTS, normaliseBoard } from "./types";
import { normaliseClass } from "./syllabus";

export type TelegramSessionStatus =
  | "awaiting_course"
  | "awaiting_class"
  | "awaiting_subject"
  | "awaiting_semester"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export const PENDING_STATUSES: TelegramSessionStatus[] = [
  "awaiting_course",
  "awaiting_class",
  "awaiting_subject",
  "awaiting_semester",
];

export const SEMESTERS = [
  "Semester 1",
  "Semester 2",
  "Term 1",
  "Term 2",
  "Annual",
  "N/A",
] as const;

export const CANCEL_LABEL = "❌ Cancel";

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

export function promptForStep(
  status: "awaiting_course" | "awaiting_class" | "awaiting_subject" | "awaiting_semester",
  ctx: { course?: string; classLevel?: string; subject?: string } = {},
): StepPrompt {
  if (status === "awaiting_course") {
    return {
      text: "1️⃣ Step 1 of 4 — Tap or type Course / Board:",
      replyMarkup: {
        keyboard: [...chunk(BOARDS.map((text) => ({ text })), 3), CANCEL_ROW],
        resize_keyboard: true,
        one_time_keyboard: true,
        input_field_placeholder: "Tap a course or type one…",
      },
    };
  }
  if (status === "awaiting_class") {
    return {
      text: `Course: ${ctx.course}\n\n2️⃣ Step 2 of 4 — Tap or type Class:`,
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
      text: `Course: ${ctx.course} · ${ctx.classLevel}\n\n3️⃣ Step 3 of 4 — Tap or type Subject:`,
      replyMarkup: {
        keyboard: [...chunk(SUBJECTS.map((text) => ({ text })), 2), CANCEL_ROW],
        resize_keyboard: true,
        one_time_keyboard: true,
        input_field_placeholder: "Tap a subject or type one…",
      },
    };
  }
  return {
    text: `Course: ${ctx.course} · ${ctx.classLevel} · ${ctx.subject}\n\n4️⃣ Step 4 of 4 — Tap or type Semester / Term:`,
    replyMarkup: {
      keyboard: [...chunk(SEMESTERS.map((text) => ({ text })), 2), CANCEL_ROW],
      resize_keyboard: true,
      one_time_keyboard: true,
      input_field_placeholder: "Tap a semester or type one…",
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
    status: TelegramSessionStatus;
  }>;
  nextStatus: TelegramSessionStatus;
  readyToProcess: boolean;
}

/**
 * Advances a pending Telegram session one step (course -> class -> subject -> semester -> processing).
 * Returns null if the callback step does not match the session's current awaiting step.
 */
export function advanceSessionStep(
  currentStatus: TelegramSessionStatus,
  rawAnswer: string,
  expectedStep?: "course" | "class" | "subject" | "semester",
): StepTransition | null {
  const clean = rawAnswer.trim();
  if (!clean) return null;

  if (currentStatus === "awaiting_course") {
    if (expectedStep && expectedStep !== "course") return null;
    const course = normaliseBoard(clean, clean);
    return { patch: { course, status: "awaiting_class" }, nextStatus: "awaiting_class", readyToProcess: false };
  }
  if (currentStatus === "awaiting_class") {
    if (expectedStep && expectedStep !== "class") return null;
    const class_level = normaliseClass(clean);
    return { patch: { class_level, status: "awaiting_subject" }, nextStatus: "awaiting_subject", readyToProcess: false };
  }
  if (currentStatus === "awaiting_subject") {
    if (expectedStep && expectedStep !== "subject") return null;
    const matched = SUBJECTS.find((s) => s.toLowerCase() === clean.toLowerCase()) ?? clean;
    return { patch: { subject: matched, status: "awaiting_semester" }, nextStatus: "awaiting_semester", readyToProcess: false };
  }
  if (currentStatus === "awaiting_semester") {
    if (expectedStep && expectedStep !== "semester") return null;
    const semester = /^n\/?a$|^none$|^skip$/i.test(clean) ? "" : clean;
    return { patch: { semester, status: "processing" }, nextStatus: "processing", readyToProcess: true };
  }
  return null;
}

export function isPendingStatus(status: string): status is "awaiting_course" | "awaiting_class" | "awaiting_subject" | "awaiting_semester" {
  return (PENDING_STATUSES as string[]).includes(status);
}
