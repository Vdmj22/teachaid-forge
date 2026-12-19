import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Clock, RefreshCw, RotateCcw } from "lucide-react";
import {
  clearStudentWorksheet,
  listStudentWorksheets,
  markStudentWorksheetDone,
  type StudentWorksheetRecord,
} from "@/lib/student-worksheets";

interface StudentWorksheetsReviewCardProps {
  schoolId: string;
  reviewerUserId: string;
  /** Optional map of parent user_id -> parent label (email or display name) for staff clarity. */
  parentLabels?: Record<string, string>;
  onPendingCountChange?: (count: number) => void;
}

/**
 * Staff review card (Teachers & Admins in My School) displaying pending student worksheets
 * with "Mark Done" (unlocks next worksheet & prunes completed history to latest 25/student)
 * and "Reset / Clear" controls.
 */
export function StudentWorksheetsReviewCard({
  schoolId,
  reviewerUserId,
  parentLabels,
  onPendingCountChange,
}: StudentWorksheetsReviewCardProps) {
  const [records, setRecords] = useState<StudentWorksheetRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listStudentWorksheets({ schoolId });
      setRecords(list);
      onPendingCountChange?.(list.filter((r) => r.status === "pending_review").length);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load student worksheets.");
    } finally {
      setLoading(false);
    }
  }, [schoolId, onPendingCountChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const pending = records.filter((r) => r.status === "pending_review");
  const completed = records.filter((r) => r.status === "done");

  async function handleMarkDone(record: StudentWorksheetRecord) {
    setBusyId(record.id);
    try {
      await markStudentWorksheetDone({
        schoolId,
        worksheetId: record.id,
        parentUserId: record.parentUserId,
        reviewerUserId,
      });
      toast.success(`Marked "${record.studentName}"'s worksheet Done — next worksheet unlocked.`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark worksheet done.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleClear(record: StudentWorksheetRecord) {
    setBusyId(record.id);
    try {
      await clearStudentWorksheet({ schoolId, worksheetId: record.id });
      toast.success(`Cleared pending worksheet for ${record.studentName} — next worksheet unlocked.`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear worksheet.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">
            Student Worksheets Pending Review ({pending.length})
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Click <strong>Mark Done</strong> after checking a student&apos;s worksheet to unlock their next worksheet
            (retains up to 25 completed records per student).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {loading ? (
        <p className="mt-4 text-sm text-muted-foreground">Loading student worksheets…</p>
      ) : pending.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          No student worksheets are currently pending review.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {pending.map((item) => {
            const parentLabel = parentLabels?.[item.parentUserId];
            const isBusy = busyId === item.id;
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                      <Clock className="size-3" /> Pending Review
                    </span>
                    <strong className="text-foreground">{item.studentName}</strong>
                    {parentLabel && (
                      <span className="text-xs text-muted-foreground">({parentLabel})</span>
                    )}
                  </div>
                  <p className="mt-1 font-medium text-foreground">{item.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {[
                      item.classLevel,
                      item.subject,
                      `${item.questionIds.length} Qs`,
                      `${item.totalMarks} marks`,
                      new Date(item.createdAt).toLocaleString(),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleMarkDone(item)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
                  >
                    <CheckCircle2 className="size-3.5" />
                    {isBusy ? "Saving…" : "Mark Done"}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleClear(item)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-medium text-destructive hover:bg-muted disabled:opacity-50"
                  >
                    <RotateCcw className="size-3.5" /> Reset / Clear
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {completed.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setShowCompleted((v) => !v)}
            className="text-xs font-medium text-primary hover:underline"
          >
            {showCompleted
              ? `Hide completed worksheets (${completed.length})`
              : `View completed worksheets (${completed.length})`}
          </button>
          {showCompleted && (
            <ul className="mt-2 max-h-60 divide-y divide-border/70 overflow-auto text-xs">
              {completed.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-foreground">{item.studentName}</span>
                    <span className="text-muted-foreground"> · {item.title}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {" "}
                      ({item.questionIds.length} Qs · {item.totalMarks}M)
                    </span>
                  </div>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    Done {item.completedAt ? new Date(item.completedAt).toLocaleDateString() : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
