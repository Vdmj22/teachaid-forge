import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const Input = z.object({
  content: z.string().min(1).max(20_000),
  options: z.array(z.string().max(2_000)).max(10).default([]),
  subject: z.string().max(120),
  classLevel: z.string().max(60),
  marks: z.number().min(0).max(100),
});

/** Free solution generator (school's Gemini key) used by the Paper Designer. */
export const solveQuestionFree = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => Input.parse(input))
  .handler(async ({ data, context }) => {
    const [{ geminiSolve }, { enforceRateLimit }, { requireActiveStaff }] = await Promise.all([
      import("./gemini-solve.server"),
      import("./rate-limit.server"),
      import("./staff-auth.server"),
    ]);
    await requireActiveStaff(context.userId, "staff");
    enforceRateLimit("ai:solve-free", 60, 10 * 60_000, context.userId);
    return geminiSolve(data);
  });
