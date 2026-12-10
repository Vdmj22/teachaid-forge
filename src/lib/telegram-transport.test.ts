import { afterEach, describe, expect, it } from "vitest";
import { resolveTelegramTransport, webhookSecretFor } from "./telegram-transport.server";

const ENV_KEYS = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_API_KEY", "LOVABLE_API_KEY", "TELEGRAM_WEBHOOK_SECRET"] as const;
const ORIGINAL: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (ORIGINAL[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL[key];
  }
});

describe("telegram transport resolution", () => {
  it("returns null when no bot credentials are configured", () => {
    delete process.env["TELEGRAM_BOT_TOKEN"];
    delete process.env["TELEGRAM_API_KEY"];
    delete process.env["LOVABLE_API_KEY"];
    expect(resolveTelegramTransport()).toBeNull();
  });

  it("prefers direct TELEGRAM_BOT_TOKEN over legacy Lovable gateway credentials", () => {
    process.env["TELEGRAM_BOT_TOKEN"] = "123456:DIRECT_TOKEN";
    process.env["TELEGRAM_API_KEY"] = "old-key";
    process.env["LOVABLE_API_KEY"] = "lovable-key";

    const transport = resolveTelegramTransport();
    expect(transport?.mode).toBe("direct");
    expect(transport?.apiUrl("getMe")).toBe("https://api.telegram.org/bot123456:DIRECT_TOKEN/getMe");
    expect(transport?.fileUrl("photos/p.jpg")).toBe("https://api.telegram.org/file/bot123456:DIRECT_TOKEN/photos/p.jpg");
    expect(transport?.headers()).toEqual({ "Content-Type": "application/json" });
  });

  it("falls back to legacy gateway when direct TELEGRAM_BOT_TOKEN is absent", () => {
    delete process.env["TELEGRAM_BOT_TOKEN"];
    process.env["TELEGRAM_API_KEY"] = "old-key";
    process.env["LOVABLE_API_KEY"] = "lovable-key";

    const transport = resolveTelegramTransport();
    expect(transport?.mode).toBe("lovable");
    expect(transport?.apiUrl("getMe")).toContain("connector-gateway.lovable.dev/telegram/getMe");
  });

  it("derives deterministic webhook secrets and honors explicit override", () => {
    delete process.env["TELEGRAM_WEBHOOK_SECRET"];
    const first = webhookSecretFor("token-a");
    const second = webhookSecretFor("token-a");
    const other = webhookSecretFor("token-b");
    expect(first).toBe(second);
    expect(first).not.toBe(other);

    process.env["TELEGRAM_WEBHOOK_SECRET"] = "custom-secret";
    expect(webhookSecretFor("token-a")).toBe("custom-secret");
  });
});
