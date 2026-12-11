import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { collectUsedQuestionIds } from "./qbank";
import { useSchool } from "./school";

const PAPERS_KEY = "examforge.papers.v1";
const CHANGED_EVENT = "examforge:papers-changed";

export function notifySavedPapersChanged() {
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

/** Fresh, complete read before destructive cleanup; failures must stop deletion. */
export async function loadUsedQuestionIds(schoolId: string | null): Promise<Set<string>> {
  if (!schoolId) {
    if (typeof window === "undefined") throw new Error("Saved papers are unavailable.");
    const raw = window.localStorage.getItem(PAPERS_KEY);
    const papers: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(papers)) throw new Error("Could not check saved papers. Nothing was deleted.");
    return collectUsedQuestionIds(papers);
  }
  const used = new Set<string>();
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from("saved_papers").select("id,sections")
      .eq("school_id", schoolId).order("id").range(offset, offset + pageSize - 1);
    if (error) throw new Error("Could not check saved papers. Nothing was deleted.");
    if (!data) throw new Error("Could not check saved papers. Nothing was deleted.");
    for (const id of collectUsedQuestionIds(data)) used.add(id);
    if (data.length < pageSize) return used;
  }
}

/**
 * Tracks all question IDs previously used in saved papers (Supabase `saved_papers` for
 * school accounts, `examforge.papers.v1` in localStorage for guests) so teachers never
 * accidentally repeat questions unless they opt in.
 */
export function useUsedQuestionIds(): { usedIds: Set<string>; loading: boolean } {
  const { ready, school } = useSchool();
  const schoolId = school?.id ?? null;
  const [usedIds, setUsedIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    if (!schoolId) {
      setUsedIds(readGuestUsedIds());
      setLoading(false);
      return;
    }
    const used = new Set<string>();
    const pageSize = 500;
    let failed = false;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase
        .from("saved_papers")
        .select("sections")
        .eq("school_id", schoolId)
        .order("id")
        .range(offset, offset + pageSize - 1);
      if (error || !data) {
        failed = true;
        break;
      }
      for (const id of collectUsedQuestionIds(data as Array<{ sections?: Record<string, string[]> }>)) {
        used.add(id);
      }
      if (data.length < pageSize) break;
    }
    if (!failed) setUsedIds(used);
    setLoading(false);
  }, [ready, schoolId]);

  useEffect(() => {
    void load();
    const onChanged = () => void load();
    window.addEventListener(CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(CHANGED_EVENT, onChanged);
  }, [load]);

  return { usedIds, loading };
}
