import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const Input = z.object({
  content: z.string().min(1),
  options: z.array(z.string()).default([]),
  subject: z.string(),
  classLevel: z.string(),
  marks: z.number(),
});

/** Free solution generator (school's Gemini key) used by the Paper Designer. */
export const solveQuestionFree = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => Input.parse(input))
  .handler(async ({ data }) => {
    const { geminiSolve } = await import("./gemini-solve.server");
    return geminiSolve(data);
  });
