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

/**
 * Tracks all question IDs previously used in saved papers (Supabase `saved_papers` for
 * school accounts, `examforge.papers.v1` in localStorage for guests) so teachers never
 * accidentally repeat questions unless they opt in.
 */
export function useUsedQuestionIds(): { usedIds: Set<string>; loading: boolean } {
  const { school } = useSchool();
  const [usedIds, setUsedIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    if (!school) {
      setUsedIds(readGuestUsedIds());
      setLoading(false);
      return;
    }
    const { data, error } = await supabase
      .from("saved_papers")
      .select("sections")
      .eq("school_id", school.id)
      .limit(500);
    if (!error) {
      setUsedIds(collectUsedQuestionIds((data ?? []) as Array<{ sections?: Record<string, string[]> }>));
    }
    setLoading(false);
  }, [school]);

  useEffect(() => {
    void load();
    const onChanged = () => void load();
    window.addEventListener(CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(CHANGED_EVENT, onChanged);
  }, [load]);

  return { usedIds, loading };
}
