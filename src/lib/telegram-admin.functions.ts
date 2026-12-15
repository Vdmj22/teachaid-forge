import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveTrustedAppOrigin } from "./telegram-origin";

export interface TelegramBotStatus {
  configured: boolean;
  mode: "direct" | "lovable" | "none";
  botUsername: string | null;
  botFirstName: string | null;
  webhookUrl: string | null;
  expectedWebhookUrl: string;
  webhookMatchesApp: boolean;
  lastErrorMessage: string | null;
}

const SchoolInput = z.object({
  schoolId: z.string().min(1).max(120),
});

async function fetchTelegramStatus(schoolId: string, userId: string, requireAdmin: boolean): Promise<{
  status: TelegramBotStatus;
  transport: Awaited<ReturnType<(typeof import("./telegram-transport.server"))["resolveTelegramTransport"]>>;
}> {
  const [{ supabaseAdmin }, { resolveTelegramTransport }] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./telegram-transport.server"),
  ]);

  const { data: membership, error: memberErr } = await supabaseAdmin
    .from("school_members")
    .select("role, status")
    .eq("school_id", schoolId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (memberErr || !membership || (membership.role !== "admin" && membership.role !== "teacher")) {
    throw new Error("Only active school staff can access Telegram bot status.");
  }
  const isAdmin = membership.role === "admin";
  if (requireAdmin && !isAdmin) {
    throw new Error("Only school admins can update Telegram webhook settings.");
  }

  const origin = resolveTrustedAppOrigin();
  const expectedWebhookUrl = origin ? `${origin}/api/public/telegram/webhook` : "";
  const transport = resolveTelegramTransport();

  if (!transport) {
    return {
      transport: null,
      status: {
        configured: false,
        mode: "none",
        botUsername: null,
        botFirstName: null,
        webhookUrl: null,
        expectedWebhookUrl: isAdmin ? expectedWebhookUrl : "",
        webhookMatchesApp: false,
        lastErrorMessage: null,
      },
    };
  }

  const [meRes, whRes] = await Promise.all([
    fetch(transport.apiUrl("getMe"), {
      method: "POST",
      headers: transport.headers(),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null),
    isAdmin
      ? fetch(transport.apiUrl("getWebhookInfo"), {
          method: "POST",
          headers: transport.headers(),
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const meJson = meRes?.ok
    ? ((await meRes.json().catch(() => null)) as {
        ok?: boolean;
        result?: { username?: string; first_name?: string };
      } | null)
    : null;
  const whJson = whRes?.ok
    ? ((await whRes.json().catch(() => null)) as {
        ok?: boolean;
        result?: { url?: string; last_error_message?: string };
      } | null)
    : null;

  const webhookUrl = isAdmin ? (whJson?.result?.url?.trim() || null) : null;
  return {
    transport,
    status: {
      configured: true,
      mode: transport.mode,
      botUsername: meJson?.result?.username ?? null,
      botFirstName: meJson?.result?.first_name ?? null,
      webhookUrl,
      expectedWebhookUrl: isAdmin ? expectedWebhookUrl : "",
      webhookMatchesApp: Boolean(isAdmin && webhookUrl && origin && webhookUrl === expectedWebhookUrl),
      lastErrorMessage: isAdmin ? (whJson?.result?.last_error_message ?? null) : null,
    },
  };
}

export const getTelegramBotStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SchoolInput.parse(input))
  .handler(async ({ data, context }) => {
    const { status } = await fetchTelegramStatus(data.schoolId, context.userId, false);
    return status;
  });

export const connectTelegramWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SchoolInput.parse(input))
  .handler(async ({ data, context }) => {
    const { status, transport } = await fetchTelegramStatus(data.schoolId, context.userId, true);
    if (!transport) {
      throw new Error(
        "No Telegram bot token is configured on this server. Add TELEGRAM_BOT_TOKEN (from @BotFather) in Settings → Secrets first.",
      );
    }
    const trustedOrigin = resolveTrustedAppOrigin();
    if (!trustedOrigin || !status.expectedWebhookUrl.startsWith(`${trustedOrigin}/`)) {
      throw new Error(
        "APP_URL must be set to a valid public HTTPS origin in server environment variables before connecting the Telegram webhook.",
      );
    }

    const { webhookSecretFor } = await import("./telegram-transport.server");
    const res = await fetch(transport.apiUrl("setWebhook"), {
      method: "POST",
      headers: transport.headers(),
      body: JSON.stringify({
        url: status.expectedWebhookUrl,
        secret_token: webhookSecretFor(transport.token),
        allowed_updates: ["message", "callback_query"],
      }),
      signal: AbortSignal.timeout(12_000),
    });

    const payload = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (!res.ok || !payload?.ok) {
      throw new Error(payload?.description || "Telegram rejected the webhook registration.");
    }

    const refreshed = await fetchTelegramStatus(data.schoolId, context.userId, true);
    return refreshed.status;
  });

export const rotateTelegramLinkCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SchoolInput.parse(input))
  .handler(async ({ data, context }) => {
    const [{ supabaseAdmin }, { generateStrongTelegramCode }, { enforceRateLimit }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./telegram-link-code"),
      import("./rate-limit.server"),
    ]);

    const { data: membership, error: memberErr } = await supabaseAdmin
      .from("school_members")
      .select("role, status")
      .eq("school_id", data.schoolId)
      .eq("user_id", context.userId)
      .eq("status", "active")
      .maybeSingle();

    if (memberErr || !membership || membership.role !== "admin") {
      throw new Error("Only active school admins can rotate the Telegram linking code.");
    }

    enforceRateLimit("telegram:rotate-code", 10, 10 * 60_000, context.userId);
    const nextCode = generateStrongTelegramCode();
    const { error: updateErr } = await supabaseAdmin
      .from("schools")
      .update({ telegram_code: nextCode })
      .eq("id", data.schoolId);

    if (updateErr) {
      throw new Error("Could not rotate Telegram link code. Please try again.");
    }
    return { code: nextCode };
  });
