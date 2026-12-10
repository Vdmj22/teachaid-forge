import { useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { notifyLogin } from "./login-alert.functions";
import { PARENT_DEFAULT_SIGNATURE, type ParentProfile } from "./parent-portal";
import { setCloudSchool } from "./store";
import { setChapterSchool } from "./syllabus";

export type SchoolRole = "admin" | "teacher" | "parent";

export interface SchoolSession {
  ready: boolean;
  user: User | null;
  school: { id: string; name: string; joinCode: string; logoDataUrl?: string | null } | null;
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
  const fullQuery = await supabase
    .from("school_members")
    .select("role, status, school_id, subjects, can_ingest, can_bank, can_slides, assigned_class, assigned_board, child_name, signed_by, exclude_teacher_used, schools(id, name, join_code, logo_data_url)")
    .eq("user_id", userId)
    .maybeSingle();
  if (!fullQuery.error) return fullQuery.data;
  const fallback = await supabase
    .from("school_members")
    .select("role, status, school_id, subjects, can_ingest, can_bank, can_slides, schools(id, name, join_code)")
    .eq("user_id", userId)
    .maybeSingle();
  return fallback.data;
}

let refreshEpoch = 0;

async function runRefreshSchool() {
  const epoch = ++refreshEpoch;
  try {
    // Local session read (<1ms): avoids blocking guests on a remote auth roundtrip.
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData.session?.user ?? null;
    if (!user) {
      set({ ready: true, user: null, school: null, role: null, perms: GUEST, parentProfile: null, request: null });
      void setCloudSchool(null);
      void setChapterSchool(null);
      return;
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

    const s = member?.schools as { id: string; name: string; join_code: string; logo_data_url?: string | null } | null | undefined;
    const active = !!member && member.status === "active";
    const request = member && !active
      ? { status: (member.status === "rejected" ? "rejected" : "pending") as "pending" | "rejected", schoolName: s?.name ?? "your school", role: member.role as SchoolRole, subjects: member.subjects ?? [] }
      : null;
    const school = s && active ? { id: s.id, name: s.name, joinCode: s.join_code, logoDataUrl: s.logo_data_url ?? null } : null;
    const role = school ? (member!.role as SchoolRole) : null;
    const extended = member as {
      assigned_class?: string;
      assigned_board?: string;
      child_name?: string;
      signed_by?: string;
      exclude_teacher_used?: boolean;
    } | null;
    const parentProfile: ParentProfile | null =
      role === "parent"
        ? {
            childName: extended?.child_name ?? "",
            assignedClass: extended?.assigned_class ?? "",
            assignedBoard: extended?.assigned_board ?? "",
            signedBy: extended?.signed_by || PARENT_DEFAULT_SIGNATURE,
            excludeTeacherUsed: extended?.exclude_teacher_used ?? true,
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
    set({ ready: true, user, school, role, perms, parentProfile, request });
    void setCloudSchool(school?.id ?? null, user.id);
    void setChapterSchool(school?.id ?? null);

    // Verify JWT validity with Supabase Auth in the background without blocking first paint.
    void supabase.auth.getUser().then(({ data, error }) => {
      if (epoch !== refreshEpoch) return;
      if (error || !data.user) {
        set({ ready: true, user: null, school: null, role: null, perms: GUEST, parentProfile: null, request: null });
        void setCloudSchool(null);
        void setChapterSchool(null);
      }
    }).catch(() => {
      // Transient network errors should not log out a valid cached session.
    });
  } catch {
    if (epoch !== refreshEpoch) return;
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
