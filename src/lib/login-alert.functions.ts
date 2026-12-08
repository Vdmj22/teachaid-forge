import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Sends a login notification email to the signed-in user and their school's active admins. */
export const notifyLogin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [{ getRequest }, { notifyLoginViaEmail }, { enforceRateLimit }] = await Promise.all([
      import("@tanstack/react-start/server"),
      import("./login-alert.server"),
      import("./rate-limit.server"),
    ]);
    enforceRateLimit(`auth:login-alert:${context.userId}`, 10, 10 * 60_000);
    const req = getRequest();
    const userAgent = req?.headers?.get("user-agent") ?? "";
    const claimEmail = typeof context.claims["email"] === "string" ? context.claims["email"] : undefined;
    return notifyLoginViaEmail({
      userId: context.userId,
      claimEmail,
      userAgent,
    });
  });
