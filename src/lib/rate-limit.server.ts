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

function clientKey(scope: string): string {
  const auth = getRequestHeader("authorization");
  if (auth && auth.startsWith("Bearer ") && auth.length > 20) {
    // Use the JWT payload hash slice as a per-user bucket without decoding secrets.
    return `${scope}:auth:${auth.slice(-24)}`;
  }
  const forwarded = getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = getRequestHeader("x-real-ip")?.trim();
  const cfIp = getRequestHeader("cf-connecting-ip")?.trim();
  return `${scope}:ip:${cfIp || forwarded || realIp || "local"}`;
}

/**
 * Lightweight sliding-window rate limit for AI server functions.
 * Preserves guest mode while preventing unbounded quota drain.
 */
export function enforceRateLimit(scope: string, maxRequests: number, windowMs: number) {
  const now = Date.now();
  prune(now);
  const key = clientKey(scope);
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
