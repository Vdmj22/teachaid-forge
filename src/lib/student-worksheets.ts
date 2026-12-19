import { supabase } from "@/integrations/supabase/client";

export type StudentWorksheetStatus = "pending_review" | "done";

export interface StudentWorksheetRecord {
  id: string;
  schoolId: string;
  parentUserId: string;
  studentName: string;
  title: string;
  classLevel: string;
  subject: string;
  board: string;
  totalMarks: number;
  questionIds: string[];
  includeAnswerKey: boolean;
  status: StudentWorksheetStatus;
  createdAt: string;
  completedAt: string | null;
  reviewedBy: string | null;
}

export const MAX_COMPLETED_WORKSHEETS_PER_STUDENT = 25;
export const STUDENT_LOCK_BANNER_TEXT =
  "Current worksheet in progress — ask your Parent or Teacher to click Done to unlock the next worksheet";

const LOCAL_WORKSHEETS_KEY_PREFIX = "examforge.studentWorksheets.v1:";
const LOCAL_POLICY_KEY_PREFIX = "examforge.answerKeyPolicy.v1:";
const LOCAL_PIN_KEY_PREFIX = "examforge.studentPinHash.v1:";

let cloudStudentWorksheetsAvailable = true;

function isMissingRelationOrColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const msg = String(error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "42883" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    code === "PGRST202" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("could not find the function") ||
    msg.includes("schema cache")
  );
}

/** Validates an optional 4-digit numeric Student PIN. */
export function isValidStudentPin(pin: string): boolean {
  return /^\d{4}$/.test(pin.trim());
}

/** Hashes a 4-digit PIN with a scoped salt using SHA-256 so plaintext PINs are never persisted. */
export async function hashStudentPin(pin: string, salt: string): Promise<string> {
  const cleanPin = pin.trim();
  if (!isValidStudentPin(cleanPin)) {
    throw new Error("Student PIN must be exactly 4 digits.");
  }
  const payload = `examforge-student-pin-v1:${salt.trim()}:${cleanPin}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoded = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Deterministic fallback for non-secure test contexts without SubtleCrypto
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < payload.length; i++) {
    const c = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `fb-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

/** Constant-time verification of a 4-digit PIN against its stored hash. */
export async function verifyStudentPin(
  pin: string,
  salt: string,
  storedHash: string | null | undefined,
): Promise<boolean> {
  const expected = (storedHash ?? "").trim();
  if (!expected) return true;
  if (!isValidStudentPin(pin)) return false;
  const candidate = await hashStudentPin(pin, salt);
  if (candidate.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) {
    diff |= candidate.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Pure retention helper: preserves all `pending_review` rows and retains ONLY
 * the latest `keepMax` (default 25) completed (`done`) records per student.
 */
export function pruneCompletedWorksheets<
  T extends {
    id: string;
    parentUserId: string;
    status: StudentWorksheetStatus;
    createdAt: string;
    completedAt?: string | null | undefined;
  },
>(records: readonly T[], keepMax = MAX_COMPLETED_WORKSHEETS_PER_STUDENT): { kept: T[]; pruneIds: string[] } {
  const pending: T[] = [];
  const doneByParent = new Map<string, T[]>();

  for (const r of records) {
    if (r.status === "pending_review") {
      pending.push(r);
    } else {
      const list = doneByParent.get(r.parentUserId) ?? [];
      list.push(r);
      doneByParent.set(r.parentUserId, list);
    }
  }

  const keptDone: T[] = [];
  const pruneIds: string[] = [];

  for (const list of doneByParent.values()) {
    const sorted = [...list].sort((a, b) => {
      const ta = Date.parse(a.completedAt || a.createdAt) || 0;
      const tb = Date.parse(b.completedAt || b.createdAt) || 0;
      if (tb !== ta) return tb - ta;
      return b.id.localeCompare(a.id);
    });
    keptDone.push(...sorted.slice(0, Math.max(0, keepMax)));
    for (const extra of sorted.slice(Math.max(0, keepMax))) {
      pruneIds.push(extra.id);
    }
  }

  const kept = [...pending, ...keptDone].sort((a, b) => {
    const ta = Date.parse(a.createdAt) || 0;
    const tb = Date.parse(b.createdAt) || 0;
    return tb - ta;
  });

  return { kept, pruneIds };
}

/** Returns the active pending_review worksheet (if any) locking next-worksheet generation. */
export function findPendingStudentWorksheet(
  records: readonly StudentWorksheetRecord[],
): StudentWorksheetRecord | null {
  return records.find((r) => r.status === "pending_review") ?? null;
}

// ---------------- Local fallback helpers (when migration 0017 is not yet applied) ----------------

function readLocalWorksheets(schoolId: string): StudentWorksheetRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_WORKSHEETS_KEY_PREFIX}${schoolId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as StudentWorksheetRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalWorksheets(schoolId: string, records: StudentWorksheetRecord[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${LOCAL_WORKSHEETS_KEY_PREFIX}${schoolId}`, JSON.stringify(records));
  } catch {
    /* ignore storage quota errors */
  }
}

export function readLocalAnswerKeyPolicy(schoolId: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(`${LOCAL_POLICY_KEY_PREFIX}${schoolId}`);
  } catch {
    return null;
  }
}

export function writeLocalAnswerKeyPolicy(schoolId: string, policy: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${LOCAL_POLICY_KEY_PREFIX}${schoolId}`, policy);
  } catch {
    /* ignore */
  }
}

export function readLocalStudentPinHash(userId: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(`${LOCAL_PIN_KEY_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

export function writeLocalStudentPinHash(userId: string, hash: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (!hash) window.localStorage.removeItem(`${LOCAL_PIN_KEY_PREFIX}${userId}`);
    else window.localStorage.setItem(`${LOCAL_PIN_KEY_PREFIX}${userId}`, hash);
  } catch {
    /* ignore */
  }
}

function mapRow(row: Record<string, unknown>): StudentWorksheetRecord {
  return {
    id: String(row["id"] ?? ""),
    schoolId: String(row["school_id"] ?? ""),
    parentUserId: String(row["parent_user_id"] ?? ""),
    studentName: String(row["student_name"] ?? "Student"),
    title: String(row["title"] ?? "Practice Worksheet"),
    classLevel: String(row["class_level"] ?? ""),
    subject: String(row["subject"] ?? ""),
    board: String(row["board"] ?? ""),
    totalMarks: Number(row["total_marks"] ?? 0),
    questionIds: Array.isArray(row["question_ids"])
      ? (row["question_ids"] as unknown[]).map(String).filter(Boolean)
      : [],
    includeAnswerKey: Boolean(row["include_answer_key"]),
    status: row["status"] === "done" ? "done" : "pending_review",
    createdAt: String(row["created_at"] ?? new Date().toISOString()),
    completedAt: row["completed_at"] ? String(row["completed_at"]) : null,
    reviewedBy: row["reviewed_by"] ? String(row["reviewed_by"]) : null,
  };
}

// ---------------- Data operations ----------------

export async function listStudentWorksheets(params: {
  schoolId: string;
  parentUserId?: string;
}): Promise<StudentWorksheetRecord[]> {
  if (cloudStudentWorksheetsAvailable) {
    let query = supabase
      .from("student_worksheets")
      .select(
        "id, school_id, parent_user_id, student_name, title, class_level, subject, board, total_marks, question_ids, include_answer_key, status, created_at, completed_at, reviewed_by",
      )
      .eq("school_id", params.schoolId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (params.parentUserId) {
      query = query.eq("parent_user_id", params.parentUserId);
    }
    const { data, error } = await query;
    if (!error && Array.isArray(data)) {
      return data.map((r) => mapRow(r as unknown as Record<string, unknown>));
    }
    if (isMissingRelationOrColumnError(error)) {
      cloudStudentWorksheetsAvailable = false;
    } else if (error) {
      throw new Error(error.message);
    }
  }

  const local = readLocalWorksheets(params.schoolId);
  return params.parentUserId
    ? local.filter((r) => r.parentUserId === params.parentUserId)
    : local;
}

export async function createPendingStudentWorksheet(input: {
  schoolId: string;
  parentUserId: string;
  studentName: string;
  title: string;
  classLevel: string;
  subject: string;
  board: string;
  totalMarks: number;
  questionIds: string[];
  includeAnswerKey: boolean;
}): Promise<StudentWorksheetRecord> {
  if (cloudStudentWorksheetsAvailable) {
    const { data, error } = await supabase
      .from("student_worksheets")
      .insert({
        school_id: input.schoolId,
        parent_user_id: input.parentUserId,
        student_name: input.studentName.trim() || "Student",
        title: input.title.trim() || "Practice Worksheet",
        class_level: input.classLevel.trim(),
        subject: input.subject.trim(),
        board: input.board.trim(),
        total_marks: Math.max(0, Math.round(input.totalMarks)),
        question_ids: input.questionIds,
        include_answer_key: Boolean(input.includeAnswerKey),
        status: "pending_review",
      })
      .select(
        "id, school_id, parent_user_id, student_name, title, class_level, subject, board, total_marks, question_ids, include_answer_key, status, created_at, completed_at, reviewed_by",
      )
      .single();
    if (!error && data) {
      return mapRow(data as unknown as Record<string, unknown>);
    }
    if (isMissingRelationOrColumnError(error)) {
      cloudStudentWorksheetsAvailable = false;
    } else if (error) {
      throw new Error(error.message);
    }
  }

  const record: StudentWorksheetRecord = {
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `sw-${Date.now()}`,
    schoolId: input.schoolId,
    parentUserId: input.parentUserId,
    studentName: input.studentName.trim() || "Student",
    title: input.title.trim() || "Practice Worksheet",
    classLevel: input.classLevel.trim(),
    subject: input.subject.trim(),
    board: input.board.trim(),
    totalMarks: Math.max(0, Math.round(input.totalMarks)),
    questionIds: [...input.questionIds],
    includeAnswerKey: Boolean(input.includeAnswerKey),
    status: "pending_review",
    createdAt: new Date().toISOString(),
    completedAt: null,
    reviewedBy: null,
  };
  const existing = readLocalWorksheets(input.schoolId);
  writeLocalWorksheets(input.schoolId, [record, ...existing]);
  return record;
}

export async function markStudentWorksheetDone(params: {
  schoolId: string;
  worksheetId: string;
  parentUserId: string;
  reviewerUserId: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  if (cloudStudentWorksheetsAvailable) {
    const { error } = await supabase
      .from("student_worksheets")
      .update({
        status: "done",
        completed_at: nowIso,
        reviewed_by: params.reviewerUserId,
      })
      .eq("id", params.worksheetId)
      .eq("school_id", params.schoolId);
    if (!error) {
      // Defensive client-side prune in case DB trigger wasn't installed yet
      try {
        const all = await listStudentWorksheets({
          schoolId: params.schoolId,
          parentUserId: params.parentUserId,
        });
        const { pruneIds } = pruneCompletedWorksheets(all, MAX_COMPLETED_WORKSHEETS_PER_STUDENT);
        if (pruneIds.length > 0) {
          await supabase
            .from("student_worksheets")
            .delete()
            .in("id", pruneIds)
            .eq("school_id", params.schoolId);
        }
      } catch {
        // Trigger handles pruning server-side; ignore client-side cleanup errors.
      }
      return;
    }
    if (isMissingRelationOrColumnError(error)) {
      cloudStudentWorksheetsAvailable = false;
    } else {
      throw new Error(error.message);
    }
  }

  const local = readLocalWorksheets(params.schoolId).map((r) =>
    r.id === params.worksheetId
      ? {
          ...r,
          status: "done" as const,
          completedAt: nowIso,
          reviewedBy: params.reviewerUserId,
        }
      : r,
  );
  const { kept } = pruneCompletedWorksheets(local, MAX_COMPLETED_WORKSHEETS_PER_STUDENT);
  writeLocalWorksheets(params.schoolId, kept);
}

export async function clearStudentWorksheet(params: {
  schoolId: string;
  worksheetId: string;
}): Promise<void> {
  if (cloudStudentWorksheetsAvailable) {
    const { error } = await supabase
      .from("student_worksheets")
      .delete()
      .eq("id", params.worksheetId)
      .eq("school_id", params.schoolId);
    if (!error) return;
    if (isMissingRelationOrColumnError(error)) {
      cloudStudentWorksheetsAvailable = false;
    } else {
      throw new Error(error.message);
    }
  }

  const remaining = readLocalWorksheets(params.schoolId).filter((r) => r.id !== params.worksheetId);
  writeLocalWorksheets(params.schoolId, remaining);
}

export async function saveParentStudentProfile(params: {
  userId: string;
  schoolId: string;
  childName: string;
  newPin?: string | undefined;
  clearPin?: boolean | undefined;
}): Promise<{ childName: string; pinHash: string | null | undefined }> {
  const cleanName = params.childName.trim();
  if (!cleanName) throw new Error("Please enter a Student / Child name.");

  let nextPinHash: string | null | undefined = undefined;
  if (params.clearPin) {
    nextPinHash = null;
  } else if (params.newPin && params.newPin.trim().length > 0) {
    nextPinHash = await hashStudentPin(params.newPin.trim(), `${params.schoolId}:${params.userId}`);
  }

  const rpc = await supabase.rpc("update_parent_student_profile", {
    _child_name: cleanName,
    _pin_hash: nextPinHash ?? null,
    _clear_pin: Boolean(params.clearPin),
  });

  if (rpc.error) {
    if (!isMissingRelationOrColumnError(rpc.error)) {
      throw new Error(rpc.error.message);
    }
    // Fallback if migration 0017 RPC isn't applied yet: persist PIN hash locally
    if (nextPinHash !== undefined) {
      writeLocalStudentPinHash(params.userId, nextPinHash);
    }
  } else if (nextPinHash !== undefined) {
    writeLocalStudentPinHash(params.userId, nextPinHash);
  }

  return { childName: cleanName, pinHash: nextPinHash };
}
