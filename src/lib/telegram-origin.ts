const PRIVATE_IPV4_RE =
  /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

function isDisallowedWebhookHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!lower) return true;
  if (lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local") || lower.endsWith(".internal")) {
    return true;
  }
  if (PRIVATE_IPV4_RE.test(lower)) return true;
  if (lower === "::1" || lower === "::" || lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) {
    return true;
  }
  if (!lower.includes(".")) return true;
  return false;
}

/**
 * Resolves a trusted public HTTPS application origin strictly from server-side
 * environment variables. Never trusts caller-controlled request headers such as
 * Host or X-Forwarded-Host.
 */
export function resolveTrustedAppOrigin(
  env: Record<string, string | undefined> = process.env,
): string {
  const candidates = [env["APP_URL"], env["PUBLIC_APP_URL"], env["SITE_URL"]];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      continue;
    }
    if (parsed.protocol !== "https:") continue;
    if (parsed.username || parsed.password) continue;
    if (isDisallowedWebhookHost(parsed.hostname)) continue;
    return parsed.origin;
  }
  return "";
}
