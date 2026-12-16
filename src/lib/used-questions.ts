import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { collectUsedQuestionIds, NO_CLASS, NO_SUBJECT, questionScopeKey } from "./qbank";
import { useSchool } from "./school";
import { classList } from "./syllabus";
import { subjectList, type Question } from "./types";

const PAPERS_KEY = "examforge.papers.v1";
const CHANGED_EVENT = "examforge:papers-changed";
const USED_CACHE_PREFIX = "examforge.usedIds.v1:";
const SCOPED_CACHE_PREFIX = "examforge.usedScoped.v2:";

let usedRpcSupported = true;

export interface ScopedPaperRecord {
  id?: string | undefined;
  sections?: unknown;
  config?: {
    classLevel?: string | undefined;
    subject?: string | undefined;
  } | null | undefined;
  class_level?: string | null | undefined;
  subject?: string | null | undefined;
}

export interface ScopedUsedIndex {
  /** Global set across every saved paper (used only when no scope is specified). */
  all: Set<string>;
  /** Strictly scoped question IDs keyed by `questionScopeKey(classLevel, subject)`. */
  byScope: Map<string, Set<string>>;
}

interface SerializedScopedUsedIndex {
  all: string[];
  byScope: Array<[string, string[]]>;
}

function emptyScopedIndex(): ScopedUsedIndex {
  return { all: new Set(), byScope: new Map() };
}

function extractPaperScopePairs(paper: ScopedPaperRecord): Array<{ classLevel: string; subject: string }> {
  const rawClass = (paper.class_level ?? paper.config?.classLevel ?? "").trim();
  const rawSubject = (paper.subject ?? paper.config?.subject ?? "").trim();
  const classes = classList(rawClass);
  const subjects = subjectList(rawSubject);

  if (classes.length && subjects.length) {
    const pairs: Array<{ classLevel: string; subject: string }> = [];
    for (const c of classes) {
      for (const s of subjects) pairs.push({ classLevel: c, subject: s });
    }
    return pairs;
  }
  return [{ classLevel: rawClass, subject: rawSubject }];
}

/**
 * Builds an O(1) lookup index of used question IDs strictly partitioned by
 * `(classLevel, subject)` (case-insensitive trimmed match).
 */
export function buildScopedUsedIndex(papers: readonly ScopedPaperRecord[]): ScopedUsedIndex {
  const all = new Set<string>();
  const byScope = new Map<string, Set<string>>();

  for (const paper of papers) {
    const ids = collectUsedQuestionIds([paper]);
    if (ids.size === 0) continue;
    for (const id of ids) all.add(id);

    const pairs = extractPaperScopePairs(paper);
    for (const { classLevel, subject } of pairs) {
      const key = questionScopeKey(classLevel, subject);
      let bucket = byScope.get(key);
      if (!bucket) {
        bucket = new Set<string>();
        byScope.set(key, bucket);
      }
      for (const id of ids) bucket.add(id);
    }
  }

  return { all, byScope };
}

function normalizeRealClassTokens(value: string | readonly string[] | undefined): string[] {
  if (!value) return [];
  const raw = typeof value === "string" ? [value] : value;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw) {
    if (!part || part.trim().toLowerCase() === "all" || part.trim().toLowerCase() === NO_CLASS.toLowerCase()) continue;
    for (const c of classList(part)) {
      const k = c.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(c);
      }
    }
  }
  return out;
}

function normalizeRealSubjectTokens(value: string | readonly string[] | undefined): string[] {
  if (!value) return [];
  const raw = typeof value === "string" ? [value] : value;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw) {
    if (!part || part.trim().toLowerCase() === "all" || part.trim().toLowerCase() === NO_SUBJECT.toLowerCase()) continue;
    for (const s of subjectList(part)) {
      const k = s.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(s);
      }
    }
  }
  return out;
}

/**
 * Returns the Set of question IDs used strictly within the given `(classLevel, subject)` scope.
 * When both class and subject are provided, a question used in `Class 11 · Applied Mathematics`
 * will NEVER appear in the `Class 11 · Mathematics` used set.
 */
export function getUsedIdsForScope(
  index: ScopedUsedIndex,
  scope?: {
    classLevel?: string | readonly string[] | undefined;
    subject?: string | readonly string[] | undefined;
  },
): Set<string> {
  const classes = normalizeRealClassTokens(scope?.classLevel);
  const subjects = normalizeRealSubjectTokens(scope?.subject);
  if (!classes.length && !subjects.length) {
    return new Set(index.all);
  }
  const out = new Set<string>();
  if (classes.length && subjects.length) {
    for (const c of classes) {
      for (const s of subjects) {
        const bucket = index.byScope.get(questionScopeKey(c, s));
        if (bucket) {
          for (const id of bucket) out.add(id);
        }
      }
    }
    return out;
  }

  const wantedClasses = new Set(classes.map((c) => c.toLowerCase()));
  const wantedSubjects = new Set(subjects.map((s) => s.toLowerCase()));
  for (const [key, bucket] of index.byScope) {
    const [cls = "", sub = ""] = key.split("||");
    if (wantedClasses.size > 0 && !wantedClasses.has(cls)) continue;
    if (wantedSubjects.size > 0 && !wantedSubjects.has(sub)) continue;
    for (const id of bucket) out.add(id);
  }
  return out;
}

/**
 * Pure helper: collects used question IDs directly from a list of saved papers for a specific
 * `(classLevel, subject)` context.
 */
export function collectScopedUsedQuestionIds(
  papers: readonly ScopedPaperRecord[],
  scope?: {
    classLevel?: string | readonly string[] | undefined;
    subject?: string | readonly string[] | undefined;
  },
): Set<string> {
  return getUsedIdsForScope(buildScopedUsedIndex(papers), scope);
}

/**
 * Determines whether a specific question card should show the `Used` badge in the current view.
 * Uses the active Class/Subject filter when selected, falling back to the question's own
 * primary `(classLevel, subject)` for whichever axis is unfiltered — so a question used in
 * `Class 11 · Applied Mathematics` never shows `Used` in `Class 11 · Mathematics`.
 */
export function isQuestionUsedInContext(
  index: ScopedUsedIndex,
  question: Pick<Question, "id" | "classLevel" | "subject">,
  activeScope?: {
    classLevel?: string | readonly string[] | undefined;
    subject?: string | readonly string[] | undefined;
  },
): boolean {
  if (!index.all.has(question.id)) return false;
  const activeClasses = normalizeRealClassTokens(activeScope?.classLevel);
  const activeSubjects = normalizeRealSubjectTokens(activeScope?.subject);

  const effClasses = activeClasses.length ? activeClasses : classList(question.classLevel);
  const effSubjects = activeSubjects.length ? activeSubjects : subjectList(question.subject);

  if (effClasses.length && effSubjects.length) {
    for (const c of effClasses) {
      for (const s of effSubjects) {
        if (index.byScope.get(questionScopeKey(c, s))?.has(question.id)) return true;
      }
    }
    return false;
  }

  return Boolean(index.byScope.get(questionScopeKey(question.classLevel, question.subject))?.has(question.id));
}

function readSessionScopedCache(schoolId: string): ScopedUsedIndex | null {
  if (typeof window === "undefined" || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(`${SCOPED_CACHE_PREFIX}${schoolId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SerializedScopedUsedIndex;
    if (!parsed || !Array.isArray(parsed.all) || !Array.isArray(parsed.byScope)) return null;
    return {
      all: new Set(parsed.all.filter((x): x is string => typeof x === "string")),
      byScope: new Map(
        parsed.byScope.map(([k, ids]) => [
          k,
          new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : []),
        ]),
      ),
    };
  } catch {
    return null;
  }
}

function writeSessionScopedCache(schoolId: string, index: ScopedUsedIndex) {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    const payload: SerializedScopedUsedIndex = {
      all: Array.from(index.all),
      byScope: Array.from(index.byScope.entries()).map(([k, set]) => [k, Array.from(set)]),
    };
    window.sessionStorage.setItem(`${SCOPED_CACHE_PREFIX}${schoolId}`, JSON.stringify(payload));
  } catch {
    /* ignore sessionStorage quota errors */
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
      if (k && (k.startsWith(USED_CACHE_PREFIX) || k.startsWith(SCOPED_CACHE_PREFIX))) keys.push(k);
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

function readGuestScopedIndex(): ScopedUsedIndex {
  if (typeof window === "undefined") return emptyScopedIndex();
  try {
    const raw = window.localStorage.getItem(PAPERS_KEY);
    if (!raw) return emptyScopedIndex();
    const list = JSON.parse(raw) as ScopedPaperRecord[];
    return buildScopedUsedIndex(Array.isArray(list) ? list : []);
  } catch {
    return emptyScopedIndex();
  }
}

function isMissingRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  return /get_school_used_question_ids|does not exist|schema cache|function/i.test(error.message ?? "");
}

async function fetchSchoolUsedIdsFromServer(schoolId: string): Promise<Set<string>> {
  const rpcFn = (supabase as unknown as {
    rpc?: (name: string, args: { _school: string }) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
  }).rpc;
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

async function fetchSchoolScopedUsedIndex(schoolId: string): Promise<ScopedUsedIndex> {
  const papers: ScopedPaperRecord[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("saved_papers")
      .select("id,sections,config")
      .eq("school_id", schoolId)
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error || !data) {
      throw new Error(error?.message ?? "Could not load saved paper usage.");
    }
    for (const row of data as unknown as ScopedPaperRecord[]) {
      papers.push(row);
    }
    if (data.length < pageSize) {
      const index = buildScopedUsedIndex(papers);
      writeSessionScopedCache(schoolId, index);
      writeSessionUsedCache(schoolId, index.all);
      return index;
    }
  }
}

/** Fresh, complete global read before destructive cleanup; failures must stop deletion. */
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
 * Tracks question IDs previously used in saved papers, partitioned strictly by `(classLevel, subject)`
 * so a question used in `Class 11 · Applied Mathematics` never shows `Used` in `Class 11 · Mathematics`.
 */
export function useScopedUsedIndex(): { usedIndex: ScopedUsedIndex; loading: boolean } {
  const { ready, school } = useSchool();
  const schoolId = school?.id ?? null;
  const [usedIndex, setUsedIndex] = useState<ScopedUsedIndex>(() => {
    const cached = schoolId ? readSessionScopedCache(schoolId) : null;
    return cached ?? emptyScopedIndex();
  });
  const [loading, setLoading] = useState(() => !(schoolId && readSessionScopedCache(schoolId)));

  const load = useCallback(async () => {
    if (!ready) return;
    if (!schoolId) {
      setUsedIndex(readGuestScopedIndex());
      setLoading(false);
      return;
    }
    const cached = readSessionScopedCache(schoolId);
    if (cached) {
      setUsedIndex(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const fresh = await fetchSchoolScopedUsedIndex(schoolId);
      setUsedIndex(fresh);
    } catch {
      /* retain previous/cached index on transient background error */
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

  return { usedIndex, loading };
}

/**
 * Tracks question IDs previously used in saved papers.
 * When `scope` is supplied with `classLevel` and/or `subject`, returns only IDs used in that exact scope.
 * When omitted, returns the global used set (and also exposes `usedIndex` for per-card scoped checks).
 */
export function useUsedQuestionIds(scope?: {
  classLevel?: string | readonly string[] | undefined;
  subject?: string | readonly string[] | undefined;
}): { usedIds: Set<string>; usedIndex: ScopedUsedIndex; loading: boolean } {
  const { usedIndex, loading } = useScopedUsedIndex();
  const scopeClassKey = Array.isArray(scope?.classLevel)
    ? scope.classLevel.join("|")
    : (scope?.classLevel ?? "");
  const scopeSubjectKey = Array.isArray(scope?.subject)
    ? scope.subject.join("|")
    : (scope?.subject ?? "");

  const usedIds = useMemo(
    () => getUsedIdsForScope(usedIndex, { classLevel: scope?.classLevel, subject: scope?.subject }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [usedIndex, scopeClassKey, scopeSubjectKey],
  );

  return { usedIds, usedIndex, loading };
}
