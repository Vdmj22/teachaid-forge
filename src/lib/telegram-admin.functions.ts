import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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

function resolveAppOrigin(): string {
  const fromEnv = process.env["APP_URL"]?.trim();
  if (fromEnv && /^https?:\/\//i.test(fromEnv)) {
    return fromEnv.replace(/\/+$/, "");
  }
  const req = getRequest();
  if (req) {
    const proto = (req.headers.get("x-forwarded-proto") || "https").split(",")[0]!.trim();
    const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0]!.trim();
    if (host && /^[a-zA-Z0-9.:-]+$/.test(host)) {
      return `${proto === "http" ? "http" : "https"}://${host}`;
    }
  }
  return "";
}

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

  if (memberErr || !membership) {
    throw new Error("Only active school members can access Telegram bot status.");
  }
  if (requireAdmin && membership.role !== "admin") {
    throw new Error("Only school admins can update Telegram webhook settings.");
  }

  const origin = resolveAppOrigin();
  const expectedWebhookUrl = origin ? `${origin}/api/public/telegram/webhook` : "/api/public/telegram/webhook";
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
        expectedWebhookUrl,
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
    fetch(transport.apiUrl("getWebhookInfo"), {
      method: "POST",
      headers: transport.headers(),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null),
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

  const webhookUrl = whJson?.result?.url?.trim() || null;
  return {
    transport,
    status: {
      configured: true,
      mode: transport.mode,
      botUsername: meJson?.result?.username ?? null,
      botFirstName: meJson?.result?.first_name ?? null,
      webhookUrl,
      expectedWebhookUrl,
      webhookMatchesApp: Boolean(webhookUrl && origin && webhookUrl === expectedWebhookUrl),
      lastErrorMessage: whJson?.result?.last_error_message ?? null,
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
    if (!/^https:\/\//i.test(status.expectedWebhookUrl)) {
      throw new Error(
        "Telegram requires a public HTTPS app URL to register a webhook. Open your published/HTTPS app URL and try again.",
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
