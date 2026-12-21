import { useSyncExternalStore } from "react";

const ADMIN_SETTINGS_KEY = "examforge.adminSettings.v1";

export interface AdminSettings {
  /** Whether admins/teachers may opt in (per run) to view Deleted-Syllabus tagged questions. */
  allowDeletedSyllabus: boolean;
}

const DEFAULT_ADMIN_SETTINGS: AdminSettings = {
  allowDeletedSyllabus: false,
};

let cachedRaw: string | null = null;
let cachedSettings: AdminSettings = DEFAULT_ADMIN_SETTINGS;
const listeners = new Set<() => void>();

function parseSettings(raw: string | null): AdminSettings {
  if (!raw) return DEFAULT_ADMIN_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Partial<AdminSettings> | null;
    return {
      allowDeletedSyllabus: Boolean(parsed?.allowDeletedSyllabus),
    };
  } catch {
    return DEFAULT_ADMIN_SETTINGS;
  }
}

export function getAdminSettings(): AdminSettings {
  if (typeof window === "undefined") return DEFAULT_ADMIN_SETTINGS;
  try {
    const raw = window.localStorage.getItem(ADMIN_SETTINGS_KEY);
    if (raw === cachedRaw) return cachedSettings;
    cachedRaw = raw;
    cachedSettings = parseSettings(raw);
    return cachedSettings;
  } catch {
    return DEFAULT_ADMIN_SETTINGS;
  }
}

export function isDeletedSyllabusUnlocked(): boolean {
  return getAdminSettings().allowDeletedSyllabus;
}

export function setAllowDeletedSyllabus(enabled: boolean): void {
  const next: AdminSettings = {
    ...getAdminSettings(),
    allowDeletedSyllabus: Boolean(enabled),
  };
  const serialized = JSON.stringify(next);
  cachedRaw = serialized;
  cachedSettings = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(ADMIN_SETTINGS_KEY, serialized);
    } catch {
      /* ignore localStorage errors */
    }
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === ADMIN_SETTINGS_KEY || e.key === null) {
      cachedRaw = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getServerSnapshot(): boolean {
  return false;
}

/** Reactive client hook returning whether Admin has unlocked per-run Deleted-Syllabus access. */
export function useDeletedSyllabusUnlocked(): boolean {
  return useSyncExternalStore(subscribe, isDeletedSyllabusUnlocked, getServerSnapshot);
}
