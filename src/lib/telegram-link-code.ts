import { randomBytes } from "crypto";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 unambiguous chars -> 5 bits/char
const STRONG_CODE_LENGTH = 24; // 120 bits of cryptographic entropy

export const MIN_STRONG_TELEGRAM_CODE_LENGTH = 16;

/** Generates a 24-character (120-bit) cryptographically random Telegram link code. */
export function generateStrongTelegramCode(): string {
  const bytes = randomBytes(STRONG_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < STRONG_CODE_LENGTH; i++) {
    code += CODE_ALPHABET[bytes[i]! & 31]!;
  }
  return code;
}

export function isWeakTelegramCode(code: string | null | undefined): boolean {
  const trimmed = (code ?? "").trim();
  return trimmed.length > 0 && trimmed.length < MIN_STRONG_TELEGRAM_CODE_LENGTH;
}

/**
 * Parses `/link <CODE>` or `/start <CODE>` commands, accepting 6–64 character
 * codes so rotated 24–32+ char high-entropy tokens work while rejecting tiny guesses.
 */
export function parseTelegramLinkCommand(text: string): string | null {
  const match = text.trim().match(/^\/(?:link|start)\s+([A-Za-z0-9_-]{6,64})(?:\s|$)/);
  return match?.[1] ?? null;
}

export interface TelegramLinkGuard {
  canAttempt: (chatId: number, now?: number) => boolean;
  recordFailure: (chatId: number, now?: number) => void;
}

/**
 * Combines per-chat and global failed-attempt throttling to block both single-chat
 * and multi-account distributed brute-force attempts against Telegram link codes.
 */
export function createTelegramLinkGuard(options?: {
  perChatMax?: number;
  globalFailedMax?: number;
  windowMs?: number;
}): TelegramLinkGuard {
  const perChatMax = options?.perChatMax ?? 5;
  const globalFailedMax = options?.globalFailedMax ?? 20;
  const windowMs = options?.windowMs ?? 15 * 60_000;

  const perChat = new Map<number, { count: number; resetAt: number }>();
  let globalFailures = { count: 0, resetAt: 0 };

  return {
    canAttempt(chatId: number, now = Date.now()): boolean {
      if (globalFailures.resetAt > now && globalFailures.count >= globalFailedMax) {
        return false;
      }
      if (perChat.size > 200) {
        for (const [k, v] of perChat) {
          if (v.resetAt <= now) perChat.delete(k);
        }
      }
      const cur = perChat.get(chatId);
      if (!cur || cur.resetAt <= now) {
        perChat.set(chatId, { count: 1, resetAt: now + windowMs });
        return true;
      }
      if (cur.count >= perChatMax) return false;
      cur.count += 1;
      return true;
    },
    recordFailure(_chatId: number, now = Date.now()): void {
      if (globalFailures.resetAt <= now) {
        globalFailures = { count: 1, resetAt: now + windowMs };
      } else {
        globalFailures.count += 1;
      }
    },
  };
}
