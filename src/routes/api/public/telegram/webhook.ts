import { createFileRoute } from "@tanstack/react-router";
import { createHash, timingSafeEqual } from "crypto";
import { svgToDataUrl } from "@/lib/figure-roundtrip";
import { normaliseMcqAnswer, normaliseText } from "@/lib/qbank";
import { BOARDS, normaliseBoard } from "@/lib/types";
import { similarity } from "@/lib/similarity";
import { chaptersFor, matchChapter, normaliseClass, type Chapter } from "@/lib/syllabus";
import { parseTelegramExtraction, TELEGRAM_EXTRACTION_RULES, TELEGRAM_GENERATION_CONFIG } from "@/lib/telegram-extraction";

const GATEWAY = "https://connector-gateway.lovable.dev/telegram";
const TYPES = ["MCQ", "Assertion-Reasoning", "Short Answer", "Long Answer", "Case Study", "Fill in the Blanks", "True/False"];
const MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024;
const GEMINI_TOTAL_BUDGET_MS = 50_000;

function secretFor(key: string) {
  return createHash("sha256").update(`telegram-webhook:${key}`).digest("base64url");
}
function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function headers() {
  return {
    Authorization: `Bearer ${process.env["LOVABLE_API_KEY"]}`,
    "X-Connection-Api-Key": process.env["TELEGRAM_API_KEY"]!,
    "Content-Type": "application/json",
  };
}
async function reply(chatId: number, text: string) {
  await fetch(`${GATEWAY}/sendMessage`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000) }),
  }).catch(() => undefined);
}
async function downloadPhoto(fileId: string): Promise<{ mime: string; b64: string }> {
  const r = await fetch(`${GATEWAY}/getFile`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ file_id: fileId }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error("Could not fetch the file metadata from Telegram.");
  const j = (await r.json()) as { result?: { file_path?: string; file_size?: number } };
  const path = j.result?.file_path;
  if (!path) throw new Error("Could not fetch the photo from Telegram.");
  if (j.result?.file_size && j.result.file_size > MAX_DOWNLOAD_BYTES) {
    throw new Error("That file is too large (max 15 MB). Please send a smaller file or split the PDF.");
  }
  const f = await fetch(`${GATEWAY}/file/${path}`, {
    headers: headers(),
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
  const mime = path.endsWith(".png") ? "image/png" : path.endsWith(".pdf") ? "application/pdf" : "image/jpeg";
  return { mime, b64: buf.toString("base64") };
}

const PROMPT = `You are a school and entrance-exam question-bank editor. From the teacher's content (text and/or photo), produce exam questions.
${TELEGRAM_EXTRACTION_RULES}
Rules: Use LaTeX in $...$ for all math. Strip original question numbers. MCQ: exactly 4 options without "(a)" prefixes.
Marks: retain marks printed in the source or specified by the teacher (including CUET/JEE/NEET). Only when absent use school defaults: MCQ/Assertion-Reasoning/Fill/True-False=1, Short Answer=2 or 3, Case Study=4, Long Answer=5.
questionType must be one of: ${TYPES.join(", ")}. difficulty: Easy, Medium or Hard.
If a question needs a figure (geometry, graphs, circuits, diagrams), set figureDescription and put a complete, clean, black-on-white printable <svg> (viewBox set, labelled points, no external refs) in "svg"; else empty strings.
If the teacher only gives notes/topic, generate fresh, varied questions from them. If the teacher's message says a number of questions, follow it.
Infer subject (e.g. Mathematics), classLevel (e.g. "Class 10"), board/exam (${BOARDS.join(", ")}; default CBSE only if neither source nor caption identifies the exam). Preserve exam, class, subject and year for each question; do not relabel CUET/JEE/NEET as CBSE.
Return JSON only: {"subject":"","classLevel":"","board":"","sourceQuestionCount":null,"questions":[{"board":"","subject":"","classLevel":"","content":"","options":[],"questionType":"","marks":1,"difficulty":"","chapter":"","topic":"","year":"","answer":"","solution":"","figureDescription":"","svg":""}]}`;

async function gemini(text: string, img?: { mime: string; b64: string }) {
  const key = process.env["GEMINI_API_KEY_NEW"] || process.env["GEMINI_API_KEY"];
  if (!key) throw new Error("Gemini key is not set up yet in ExamForge.");
  const parts: unknown[] = [{ text: `${PROMPT}\n\nTeacher content:\n${text || "(see attached photo)"}` }];
  if (img) parts.push({ inline_data: { mime_type: img.mime, data: img.b64 } });
  const body = JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: TELEGRAM_GENERATION_CONFIG });
  let lastErr = "Gemini request failed.";
  const deadline = Date.now() + GEMINI_TOTAL_BUDGET_MS;
  for (const model of ["gemini-3-flash-preview", "gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.1-flash-lite"]) {
    const remaining = deadline - Date.now();
    if (remaining < 5_000) break;
    let r: Response;
    try {
      // Bound total wait inside the webhook so Telegram does not time out and retry.
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(Math.min(35_000, remaining)),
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
2) Then send notes, a question list, or a photo of a paper (add a caption like "Class 10 Maths, 10 questions").
I'll create CBSE-style questions with diagrams and save them to your Question Bank.`;

export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const tg = process.env["TELEGRAM_API_KEY"];
        if (!tg) return new Response("Not configured", { status: 500 });
        if (!safeEqual(request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "", secretFor(tg))) {
          return new Response("Unauthorized", { status: 401 });
        }
        let update: {
          message?: { chat?: { id: number }; from?: { username?: string }; text?: string; caption?: string; photo?: { file_id: string }[]; document?: { file_id: string; mime_type?: string } };
        };
        try {
          update = (await request.json()) as typeof update;
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }
        const msg = update.message;
        const chatId = msg?.chat?.id;
        if (!msg || !chatId) return Response.json({ ok: true });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const text = (msg.text ?? msg.caption ?? "").trim();

        if (/^\/(start|help)\b/.test(text) && !/^\/start\s+\S/.test(text)) {
          await reply(chatId, HELP);
          return Response.json({ ok: true });
        }
        const link = text.match(/^\/(?:link|start)\s+([A-Za-z0-9]{4,12})/);
        const linkCode = link?.[1];
        if (linkCode) {
          const { data: school } = await supabaseAdmin.from("schools").select("id, name").eq("telegram_code", linkCode.toUpperCase()).maybeSingle();
          if (!school) { await reply(chatId, "❌ Code not recognised. Check ExamForge → School → Telegram bot."); return Response.json({ ok: true }); }
          await supabaseAdmin.from("telegram_links").upsert({ chat_id: chatId, school_id: school.id, telegram_username: msg.from?.username ?? "" });
          await reply(chatId, `✅ Linked to ${school.name}. Now send notes or a photo.`);
          return Response.json({ ok: true });
        }

        const { data: linkRow } = await supabaseAdmin.from("telegram_links").select("school_id").eq("chat_id", chatId).maybeSingle();
        if (!linkRow) { await reply(chatId, HELP); return Response.json({ ok: true }); }
        const { data: school } = await supabaseAdmin.from("schools").select("id, created_by").eq("id", linkRow.school_id).single();
        if (!school) return Response.json({ ok: true });

        await reply(chatId, "⏳ Working on it…");
        try {
          const fileId = msg.photo?.length ? msg.photo[msg.photo.length - 1]?.file_id : msg.document && /image|pdf/.test(msg.document.mime_type ?? "") ? msg.document.file_id : undefined;
          const img = fileId ? await downloadPhoto(fileId) : undefined;
          if (!img && !text) { await reply(chatId, "Send text or a photo."); return Response.json({ ok: true }); }
          const out = await gemini(text, img);
          const now = new Date();
          const batch = `telegram-${now.toISOString()}`;

          const subjects = Array.from(
            new Set(out.questions.map((q) => q.subject || out.subject || "Mathematics").filter(Boolean)),
          );
          let existingQuery = supabaseAdmin.from("questions").select("content").eq("school_id", school.id);
          if (subjects.length > 0 && subjects.length <= 5) {
            existingQuery = existingQuery.in("subject", subjects);
          }
          const [{ data: existing }, { data: customRows }] = await Promise.all([
            existingQuery.limit(5000),
            supabaseAdmin.from("syllabus_chapters").select("*").eq("school_id", school.id),
          ]);

          const customChapters: Chapter[] = (customRows ?? []).map((r) => ({
            key: `custom-${r.id}`,
            board: r.board,
            classLevel: r.class_level,
            subject: r.subject,
            session: r.session,
            number: r.number,
            name: r.name,
            topics: r.topics ?? [],
            custom: true,
          }));

          const pool = (existing ?? []).map((e: { content: string }) => e.content);
          const seen = new Set(pool.map((c) => normaliseText(c)));
          let skipped = 0;
          const skippedTitles: string[] = [];
          const fresh = out.questions.filter((q) => {
            if (!q.content?.trim()) return false;
            const k = normaliseText(q.content);
            // Skip exact copies and near-copies (same question, slightly reworded).
            if (seen.has(k) || pool.some((c) => similarity(c, q.content) >= 0.7)) { skipped++; skippedTitles.push(q.content.slice(0, 60)); return false; }
            seen.add(k); pool.push(q.content); return true;
          });
          if (!fresh.length && skipped) { await reply(chatId, `ℹ️ All ${skipped} questions are already in your Question Bank. Nothing new saved.\n\n${skippedTitles.slice(0, 10).map((t, i) => `${i + 1}. ${t}`).join("\n")}`); return Response.json({ ok: true }); }
          const rows = fresh.map((q) => {
            const svg = ((q.svg ?? "").match(/<svg\b[\s\S]*?<\/svg>/i)?.[0] ?? "").trim();
            const okSvg = svg.startsWith("<svg") && svg.length < 60000;
            const board = normaliseBoard(q.board, out.board);
            const subject = q.subject || out.subject || "Mathematics";
            const classLevel = normaliseClass(q.classLevel || out.classLevel || "Class 10");
            const matched = matchChapter(q.chapter ?? "", null, chaptersFor(board, classLevel, subject, customChapters));
            return {
              school_id: school.id,
              created_by: school.created_by,
              content: q.content,
              options: Array.isArray(q.options) ? q.options : [],
              question_type: TYPES.includes(q.questionType) ? q.questionType : "Short Answer",
              marks: Math.max(1, Math.round(Number(q.marks) || 1)),
              difficulty: ["Easy", "Medium", "Hard"].includes(q.difficulty) ? q.difficulty : "Medium",
              subject,
              class_level: classLevel,
              board,
              chapter: matched?.name ?? (q.chapter ?? ""),
              chapter_key: matched?.key ?? "",
              topic: q.topic ?? "",
              year: q.year ?? "",
              answer: normaliseMcqAnswer(q.answer, q.options) || null,
              solution: q.solution || null,
              figure_description: q.figureDescription ?? "",
              diagram_data_url: okSvg ? svgToDataUrl(svg) : null,
              diagram_mime_type: okSvg ? "image/svg+xml" : null,
              source: "Telegram",
              import_batch: batch,
              tags: ["telegram"],
            };
          });
          if (!rows.length) throw new Error("No questions could be created from this message.");
          const { error } = await supabaseAdmin.from("questions").insert(rows as never);
          if (error) throw new Error(error.message);
          const diagrams = rows.filter((r) => r.diagram_data_url).length;
          const missing = rows.filter((r) => r.figure_description && !r.diagram_data_url).length;
          const lines = rows.slice(0, 15).map((r, i) => `${i + 1}. [${r.marks}m ${r.question_type}${r.diagram_data_url ? " 📐" : ""}] ${r.content.slice(0, 70)}`);
          await reply(chatId,
            `✅ Saved ${rows.length} questions${skipped ? `, ${skipped} skipped (already in bank)` : ""}${out.sourceQuestionCount ? ` (found ${out.sourceQuestionCount} in source)` : ""}\n${out.board || "CBSE"} · ${out.classLevel} · ${out.subject}\n🕒 ${now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}\n📐 Diagrams: ${diagrams}${missing ? ` · ⚠️ ${missing} need a figure` : ""}\n\n${lines.join("\n")}${rows.length > 15 ? `\n…and ${rows.length - 15} more` : ""}\n\nCheck them in Question Bank (filter: Source = Telegram).${skippedTitles.length ? `\n\nSkipped (already in bank):\n${skippedTitles.slice(0, 10).map((t, i) => `${i + 1}. ${t}`).join("\n")}` : ""}`);
        } catch (e) {
          await reply(chatId, `❌ Error: ${e instanceof Error ? e.message : "unknown"}`);
        }
        return Response.json({ ok: true });
      },
    },
  },
});
