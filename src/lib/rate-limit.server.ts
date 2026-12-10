import { getRequestHeader } from "@tanstack/react-start/server";

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
let lastPrune = 0;

function prune(now: number) {
  if (now - lastPrune < 60_000) return;
  lastPrune = now;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

function clientKey(scope: string, userId?: string): string {
  if (userId) return `${scope}:user:${userId}`;
  const cfIp = getRequestHeader("cf-connecting-ip")?.trim();
  const realIp = getRequestHeader("x-real-ip")?.trim();
  const forwarded = getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim();
  return `${scope}:ip:${cfIp || realIp || forwarded || "local"}`;
}

/**
 * Lightweight sliding-window rate limit for server functions.
 * Keys off verified Supabase userId when available, falling back to IP.
 */
export function enforceRateLimit(scope: string, maxRequests: number, windowMs: number, userId?: string) {
  const now = Date.now();
  prune(now);
  const key = clientKey(scope, userId);
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (existing.count >= maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    const err = new Error(`Too many requests. Please wait ${retryAfterSeconds}s and try again.`);
    (err as Error & { retryAfterSeconds?: number }).retryAfterSeconds = retryAfterSeconds;
    throw err;
  }
  existing.count += 1;
}
