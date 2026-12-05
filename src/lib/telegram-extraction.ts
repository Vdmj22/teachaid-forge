import { z } from "zod";
import { normaliseBoard } from "./types";

// Leave room for all 33 questions, their solutions and SVG figures, not a ten-question sample.
export const TELEGRAM_GENERATION_CONFIG = {
  responseMimeType: "application/json",
  temperature: 0.4,
  maxOutputTokens: 32768,
};

export const TELEGRAM_EXTRACTION_RULES = `Transform the questions in the teacher's PDF, image or pasted paper into structured digital practice questions for the source board/exam. Rephrase each one slightly so it is a fresh practice item, never reciting verbatim book or website text. Cover EVERY question from first to last, in source order. Never return a sample or stop at 10. A paper containing 33 main questions must return all 33. Keep subparts and internal choices inside their parent question. Digitize each problem as a clean exam practice item in your own standard exam wording (keep the same physics/maths, numbers and options; do not copy publisher headers, coaching names or long verbatim passages). Count all main questions in the source first and return that count as sourceQuestionCount. A caption asking for fewer questions does not limit extraction of an attached paper. Only generate fresh questions when the teacher supplies notes or a topic rather than existing questions; set sourceQuestionCount to null in that case. MCQ answer must be exactly (a), (b), (c) or (d), not the option text. ALWAYS solve every question yourself, even when the source has no answer key: put a complete step-by-step marking-scheme solution for the source exam in solution (numbered steps, formulas, substitutions, units, ending with the final answer; for MCQs give the correct letter and a one-line reason; for derivations/theory give the key points). Never leave solution empty. Also fill answer with the final answer. For each question set year to the exam year printed for it or on the paper (e.g. "2023"; several years comma-separated), else an empty string. Return complete JSON; do not truncate solutions or questions.`;

const str = z.union([z.string(), z.number()]).nullish().transform((v) => (v == null ? "" : String(v).trim()));
const questionSchema = z.object({
  content: z.string().trim().min(1),
  options: z.array(z.union([z.string(), z.number()]).transform(String)).nullish().transform((v) => v ?? []),
  questionType: str, marks: z.coerce.number().catch(1), difficulty: str,
  board: str, subject: str, classLevel: str, chapter: str, topic: str, answer: str, year: str, solution: str, figureDescription: str, svg: str,
});
type ExtractedQuestion = z.infer<typeof questionSchema>;

const outputSchema = z.object({
  subject: str, classLevel: str, board: str,
  sourceQuestionCount: z.coerce.number().int().positive().nullish().catch(null).transform((v) => v ?? null),
  questions: z.array(z.unknown()),
});

export function parseTelegramExtraction(raw: string, finishReason?: string) {
  if (finishReason === "RECITATION") {
    throw new Error("Gemini blocked this page as copyrighted text. No questions saved. Please try a clearer photo or a smaller part.");
  }
  if (finishReason && finishReason !== "STOP") {
    throw new Error("Gemini could not finish the full paper. No questions saved. Please resend the PDF in smaller parts.");
  }
  let json: unknown;
  const text = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  try { json = JSON.parse(text); }
  catch {
    // Gemini sometimes leaves LaTeX backslashes (\lambda, \alpha) unescaped.
    try { json = JSON.parse(text.replace(/\\(?!["\\/bfnrtu])/g, "\\\\")); }
    catch { json = undefined; }
  }
  if (Array.isArray(json)) json = { subject: "", classLevel: "", board: "", sourceQuestionCount: null, questions: json };
  if (json === undefined) { throw new Error("Gemini returned an incomplete paper. No questions saved. Please resend the PDF in smaller parts."); }
  const result = outputSchema.safeParse(json);
  if (!result.success) throw new Error("Gemini returned invalid question data. No questions saved. Please try again.");
  // One odd question (e.g. marks as "2") must not throw away the whole paper.
  const questions = result.data.questions
    .map((q) => questionSchema.safeParse(q))
    .filter((r): r is { success: true; data: ExtractedQuestion } => r.success)
    .map((r) => r.data);
  if (!questions.length) throw new Error("Gemini returned invalid question data. No questions saved. Please try again.");
  const out = { ...result.data, board: normaliseBoard(result.data.board, "CBSE"), questions: questions.map((q) => ({ ...q, board: normaliseBoard(q.board, normaliseBoard(result.data.board, "CBSE")) })) };
  if (out.sourceQuestionCount !== null && out.questions.length !== out.sourceQuestionCount) {
    throw new Error(`Only ${out.questions.length} of ${out.sourceQuestionCount} questions were extracted. No questions saved. Please resend the PDF in smaller parts.`);
  }
  return out;
}