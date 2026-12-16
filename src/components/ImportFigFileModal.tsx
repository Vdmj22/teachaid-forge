import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, FileClock, FileJson, Loader2, Upload, X, AlertTriangle, MinusCircle } from "lucide-react";
import { toast } from "sonner";
import { ImportLogsPanel } from "@/components/ImportLogsView";
import { QuestionFigure } from "@/components/QuestionFigure";
import {
  collectReadyFigureUpdates,
  MAX_FIG_IMPORT_BYTES,
  MAX_FIG_IMPORT_CHARS,
  MAX_FIG_IMPORT_ITEMS,
  parseAndValidateFigImport,
  type FigImportPreviewRow,
} from "@/lib/figure-batch";
import { recordImportLog } from "@/lib/import-logs";
import { useSchool } from "@/lib/school";
import { bulkUpdateFigureSvgs } from "@/lib/store";
import type { Question } from "@/lib/types";

interface ImportFigFileModalProps {
  questions: readonly Question[];
  onClose: () => void;
}

const PREVIEW_DEBOUNCE_MS = 300;

export function ImportFigFileModal({ questions, onClose }: ImportFigFileModalProps) {
  const { school } = useSchool();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [modalTab, setModalTab] = useState<"import" | "logs">("import");
  const [rawInput, setRawInput] = useState("");
  const [debouncedInput, setDebouncedInput] = useState("");
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const isOversizedInput = rawInput.length > MAX_FIG_IMPORT_CHARS;

  // Debounce live textarea parsing by 300ms so large pastes never freeze keystrokes.
  useEffect(() => {
    if (!rawInput.trim() || isOversizedInput) {
      setDebouncedInput("");
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedInput(rawInput);
    }, PREVIEW_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [rawInput, isOversizedInput]);

  const isDebouncing = Boolean(rawInput.trim() && !isOversizedInput && debouncedInput !== rawInput);

  const { rows, parseError, recoveredFromTruncatedJson, truncatedItemCount } = useMemo(() => {
    if (isOversizedInput) {
      return {
        rows: [] as FigImportPreviewRow[],
        parseError: `Input exceeds the 2 MB / ${MAX_FIG_IMPORT_CHARS.toLocaleString()}-character safety limit (${rawInput.length.toLocaleString()} characters pasted). Split your figures into smaller batches (up to ${MAX_FIG_IMPORT_ITEMS} items) and try again.`,
        recoveredFromTruncatedJson: false,
        truncatedItemCount: 0,
      };
    }
    return parseAndValidateFigImport(debouncedInput, questions);
  }, [debouncedInput, isOversizedInput, rawInput.length, questions]);

  const activeError = sizeError ?? parseError;
  const readyUpdates = useMemo(() => collectReadyFigureUpdates(rows), [rows]);

  const counts = useMemo(() => {
    let ready = 0;
    let skipped = 0;
    let invalid = 0;
    for (const r of rows) {
      if (r.status === "ready") ready++;
      else if (r.status === "skipped_empty") skipped++;
      else invalid++;
    }
    return { ready, skipped, invalid };
  }, [rows]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_FIG_IMPORT_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(2);
      const msg = `File "${file.name}" is ${mb} MB, which exceeds the 2 MB upload limit. Split it into smaller batches (up to ${MAX_FIG_IMPORT_ITEMS} items) and try again.`;
      setSizeError(msg);
      toast.error(msg);
      return;
    }
    try {
      const text = await file.text();
      if (text.length > MAX_FIG_IMPORT_CHARS) {
        const msg = `File "${file.name}" has ${text.length.toLocaleString()} characters, exceeding the ${MAX_FIG_IMPORT_CHARS.toLocaleString()}-character limit. Split it into smaller batches and try again.`;
        setSizeError(msg);
        toast.error(msg);
        return;
      }
      setSizeError(null);
      setFileName(file.name);
      setRawInput(text);
    } catch {
      toast.error("Could not read that file. Please try again.");
    }
  }

  async function handleApply() {
    if (!readyUpdates.length || applying || isDebouncing || Boolean(activeError)) return;
    setApplying(true);
    setProgress({ done: 0, total: readyUpdates.length });
    try {
      const { updated, failed } = await bulkUpdateFigureSvgs(readyUpdates, (done, total) => {
        setProgress({ done, total });
      });
      const updatedIds = new Set(readyUpdates.map((u) => u.id));
      const matchedQuestions = questions.filter((q) => updatedIds.has(q.id));
      const classes = Array.from(new Set(matchedQuestions.map((q) => q.classLevel).filter(Boolean)));
      const subjects = Array.from(new Set(matchedQuestions.map((q) => q.subject).filter(Boolean)));
      void recordImportLog({
        fileName: fileName ?? "Pasted batch",
        batchType: "SVG Figures",
        classLevel: classes.join(", "),
        subject: subjects.join(", "),
        addedCount: 0,
        updatedCount: updated,
        skippedCount: counts.skipped + counts.invalid + failed,
        status: updated > 0 ? (failed > 0 || counts.invalid > 0 ? "Partial" : "Success") : "Failed",
        schoolId: school?.id ?? null,
      });
      if (failed > 0 && updated === 0) {
        toast.error(`Could not save figures (${failed} failed). Please check your connection and try again.`);
      } else if (failed > 0) {
        toast.warning(`Applied ${updated} figure${updated === 1 ? "" : "s"}, ${failed} failed.`);
        onClose();
      } else {
        toast.success(
          `Applied ${updated} SVG figure${updated === 1 ? "" : "s"}${counts.skipped ? ` · ${counts.skipped} empty skipped` : ""}.`,
        );
        onClose();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to apply figures.");
    } finally {
      setApplying(false);
    }
  }

  function statusBadge(row: FigImportPreviewRow) {
    if (row.status === "ready") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-semibold text-success">
          <CheckCircle2 className="size-3" /> Ready
        </span>
      );
    }
    if (row.status === "skipped_empty") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          <MinusCircle className="size-3" /> Skipped - Empty SVG
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] font-semibold text-destructive">
        <AlertTriangle className="size-3" /> {row.statusLabel}
      </span>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!applying) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-paper"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-bold">Import Fig File (Bulk SVG Uploader)</h2>
            <p className="text-xs text-muted-foreground">
              Upload <code className="font-mono">examforge-fig-list.json</code> or paste JSON /{" "}
              <code className="font-mono">&lt;svg data-qid=&quot;EF-14704&quot;&gt;…&lt;/svg&gt;</code> blocks (max 2
              MB, {MAX_FIG_IMPORT_ITEMS} items/batch, 60 KB/SVG). Matches <code className="font-mono">q_code</code>,
              full ID, or 8-char UUID prefix.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setModalTab("import")}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 font-medium transition-colors ${
                  modalTab === "import" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Upload className="size-3.5" /> Import
              </button>
              <button
                type="button"
                onClick={() => setModalTab("logs")}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 font-medium transition-colors ${
                  modalTab === "logs" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <FileClock className="size-3.5" /> Import Logs
              </button>
            </div>
            <button
              type="button"
              disabled={applying}
              onClick={onClose}
              aria-label="Close modal"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>

        {modalTab === "logs" ? (
          <div className="flex-1 overflow-y-auto p-5">
            <ImportLogsPanel compact />
          </div>
        ) : (
          <>
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.svg,.txt,.html"
              className="sr-only"
              onChange={(e) => void handleFileSelect(e)}
            />
            <button
              type="button"
              disabled={applying}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:opacity-50"
            >
              <Upload className="size-3.5" /> Upload .json / .svg file
            </button>
            {fileName && (
              <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                <FileJson className="size-3.5 text-primary" /> {fileName}
              </span>
            )}
            {isDebouncing && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> Validating preview…
              </span>
            )}
            {(rawInput.trim() || sizeError) && (
              <button
                type="button"
                disabled={applying}
                onClick={() => {
                  setRawInput("");
                  setDebouncedInput("");
                  setSizeError(null);
                  setFileName(null);
                }}
                className="ml-auto text-xs text-muted-foreground hover:text-foreground hover:underline"
              >
                Clear input
              </button>
            )}
          </div>

          <textarea
            value={rawInput}
            disabled={applying}
            onChange={(e) => {
              setSizeError(null);
              setRawInput(e.target.value);
            }}
            rows={5}
            placeholder={`Paste JSON like:\n[{"q_code": "EF-14704", "svg": "<svg viewBox=\\"0 0 240 160\\">...</svg>"}]\n\nOr paste raw blocks like:\n<svg data-qid="EF-14704" viewBox="0 0 240 160">...</svg>`}
            className="w-full rounded-lg border border-input bg-background p-3 font-mono text-xs outline-none focus:ring-2 focus:ring-ring/40"
          />

          {activeError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
              {activeError}
            </div>
          )}

          {recoveredFromTruncatedJson && rows.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
              Truncated JSON detected — automatically extracted {rows.length} complete diagram entr
              {rows.length === 1 ? "y" : "ies"} so you can import them cleanly.
            </div>
          )}

          {truncatedItemCount && truncatedItemCount > 0 ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
              Batch cap applied: showing the first {MAX_FIG_IMPORT_ITEMS} entries ({truncatedItemCount} additional item
              {truncatedItemCount === 1 ? "" : "s"} omitted). Import the remaining items in a follow-up batch.
            </div>
          ) : null}

          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-success/15 px-2.5 py-1 font-semibold text-success">
                  Ready: {counts.ready}
                </span>
                <span className="rounded-full bg-muted px-2.5 py-1 font-medium text-muted-foreground">
                  Skipped - Empty SVG: {counts.skipped}
                </span>
                {counts.invalid > 0 && (
                  <span className="rounded-full bg-destructive/15 px-2.5 py-1 font-semibold text-destructive">
                    Invalid: {counts.invalid}
                  </span>
                )}
                <span className="ml-auto text-muted-foreground">
                  Batched save: 25 rows / batch
                </span>
              </div>

              <div className="overflow-hidden rounded-lg border border-border">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 backdrop-blur-xs">
                      <tr>
                        <th className="px-3 py-2 font-semibold">q_code</th>
                        <th className="px-3 py-2 font-semibold">Question snippet</th>
                        <th className="px-3 py-2 font-semibold">SVG preview</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-card">
                      {rows.map((row) => (
                        <tr key={`${row.index}-${row.rawCode}`} className="align-middle">
                          <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-foreground">
                            {row.rawCode}
                          </td>
                          <td className="max-w-xs px-3 py-2 text-muted-foreground">
                            <p className="line-clamp-2">{row.contentSnippet}</p>
                          </td>
                          <td className="px-3 py-2">
                            {row.sanitizedSvg ? (
                              <QuestionFigure
                                figureSvg={row.sanitizedSvg}
                                alt={`SVG preview for ${row.rawCode}`}
                                className="h-14 w-24 rounded border border-border bg-white p-1"
                              />
                            ) : (
                              <span className="text-[11px] italic text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">{statusBadge(row)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3">
          <div className="text-xs text-muted-foreground">
            {applying && progress
              ? `Saving figures (${progress.done} / ${progress.total})…`
              : readyUpdates.length > 0
                ? `${readyUpdates.length} matched question${readyUpdates.length === 1 ? "" : "s"} will be updated (sets figure_svg and needs_figure = false).`
                : "Upload or paste figures to preview and apply."}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={applying}
              onClick={onClose}
              className="rounded-md border border-input bg-background px-3.5 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={applying || isDebouncing || Boolean(activeError) || readyUpdates.length === 0}
              onClick={() => void handleApply()}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
            >
              {applying && <Loader2 className="size-3.5 animate-spin" />}
              Apply Figures{readyUpdates.length > 0 ? ` (${readyUpdates.length})` : ""}
            </button>
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
