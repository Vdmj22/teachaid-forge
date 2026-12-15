import { useMemo, useRef, useState } from "react";
import { CheckCircle2, FileJson, Loader2, Upload, X, AlertTriangle, MinusCircle } from "lucide-react";
import { toast } from "sonner";
import { QuestionFigure } from "@/components/QuestionFigure";
import {
  collectReadyFigureUpdates,
  parseAndValidateFigImport,
  type FigImportPreviewRow,
} from "@/lib/figure-batch";
import { bulkUpdateFigureSvgs } from "@/lib/store";
import type { Question } from "@/lib/types";

interface ImportFigFileModalProps {
  questions: readonly Question[];
  onClose: () => void;
}

export function ImportFigFileModal({ questions, onClose }: ImportFigFileModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [rawInput, setRawInput] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const { rows, parseError, recoveredFromTruncatedJson } = useMemo(
    () => parseAndValidateFigImport(rawInput, questions),
    [rawInput, questions],
  );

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
    try {
      const text = await file.text();
      setFileName(file.name);
      setRawInput(text);
    } catch {
      toast.error("Could not read that file. Please try again.");
    }
  }

  async function handleApply() {
    if (!readyUpdates.length || applying) return;
    setApplying(true);
    setProgress({ done: 0, total: readyUpdates.length });
    try {
      const { updated, failed } = await bulkUpdateFigureSvgs(readyUpdates, (done, total) => {
        setProgress({ done, total });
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
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-bold">Import Fig File (Bulk SVG Uploader)</h2>
            <p className="text-xs text-muted-foreground">
              Upload <code className="font-mono">examforge-fig-list.json</code> or paste JSON /{" "}
              <code className="font-mono">&lt;svg data-qid=&quot;EF-14704&quot;&gt;…&lt;/svg&gt;</code> blocks. Matches{" "}
              <code className="font-mono">q_code</code>, full ID, or 8-char UUID prefix (case-insensitive) and
              recovers complete diagrams from truncated JSON automatically.
            </p>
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
            {rawInput.trim() && (
              <button
                type="button"
                disabled={applying}
                onClick={() => {
                  setRawInput("");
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
            onChange={(e) => setRawInput(e.target.value)}
            rows={5}
            placeholder={`Paste JSON like:\n[{"q_code": "EF-00142", "svg": "<svg viewBox=\\"0 0 240 160\\">...</svg>"}]\n\nOr paste raw blocks like:\n<svg data-qid="EF-00142" viewBox="0 0 240 160">...</svg>`}
            className="w-full rounded-lg border border-input bg-background p-3 font-mono text-xs outline-none focus:ring-2 focus:ring-ring/40"
          />

          {parseError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
              {parseError}
            </div>
          )}

          {recoveredFromTruncatedJson && rows.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
              Truncated JSON detected — automatically extracted {rows.length} complete diagram entr
              {rows.length === 1 ? "y" : "ies"} so you can import them cleanly.
            </div>
          )}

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
              ? `Saving figures in batches of 25… (${progress.done} / ${progress.total})`
              : readyUpdates.length > 0
                ? `${readyUpdates.length} matched question${readyUpdates.length === 1 ? "" : "s"} will be updated with sanitized SVG figures.`
                : "Upload a file or paste SVG entries to preview before saving."}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={applying}
              onClick={onClose}
              className="rounded-md border border-input bg-background px-3.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={applying || readyUpdates.length === 0}
              onClick={() => void handleApply()}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-paper hover:opacity-90 disabled:opacity-50"
            >
              {applying && <Loader2 className="size-3.5 animate-spin" />}
              {applying ? "Applying…" : `Apply Figures (${readyUpdates.length})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
