/**
 * Returns configured Gemini API keys in priority order.
 * Prefers GEMINI_API_KEY_NEW (school replacement key) before GEMINI_API_KEY,
 * and allows callers to fall back to the other key if one is invalid/expired.
 */
export function getGeminiApiKeys(): string[] {
  const candidates = [process.env["GEMINI_API_KEY_NEW"], process.env["GEMINI_API_KEY"]];
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    keys.push(trimmed);
  }
  return keys;
}

export function isInvalidKeyError(msg: string): boolean {
  return /API_KEY_INVALID|API key not valid|PERMISSION_DENIED|\b403\b/i.test(msg);
}
