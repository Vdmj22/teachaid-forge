import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileClock,
  RefreshCw,
  Search,
  X,
  XCircle,
} from "lucide-react";
import {
  filterImportLogs,
  useImportLogs,
  type ImportBatchType,
  type ImportLogEntry,
  type ImportLogStatus,
} from "@/lib/import-logs";

function formatTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function StatusCell({ status }: { status: ImportLogStatus }) {
  if (status === "Success") {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="size-3.5 shrink-0" />
        Success
      </span>
    );
  }
  if (status === "Partial") {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
        <AlertTriangle className="size-3.5 shrink-0" />
        Partial
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-medium text-destructive">
      <XCircle className="size-3.5 shrink-0" />
      Failed
    </span>
  );
}

export function ImportLogsPanel({
  compact = false,
}: {
  compact?: boolean | undefined;
}) {
  const { logs, loading, refresh } = useImportLogs();
  const [query, setQuery] = useState("");
  const [batchType, setBatchType] = useState<ImportBatchType | "All">("All");
  const [status, setStatus] = useState<ImportLogStatus | "All">("All");

  const filtered = useMemo(
    () => filterImportLogs(logs, { query, batchType, status }),
    [logs, query, batchType, status],
  );

  const totals = useMemo(() => {
    let added = 0;
    let updated = 0;
    let skipped = 0;
    for (const row of filtered) {
      added += row.addedCount;
      updated += row.updatedCount;
      skipped += row.skippedCount;
    }
    return { added, updated, skipped };
  }, [filtered]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search file name, class, subject…"
            className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-xs outline-none focus:ring-2 focus:ring-ring/40"
          />
        </div>
        <select
          aria-label="Filter by batch type"
          value={batchType}
          onChange={(e) => setBatchType(e.target.value as ImportBatchType | "All")}
          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring/40"
        >
          <option value="All">All types</option>
          <option value="Questions">Questions</option>
          <option value="Questions + SVG">Questions + SVG</option>
          <option value="SVG Figures">SVG Figures</option>
        </select>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => setStatus(e.target.value as ImportLogStatus | "All")}
          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring/40"
        >
          <option value="All">All statuses</option>
          <option value="Success">Success</option>
          <option value="Partial">Partial</option>
          <option value="Failed">Failed</option>
        </select>
        <button
          type="button"
          onClick={refresh}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border pb-2 text-xs text-muted-foreground tabular-nums">
        <span>
          <strong className="font-semibold text-foreground">{filtered.length}</strong> batch
          {filtered.length === 1 ? "" : "es"}
        </span>
        <span>·</span>
        <span>
          Added: <strong className="font-semibold text-foreground">{totals.added}</strong>
        </span>
        <span>·</span>
        <span>
          Updated: <strong className="font-semibold text-foreground">{totals.updated}</strong>
        </span>
        <span>·</span>
        <span>
          Skipped: <strong className="font-semibold text-foreground">{totals.skipped}</strong>
        </span>
      </div>

      {loading && logs.length === 0 ? (
        <div className="space-y-2 py-4">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="h-10 animate-pulse rounded-md bg-muted/60" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/20 px-6 py-10 text-center">
          <FileClock className="mx-auto mb-2 size-6 text-muted-foreground" />
          <p className="text-sm font-semibold text-foreground">
            {logs.length === 0 ? "No imports recorded yet" : "No import logs match your filters"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {logs.length === 0
              ? "Markdown question uploads, Ingestion Terminal saves, and SVG figure imports will appear here automatically."
              : "Try clearing the search box or switching batch type / status filters."}
          </p>
        </div>
      ) : (
        <div className={`overflow-auto rounded-lg border border-border ${compact ? "max-h-[48vh]" : "max-h-[60vh]"}`}>
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 text-muted-foreground backdrop-blur-xs">
              <tr>
                <th className="whitespace-nowrap px-3 py-2 font-semibold">Timestamp</th>
                <th className="px-3 py-2 font-semibold">File / Batch</th>
                <th className="whitespace-nowrap px-3 py-2 font-semibold">Type</th>
                <th className="whitespace-nowrap px-3 py-2 font-semibold">Class &amp; Subject</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-semibold">Added</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-semibold">Updated</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-semibold">Skipped</th>
                <th className="whitespace-nowrap px-3 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-card">
              {filtered.map((entry: ImportLogEntry) => (
                <tr key={entry.id} className="transition-colors hover:bg-muted/30">
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                    {formatTimestamp(entry.createdAt)}
                  </td>
                  <td className="max-w-[260px] px-3 py-2.5">
                    <p className="truncate font-medium text-foreground" title={entry.fileName}>
                      {entry.fileName}
                    </p>
                    {entry.notes && (
                      <p className="truncate text-[11px] text-muted-foreground" title={entry.notes}>
                        {entry.notes}
                      </p>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-foreground">{entry.batchType}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                    {[entry.classLevel, entry.subject].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-medium text-foreground tabular-nums">
                    {entry.addedCount}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-muted-foreground tabular-nums">
                    {entry.updatedCount}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-muted-foreground tabular-nums">
                    {entry.skippedCount}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <StatusCell status={entry.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ImportLogsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Imported Files History and Audit Log"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-bold text-foreground">Import Logs</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Audit history of Markdown question batches, Ingestion Terminal uploads, and SVG figure imports.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import logs"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <ImportLogsPanel />
        </div>
        <div className="flex justify-end border-t border-border bg-muted/25 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-md border border-input bg-card px-4 text-xs font-medium hover:bg-muted"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
