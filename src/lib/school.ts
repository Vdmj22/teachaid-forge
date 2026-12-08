import { useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { notifyLogin } from "./login-alert.functions";
import { setCloudSchool } from "./store";
import { setChapterSchool } from "./syllabus";

export type SchoolRole = "admin" | "teacher" | "parent";

export interface SchoolSession {
  ready: boolean;
  user: User | null;
  school: { id: string; name: string; joinCode: string } | null;
  role: SchoolRole | null;
  perms: Perms;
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
const GUEST: Perms = { subjects: [], canIngest: true, canBank: false, canSlides: false, canDirectBank: false };
const FULL: Perms = { subjects: [], canIngest: true, canBank: true, canSlides: true, canDirectBank: true };

let session: SchoolSession = { ready: false, user: null, school: null, role: null, perms: FULL, request: null };
const listeners = new Set<() => void>();
let started = false;

function set(next: SchoolSession) {
  session = next;
  listeners.forEach((l) => l());
}

export async function refreshSchool() {
  const { data } = await supabase.auth.getUser();
  const user = data.user ?? null;
  if (!user) {
    set({ ready: true, user: null, school: null, role: null, perms: GUEST, request: null });
    setCloudSchool(null);
    void setChapterSchool(null);
    return;
  }
  await supabase.rpc("accept_invite");
  const { data: member } = await supabase
    .from("school_members")
    .select("role, status, school_id, subjects, can_ingest, can_bank, can_slides, schools(id, name, join_code)")
    .eq("user_id", user.id)
    .maybeSingle();
  const s = member?.schools as { id: string; name: string; join_code: string } | null | undefined;
  const active = !!member && member.status === "active";
  const request = member && !active
    ? { status: (member.status === "rejected" ? "rejected" : "pending") as "pending" | "rejected", schoolName: s?.name ?? "your school", role: member.role as SchoolRole, subjects: member.subjects ?? [] }
    : null;
  const school = s && active ? { id: s.id, name: s.name, joinCode: s.join_code } : null;
  const role = school ? (member!.role as SchoolRole) : null;
  const perms: Perms =
    role === "admin"
      ? FULL
      : !school
      ? GUEST
      : role === "parent"
      ? { subjects: [], canIngest: false, canBank: false, canSlides: false, canDirectBank: false }
      : {
          subjects: member!.subjects ?? [],
          canIngest: member!.can_ingest,
          canBank: member!.can_bank,
          canSlides: member!.can_slides,
          canDirectBank: false,
        };
  set({ ready: true, user, school, role, perms, request });
  setCloudSchool(school?.id ?? null);
  void setChapterSchool(school?.id ?? null);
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
}

function subscribe(l: () => void) {
  start();
  listeners.add(l);
  return () => listeners.delete(l);
}

const serverSnapshot: SchoolSession = { ready: false, user: null, school: null, role: null, perms: GUEST, request: null };

export function useSchool(): SchoolSession {
  return useSyncExternalStore(subscribe, () => session, () => serverSnapshot);
}

export function canDelete() {
  return !session.school || session.role === "admin";
}
