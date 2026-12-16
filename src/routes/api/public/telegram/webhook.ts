import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "crypto";
import { sanitizePromptLabel } from "@/lib/ai-prompt-safety";
import { svgToDataUrl } from "@/lib/figure-roundtrip";
import { cleanQuestionContent, normaliseMcqAnswer, dupKey, formatYearList, mergeYearLists } from "@/lib/qbank";
import { BOARDS, normaliseBoard, type QuestionType } from "@/lib/types";
import { normaliseClass, syllabusPromptBlock, type Chapter } from "@/lib/syllabus";
import { resolveChapterCanonical } from "@/lib/taxonomy";
import { parseTelegramExtraction, TELEGRAM_EXTRACTION_RULES, TELEGRAM_GENERATION_CONFIG } from "@/lib/telegram-extraction";
import {
  createTelegramLinkGuard,
  extractClientIp,
  extractRawTelegramLinkArg,
  generateConsumedTelegramCode,
  MIN_STRONG_TELEGRAM_CODE_LENGTH,
  parseTelegramCodeMetadata,
  parseTelegramLinkCommand,
} from "@/lib/telegram-link-code";
import { resolveTelegramTransport, webhookSecretFor, type TelegramTransport } from "@/lib/telegram-transport.server";
import { isUploadDone, MAX_TELEGRAM_UPLOAD_BYTES, TELEGRAM_PDF_GUIDANCE, TelegramUploadUpdate, validateUploadBatch } from "@/lib/telegram-upload";
import {
  advanceSessionStep,
  extractRecentPresets,
  isCancelText,
  isPendingStatus,
  parseCallbackData,
  PENDING_STATUSES,
  promptForStep,
  type TelegramReplyMarkup,
  type TelegramSessionStatus,
} from "@/lib/telegram-session";

const TYPES = ["MCQ", "Assertion-Reasoning", "Short Answer", "Long Answer", "Case Study", "Fill in the Blanks", "True/False"];
const MAX_DOWNLOAD_BYTES = MAX_TELEGRAM_UPLOAD_BYTES;
const GEMINI_TOTAL_BUDGET_MS = 55_000;
const GEMINI_MODELS = ["gemini-4-hydrogen", "gemini-3.5-flash-lite"];

interface TelegramSessionRow {
  id: string;
  school_id: string;
  chat_id: number;
  telegram_username: string;
  status: TelegramSessionStatus;
  input_text: string;
  file_id: string | null;
  file_mime: string | null;
  course: string;
  class_level: string;
  subject: string;
  semester: string;
  import_batch: string;
  saved_count: number;
  skipped_count: number;
  error_message: string | null;
}

const linkGuard = createTelegramLinkGuard({
  perChatMax: 5,
  perIpMax: 5,
  globalFailedMax: 20,
  windowMs: 15 * 60_000,
});

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
async function reply(transport: TelegramTransport, chatId: number, text: string, replyMarkup?: TelegramReplyMarkup) {
  await fetch(transport.apiUrl("sendMessage"), {
    method: "POST",
    headers: transport.headers(),
    body: JSON.stringify({
      chat_id: chatId,
      text: text.slice(0, 4000),
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }),
  }).catch(() => undefined);
}
async function answerCallback(transport: TelegramTransport, callbackQueryId: string, text?: string) {
  await fetch(transport.apiUrl("answerCallbackQuery"), {
    method: "POST",
    headers: transport.headers(),
    body: JSON.stringify({ callback_query_id: callbackQueryId, ...(text ? { text } : {}) }),
  }).catch(() => undefined);
}
async function downloadPhoto(
  transport: TelegramTransport,
  fileId: string,
  expectedMime?: string | null,
): Promise<{ mime: string; b64: string; bytes: number }> {
  const r = await fetch(transport.apiUrl("getFile"), {
    method: "POST",
    headers: transport.headers(),
    body: JSON.stringify({ file_id: fileId }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error("Could not fetch the file metadata from Telegram.");
  const j = (await r.json()) as { result?: { file_path?: string; file_size?: number } };
  const path = j.result?.file_path;
  if (!path || path.includes("..") || !/^[A-Za-z0-9_./-]+$/.test(path)) {
    throw new Error("Could not fetch the photo from Telegram.");
  }
  if (j.result?.file_size && j.result.file_size > MAX_DOWNLOAD_BYTES) {
    throw new Error("That file is too large (max 15 MB). Please send a smaller file or split the PDF.");
  }
  const f = await fetch(transport.fileUrl(path), {
    headers: transport.mode === "lovable" ? transport.headers() : {},
    signal: AbortSignal.timeout(20_000),
  });
  if (!f.ok) throw new Error("Could not download the file from Telegram.");
  const contentLength = Number(f.headers.get("content-length") ?? 0);
  if (contentLength > MAX_DOWNLOAD_BYTES) {
    throw new Error("That file is too large (max 15 MB). Please send a smaller file or split the PDF.");
  }
  const buf = Buffer.from(await f.arrayBuffer());
  if (buf.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new Error("That file is too large (max 15 MB). Please send a smaller file or split the PDF.");
  }
  const mime = expectedMime || (path.endsWith(".png") ? "image/png" : path.endsWith(".pdf") ? "application/pdf" : "image/jpeg");
  return { mime, b64: buf.toString("base64"), bytes: buf.byteLength };
}

const PROMPT = `You are a school and entrance-exam question-bank editor. From the teacher's content (text and/or photo), produce exam questions.
${TELEGRAM_EXTRACTION_RULES}
Rules: Use LaTeX in $...$ for all math. Strip original question numbers. MCQ: exactly 4 options without "(a)" prefixes.
Marks: retain marks printed in the source or specified by the teacher (including CUET/JEE/NEET). Only when absent use school defaults: MCQ/Assertion-Reasoning/Fill/True-False=1, Short Answer=2 or 3, Case Study=4, Long Answer=5.
questionType must be one of: ${TYPES.join(", ")}. difficulty: Easy, Medium, Hard or HOTS.
If a question needs a figure (geometry, graphs, circuits, diagrams), set figureDescription and put a complete, clean, black-on-white printable <svg> (viewBox set, labelled points, no external refs) in "svg"; else empty strings.
If the teacher only gives notes/topic, generate fresh, varied questions from them. If the teacher's message says a number of questions, follow it.
STRICT METADATA RULE: The teacher has explicitly selected Course/Board, Class, Subject, and Semester below. You MUST stay strictly within that Course/Board, Class, Subject, and Semester; do NOT switch to another course, class, or subject, and set board/classLevel/subject on every question to match.
Return JSON only: {"subject":"","classLevel":"","board":"","sourceQuestionCount":null,"questions":[{"board":"","subject":"","classLevel":"","content":"","options":[],"questionType":"","marks":1,"difficulty":"","chapter":"","topic":"","year":"","answer":"","solution":"","figureDescription":"","svg":""}]}`;

async function gemini(
  text: string,
  meta: { course: string; classLevel: string; subject: string; semester: string },
  images: Array<{ mime: string; b64: string }> = [],
  taxonomyBlock = "",
) {
  const key = process.env["GEMINI_API_KEY_NEW"] || process.env["GEMINI_API_KEY"];
  if (!key) throw new Error("Gemini key is not set up yet in ExamForge.");
  const safeCourse = sanitizePromptLabel(meta.course, "CBSE", 60);
  const safeClass = sanitizePromptLabel(meta.classLevel, "Class 10", 40);
  const safeSubject = sanitizePromptLabel(meta.subject, "General", 80);
  const safeSemester = sanitizePromptLabel(meta.semester, "Not specified", 60);
  const locked = `Selected metadata (LOCKED — must use these exact values):
- Course/Board: ${safeCourse} (${BOARDS.join(", ")} or custom)
- Class: ${safeClass}
- Subject: ${safeSubject}
- Semester/Term: ${safeSemester}${taxonomyBlock ? `\n\n${taxonomyBlock}` : ""}`;
  const parts: unknown[] = [
    {
      text: `${locked}\n\nAttached files: ${images.length}. Treat every attached image as a page of the same upload, in attachment order. Count and extract questions across ALL pages.\n\n<teacher_content>\n${text || "(see attached files)"}\n</teacher_content>`,
    },
  ];
  for (const img of images) parts.push({ inline_data: { mime_type: img.mime, data: img.b64 } });
  let lastErr = "Gemini request failed.";
  const deadline = Date.now() + GEMINI_TOTAL_BUDGET_MS;
  for (const model of GEMINI_MODELS) {
    const remaining = deadline - Date.now();
    if (remaining < 5_000) break;
    const generationConfig = model.startsWith("gemini-4-")
      ? { responseMimeType: TELEGRAM_GENERATION_CONFIG.responseMimeType, maxOutputTokens: TELEGRAM_GENERATION_CONFIG.maxOutputTokens }
      : TELEGRAM_GENERATION_CONFIG;
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: PROMPT }] },
      contents: [{ role: "user", parts }],
      generationConfig,
    });
    let r: Response;
    try {
      // Bound total wait inside the webhook so Telegram does not time out and retry.
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key, "User-Agent": "aistudio-build" },
        body,
        signal: AbortSignal.timeout(Math.min(45_000, remaining)),
      });
    } catch {
      lastErr = "Gemini took too long to reply. Please try again.";
      continue;
    }
    if (!r.ok) {
      lastErr = r.status === 429 ? "Gemini free daily limit reached. Please try again tomorrow." : `Gemini request failed (${r.status}). Please try again later.`;
      if ([404, 429, 500, 503].includes(r.status)) continue;
      break;
    }
    const j = (await r.json()) as { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
    const candidate = j.candidates?.[0];
    const raw = candidate?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("") ?? "";
    try {
      return parseTelegramExtraction(raw, candidate?.finishReason);
    } catch (e) {
      lastErr = (e as Error).message;
      continue; // any blocked, cut-off or malformed reply: try the next model
    }
  }
  throw new Error(lastErr);
}

const HELP = `ExamForge bot 📚
1) Link once: send  /link YOURCODE  (code is in ExamForge → School → Telegram bot).
2) Send notes, a question list, up to 10 images as an album, or one PDF.
3) Confirm Course → Class → Subject → Semester, then send /done when all files have arrived. Photos are kept together until you confirm.
${TELEGRAM_PDF_GUIDANCE}
Send /cancel or /reset anytime to cancel a pending or stuck upload.`;

async function executeSession(
  transport: TelegramTransport,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: any,
  session: TelegramSessionRow,
  schoolCreatedBy: string,
) {
  const label = [session.course, session.class_level, session.subject, session.semester].filter(Boolean).join(" · ");
  await reply(transport, session.chat_id, `⏳ Solving & saving for ${label}…`, { remove_keyboard: true });

  try {
    const { data: attachments, error: attachmentError } = await supabaseAdmin
      .from("telegram_session_files").select("file_id,mime_type,file_size,message_id").eq("session_id", session.id).order("message_id");
    if (attachmentError) throw new Error("Could not load your uploaded files. Please try again.");
    const files: Array<{ file_id: string; mime_type: string; file_size: number }> = attachments?.length
      ? attachments
      : session.file_id ? [{ file_id: session.file_id, mime_type: session.file_mime || "image/jpeg", file_size: 0 }] : [];
    const images: Array<{ mime: string; b64: string; bytes: number }> = [];
    if (files.length) validateUploadBatch(files.map((file) => ({ mime: file.mime_type, bytes: file.file_size })));
    for (const file of files) {
      images.push(await downloadPhoto(transport, file.file_id, file.mime_type));
      validateUploadBatch(images);
    }
    if (!images.length && !session.input_text.trim()) {
      throw new Error("No text or photo found in this session.");
    }
    const now = new Date();
    const batch = `telegram-${session.id}`;
    const lockedBoard = normaliseBoard(session.course, session.course);
    const lockedClass = normaliseClass(session.class_level);
    const lockedSubject = session.subject;
    const lockedSemester = session.semester;

    type ExistingDupRow = {
      id: string;
      year?: string | null;
      content: string;
      options: unknown;
      class_level: string;
      subject: string;
      board: string;
      chapter: string;
      marks: number;
      question_type: string;
      figure_description: string | null;
      diagram_mime_type?: string | null;
      diagram_data_url?: string | null;
    };

    const loadExistingLight = async (): Promise<ExistingDupRow[]> => {
      const all: ExistingDupRow[] = [];
      const PAGE = 1000;
      for (let from = 0; ; from += PAGE) {
        const { data: pageRows, error: pageErr } = await supabaseAdmin
          .from("questions")
          .select("id,year,content,options,class_level,subject,board,chapter,marks,question_type,figure_description,diagram_mime_type")
          .eq("school_id", session.school_id)
          .eq("subject", lockedSubject)
          .order("id", { ascending: true })
          .range(from, from + PAGE - 1);
        if (pageErr) throw new Error(pageErr.message);
        const batchRows = (pageRows ?? []) as ExistingDupRow[];
        all.push(...batchRows);
        if (batchRows.length < PAGE) break;
      }
      return all;
    };

    const [existing, { data: customRows }] = await Promise.all([
      loadExistingLight(),
      supabaseAdmin.from("syllabus_chapters").select("*").eq("school_id", session.school_id),
    ]);

    const customChapters: Chapter[] = (customRows ?? []).map((r: Record<string, unknown>) => ({
      key: `custom-${String(r["id"])}`,
      board: String(r["board"] ?? ""),
      classLevel: normaliseClass(String(r["class_level"] ?? "")),
      subject: String(r["subject"] ?? ""),
      session: String(r["session"] ?? ""),
      number: Number(r["number"] ?? 0),
      name: String(r["name"] ?? ""),
      topics: Array.isArray(r["topics"]) ? (r["topics"] as string[]) : [],
      custom: true,
    }));

    const taxonomyBlock = syllabusPromptBlock(lockedBoard, lockedClass, lockedSubject, customChapters);
    const out = await gemini(
      session.input_text,
      {
        course: lockedBoard,
        classLevel: lockedClass,
        subject: lockedSubject,
        semester: lockedSemester,
      },
      images,
      taxonomyBlock,
    );

    const candidates = out.questions.filter((q) => q.content?.trim()).map((q) => {
      const svg = ((q.svg ?? "").match(/<svg\b[\s\S]*?<\/svg>/i)?.[0] ?? "").trim();
      const okSvg = svg.startsWith("<svg") && svg.length < 60000;
      const options = Array.isArray(q.options)
        ? q.options.map((o) => (typeof o === "string" ? o.replace(/<br\s*\/?>/gi, "\n").trim() : String(o ?? "")))
        : [];
      const cleanedContent = cleanQuestionContent(q.content);
      const normalizedTax = resolveChapterCanonical(
        {
          board: lockedBoard,
          classLevel: lockedClass,
          subject: lockedSubject,
          chapter: q.chapter ?? "",
          topic: q.topic ?? undefined,
        },
        customChapters,
      );
      const tags = lockedSemester ? ["telegram", lockedSemester] : ["telegram"];
      return {
        school_id: session.school_id,
        created_by: schoolCreatedBy,
        content: cleanedContent,
        options,
        question_type: TYPES.includes(q.questionType) ? q.questionType : "Short Answer",
        marks: Math.max(1, Math.round(Number(q.marks) || 1)),
        difficulty: ["Easy", "Medium", "Hard", "HOTS"].includes(q.difficulty) ? q.difficulty : "Medium",
        subject: lockedSubject,
        class_level: lockedClass,
        board: lockedBoard,
        syllabus: lockedSemester,
        chapter: normalizedTax.chapter,
        chapter_key: normalizedTax.chapterKey ?? "",
        topic: normalizedTax.topic ?? "",
        year: formatYearList([q.year ?? ""]),
        answer: normaliseMcqAnswer(q.answer, q.options) || null,
        solution: q.solution || null,
        figure_description: q.figureDescription ?? "",
        diagram_data_url: okSvg ? svgToDataUrl(svg) : null,
        diagram_mime_type: okSvg ? "image/svg+xml" : null,
        source: "Telegram",
        import_batch: batch,
        tags,
      };
    });

    const baseKeyForRow = (q: {
      content: string;
      options: unknown;
      class_level: string;
      subject: string;
      board: string;
      chapter: string;
      marks: number;
      question_type: string;
      figure_description: string | null;
    }) =>
      dupKey({
        content: q.content,
        options: Array.isArray(q.options) ? q.options.map(String) : [],
        classLevel: q.class_level,
        subject: q.subject,
        board: q.board,
        chapter: q.chapter,
        marks: q.marks,
        questionType: q.question_type as QuestionType,
        figureDescription: q.figure_description ?? "",
        diagramDataUrl: undefined,
      });

    const candidateBaseKeys = new Set(candidates.map(baseKeyForRow));
    const diagramCheckIds = existing
      .filter((row) => row.id && candidateBaseKeys.has(baseKeyForRow(row)) && row.diagram_data_url === undefined)
      .map((row) => row.id);
    if (diagramCheckIds.length > 0) {
      const diagramById = new Map<string, string | null>();
      for (let i = 0; i < diagramCheckIds.length; i += 100) {
        const { data: dRows } = await supabaseAdmin
          .from("questions")
          .select("id,diagram_data_url")
          .eq("school_id", session.school_id)
          .in("id", diagramCheckIds.slice(i, i + 100));
        for (const d of (dRows ?? []) as Array<{ id: string; diagram_data_url: string | null }>) {
          diagramById.set(d.id, d.diagram_data_url ?? null);
        }
      }
      for (const row of existing) {
        if (diagramById.has(row.id)) row.diagram_data_url = diagramById.get(row.id) ?? null;
      }
    }

    const keyForRow = (q: { content: string; options: unknown; class_level: string; subject: string; board: string; chapter: string; marks: number; question_type: string; figure_description: string | null; diagram_data_url?: string | null }) => dupKey({
      content: q.content, options: Array.isArray(q.options) ? q.options.map(String) : [],
      classLevel: q.class_level, subject: q.subject, board: q.board, chapter: q.chapter,
      marks: q.marks, questionType: q.question_type as QuestionType,
      figureDescription: q.figure_description ?? "", diagramDataUrl: q.diagram_data_url ?? undefined,
    });
    const existingKeys = new Set<string>();
    for (const row of existing) {
      existingKeys.add(keyForRow(row));
    }

    const batchByKey = new Map<string, (typeof candidates)[number]>();
    let skipped = 0;
    const skippedTitles: string[] = [];
    const rows: typeof candidates = [];

    for (const q of candidates) {
      const key = keyForRow(q);
      // Telegram ingestion is strictly insert-only so linked chats can never overwrite existing bank questions.
      if (existingKeys.has(key)) {
        skipped++;
        skippedTitles.push(q.content.slice(0, 60));
        continue;
      }
      const inBatch = batchByKey.get(key);
      if (inBatch) {
        const merged = mergeYearLists(inBatch.year, q.year);
        if (merged !== inBatch.year) {
          inBatch.year = merged;
        } else {
          skipped++;
          skippedTitles.push(q.content.slice(0, 60));
        }
        continue;
      }
      batchByKey.set(key, q);
      rows.push(q);
    }

    if (!rows.length && skipped) {
      await supabaseAdmin
        .from("telegram_sessions")
        .update({ status: "completed", import_batch: batch, saved_count: 0, skipped_count: skipped, error_message: null })
        .eq("id", session.id);
      await reply(
        transport,
        session.chat_id,
        `ℹ️ All ${skipped} questions are already in your Question Bank. Nothing new saved.\n\n${skippedTitles.slice(0, 10).map((t, i) => `${i + 1}. ${t}`).join("\n")}`,
      );
      return;
    }

    if (!rows.length) throw new Error("No questions could be created from this message.");
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await supabaseAdmin.from("questions").insert(rows.slice(i, i + 200) as never);
      if (error) throw new Error(error.message);
    }

    await supabaseAdmin
      .from("telegram_sessions")
      .update({
        status: "completed",
        import_batch: batch,
        saved_count: rows.length,
        skipped_count: skipped,
        error_message: null,
      })
      .eq("id", session.id);

    const diagrams = rows.filter((r) => r.diagram_data_url).length;
    const missing = rows.filter((r) => r.figure_description && !r.diagram_data_url).length;
    const lines = rows
      .slice(0, 15)
      .map((r, i) => `${i + 1}. [${r.marks}m ${r.question_type}${r.diagram_data_url ? " 📐" : ""}] ${r.content.slice(0, 70)}`);
    const skippedPart = skipped ? `, ${skipped} skipped (already in bank)` : "";
    await reply(
      transport,
      session.chat_id,
      `✅ Saved ${rows.length} questions${skippedPart}${out.sourceQuestionCount ? ` (found ${out.sourceQuestionCount} in source)` : ""}\n${label}\n🕒 ${now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}${rows.length ? `\n📐 Diagrams: ${diagrams}${missing ? ` · ⚠️ ${missing} need a figure` : ""}\n\n${lines.join("\n")}${rows.length > 15 ? `\n…and ${rows.length - 15} more` : ""}` : ""}\n\nRecorded in Admin Portal → School → Telegram sessions.${skippedTitles.length ? `\n\nSkipped (already in bank):\n${skippedTitles.slice(0, 10).map((t, i) => `${i + 1}. ${t}`).join("\n")}` : ""}`,
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown";
    await supabaseAdmin
      .from("telegram_sessions")
      .update({ status: "failed", error_message: msg })
      .eq("id", session.id);
    await reply(transport, session.chat_id, `❌ Error: ${msg}`);
  }
}

export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const transport = resolveTelegramTransport();
        if (!transport) return new Response("Not configured", { status: 500 });
        if (!safeEqual(request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "", webhookSecretFor(transport.token))) {
          return new Response("Unauthorized", { status: 401 });
        }
        let update: {
          message?: {
            message_id?: number;
            chat?: { id: number };
            from?: { username?: string };
            text?: string;
            caption?: string;
            photo?: { file_id: string; file_size?: number }[];
            document?: { file_id: string; mime_type?: string; file_size?: number };
          };
          callback_query?: {
            id: string;
            data?: string;
            from?: { username?: string };
            message?: { chat?: { id: number } };
          };
        };
        try {
          update = (await request.json()) as typeof update;
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // 1. Handle inline keyboard button taps (Course -> Class -> Subject -> Semester / Cancel).
        const cb = update.callback_query;
        if (cb) {
          const chatId = cb.message?.chat?.id;
          const parsed = parseCallbackData(cb.data ?? "");
          if (!chatId || !parsed) {
            await answerCallback(transport, cb.id);
            return Response.json({ ok: true });
          }

          const { data: pending } = await supabaseAdmin
            .from("telegram_sessions" as never)
            .select("*")
            .eq("chat_id", chatId)
            .in("status", PENDING_STATUSES)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          const session = pending as TelegramSessionRow | null;
          if (!session) {
            await answerCallback(transport, cb.id, "No active session. Send content to start.");
            return Response.json({ ok: true });
          }

          if (parsed.kind === "cancel") {
            await supabaseAdmin.from("telegram_sessions" as never).update({ status: "cancelled" } as never).eq("id", session.id);
            await answerCallback(transport, cb.id, "Cancelled");
            await reply(transport, chatId, "❌ Cancelled. Send new notes or a photo whenever you're ready.");
            return Response.json({ ok: true });
          }

          const transition = advanceSessionStep(session.status, parsed.value, {
            expectedStep: parsed.step,
            course: session.course,
            hasFile: Boolean(session.file_id),
            collectFiles: true,
          });
          if (!transition) {
            await answerCallback(transport, cb.id, "Please answer the latest prompt.");
            return Response.json({ ok: true });
          }

          await answerCallback(transport, cb.id, parsed.value);
          const { data: updated } = await supabaseAdmin
            .from("telegram_sessions" as never)
            .update(transition.patch as never)
            .eq("id", session.id)
            .select("*")
            .single();

          const nextSession = (updated ?? { ...session, ...transition.patch }) as TelegramSessionRow;

          if (!transition.readyToProcess && isPendingStatus(transition.nextStatus)) {
            const p = promptForStep(transition.nextStatus, {
              course: nextSession.course,
              classLevel: nextSession.class_level,
              subject: nextSession.subject,
              semester: nextSession.semester,
              hasFile: Boolean(nextSession.file_id),
              hasSubstantialText: nextSession.input_text.trim().length >= 60,
            });
            await reply(transport, chatId, p.text, p.replyMarkup);
            return Response.json({ ok: true });
          }

          const { data: school } = await supabaseAdmin.from("schools").select("id, created_by").eq("id", nextSession.school_id).single();
          if (!school) return Response.json({ ok: true });
          await executeSession(transport, supabaseAdmin, nextSession, school.created_by);
          return Response.json({ ok: true });
        }

        // 2. Handle regular messages (commands, step answers, or new content).
        const msg = update.message;
        const chatId = msg?.chat?.id;
        if (!msg || !chatId) return Response.json({ ok: true });

        const text = (msg.text ?? msg.caption ?? "").trim();

        if (/^\/(start|help)\b/.test(text) && !/^\/start\s+\S/.test(text)) {
          await reply(transport, chatId, HELP);
          return Response.json({ ok: true });
        }
        const rawLinkArg = extractRawTelegramLinkArg(text);
        if (rawLinkArg !== null) {
          const clientIp = extractClientIp(request.headers);
          if (!linkGuard.canAttempt(chatId, clientIp)) {
            await reply(transport, chatId, "⏳ Too many failed link attempts. Please wait 15 minutes and try again.");
            return Response.json({ ok: true });
          }

          const linkCode = parseTelegramLinkCommand(text);
          if (!linkCode) {
            linkGuard.recordFailure(chatId, clientIp);
            await reply(
              transport,
              chatId,
              `❌ Invalid link code (at least ${MIN_STRONG_TELEGRAM_CODE_LENGTH} characters required). Ask a school admin to generate a fresh single-use code in ExamForge → School → Telegram bot.`,
            );
            return Response.json({ ok: true });
          }

          const normalisedCode = linkCode.toUpperCase();
          const { data: school } = await supabaseAdmin
            .from("schools")
            .select("id, name, telegram_code")
            .eq("telegram_code", normalisedCode)
            .maybeSingle();
          const matchedCode = String((school as { telegram_code?: string } | null)?.telegram_code ?? "").toUpperCase();
          if (!school || !matchedCode || !safeEqual(matchedCode, normalisedCode)) {
            linkGuard.recordFailure(chatId, clientIp);
            await reply(transport, chatId, "❌ Code not recognised. Check ExamForge → School → Telegram bot.");
            return Response.json({ ok: true });
          }

          const codeMeta = parseTelegramCodeMetadata(matchedCode);
          if (!codeMeta.valid) {
            linkGuard.recordFailure(chatId, clientIp);
            await reply(
              transport,
              chatId,
              "❌ This link code has expired or was already used. Ask a school admin to generate a fresh single-use code in ExamForge → School → Telegram bot.",
            );
            return Response.json({ ok: true });
          }

          // Atomically consume the single-use link code so replays and concurrent requests fail safely.
          const consumedSentinel = generateConsumedTelegramCode();
          const { data: consumedSchool, error: consumeErr } = await supabaseAdmin
            .from("schools")
            .update({ telegram_code: consumedSentinel })
            .eq("id", school.id)
            .eq("telegram_code", matchedCode)
            .select("id, name")
            .maybeSingle();

          if (consumeErr || !consumedSchool) {
            linkGuard.recordFailure(chatId, clientIp);
            await reply(
              transport,
              chatId,
              "❌ This link code was already used. Ask a school admin to generate a fresh single-use code in ExamForge → School → Telegram bot.",
            );
            return Response.json({ ok: true });
          }

          await supabaseAdmin.from("telegram_links").upsert({ chat_id: chatId, school_id: school.id, telegram_username: msg.from?.username ?? "" });
          linkGuard.recordSuccess(chatId);
          await reply(transport, chatId, `✅ Linked to ${school.name}. Send /new (or a photo/PDF) — I'll ask Course, Class, Subject, Semester, and then Upload or Generate by Topic.`);
          return Response.json({ ok: true });
        }

        const { data: linkRow } = await supabaseAdmin.from("telegram_links").select("school_id").eq("chat_id", chatId).maybeSingle();
        if (!linkRow) { await reply(transport, chatId, HELP); return Response.json({ ok: true }); }
        const { data: school } = await supabaseAdmin.from("schools").select("id, created_by").eq("id", linkRow.school_id).single();
        if (!school) return Response.json({ ok: true });

        if (/^\/reset\b/i.test(text)) {
          await supabaseAdmin
            .from("telegram_sessions" as never)
            .update({ status: "cancelled", error_message: "Reset by user" } as never)
            .eq("chat_id", chatId)
            .in("status", [...PENDING_STATUSES, "processing"]);
          await reply(transport, chatId, "🔄 Queue cleared. Send /new, notes, a photo, or a PDF whenever you're ready.", { remove_keyboard: true });
          return Response.json({ ok: true });
        }

        if (isCancelText(text)) {
          await supabaseAdmin
            .from("telegram_sessions" as never)
            .update({ status: "cancelled" } as never)
            .eq("chat_id", chatId)
            .in("status", PENDING_STATUSES);
          await reply(transport, chatId, "❌ Cancelled. Send /new, notes, a photo, or a PDF whenever you're ready.", { remove_keyboard: true });
          return Response.json({ ok: true });
        }

        const fileId = msg.photo?.length
          ? msg.photo[msg.photo.length - 1]?.file_id
          : msg.document && /image|pdf/.test(msg.document.mime_type ?? "")
            ? msg.document.file_id
            : undefined;
        const fileMime = msg.photo?.length ? "image/jpeg" : (msg.document?.mime_type ?? null);
        const isNewCmd = /^\/new\b/i.test(text);

        // Album messages arrive concurrently: the database appends them under a chat lock.
        if (fileId) {
          const parsedUpload = TelegramUploadUpdate.safeParse(update);
          if (!parsedUpload.success) return new Response("Invalid upload", { status: 400 });
          const upload = parsedUpload.data.message;
          const size = upload.photo?.at(-1)?.file_size ?? upload.document?.file_size ?? 0;
          const { data: queued, error } = await supabaseAdmin.rpc("queue_telegram_file", {
            _chat: chatId, _message: upload.message_id, _file: fileId,
            _mime: fileMime ?? "image/jpeg", _size: size, _caption: text, _username: msg.from?.username ?? "",
          });
          if (error) {
            await reply(transport, chatId, `❌ ${error.message}`);
            return Response.json({ ok: true });
          }
          const result = queued as unknown as { session: TelegramSessionRow; count: number; created: boolean; duplicate: boolean };
          if (result.duplicate) return Response.json({ ok: true });
          if (result.created) {
            const p = promptForStep("awaiting_course", { hasFile: true });
            await reply(transport, chatId, `📥 Upload started. Send all images, complete the choices below, then /done.\n\n${p.text}`, p.replyMarkup);
          } else {
            await reply(transport, chatId, `📥 ${result.count} file${result.count === 1 ? "" : "s"} received. ${result.session.status === "awaiting_upload" ? "Send /done when all files have arrived." : "Finish the current Course/Class/Subject choices, then send /done."}`);
          }
          return Response.json({ ok: true });
        }

        if (isUploadDone(text)) {
          const { data: claimed, error } = await supabaseAdmin.rpc("claim_telegram_upload", { _chat: chatId });
          if (error || !claimed) {
            await reply(transport, chatId, "No upload is ready. Finish Course/Class/Subject choices and attach your files first. If already processing, please wait.");
            return Response.json({ ok: true });
          }
          await executeSession(transport, supabaseAdmin, claimed as unknown as TelegramSessionRow, school.created_by);
          return Response.json({ ok: true });
        }

        // If user has a pending step, advance it (files are already queued above).
        if (!isNewCmd && text) {
          const { data: pending } = await supabaseAdmin
            .from("telegram_sessions" as never)
            .select("*")
            .eq("chat_id", chatId)
            .in("status", PENDING_STATUSES)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          const session = pending as TelegramSessionRow | null;
          if (session) {
            if (session.status === "awaiting_upload" && session.file_id) {
              const { error } = await supabaseAdmin.from("telegram_sessions" as never)
                .update({ input_text: [session.input_text, text].filter(Boolean).join("\n") } as never).eq("id", session.id);
              await reply(transport, chatId, error ? "Could not save the extra instructions. Please resend them." : "Instructions added. Send /done when all files have arrived.");
              return Response.json({ ok: true });
            }
            const transition = advanceSessionStep(session.status, text, {
              course: session.course,
              hasFile: Boolean(session.file_id),
              collectFiles: true,
            });
            if (transition) {
              const { data: updated } = await supabaseAdmin
                .from("telegram_sessions" as never)
                .update(transition.patch as never)
                .eq("id", session.id)
                .select("*")
                .single();
              const nextSession = (updated ?? { ...session, ...transition.patch }) as TelegramSessionRow;
              if (!transition.readyToProcess && isPendingStatus(transition.nextStatus)) {
                const p = promptForStep(transition.nextStatus, {
                  course: nextSession.course,
                  classLevel: nextSession.class_level,
                  subject: nextSession.subject,
                  semester: nextSession.semester,
                  hasFile: Boolean(nextSession.file_id),
                  hasSubstantialText: nextSession.input_text.trim().length >= 60,
                });
                await reply(transport, chatId, p.text, p.replyMarkup);
                return Response.json({ ok: true });
              }
              await executeSession(transport, supabaseAdmin, nextSession, school.created_by);
              return Response.json({ ok: true });
            }
          }
        }

        if (!text) {
          await reply(transport, chatId, "Send /new, text, a photo, or a PDF.");
          return Response.json({ ok: true });
        }

        // Start a brand-new session: cancel any older unfinished prompt for this chat, record any initial content, and ask Step 1 (Course).
        await supabaseAdmin
          .from("telegram_sessions" as never)
          .update({ status: "cancelled" } as never)
          .eq("chat_id", chatId)
          .in("status", PENDING_STATUSES);

        const initialText = isNewCmd ? "" : text;
        const { error: insertErr } = await supabaseAdmin.from("telegram_sessions" as never).insert({
          school_id: school.id,
          chat_id: chatId,
          telegram_username: msg.from?.username ?? "",
          status: "awaiting_course",
          input_text: initialText,
          file_id: fileId ?? null,
          file_mime: fileMime,
        } as never);

        if (insertErr) {
          await reply(transport, chatId, `❌ Could not start session: ${insertErr.message}`);
          return Response.json({ ok: true });
        }

        const { data: recentRows } = await supabaseAdmin
          .from("telegram_sessions" as never)
          .select("course, class_level, subject, semester")
          .eq("chat_id", chatId)
          .neq("course", "")
          .neq("subject", "")
          .order("created_at", { ascending: false })
          .limit(20);
        const presets = extractRecentPresets(
          (recentRows ?? []) as Array<{ course?: string | null; class_level?: string | null; subject?: string | null; semester?: string | null }>,
          3,
        );

        const step1 = promptForStep("awaiting_course", { hasFile: Boolean(fileId), presets });
        const intro = fileId ? "📥 File received!" : "📚 Ready!";
        await reply(transport, chatId, `${intro}\n\n${step1.text}`, step1.replyMarkup);
        return Response.json({ ok: true });
      },
    },
  },
});
