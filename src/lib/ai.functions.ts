import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { ExtractedQuestion } from "./types";

const EXTRACTION_RULES = `You are a strict CBSE/ICSE academic question extraction engine.
Rules you must always follow:
- Convert every inline math expression to $...$ and every display expression to $$...$$.
- Always use \\dfrac instead of \\frac.
- For MCQs put every option on its own line; sub-parts (i), (ii), (iii) also go on separate lines.
- Strip original question numbering such as "Q1.", "18.", "(a)" at the start of a question.
- Marks standards: Assertion-Reasoning = 1; MCQ = 1; Short Answer = 2 or 3; Case Study / passage = 4 (bundle every sub-question and internal OR choice into ONE item); Long Answer = 5.
- Describe any geometric figure, circuit diagram or graph in detail in figureDescription (empty string if none).
- Keep internal "OR" choices inside the same question item.
- Infer the chapter/unit name from the syllabus of the given subject and class.`;

const questionItem = {
  type: "object",
  additionalProperties: false,
  required: [
    "content",
    "options",
    "figureDescription",
    "chapter",
    "marks",
    "difficulty",
    "questionType",
  ],
  properties: {
    content: { type: "string" },
    options: { type: "array", items: { type: "string" } },
    figureDescription: { type: "string" },
    chapter: { type: "string" },
    marks: { type: "number" },
    difficulty: { type: "string", enum: ["Easy", "Medium", "Hard"] },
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
  text: z.string().default(""),
  files: z
    .array(z.object({ name: z.string(), mimeType: z.string(), dataUrl: z.string() }))
    .default([]),
  subject: z.string(),
  classLevel: z.string(),
  board: z.string(),
  year: z.string(),
});

export const extractQuestions = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => ExtractInput.parse(input))
  .handler(async ({ data }) => {
    const { callStructured } = await import("./ai-gateway.server");

    const content: Array<Record<string, unknown>> = [
      {
        type: "input_text",
        text: `Subject: ${data.subject}\nClass: ${data.classLevel}\nBoard/Exam: ${data.board}\nDefault year: ${data.year}\n\nExtract every question from the material below.\n\n${data.text}`,
      },
    ];

    for (const file of data.files) {
      if (file.mimeType.startsWith("image/")) {
        content.push({ type: "input_image", image_url: file.dataUrl });
      } else {
        content.push({ type: "input_file", filename: file.name, file_data: file.dataUrl });
      }
    }

    const result = await callStructured<{ questions: ExtractedQuestion[] }>({
      instructions: EXTRACTION_RULES,
      input: [{ role: "user", content }],
      schemaName: "extracted_questions",
      schema: extractionSchema,
    });

    return result.questions ?? [];
  });

const SolutionInput = z.object({
  content: z.string(),
  subject: z.string(),
  classLevel: z.string(),
  marks: z.number(),
});

export const generateSolution = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => SolutionInput.parse(input))
  .handler(async ({ data }) => {
    const { callStructured } = await import("./ai-gateway.server");
    const result = await callStructured<{ solution: string }>({
      instructions: `Write a step-by-step marking-scheme style solution for a ${data.classLevel} ${data.subject} question worth ${data.marks} marks. Use $...$ / $$...$$ LaTeX and \\dfrac. Number each step and end with the final answer.`,
      input: data.content,
      schemaName: "question_solution",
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
  content: z.string(),
  subject: z.string(),
  classLevel: z.string(),
  marks: z.number(),
  chapter: z.string(),
});

export const suggestSimilar = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => SimilarInput.parse(input))
  .handler(async ({ data }) => {
    const { callStructured } = await import("./ai-gateway.server");
    const result = await callStructured<{ questions: ExtractedQuestion[] }>({
      instructions: `${EXTRACTION_RULES}\n\nGenerate exactly 3 NEW practice questions of the same pattern, chapter and marks as the given question. Keep the same difficulty band.`,
      input: `Subject: ${data.subject}\nClass: ${data.classLevel}\nChapter: ${data.chapter}\nMarks: ${data.marks}\n\nReference question:\n${data.content}`,
      schemaName: "similar_questions",
      schema: extractionSchema,
    });
    return result.questions ?? [];
  });

const RefineInput = z.object({ contents: z.array(z.string()) });

export const refineQuestions = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => RefineInput.parse(input))
  .handler(async ({ data }) => {
    const { callStructured } = await import("./ai-gateway.server");
    const result = await callStructured<{ refined: string[] }>({
      instructions: `${EXTRACTION_RULES}\n\nClean up the wording and LaTeX of each given question without changing its meaning. Return the refined text in the same order.`,
      input: JSON.stringify(data.contents),
      schemaName: "refined_questions",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["refined"],
        properties: { refined: { type: "array", items: { type: "string" } } },
      },
    });
    return result.refined ?? [];
  });
