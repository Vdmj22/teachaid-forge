import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { collectUsedQuestionIds } from "./qbank";
import { useSchool } from "./school";

const PAPERS_KEY = "examforge.papers.v1";
const CHANGED_EVENT = "examforge:papers-changed";
const USED_CACHE_PREFIX = "examforge.usedIds.v1:";

let usedRpcSupported = true;

function readSessionUsedCache(schoolId: string): string[] | null {
  if (typeof window === "undefined" || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(`${USED_CACHE_PREFIX}${schoolId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}

function writeSessionUsedCache(schoolId: string, ids: ReadonlySet<string>) {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(`${USED_CACHE_PREFIX}${schoolId}`, JSON.stringify(Array.from(ids)));
  } catch {
    /* ignore sessionStorage quota errors */
  }
}

function clearAllSessionUsedCaches() {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(USED_CACHE_PREFIX)) keys.push(k);
    }
    for (const k of keys) window.sessionStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}

export function notifySavedPapersChanged() {
  clearAllSessionUsedCaches();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGED_EVENT));
}

function readGuestUsedIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(PAPERS_KEY);
    if (!raw) return new Set();
    const list = JSON.parse(raw) as Array<{ sections?: Record<string, string[]> }>;
    return collectUsedQuestionIds(Array.isArray(list) ? list : []);
  } catch {
    return new Set();
  }
}

function isMissingRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  return /get_school_used_question_ids|does not exist|schema cache|function/i.test(error.message ?? "");
}

async function fetchSchoolUsedIdsFromServer(schoolId: string): Promise<Set<string>> {
  const rpcFn = (supabase as unknown as { rpc?: (name: string, args: { _school: string }) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }> }).rpc;
  if (usedRpcSupported && typeof rpcFn === "function") {
    const { data, error } = await rpcFn.call(supabase, "get_school_used_question_ids", { _school: schoolId });
    if (!error && Array.isArray(data)) {
      const used = new Set(data.filter((id): id is string => typeof id === "string" && id.length > 0));
      writeSessionUsedCache(schoolId, used);
      return used;
    }
    if (error && isMissingRpcError(error)) {
      usedRpcSupported = false;
    } else if (error) {
      throw new Error("Could not check saved papers. Nothing was deleted.");
    }
  }

  const used = new Set<string>();
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("saved_papers")
      .select("id,sections")
      .eq("school_id", schoolId)
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error("Could not check saved papers. Nothing was deleted.");
    if (!data) throw new Error("Could not check saved papers. Nothing was deleted.");
    for (const id of collectUsedQuestionIds(data)) used.add(id);
    if (data.length < pageSize) {
      writeSessionUsedCache(schoolId, used);
      return used;
    }
  }
}

/** Fresh, complete read before destructive cleanup; failures must stop deletion. */
export async function loadUsedQuestionIds(schoolId: string | null): Promise<Set<string>> {
  if (!schoolId) {
    if (typeof window === "undefined") throw new Error("Saved papers are unavailable.");
    const raw = window.localStorage.getItem(PAPERS_KEY);
    const papers: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(papers)) throw new Error("Could not check saved papers. Nothing was deleted.");
    return collectUsedQuestionIds(papers);
  }
  return fetchSchoolUsedIdsFromServer(schoolId);
}

/**
 * Tracks all question IDs previously used in saved papers (Supabase `saved_papers` for
 * school accounts, `examforge.papers.v1` in localStorage for guests) so teachers never
 * accidentally repeat questions unless they opt in.
 */
export function useUsedQuestionIds(): { usedIds: Set<string>; loading: boolean } {
  const { ready, school } = useSchool();
  const schoolId = school?.id ?? null;
  const [usedIds, setUsedIds] = useState<Set<string>>(() => {
    const cached = schoolId ? readSessionUsedCache(schoolId) : null;
    return cached ? new Set(cached) : new Set();
  });
  const [loading, setLoading] = useState(() => !(schoolId && readSessionUsedCache(schoolId)));

  const load = useCallback(async () => {
    if (!ready) return;
    if (!schoolId) {
      setUsedIds(readGuestUsedIds());
      setLoading(false);
      return;
    }
    const cached = readSessionUsedCache(schoolId);
    if (cached) {
      setUsedIds(new Set(cached));
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const used = await fetchSchoolUsedIdsFromServer(schoolId);
      setUsedIds(used);
    } catch {
      /* retain previous/cached set on transient background error */
    } finally {
      setLoading(false);
    }
  }, [ready, schoolId]);

  useEffect(() => {
    void load();
    const onChanged = () => void load();
    window.addEventListener(CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(CHANGED_EVENT, onChanged);
  }, [load]);

  return { usedIds, loading };
}
