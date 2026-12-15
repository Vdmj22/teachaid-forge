/**
 * Pure worksheet versioning and role-based edit lock rules (Admin vs. Teacher)
 * shared across Paper Designer save flows (Supabase and guest localStorage).
 */

const VERSION_SUFFIX_RE = /\s*\(v(\d+)\)\s*$/i;

/**
 * Generates a unique copy title by appending the next available `(v2)`, `(v3)`, ...
 * suffix whenever a worksheet is saved as a copy or collides with an existing title.
 */
export function nextCopyTitle(baseTitle: string, existingTitles: readonly string[]): string {
  const trimmed = baseTitle.trim() || "Untitled paper";
  const root = trimmed.replace(VERSION_SUFFIX_RE, "").trim() || "Untitled paper";
  const taken = new Set(existingTitles.map((t) => t.trim().toLowerCase()));

  let version = 2;
  let candidate = `${root} (v${version})`;
  while (taken.has(candidate.toLowerCase())) {
    version += 1;
    candidate = `${root} (v${version})`;
  }
  return candidate;
}

export type WorksheetEditMode =
  | "admin_unlimited"
  | "teacher_initial"
  | "teacher_final_session"
  | "teacher_locked";

export interface WorksheetEditPolicy {
  mode: WorksheetEditMode;
  canEditQuestions: boolean;
  isLocked: boolean;
  badgeLabel: string | null;
  helperText: string | null;
}

/**
 * Resolves Admin vs. Teacher worksheet editing permissions:
 * - Admin (and local guest mode): unlimited editing at all times — never locked.
 * - Teacher (initial creation / active draft before first explicit save or reopen): normal editing.
 * - Teacher (after saving or reopening):
 *     - postSaveEditUsed === false -> 1 final post-save edit session available.
 *     - postSaveEditUsed === true  -> permanently locked for Teacher (Admin access only).
 */
export function resolveWorksheetEditPolicy(opts: {
  role: string | null | undefined;
  isPostSavePhase: boolean;
  postSaveEditUsed?: boolean | undefined;
}): WorksheetEditPolicy {
  if (opts.role !== "teacher") {
    return {
      mode: "admin_unlimited",
      canEditQuestions: true,
      isLocked: false,
      badgeLabel: null,
      helperText: null,
    };
  }

  if (!opts.isPostSavePhase) {
    return {
      mode: "teacher_initial",
      canEditQuestions: true,
      isLocked: false,
      badgeLabel: "Draft session · Normal editing before saving",
      helperText: "Edit, swap, reorder, or remove questions freely until you save this worksheet.",
    };
  }

  if (opts.postSaveEditUsed) {
    return {
      mode: "teacher_locked",
      canEditQuestions: false,
      isLocked: true,
      badgeLabel: "Locked for Teacher · Admin access only",
      helperText:
        "This worksheet’s post-save edit session has been used. Question editing, swapping, deletion, and reordering are disabled for teachers.",
    };
  }

  return {
    mode: "teacher_final_session",
    canEditQuestions: true,
    isLocked: false,
    badgeLabel: "Teacher: 1 final edit session available",
    helperText:
      "You have one final post-save edit session. Saving your modification will permanently lock this worksheet for teachers.",
  };
}

/**
 * Legacy helper kept for compatibility: returns true when a teacher's post-save edit is locked.
 */
export function isWorksheetEditLocked(config: {
  postSaveEditUsed?: boolean | undefined;
  hasUsedSingleEdit?: boolean | undefined;
}): boolean {
  return Boolean(config.postSaveEditUsed ?? config.hasUsedSingleEdit);
}
