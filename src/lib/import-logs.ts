import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "./school";

export type ImportBatchType = "Questions" | "Questions + SVG" | "SVG Figures";
export type ImportLogStatus = "Success" | "Partial" | "Failed";

export interface ImportLogEntry {
  id: string;
  createdAt: string;
  fileName: string;
  batchType: ImportBatchType;
  classLevel: string;
  subject: string;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  status: ImportLogStatus;
  notes?: string | undefined;
  schoolId?: string | null | undefined;
}

export interface NewImportLogInput {
  fileName: string;
  batchType: ImportBatchType;
  classLevel?: string | undefined;
  subject?: string | undefined;
  addedCount: number;
  updatedCount?: number | undefined;
  skippedCount?: number | undefined;
  status?: ImportLogStatus | undefined;
  notes?: string | undefined;
  schoolId?: string | null | undefined;
}

const LOCAL_LOGS_KEY = "examforge.importLogs.v1";
const LOGS_CHANGED_EVENT = "examforge:import-logs-changed";
const MAX_LOCAL_LOGS = 500;

let cloudImportLogsSupported = true;

function newLogId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function readLocalImportLogs(): ImportLogEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ImportLogEntry => Boolean(item && typeof item === "object" && typeof (item as ImportLogEntry).id === "string"))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

function writeLocalImportLogs(entries: ImportLogEntry[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_LOGS_KEY, JSON.stringify(entries.slice(0, MAX_LOCAL_LOGS)));
  } catch {
    /* ignore storage quota */
  }
}

export function notifyImportLogsChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(LOGS_CHANGED_EVENT));
  }
}

function inferStatus(added: number, updated: number, skipped: number, explicit?: ImportLogStatus): ImportLogStatus {
  if (explicit) return explicit;
  if (added + updated > 0 && skipped === 0) return "Success";
  if (added + updated > 0 && skipped > 0) return "Partial";
  if (skipped > 0) return "Partial";
  return "Failed";
}

interface ImportLogRow {
  id: string;
  created_at: string;
  file_name: string;
  batch_type: string;
  class_level: string | null;
  subject: string | null;
  added_count: number | null;
  updated_count: number | null;
  skipped_count: number | null;
  status: string;
  notes?: string | null;
  school_id?: string | null;
}

function fromCloudRow(row: ImportLogRow): ImportLogEntry {
  const batchType: ImportBatchType =
    row.batch_type === "SVG Figures" || row.batch_type === "Questions + SVG"
      ? row.batch_type
      : "Questions";
  const status: ImportLogStatus =
    row.status === "Partial" || row.status === "Failed" ? row.status : "Success";
  return {
    id: row.id,
    createdAt: row.created_at,
    fileName: row.file_name || "Pasted batch",
    batchType,
    classLevel: row.class_level ?? "",
    subject: row.subject ?? "",
    addedCount: Number(row.added_count) || 0,
    updatedCount: Number(row.updated_count) || 0,
    skippedCount: Number(row.skipped_count) || 0,
    status,
    notes: row.notes || undefined,
    schoolId: row.school_id ?? null,
  };
}

/**
 * Records a completed import event (Markdown, Ingestion Terminal, or SVG Figure batch)
 * to `import_logs` in Supabase when signed in to a school (falling back cleanly to localStorage
 * when in guest mode or if the table has not been provisioned yet).
 */
export async function recordImportLog(input: NewImportLogInput): Promise<ImportLogEntry> {
  const addedCount = Math.max(0, Math.round(input.addedCount));
  const updatedCount = Math.max(0, Math.round(input.updatedCount ?? 0));
  const skippedCount = Math.max(0, Math.round(input.skippedCount ?? 0));
  const entry: ImportLogEntry = {
    id: newLogId(),
    createdAt: new Date().toISOString(),
    fileName: input.fileName.trim() || "Pasted batch",
    batchType: input.batchType,
    classLevel: (input.classLevel ?? "").trim(),
    subject: (input.subject ?? "").trim(),
    addedCount,
    updatedCount,
    skippedCount,
    status: inferStatus(addedCount, updatedCount, skippedCount, input.status),
    notes: input.notes?.trim() || undefined,
    schoolId: input.schoolId ?? null,
  };

  const existing = readLocalImportLogs();
  writeLocalImportLogs([entry, ...existing.filter((x) => x.id !== entry.id)]);
  notifyImportLogsChanged();

  if (entry.schoolId && cloudImportLogsSupported) {
    try {
      const sb = supabase as unknown as {
        from: (table: string) => {
          insert: (payload: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
        };
      };
      const { error } = await sb.from("import_logs").insert({
        id: entry.id,
        school_id: entry.schoolId,
        file_name: entry.fileName,
        batch_type: entry.batchType,
        class_level: entry.classLevel,
        subject: entry.subject,
        added_count: entry.addedCount,
        updated_count: entry.updatedCount,
        skipped_count: entry.skippedCount,
        status: entry.status,
        notes: entry.notes ?? null,
        created_at: entry.createdAt,
      });
      if (error && /import_logs|relation|does not exist|schema cache/i.test(error.message ?? "")) {
        cloudImportLogsSupported = false;
      }
    } catch {
      /* local copy is already persisted */
    }
  }

  return entry;
}

/** Loads import logs for a school (merging Supabase `import_logs` with local entries). */
export async function loadImportLogs(schoolId: string | null): Promise<ImportLogEntry[]> {
  const local = readLocalImportLogs().filter((e) => !schoolId || !e.schoolId || e.schoolId === schoolId);
  if (!schoolId || !cloudImportLogsSupported) return local;

  try {
    const sb = supabase as unknown as {
      from: (table: string) => {
        select: (cols: string) => {
          eq: (col: string, val: string) => {
            order: (col: string, opts: { ascending: boolean }) => {
              limit: (n: number) => Promise<{ data: ImportLogRow[] | null; error: { message?: string } | null }>;
            };
          };
        };
      };
    };
    const { data, error } = await sb
      .from("import_logs")
      .select("id,created_at,file_name,batch_type,class_level,subject,added_count,updated_count,skipped_count,status,notes,school_id")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(250);
    if (error) {
      if (/import_logs|relation|does not exist|schema cache/i.test(error.message ?? "")) {
        cloudImportLogsSupported = false;
      }
      return local;
    }
    const cloudEntries = (data ?? []).map(fromCloudRow);
    const byId = new Map<string, ImportLogEntry>();
    for (const e of cloudEntries) byId.set(e.id, e);
    for (const e of local) if (!byId.has(e.id)) byId.set(e.id, e);
    return Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return local;
  }
}

export function filterImportLogs(
  logs: readonly ImportLogEntry[],
  filters: {
    query?: string | undefined;
    batchType?: ImportBatchType | "All" | undefined;
    status?: ImportLogStatus | "All" | undefined;
  },
): ImportLogEntry[] {
  const needle = (filters.query ?? "").trim().toLowerCase();
  return logs.filter((entry) => {
    if (filters.batchType && filters.batchType !== "All" && entry.batchType !== filters.batchType) {
      return false;
    }
    if (filters.status && filters.status !== "All" && entry.status !== filters.status) {
      return false;
    }
    if (needle) {
      const hay = `${entry.fileName} ${entry.batchType} ${entry.classLevel} ${entry.subject} ${entry.status} ${entry.notes ?? ""}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

export function useImportLogs(): { logs: ImportLogEntry[]; loading: boolean; refresh: () => void } {
  const { ready, school } = useSchool();
  const schoolId = school?.id ?? null;
  const [logs, setLogs] = useState<ImportLogEntry[]>(() => readLocalImportLogs());
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const list = await loadImportLogs(schoolId);
      setLogs(list);
    } finally {
      setLoading(false);
    }
  }, [ready, schoolId]);

  useEffect(() => {
    void load();
    const onChanged = () => void load();
    window.addEventListener(LOGS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(LOGS_CHANGED_EVENT, onChanged);
  }, [load]);

  return { logs, loading, refresh: () => void load() };
}
