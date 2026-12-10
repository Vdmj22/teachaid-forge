import { createHash } from "crypto";

const LOVABLE_GATEWAY = "https://connector-gateway.lovable.dev/telegram";
const TELEGRAM_API = "https://api.telegram.org";

export interface TelegramTransport {
  mode: "direct" | "lovable";
  token: string;
  apiUrl: (method: string) => string;
  fileUrl: (filePath: string) => string;
  headers: () => Record<string, string>;
}

/**
 * Resolves Telegram API transport on the server.
 * Prefers a direct BotFather token (`TELEGRAM_BOT_TOKEN`) against api.telegram.org,
 * falling back to the legacy Lovable gateway (`TELEGRAM_API_KEY` + `LOVABLE_API_KEY`).
 */
export function resolveTelegramTransport(): TelegramTransport | null {
  const directToken = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  if (directToken) {
    return {
      mode: "direct",
      token: directToken,
      apiUrl: (method) => `${TELEGRAM_API}/bot${directToken}/${method}`,
      fileUrl: (filePath) => `${TELEGRAM_API}/file/bot${directToken}/${filePath}`,
      headers: () => ({ "Content-Type": "application/json" }),
    };
  }

  const legacyKey = process.env["TELEGRAM_API_KEY"]?.trim();
  const lovableKey = process.env["LOVABLE_API_KEY"]?.trim();
  if (legacyKey && lovableKey) {
    return {
      mode: "lovable",
      token: legacyKey,
      apiUrl: (method) => `${LOVABLE_GATEWAY}/${method}`,
      fileUrl: (filePath) => `${LOVABLE_GATEWAY}/file/${filePath}`,
      headers: () => ({
        Authorization: `Bearer ${lovableKey}`,
        "X-Connection-Api-Key": legacyKey,
        "Content-Type": "application/json",
      }),
    };
  }

  return null;
}

export function webhookSecretFor(token: string): string {
  return (
    process.env["TELEGRAM_WEBHOOK_SECRET"]?.trim() ||
    createHash("sha256").update(`telegram-webhook:${token}`).digest("base64url")
  );
}
