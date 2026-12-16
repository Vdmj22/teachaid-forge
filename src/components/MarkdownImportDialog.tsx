import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, FileClock, FileUp, Loader2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ImportLogsPanel } from "@/components/ImportLogsView";
import { MathText } from "@/components/MathText";
import { recordImportLog } from "@/lib/import-logs";
import { parseMarkdown, QUESTION_TYPES, type ParsedQuestion } from "@/lib/markdown";
import { useSchool } from "@/lib/school";
import { addQuestions, bulkPatchQuestions, updateQuestion, useQuestions } from "@/lib/store";
import { chaptersFor, useCustomChapters, type Chapter } from "@/lib/syllabus";
import { dupKey, formatMcqOption, formatYearList, mcqAnswerIndex, mergeYearLists } from "@/lib/qbank";
import {
  BOARDS,
  BOOK_SOURCES,
  CLASS_LEVELS,
  DIFFICULTIES,
  formatSourceList,
  SUBJECTS,
  type Difficulty,
  type Question,
  type QuestionType,
} from "@/lib/types";

const field =
  "rounded-md border border-input bg-card px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring/40";

type DupAction = "skip" | "keep" | "replace";
interface Row extends ParsedQuestion {
  rowId: string;
  include: boolean;
  dupAction: DupAction;
}

interface Summary {
  detected: number;
  imported: number;
  replaced: number;
  yearsMerged: number;
  skipped: number;
  duplicates: number;
  failed: number;
  batch: string;
}

function addsNewYear(existing: Pick<Question, "year">, incomingYear: string | undefined): boolean {
  const incoming = formatYearList([incomingYear]);
  return Boolean(incoming && mergeYearLists(existing.year, incoming) !== formatYearList([existing.year]));
}

function validate(row: Row, custom: Chapter[]): Row {
  const issues: string[] = [];
  if (!row.content.trim()) issues.push("Empty question text");
  if (!(row.marks > 0)) issues.push("Missing marks");
  if (!row.board) issues.push("Missing board");
  if (!row.classLevel) issues.push("Missing class");
  if (!row.subject) issues.push("Missing subject");
  const list = chaptersFor(row.board || "All", row.classLevel, row.subject, custom);
  let chapterKey = row.chapterKey;
  if (!row.chapter) issues.push("Missing chapter");
  else if (list.length === 0) issues.push("No syllabus configured for this class/subject");
  else {
    const hit = list.find((c) => c.name === row.chapter);
    chapterKey = hit?.key;
    if (!hit) issues.push(`Unknown chapter “${row.chapter}”`);
  }
  return { ...row, issues, chapterKey };
}

const BLOCKING = /Empty|Missing marks|Missing class|Missing subject|Missing board/;
export function rowStatus(r: { issues: string[] }) {
  if (r.issues.some((i) => BLOCKING.test(i))) return "error" as const;
  if (r.issues.length) return "review" as const;
  return "ok" as const;
}

export function MarkdownImportDialog({
  defaults,
  onClose,
  onImported,
}: {
  defaults: { board: string; classLevel: string; subject: string };
  onClose: () => void;
  onImported: (batch: string) => void;
}) {
  const bank = useQuestions();
  const custom = useCustomChapters();
  const { school } = useSchool();
  const fileRef = useRef<HTMLInputElement>(null);
  const [modalTab, setModalTab] = useState<"import" | "logs">("import");
  const [ctx, setCtx] = useState({ ...defaults, source: "" });
  const [files, setFiles] = useState<{ name: string; text: string }[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [detailed, setDetailed] = useState(true);
  const [confirmReplace, setConfirmReplace] = useState(false);

  const bankByKey = useMemo(() => {
    const m = new Map<string, Question>();
    bank.forEach((q) => m.set(dupKey(q), q));
    return m;
  }, [bank]);

  function dupOf(r: Row) {
    return bankByKey.get(dupKey(r)) ?? null;
  }

  function parseAll(list = files, c = ctx) {
    try {
      const parsed = list.flatMap((f) => {
        if (f.text.length > 3_000_000) {
          toast.error(`File ${f.name} is too large (>3MB). Please split into smaller chapter files.`);
          return [];
        }
        return parseMarkdown(f.text, { ...c, customChapters: custom }).map((q, i) => ({
          ...q,
          rowId: `${f.name}-${i}`,
          include: true,
          dupAction: "skip" as DupAction,
        }));
      });
      const seenYears = new Map<string, string>();
      setRows(
        parsed.map((r) => {
          const v = validate(r, custom);
          const k = dupKey(v);
          const prevFileYear = seenYears.get(k);
          const dupInFile = prevFileYear !== undefined;
          const fileAddsYear = dupInFile && Boolean(formatYearList([v.year]) && mergeYearLists(prevFileYear, v.year) !== formatYearList([prevFileYear]));
          if (!dupInFile) seenYears.set(k, formatYearList([v.year]));
          else if (fileAddsYear) seenYears.set(k, mergeYearLists(prevFileYear, v.year));
          const sameInFile = dupInFile && !fileAddsYear;
          if (sameInFile) v.issues = [...v.issues, "Repeated within the file"];
          return { ...v, include: rowStatus(v) === "ok" && !sameInFile };
        }),
      );
      setSummary(null);
    } catch (e) {
      toast.error(`Failed to parse Markdown file: ${e instanceof Error ? e.message : "Unknown error"}`);
    }
  }

  async function onFiles(fl: FileList | null) {
    if (!fl?.length) return;
    try {
      const list = await Promise.all(
        Array.from(fl).map(async (f) => {
          if (f.size > 5 * 1024 * 1024) {
            throw new Error(`File ${f.name} exceeds 5MB limit.`);
          }
          return { name: f.name, text: await f.text() };
        }),
      );
      setFiles(list);
      setTimeout(() => parseAll(list), 50);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load files");
    }
  }

  function patch(rowId: string, p: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? validate({ ...r, ...p }, custom) : r)));
  }

  async function runImport(confirmedReplace = false) {
    if (busy) return;
    if (!confirmedReplace && rows.some((r) => r.include && dupOf(r) && r.dupAction === "replace")) {
      setConfirmReplace(true);
      return;
    }
    setBusy(true);
    try {
      const batch = `md-${new Date().toISOString().slice(0, 19)}`;
      let skipped = 0;
      let failed = 0;
      let replaced = 0;
      let duplicates = 0;
      const currentYearById = new Map<string, string>();
      const yearUpdates = new Map<string, { id: string; patch: { year: string } }>();
      const batchByKey = new Map<string, Omit<Question, "id" | "createdAt">>();
      const toAdd: Omit<Question, "id" | "createdAt">[] = [];
      for (const r of rows) {
        if (rowStatus(r) === "error") {
          failed++;
          continue;
        }
        if (!r.include) {
          skipped++;
          continue;
        }
        const { rowId: _r, include: _i, dupAction, number: _n, chapterNumber: _c, issues: _x, ...q } = r;
        const existing = dupOf(r);
        const normalizedYear = formatYearList([q.year]);
        const normalizedSource = formatSourceList([q.source || ctx.source]) || undefined;
        const item = { ...q, year: normalizedYear, source: normalizedSource, importBatch: batch, tags: q.tags ?? [] };
        if (existing && dupKey(existing) === dupKey(r)) {
          duplicates++;
          if (dupAction === "skip") {
            const prevYear = currentYearById.get(existing.id) ?? existing.year;
            const merged = mergeYearLists(prevYear, normalizedYear);
            if (merged !== formatYearList([prevYear])) {
              currentYearById.set(existing.id, merged);
              yearUpdates.set(existing.id, { id: existing.id, patch: { year: merged } });
            } else {
              skipped++;
            }
            continue;
          }
          if (dupAction === "replace") {
            const merged = mergeYearLists(existing.year, normalizedYear) || normalizedYear;
            updateQuestion(existing.id, { ...item, year: merged });
            currentYearById.set(existing.id, merged);
            replaced++;
            continue;
          }
        }
        if (dupAction !== "keep") {
          const k = dupKey(item);
          const queued = batchByKey.get(k);
          if (queued) {
            const merged = mergeYearLists(queued.year, normalizedYear);
            if (merged !== queued.year) queued.year = merged;
            else skipped++;
            continue;
          }
          batchByKey.set(k, item);
        }
        toAdd.push(item);
      }
      if (yearUpdates.size > 0) await bulkPatchQuestions(Array.from(yearUpdates.values()));
      if (toAdd.length) addQuestions(toAdd);
      const yearsMerged = yearUpdates.size;
      const detectedClasses = Array.from(new Set(rows.map((r) => r.classLevel).filter(Boolean)));
      const detectedSubjects = Array.from(new Set(rows.map((r) => r.subject).filter(Boolean)));
      const hasSvg = toAdd.some((q) => Boolean(q.figureSvg?.trim()));
      void recordImportLog({
        fileName: files.length ? files.map((f) => f.name).join(", ") : "Pasted batch",
        batchType: hasSvg ? "Questions + SVG" : "Questions",
        classLevel: ctx.classLevel || detectedClasses.join(", "),
        subject: ctx.subject || detectedSubjects.join(", "),
        addedCount: toAdd.length,
        updatedCount: replaced + yearsMerged,
        skippedCount: skipped + failed,
        status:
          toAdd.length + replaced + yearsMerged > 0
            ? failed > 0
              ? "Partial"
              : "Success"
            : failed > 0
              ? "Failed"
              : "Partial",
        schoolId: school?.id ?? null,
      });
      setSummary({
        detected: rows.length,
        imported: toAdd.length,
        replaced,
        yearsMerged,
        skipped,
        duplicates,
        failed,
        batch,
      });
      if (toAdd.length + replaced + yearsMerged > 0) onImported(batch);
      toast.success(
        `${toAdd.length} imported${replaced ? `, ${replaced} replaced` : ""}${yearsMerged ? `, ${yearsMerged} year-merged` : ""}.`,
      );
    } finally {
      setBusy(false);
    }
  }

  const counts = useMemo(() => {
    let ok = 0, review = 0, error = 0, dup = 0;
    rows.forEach((r) => {
      const s = rowStatus(r);
      if (s === "ok") ok++;
      else if (s === "review") review++;
      else error++;
      if (dupOf(r)) dup++;
    });
    return { ok, review, error, dup };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, bankByKey]);

  function copyAiPrompt() {
    const prompt = `Extract all exam questions from this document/image into ExamForge Markdown format.
Board: ${ctx.board || "CBSE"}
Class: ${ctx.classLevel || "Class 10"}
Subject: ${ctx.subject || "Mathematics"}

Format each question using this exact template:

### Q1
Question text here with LaTeX maths if needed.

**Options:** (if MCQ)
- A) Option 1
- B) Option 2
- C) Option 3
- D) Option 4

**Answer:** Option A (or answer text)
**Solution:** Step-by-step solution
**Meta:** board=${ctx.board || "CBSE"} | class=${ctx.classLevel || "Class 10"} | subject=${ctx.subject || "Mathematics"} | chapter=Chapter Name | marks=1 | difficulty=Medium | type=MCQ | year=2024 | source=RD Sharma
`;
    void navigator.clipboard.writeText(prompt);
    toast.success("AI prompt copied to clipboard! Paste it into your AI tool along with your PDF or image.");
  }

  const toImport = rows.filter((r) => {
    if (!r.include || rowStatus(r) === "error") return false;
    const dup = dupOf(r);
    if (!dup) return true;
    return r.dupAction !== "skip" || addsNewYear(dup, r.year);
  }).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-3" role="dialog" aria-label="Import Markdown">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-xl border border-border bg-card shadow-paper">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div>
            <h2 className="font-display text-lg font-bold">Import Markdown questions</h2>
            <p className="text-xs text-muted-foreground">
              1 Upload · 2 Parse & validate · 3 Review · 4 Import · 5 Verify in the bank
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
                <FileUp className="size-3.5" /> Import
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
            <button onClick={onClose} aria-label="Close" className="rounded-md p-2 hover:bg-muted">
              <X className="size-4" />
            </button>
          </div>
        </div>

        {modalTab === "logs" ? (
          <div className="flex-1 overflow-auto p-5">
            <ImportLogsPanel compact />
          </div>
        ) : (
          <>

        <div className="flex flex-wrap items-end gap-2 border-b border-border px-5 py-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Default board</span>
            <select className={field} value={ctx.board} onChange={(e) => setCtx({ ...ctx, board: e.target.value })}>
              {BOARDS.map((b) => <option key={b}>{b}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Default class</span>
            <select className={field} value={ctx.classLevel} onChange={(e) => setCtx({ ...ctx, classLevel: e.target.value })}>
              <option value="">Detect from file</option>
              {CLASS_LEVELS.map((b) => <option key={b}>{b}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Default subject</span>
            <select className={field} value={ctx.subject} onChange={(e) => setCtx({ ...ctx, subject: e.target.value })}>
              <option value="">Detect from file</option>
              {SUBJECTS.map((b) => <option key={b}>{b}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Default book / source</span>
            <input
              list="md-import-book-sources"
              className={`${field} w-44`}
              value={ctx.source}
              onChange={(e) => setCtx({ ...ctx, source: e.target.value })}
              placeholder="e.g. RD Sharma, ML Aggarwal"
            />
            <datalist id="md-import-book-sources">
              {BOOK_SOURCES.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </label>
          <input ref={fileRef} type="file" multiple accept=".md,.markdown,text/markdown" className="hidden" onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
          <button onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground">
            <FileUp className="size-4" /> Choose .md files
          </button>
          {files.length > 0 && (
            <button onClick={() => parseAll()} className="rounded-md border border-input px-3 py-2 hover:bg-muted">
              Re-parse with these defaults
            </button>
          )}
          <span className="text-xs text-muted-foreground">
            {files.length ? files.map((f) => f.name).join(", ") : "Defaults apply only when the file does not say."}
          </span>
        </div>

        {rows.length > 0 && (
          <div className="flex flex-wrap gap-3 px-5 py-2 text-xs">
            <span>{rows.length} detected</span>
            <span className="text-success">{counts.ok} valid</span>
            <span className="text-warning-foreground">{counts.review} need review</span>
            <span className="text-destructive">{counts.error} with errors</span>
            <span>{counts.dup} already in bank</span>
            <label className="ml-auto inline-flex items-center gap-1.5 font-medium">
              <input type="checkbox" checked={detailed} onChange={(e) => setDetailed(e.target.checked)} /> Detailed view (options, answer, solution)
            </label>
          </div>
        )}

        <div className="flex-1 overflow-auto px-5 pb-3">
          {rows.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              <p>Upload a question paper, question bank, or chapter-wise collection (.md).</p>
              <button
                type="button"
                onClick={copyAiPrompt}
                className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20"
              >
                Copy AI Prompt for PDF / Image Conversion
              </button>
              <pre className="mx-auto mt-4 max-w-md rounded-md bg-muted p-3 text-left text-xs">{`---
board: CBSE
class: 12
subject: Mathematics
---
## Chapter 3: Matrices
### Topic: Types of matrices
1. Find |2A| if |A| = 4. [1 mark] [Easy]
(a) 8  (b) 16  (c) 32  (d) 64 — one per line
Answer: (c)
2. Prove that ... (3 marks) (CBSE 2023)
Solution: ...`}</pre>
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-card text-left text-muted-foreground">
                <tr>
                  <th className="p-1">Save</th>
                  <th className="p-1">Question</th>
                  <th className="p-1">Class / Subject</th>
                  <th className="p-1">Chapter / Topic</th>
                  <th className="p-1">Marks</th>
                  <th className="p-1">Difficulty / Type</th>
                  <th className="p-1">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const s = rowStatus(r);
                  const dup = dupOf(r);
                  const chapters = chaptersFor(r.board || "All", r.classLevel, r.subject, custom);
                  return (
                    <tr key={r.rowId} className="border-t border-border align-top">
                      <td className="p-1">
                        <input type="checkbox" aria-label={`Include question ${r.number}`} disabled={s === "error"} checked={r.include && s !== "error"} onChange={(e) => setRows((p) => p.map((x) => x.rowId === r.rowId ? { ...x, include: e.target.checked } : x))} />
                      </td>
                      <td className="max-w-[300px] p-1">
                        <span className="font-semibold text-muted-foreground">Q{r.number}</span>
                        <MathText className={detailed ? "text-xs" : "line-clamp-4 text-xs"}>{r.content}</MathText>
                        {r.options.length > 0 && !detailed && <p className="text-muted-foreground">{r.options.length} options{r.answer ? ` · Ans ${r.answer}` : ""}</p>}
                        {detailed && r.options.length > 0 && (() => {
                          const ai = mcqAnswerIndex(r.answer, r.options);
                          return (
                            <div className="mt-1 space-y-0.5">
                              {r.options.map((o, i) => (
                                <div key={i} className={`flex gap-1 rounded px-1 ${i === ai ? "bg-success/15 font-semibold text-success" : ""}`}>
                                  <MathText className="text-xs">{formatMcqOption(o, i)}</MathText>
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                        {detailed && r.answer && r.options.length === 0 && <p className="mt-1"><span className="font-semibold">Ans:</span> {r.answer}</p>}
                        {detailed && r.figureDescription && <p className="mt-1 rounded bg-muted px-1.5 py-0.5 italic text-muted-foreground">Figure: {r.figureDescription}</p>}
                        {detailed && r.solution && (
                          <details className="mt-1"><summary className="cursor-pointer text-primary">Solution</summary><MathText className="text-xs">{r.solution}</MathText></details>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-muted-foreground">
                          <label className="flex items-center gap-1">
                            Year
                            <input className={`${field} w-24 py-0.5`} placeholder="e.g. 2023" value={r.year ?? ""} onChange={(e) => patch(r.rowId, { year: e.target.value })} />
                          </label>
                          <label className="flex items-center gap-1">
                            Book
                            <input
                              list="md-import-book-sources"
                              className={`${field} w-32 py-0.5`}
                              placeholder="e.g. RD Sharma"
                              value={r.source ?? ""}
                              onChange={(e) => patch(r.rowId, { source: e.target.value || undefined })}
                            />
                          </label>
                        </div>
                      </td>
                      <td className="p-1">
                        <select className={`${field} mb-1 w-28`} value={r.classLevel} onChange={(e) => patch(r.rowId, { classLevel: e.target.value })}>
                          <option value="">—</option>
                          {[...new Set([...CLASS_LEVELS, r.classLevel].filter(Boolean))].map((c) => <option key={c}>{c}</option>)}
                        </select>
                        <select className={`${field} w-28`} value={r.subject} onChange={(e) => patch(r.rowId, { subject: e.target.value })}>
                          <option value="">—</option>
                          {[...new Set([...SUBJECTS, r.subject].filter(Boolean))].map((c) => <option key={c}>{c}</option>)}
                        </select>
                      </td>
                      <td className="p-1">
                        <select className={`${field} mb-1 w-44`} value={r.chapter} onChange={(e) => patch(r.rowId, { chapter: e.target.value })}>
                          <option value="">—</option>
                          {r.chapter && !chapters.some((c) => c.name === r.chapter) && <option value={r.chapter}>{r.chapter} (unknown)</option>}
                          {chapters.map((c) => <option key={c.key} value={c.name}>{c.number}. {c.name}</option>)}
                        </select>
                        <input className={`${field} w-44`} placeholder="Topic" value={r.topic ?? ""} onChange={(e) => patch(r.rowId, { topic: e.target.value || undefined })} />
                      </td>
                      <td className="p-1">
                        <input type="number" min={0} className={`${field} w-14`} value={r.marks || ""} onChange={(e) => patch(r.rowId, { marks: Number(e.target.value) })} />
                      </td>
                      <td className="p-1">
                        <select className={`${field} mb-1 w-28`} value={r.difficulty} onChange={(e) => patch(r.rowId, { difficulty: e.target.value as Difficulty })}>
                          {DIFFICULTIES.map((d) => <option key={d}>{d}</option>)}
                        </select>
                        <select className={`${field} w-28`} value={r.questionType} onChange={(e) => patch(r.rowId, { questionType: e.target.value as QuestionType })}>
                          {QUESTION_TYPES.map((d) => <option key={d}>{d}</option>)}
                        </select>
                      </td>
                      <td className="w-44 p-1">
                        <span className={`rounded-full px-2 py-0.5 font-semibold ${s === "ok" ? "bg-success/15 text-success" : s === "review" ? "bg-warning/25 text-warning-foreground" : "bg-destructive/10 text-destructive"}`}>
                          {s === "ok" ? "Valid" : s === "review" ? "Review" : "Error"}
                        </span>
                        {r.issues.map((i) => <p key={i} className="mt-1 text-muted-foreground">{i}</p>)}
                        {dup && (
                          <div className="mt-1">
                            <p className="font-medium text-warning-foreground">
                              {r.dupAction === "skip" && addsNewYear(dup, r.year)
                                ? `Adds year ${formatYearList([r.year])} to existing (${dup.year || "No year"})`
                                : "Duplicate in bank"}
                            </p>
                            <select className={`${field} mt-1`} value={r.dupAction} onChange={(e) => setRows((p) => p.map((x) => x.rowId === r.rowId ? { ...x, dupAction: e.target.value as DupAction } : x))}>
                              <option value="skip">{addsNewYear(dup, r.year) ? "Merge year (no duplicate)" : "Skip"}</option>
                              <option value="keep">Keep both</option>
                              <option value="replace">Replace existing</option>
                            </select>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-border px-5 py-3 text-sm">
          {summary ? (
            <div className="flex flex-wrap items-center gap-3" data-testid="import-summary">
              <CheckCircle2 className="size-5 text-success" />
              <span>Detected {summary.detected}</span>
              <span>Imported {summary.imported}</span>
              {summary.yearsMerged > 0 && <span>Merged years {summary.yearsMerged}</span>}
              {summary.replaced > 0 && <span>Replaced {summary.replaced}</span>}
              <span>Skipped {summary.skipped}</span>
              <span>Duplicates {summary.duplicates}</span>
              <span>Failed {summary.failed}</span>
            </div>
          ) : (
            <span className="text-muted-foreground">Rows with errors can’t be saved until fixed. Rows marked “Review” are unticked until you check them.</span>
          )}
          <div className="ml-auto flex gap-2">
            <button onClick={onClose} className="rounded-md border border-input px-4 py-2">{summary ? "Done" : "Cancel"}</button>
            {!summary && (
              <button disabled={busy || toImport === 0} onClick={() => void runImport()} className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50">
                {busy && <Loader2 className="size-4 animate-spin" />} Import {toImport} questions
              </button>
            )}
          </div>
        </div>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirmReplace}
        title="Replace existing questions?"
        description="Some existing questions in your bank will be overwritten by rows marked Replace existing. Continue?"
        confirmLabel="Replace & import"
        destructive
        onConfirm={() => {
          setConfirmReplace(false);
          void runImport(true);
        }}
        onCancel={() => setConfirmReplace(false)}
      />
    </div>
  );
}
