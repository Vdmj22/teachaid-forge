import { useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { normaliseAnswerKeyPolicy, type AnswerKeyPolicy } from "./answer-key-policy";
import { notifyLogin } from "./login-alert.functions";
import { PARENT_DEFAULT_SIGNATURE, type ParentProfile } from "./parent-portal";
import { setCloudSchool } from "./store";
import { readLocalAnswerKeyPolicy, readLocalStudentPinHash } from "./student-worksheets";
import { setChapterSchool } from "./syllabus";

export type SchoolRole = "admin" | "teacher" | "parent";

export interface SchoolSession {
  ready: boolean;
  user: User | null;
  school: {
    id: string;
    name: string;
    joinCode: string;
    logoDataUrl?: string | null;
    answerKeyPolicy: AnswerKeyPolicy;
  } | null;
  role: SchoolRole | null;
  perms: Perms;
  parentProfile: ParentProfile | null;
  /** Join request that is not yet approved (pending / rejected). */
  request: { status: "pending" | "rejected"; schoolName: string; role: SchoolRole; subjects: string[] } | null;
}

export interface Perms {
  subjects: string[];
  canIngest: boolean;
  canBank: boolean;
  canSlides: boolean;
  /** Direct Question Bank page access (admins and guests only). */
  canDirectBank: boolean;
}
const GUEST: Perms = { subjects: [], canIngest: false, canBank: false, canSlides: false, canDirectBank: false };
const FULL: Perms = { subjects: [], canIngest: true, canBank: true, canSlides: true, canDirectBank: true };

let session: SchoolSession = { ready: false, user: null, school: null, role: null, perms: GUEST, parentProfile: null, request: null };
const listeners = new Set<() => void>();
let started = false;
let refreshInFlight: Promise<void> | null = null;

function set(next: SchoolSession) {
  session = next;
  listeners.forEach((l) => l());
}

export function refreshSchool(): Promise<void> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = runRefreshSchool().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function fetchMemberRow(userId: string) {
  const fullWithPolicy = await supabase
    .from("school_members")
    .select(
      "role, status, school_id, subjects, can_ingest, can_bank, can_slides, assigned_class, assigned_board, child_name, signed_by, exclude_teacher_used, student_pin_hash, schools(id, name, join_code, logo_data_url, answer_key_policy)",
    )
    .eq("user_id", userId)
    .maybeSingle();
  if (!fullWithPolicy.error) return fullWithPolicy.data;
  const fullQuery = await supabase
    .from("school_members")
    .select("role, status, school_id, subjects, can_ingest, can_bank, can_slides, assigned_class, assigned_board, child_name, signed_by, exclude_teacher_used, schools(id, name, join_code, logo_data_url)")
    .eq("user_id", userId)
    .maybeSingle();
  if (!fullQuery.error) return fullQuery.data;
  const noJoinCode = await supabase
    .from("school_members")
    .select("role, status, school_id, subjects, can_ingest, can_bank, can_slides, assigned_class, assigned_board, child_name, signed_by, exclude_teacher_used, schools(id, name, logo_data_url)")
    .eq("user_id", userId)
    .maybeSingle();
  if (!noJoinCode.error) return noJoinCode.data;
  const fallback = await supabase
    .from("school_members")
    .select("role, status, school_id, subjects, can_ingest, can_bank, can_slides, schools(id, name)")
    .eq("user_id", userId)
    .maybeSingle();
  return fallback.data;
}

const SCHOOL_SESSION_CACHE_KEY = "examforge.schoolSession.v1";

interface CachedSchoolSnapshot {
  userId: string;
  school: SchoolSession["school"];
  role: SchoolRole | null;
  perms: Perms;
  parentProfile: ParentProfile | null;
  request: SchoolSession["request"];
  savedAt: number;
}

function readSchoolSnapshot(userId: string): CachedSchoolSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SCHOOL_SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSchoolSnapshot | null;
    if (!parsed || parsed.userId !== userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSchoolSnapshot(snapshot: CachedSchoolSnapshot | null) {
  if (typeof window === "undefined") return;
  try {
    if (!snapshot) {
      window.localStorage.removeItem(SCHOOL_SESSION_CACHE_KEY);
      return;
    }
    window.localStorage.setItem(SCHOOL_SESSION_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    /* ignore storage errors in private browsing modes */
  }
}

function snapshotKey(
  s: Pick<SchoolSession, "school" | "role" | "perms" | "parentProfile" | "request">,
): string {
  return JSON.stringify({
    school: s.school,
    role: s.role,
    perms: s.perms,
    parentProfile: s.parentProfile,
    request: s.request,
  });
}

let refreshEpoch = 0;

async function runRefreshSchool() {
  const epoch = ++refreshEpoch;
  try {
    // Local session read (<1ms): avoids blocking guests on a remote auth roundtrip.
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData.session?.user ?? null;
    if (!user) {
      writeSchoolSnapshot(null);
      set({ ready: true, user: null, school: null, role: null, perms: GUEST, parentProfile: null, request: null });
      void setCloudSchool(null);
      void setChapterSchool(null);
      return;
    }

    // SWR fast-path: hydrate immediately from cached membership snapshot and start loading the bank
    // in parallel while verifying current role/permissions with Postgres.
    const cached = readSchoolSnapshot(user.id);
    if (cached) {
      set({
        ready: true,
        user,
        school: cached.school,
        role: cached.role,
        perms: cached.perms,
        parentProfile: cached.parentProfile,
        request: cached.request,
      });
      const cachedCanReadBank = cached.role !== "teacher" || cached.perms.canBank;
      void setCloudSchool(cached.school?.id ?? null, user.id, false, cachedCanReadBank);
      void setChapterSchool(cached.school?.id ?? null);
    }

    // Query existing membership directly first; only run accept_invite RPC when not yet an active member.
    let member = await fetchMemberRow(user.id);
    if (!member || member.status !== "active") {
      try {
        await supabase.rpc("accept_invite");
        member = await fetchMemberRow(user.id);
      } catch {
        // accept_invite is best-effort; continue with the fetched membership state
      }
    }
    if (epoch !== refreshEpoch) return;

    const s = member?.schools as {
      id: string;
      name: string;
      join_code?: string;
      logo_data_url?: string | null;
      answer_key_policy?: string | null;
    } | null | undefined;
    const active = !!member && member.status === "active";
    const request = member && !active
      ? { status: (member.status === "rejected" ? "rejected" : "pending") as "pending" | "rejected", schoolName: s?.name ?? "your school", role: member.role as SchoolRole, subjects: member.subjects ?? [] }
      : null;
    const policyRaw = s?.answer_key_policy ?? (s?.id ? readLocalAnswerKeyPolicy(s.id) : null);
    const school = s && active
      ? {
          id: s.id,
          name: s.name,
          joinCode: s.join_code ?? "",
          logoDataUrl: s.logo_data_url ?? null,
          answerKeyPolicy: normaliseAnswerKeyPolicy(policyRaw),
        }
      : null;
    const role = school ? (member!.role as SchoolRole) : null;
    const extended = member as {
      assigned_class?: string;
      assigned_board?: string;
      child_name?: string;
      signed_by?: string;
      exclude_teacher_used?: boolean;
      student_pin_hash?: string | null;
    } | null;
    const pinHash =
      extended?.student_pin_hash !== undefined
        ? extended.student_pin_hash
        : readLocalStudentPinHash(user.id);
    const parentProfile: ParentProfile | null =
      role === "parent"
        ? {
            childName: extended?.child_name ?? "",
            assignedClass: extended?.assigned_class ?? "",
            assignedBoard: extended?.assigned_board ?? "",
            signedBy: extended?.signed_by || PARENT_DEFAULT_SIGNATURE,
            excludeTeacherUsed: extended?.exclude_teacher_used ?? true,
            studentPinHash: pinHash ?? null,
          }
        : null;
    const perms: Perms =
      role === "admin"
        ? FULL
        : !school
        ? GUEST
        : role === "parent"
        ? { subjects: member!.subjects ?? [], canIngest: false, canBank: false, canSlides: false, canDirectBank: false }
        : {
            subjects: member!.subjects ?? [],
            canIngest: member!.can_ingest,
            canBank: member!.can_bank,
            canSlides: member!.can_slides,
            canDirectBank: false,
          };

    const nextState = { school, role, perms, parentProfile, request };
    writeSchoolSnapshot({ userId: user.id, ...nextState, savedAt: Date.now() });

    const changed = !cached || snapshotKey(cached) !== snapshotKey(nextState);
    if (changed) {
      set({ ready: true, user, ...nextState });
      const allowReadBank = role !== "teacher" || perms.canBank;
      void setCloudSchool(school?.id ?? null, user.id, false, allowReadBank);
      void setChapterSchool(school?.id ?? null);
    }

    // Verify JWT validity with Supabase Auth in the background without blocking first paint.
    void supabase.auth.getUser().then(({ data, error }) => {
      if (epoch !== refreshEpoch) return;
      if (error || !data.user) {
        writeSchoolSnapshot(null);
        set({ ready: true, user: null, school: null, role: null, perms: GUEST, parentProfile: null, request: null });
        void setCloudSchool(null);
        void setChapterSchool(null);
      }
    }).catch(() => {
      // Transient network errors should not log out a valid cached session.
    });
  } catch {
    if (epoch !== refreshEpoch) return;
    writeSchoolSnapshot(null);
    set({ ready: true, user: null, school: null, role: null, perms: GUEST, parentProfile: null, request: null });
    void setCloudSchool(null);
    void setChapterSchool(null);
  }
}

const NOTIFIED_SIGN_IN_KEY = "examforge.notifiedSignIn.v1";

function triggerLoginAlert(userId: string, signInMarker: string) {
  const key = `${userId}:${signInMarker}`;
  try {
    if (localStorage.getItem(NOTIFIED_SIGN_IN_KEY) === key) return;
    localStorage.setItem(NOTIFIED_SIGN_IN_KEY, key);
  } catch {
    // ignore storage errors in private browsing modes
  }
  void notifyLogin().catch(() => {
    // login alerts are best-effort and must never interrupt sign-in
  });
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  void refreshSchool();
  try {
    supabase.auth.onAuthStateChange((event, authSession) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        setTimeout(() => {
          void refreshSchool().then(() => {
            if (event === "SIGNED_IN" && authSession?.user?.id) {
              const marker =
                authSession.user.last_sign_in_at ||
                authSession.refresh_token ||
                String(authSession.expires_at ?? "");
              if (marker) triggerLoginAlert(authSession.user.id, marker);
            }
          });
        }, 0);
      }
    });
  } catch {
    // Supabase client unavailable (e.g. local guest preview without env vars)
  }
}

function subscribe(l: () => void) {
  start();
  listeners.add(l);
  return () => listeners.delete(l);
}

const serverSnapshot: SchoolSession = { ready: false, user: null, school: null, role: null, perms: GUEST, parentProfile: null, request: null };

export function useSchool(): SchoolSession {
  return useSyncExternalStore(subscribe, () => session, () => serverSnapshot);
}

export function canDelete() {
  return !session.school || session.role === "admin";
}
