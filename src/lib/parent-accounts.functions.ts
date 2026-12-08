import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const CreateParentInput = z.object({
  schoolId: z.string().uuid(),
  email: z.string().email().max(200),
  password: z.string().min(6).max(128),
  parentName: z.string().max(120).default(""),
  childName: z.string().min(1).max(120),
  assignedClass: z.string().min(1).max(60),
  assignedBoard: z.string().min(1).max(60),
  subjects: z.array(z.string().max(80)).max(20).default(["Mathematics"]),
  signedBy: z.string().max(120).default("Mathematics by Ved Sir"),
  excludeTeacherUsed: z.boolean().default(true),
});

/** Admin-only server function to create a parent login (email + password) with locked class/board. */
export const createParentAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => CreateParentInput.parse(input))
  .handler(async ({ data, context }) => {
    const [{ createParentAccountServer }, { enforceRateLimit }] = await Promise.all([
      import("./parent-accounts.server"),
      import("./rate-limit.server"),
    ]);
    enforceRateLimit(`school:create-parent:${context.userId}`, 30, 10 * 60_000);
    return createParentAccountServer(context.userId, data);
  });
