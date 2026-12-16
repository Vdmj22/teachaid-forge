import type { Question } from "./types";

/** Above this bank size, auto duplicate-scan waits for browser idle time instead of running right after load. */
export const IDLE_DUPLICATE_SCAN_LIMIT = 2_500;

/** Above this bank size, full client-side O(N^2) duplicate scanning defers until the user explicitly requests it. */
export const ON_DEMAND_DUPLICATE_SCAN_LIMIT = 15_000;

/** Maximum rows mirrored into browser IndexedDB for instant offline/repeat-visit hydration. */
export const IDB_CACHE_ROW_LIMIT = 25_000;

/** Server-backed search & summary mode threshold for 100k+ banks. */
export const SERVER_SEARCH_THRESHOLD = 20_000;

export type SyncStrategy = "noop" | "delta" | "full";

export function buildSearchText(
  q: Pick<
    Question,
    "content" | "chapter" | "topic" | "subtopic" | "subject" | "classLevel" | "source" | "tags"
  > & { qCode?: string | undefined; id?: string | undefined; chapterTags?: Question["chapterTags"] },
): string {
  const shortId = q.id ? q.id.slice(0, 8) : "";
  const extraChapters = (q.chapterTags ?? [])
    .map((t) => `${t.classLevel} ${t.subject} ${t.chapter}`)
    .join(" ");
  return `${q.qCode ?? ""} ${shortId} ${q.content} ${q.chapter} ${extraChapters} ${q.topic ?? ""} ${q.subtopic ?? ""} ${q.subject} ${q.classLevel} ${q.source ?? ""} ${(q.tags ?? []).join(" ")}`.toLowerCase();
}

/**
 * Merges updated/inserted delta rows into an existing ordered question list without duplicates.
 * Preserves newest-first (`createdAt` desc) ordering while replacing updated IDs in place.
 */
export function mergeQuestionDeltas(
  existing: readonly Question[],
  deltas: readonly Question[],
): Question[] {
  if (!deltas.length) return existing.slice();
  const deltaById = new Map<string, Question>();
  for (const item of deltas) deltaById.set(item.id, item);

  const out: Question[] = [];
  const seen = new Set<string>();

  // Put newly created items at the top (sorted newest-first), then updated/existing items.
  const existingIds = new Set(existing.map((q) => q.id));
  const brandNew = deltas
    .filter((d) => !existingIds.has(d.id))
    .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));

  for (const item of brandNew) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }

  for (const item of existing) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(deltaById.get(item.id) ?? item);
  }

  return out;
}

/**
 * Decides whether a cached bank can skip network download ("noop"),
 * apply an incremental `updated_at > syncedAt` patch ("delta"), or perform a parallel "full" sync.
 */
export function chooseSyncStrategy({
  cachedCount,
  serverCount,
  deltaCount,
  force,
}: {
  cachedCount: number;
  serverCount: number | null;
  deltaCount: number;
  force: boolean;
}): SyncStrategy {
  if (force || cachedCount === 0 || serverCount === null) return "full";
  if (serverCount > IDB_CACHE_ROW_LIMIT) return "full";
  // If any rows were deleted on the server (serverCount < cachedCount), do a clean full resync.
  if (serverCount < cachedCount) return "full";
  // Too many changes to patch cleanly in one delta window.
  if (deltaCount > 500 || serverCount - cachedCount > 500) return "full";
  if (serverCount === cachedCount && deltaCount === 0) return "noop";
  return "delta";
}
