const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 unambiguous chars -> 5 bits/char
const STRONG_CODE_RANDOM_LENGTH = 24; // 120 bits of cryptographic entropy
const CONSUMED_CODE_RANDOM_LENGTH = 16;

export const MIN_STRONG_TELEGRAM_CODE_LENGTH = 16;
export const MAX_TELEGRAM_CODE_LENGTH = 128;
/** Single-use Telegram link codes remain valid for 1 hour unless rotated or consumed sooner. */
export const TELEGRAM_LINK_CODE_TTL_MS = 60 * 60_000;

function randomAlphabetChars(length: number): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i]! & 31]!;
  }
  return out;
}

/**
 * Generates a single-use, self-expiring Telegram link code with 120 bits of cryptographic entropy:
 * `<24-char random>_<base36 expiresAt ms>` (total ~33 chars, URL-safe for `/start` deep links).
 */
export function generateStrongTelegramCode(
  now = Date.now(),
  ttlMs = TELEGRAM_LINK_CODE_TTL_MS,
): string {
  const randomPart = randomAlphabetChars(STRONG_CODE_RANDOM_LENGTH);
  const expiresAt = Math.max(now + 60_000, now + ttlMs);
  return `${randomPart}_${expiresAt.toString(36).toUpperCase()}`;
}

/**
 * Generates an already-expired, unique sentinel value written atomically to `schools.telegram_code`
 * when a single-use link code is consumed, preventing replay and preserving unique constraints.
 */
export function generateConsumedTelegramCode(): string {
  return `USED_${randomAlphabetChars(CONSUMED_CODE_RANDOM_LENGTH)}_0`;
}

export function isWeakTelegramCode(code: string | null | undefined): boolean {
  const trimmed = (code ?? "").trim();
  return trimmed.length > 0 && trimmed.length < MIN_STRONG_TELEGRAM_CODE_LENGTH;
}

export interface TelegramCodeStatus {
  valid: boolean;
  reason: "active" | "missing" | "too_short" | "used" | "expired";
  expiresAt?: number;
}

/**
 * Validates minimum length (>= 16 chars), single-use sentinel, and server-encoded expiry timestamp.
 */
export function parseTelegramCodeMetadata(
  code: string | null | undefined,
  now = Date.now(),
): TelegramCodeStatus {
  const trimmed = (code ?? "").trim().toUpperCase();
  if (!trimmed) return { valid: false, reason: "missing" };
  if (trimmed.startsWith("USED_")) return { valid: false, reason: "used" };
  if (trimmed.length < MIN_STRONG_TELEGRAM_CODE_LENGTH) {
    return { valid: false, reason: "too_short" };
  }

  const sepIdx = trimmed.lastIndexOf("_");
  if (sepIdx <= 0 || sepIdx === trimmed.length - 1) {
    return { valid: false, reason: "expired" };
  }

  const randomPrefix = trimmed.slice(0, sepIdx);
  const expiryToken = trimmed.slice(sepIdx + 1);
  if (randomPrefix.length < MIN_STRONG_TELEGRAM_CODE_LENGTH || !/^[0-9A-Z]{1,12}$/.test(expiryToken)) {
    return { valid: false, reason: "expired" };
  }

  const expiresAt = Number.parseInt(expiryToken, 36);
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) {
    return { valid: false, reason: "used" };
  }
  if (expiresAt <= now) {
    return { valid: false, reason: "expired", expiresAt };
  }
  return { valid: true, reason: "active", expiresAt };
}

/**
 * Extracts the raw argument passed to `/link <arg>` or `/start <arg>` (even if short/invalid),
 * allowing the webhook to reject short codes explicitly and count them toward rate limits.
 */
export function extractRawTelegramLinkArg(text: string): string | null {
  const match = text.trim().match(/^\/(?:link|start)(?:@[A-Za-z0-9_]+)?\s+(\S+)/i);
  return match?.[1]?.trim() ?? null;
}

/**
 * Parses `/link <CODE>` or `/start <CODE>` commands, strictly requiring at least 16 characters
 * and safe `[A-Za-z0-9_-]` characters so short or weak codes are always rejected.
 */
export function parseTelegramLinkCommand(text: string): string | null {
  const rawArg = extractRawTelegramLinkArg(text);
  if (!rawArg) return null;
  if (rawArg.length < MIN_STRONG_TELEGRAM_CODE_LENGTH || rawArg.length > MAX_TELEGRAM_CODE_LENGTH) {
    return null;
  }
  if (!/^[A-Za-z0-9_-]+$/.test(rawArg)) return null;
  return rawArg;
}

/** Extracts a bounded client IP identifier from reverse-proxy headers for per-IP rate limiting. */
export function extractClientIp(headers: Headers): string | null {
  const raw =
    headers.get("cf-connecting-ip") ||
    headers.get("x-forwarded-for")?.split(",")[0] ||
    headers.get("x-real-ip") ||
    "";
  const cleaned = raw.trim().slice(0, 64);
  return cleaned || null;
}

export interface TelegramLinkGuard {
  canAttempt: (chatId: number, clientIp?: string | null, now?: number) => boolean;
  recordFailure: (chatId: number, clientIp?: string | null, now?: number) => void;
  recordSuccess: (chatId: number) => void;
}

/**
 * Enforces per-chat, per-IP (max 5 failed attempts per 15 minutes each), and global failed-attempt
 * throttling to block both single-account and distributed brute-force attempts against `/link`.
 */
export function createTelegramLinkGuard(options?: {
  perChatMax?: number;
  perIpMax?: number;
  globalFailedMax?: number;
  windowMs?: number;
}): TelegramLinkGuard {
  const perChatMax = options?.perChatMax ?? 5;
  const perIpMax = options?.perIpMax ?? 5;
  const globalFailedMax = options?.globalFailedMax ?? 20;
  const windowMs = options?.windowMs ?? 15 * 60_000;

  const perChatFailures = new Map<number, { count: number; resetAt: number }>();
  const perIpFailures = new Map<string, { count: number; resetAt: number }>();
  let globalFailures = { count: 0, resetAt: 0 };

  function pruneExpired<K>(map: Map<K, { count: number; resetAt: number }>, now: number) {
    if (map.size <= 300) return;
    for (const [k, v] of map) {
      if (v.resetAt <= now) map.delete(k);
    }
  }

  function incrementBucket<K>(map: Map<K, { count: number; resetAt: number }>, key: K, now: number) {
    pruneExpired(map, now);
    const cur = map.get(key);
    if (!cur || cur.resetAt <= now) {
      map.set(key, { count: 1, resetAt: now + windowMs });
    } else {
      cur.count += 1;
    }
  }

  function isBlocked<K>(map: Map<K, { count: number; resetAt: number }>, key: K, max: number, now: number): boolean {
    const cur = map.get(key);
    if (!cur) return false;
    if (cur.resetAt <= now) {
      map.delete(key);
      return false;
    }
    return cur.count >= max;
  }

  return {
    canAttempt(chatId: number, clientIp?: string | null, now = Date.now()): boolean {
      if (globalFailures.resetAt > now && globalFailures.count >= globalFailedMax) {
        return false;
      }
      if (isBlocked(perChatFailures, chatId, perChatMax, now)) {
        return false;
      }
      const normIp = clientIp?.trim().toLowerCase() || "";
      if (normIp && isBlocked(perIpFailures, normIp, perIpMax, now)) {
        return false;
      }
      return true;
    },
    recordFailure(chatId: number, clientIp?: string | null, now = Date.now()): void {
      incrementBucket(perChatFailures, chatId, now);
      const normIp = clientIp?.trim().toLowerCase() || "";
      if (normIp) {
        incrementBucket(perIpFailures, normIp, now);
      }
      if (globalFailures.resetAt <= now) {
        globalFailures = { count: 1, resetAt: now + windowMs };
      } else {
        globalFailures.count += 1;
      }
    },
    recordSuccess(chatId: number): void {
      perChatFailures.delete(chatId);
    },
  };
}
