import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { syllabusPromptBlock } from "./syllabus";
import type { ExtractedQuestion } from "./types";

const EXTRACTION_RULES = `You are a strict school and entrance-exam question extraction engine.
Rules you must always follow:
- Convert every inline math expression to $...$ and every display expression to $$...$$.
- Always use \\dfrac instead of \\frac.
- For MCQs put every option on its own line; sub-parts (i), (ii), (iii) also go on separate lines.
- Strip original question numbering such as "Q1.", "18.", "(a)" at the start of a question.
- Marks standards: Assertion-Reasoning = 1; MCQ = 1; Short Answer = 2 or 3; Case Study / passage = 4 (bundle every sub-question and internal OR choice into ONE item); Long Answer = 5.
- Describe any geometric figure, circuit diagram or graph in detail in figureDescription (empty string if none).
- Keep internal "OR" choices inside the same question item.
- Infer the chapter/unit name from the syllabus of the given subject and class.
- Preserve the board/exam (including CUET, JEE, NEET), classLevel, subject and year printed in each question or source. Use the selected defaults only when the source does not specify them. Never invent a year: use an empty string if unknown.
- Retain printed marks for entrance exams. School mark defaults apply only when source marks are absent.
- Preserve supplied answers and solutions in answer and solution; leave empty if none supplied.
- Preserve all four MCQ option texts; never invent missing options.`;

const questionItem = {
  type: "object",
  additionalProperties: false,
  required: [
    "content",
    "options",
    "figureDescription",
    "chapter",
    "topic",
    "marks",
    "difficulty",
    "questionType",
    "board", "classLevel", "subject", "year", "answer", "solution",
  ],
  properties: {
    board: { type: "string" }, classLevel: { type: "string" }, subject: { type: "string" },
    year: { type: "string" }, answer: { type: "string" }, solution: { type: "string" },
    content: { type: "string" },
    options: { type: "array", items: { type: "string" } },
    figureDescription: { type: "string" },
    chapter: { type: "string" },
    topic: { type: "string" },
    marks: { type: "number" },
    difficulty: { type: "string", enum: ["Easy", "Medium", "Hard", "HOTS"] },
    questionType: {
      type: "string",
      enum: [
        "MCQ",
        "Assertion-Reasoning",
        "Short Answer",
        "Long Answer",
        "Case Study",
        "Fill in the Blanks",
        "True/False",
      ],
    },
  },
};

const extractionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["questions"],
  properties: { questions: { type: "array", items: questionItem } },
};

const ExtractInput = z.object({
  text: z.string().max(100_000).default(""),
  files: z
    .array(z.object({ name: z.string().max(255), mimeType: z.string().max(100), dataUrl: z.string().max(15_000_000) }))
    .max(10)
    .default([]),
  subject: z.string().max(120),
  classLevel: z.string().max(60),
  board: z.string().max(60),
  year: z.string().max(40),
  syllabusPrompt: z.string().max(12_000).optional(),
});

export const extractQuestions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ExtractInput.parse(input))
  .handler(async ({ data, context }) => {
    const [{ generateStructured, AiServiceError }, { enforceRateLimit }] = await Promise.all([
      import("./ai.server"),
      import("./rate-limit.server"),
    ]);
    try {
      enforceRateLimit("ai:extract", 25, 10 * 60_000, context.userId);
      const taxonomyBlock =
        data.syllabusPrompt?.trim() || syllabusPromptBlock(data.board, data.classLevel, data.subject);
      const result = await generateStructured<{ questions: ExtractedQuestion[] }>({
        instruction: EXTRACTION_RULES,
        prompt: `Subject: ${data.subject}\nClass: ${data.classLevel}\nBoard/Exam: ${data.board}\nDefault year: ${data.year}${taxonomyBlock ? `\n\n${taxonomyBlock}` : ""}\n\nExtract every question from the supplied material.\n\n${data.text}`,
        files: data.files,
        schema: extractionSchema,
      });

      return { questions: result.questions ?? [], error: null, retryAfterSeconds: null };
    } catch (error) {
      if (error instanceof AiServiceError) {
        return {
          questions: [] as ExtractedQuestion[],
          error: error.message,
          retryAfterSeconds: error.retryAfterSeconds ?? null,
        };
      }
      const retry = (error as { retryAfterSeconds?: number } | null)?.retryAfterSeconds ?? null;
      return {
        questions: [] as ExtractedQuestion[],
        error: retry && error instanceof Error ? error.message : "Question extraction could not be completed. Please try again.",
        retryAfterSeconds: retry,
      };
    }
  });

const SolutionInput = z.object({
  content: z.string().min(1).max(20_000),
  subject: z.string().max(120),
  classLevel: z.string().max(60),
  marks: z.number().min(0).max(100),
});

export const generateSolution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SolutionInput.parse(input))
  .handler(async ({ data, context }) => {
    const [{ generateStructured }, { enforceRateLimit }] = await Promise.all([
      import("./ai.server"),
      import("./rate-limit.server"),
    ]);
    enforceRateLimit("ai:solution", 40, 10 * 60_000, context.userId);
    const result = await generateStructured<{ solution: string }>({
      instruction: `Write a step-by-step marking-scheme style solution for a ${data.classLevel} ${data.subject} question worth ${data.marks} marks. Use $...$ / $$...$$ LaTeX and \\dfrac. Number each step and end with the final answer.`,
      prompt: data.content,
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["solution"],
        properties: { solution: { type: "string" } },
      },
    });
    return result.solution;
  });

const SimilarInput = z.object({
  content: z.string().min(1).max(20_000),
  subject: z.string().max(120),
  classLevel: z.string().max(60),
  marks: z.number().min(0).max(100),
  chapter: z.string().max(200),
});

export const suggestSimilar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SimilarInput.parse(input))
  .handler(async ({ data, context }) => {
    const [{ generateStructured }, { enforceRateLimit }] = await Promise.all([
      import("./ai.server"),
      import("./rate-limit.server"),
    ]);
    enforceRateLimit("ai:similar", 25, 10 * 60_000, context.userId);
    const result = await generateStructured<{ questions: ExtractedQuestion[] }>({
      instruction: `${EXTRACTION_RULES}\n\nGenerate exactly 3 NEW practice questions of the same pattern, chapter and marks as the given question. Keep the same difficulty band.`,
      prompt: `Subject: ${data.subject}\nClass: ${data.classLevel}\nChapter: ${data.chapter}\nMarks: ${data.marks}\n\nReference question:\n${data.content}`,
      schema: extractionSchema,
    });
    return result.questions ?? [];
  });

const RefineInput = z.object({ contents: z.array(z.string().max(20_000)).max(100) });

export const refineQuestions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => RefineInput.parse(input))
  .handler(async ({ data, context }) => {
    const [{ generateStructured }, { enforceRateLimit }] = await Promise.all([
      import("./ai.server"),
      import("./rate-limit.server"),
    ]);
    enforceRateLimit("ai:refine", 25, 10 * 60_000, context.userId);
    const result = await generateStructured<{ refined: string[] }>({
      instruction: `${EXTRACTION_RULES}\n\nClean up the wording and LaTeX of each given question without changing its meaning. Return the refined text in the same order.`,
      prompt: JSON.stringify(data.contents),
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["refined"],
        properties: { refined: { type: "array", items: { type: "string" } } },
      },
    });
    return result.refined ?? [];
  });

const DiagramInput = z.object({
  content: z.string().min(1).max(20_000),
  figureDescription: z.string().min(1).max(10_000),
});

export const generateQuestionDiagram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => DiagramInput.parse(input))
  .handler(async ({ data, context }) => {
    const [{ generateDiagram }, { enforceRateLimit }] = await Promise.all([
      import("./ai.server"),
      import("./rate-limit.server"),
    ]);
    enforceRateLimit("ai:diagram", 30, 10 * 60_000, context.userId);
    return generateDiagram(data.figureDescription, data.content);
  });
