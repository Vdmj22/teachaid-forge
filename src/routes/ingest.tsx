import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { AlertCircle, Loader2, Sparkles, Trash2, Upload, Check } from "lucide-react";
import { AppShell, Guard } from "@/components/AppShell";
import { MathText } from "@/components/MathText";
import { extractQuestions } from "@/lib/ai.functions";
import { addQuestions, getQuestions } from "@/lib/store";
import { formatMcqOption } from "@/lib/qbank";
import { classify, similarity } from "@/lib/similarity";
import {
  BOARDS,
  CLASS_LEVELS,
  DIFFICULTIES,
  SUBJECTS,
  type Difficulty,
  type ReviewItem,
} from "@/lib/types";

export const Route = createFileRoute("/ingest")({
  head: () => ({
    meta: [
      { title: "Ingestion Terminal · ExamForge Studio" },
      {
        name: "description",
        content:
          "Bulk-extract CBSE/ICSE questions from pasted text, PDFs and scanned papers with LaTeX formatting and duplicate detection.",
      },
      { property: "og:title", content: "Ingestion Terminal · ExamForge Studio" },
      {
        property: "og:description",
        content: "Bulk-extract exam questions from text, PDFs and scans with duplicate detection.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <Guard need="canIngest"><IngestPage /></Guard>,
});

const statusStyles: Record<string, string> = {
  EXACT: "bg-destructive/10 text-destructive border-destructive/30",
  SIMILAR: "bg-warning/20 text-warning-foreground border-warning/40",
  VARIANT: "bg-accent/20 text-accent-foreground border-accent/40",
  UNIQUE: "bg-success/15 text-success border-success/30",
};

const fieldClass =
  "w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40";

function IngestPage() {
  const runExtract = useServerFn(extractQuestions);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<{ name: string; mimeType: string; dataUrl: string }[]>([]);
  const [subject, setSubject] = useState("Mathematics");
  const [classLevel, setClassLevel] = useState("Class 10");
  const [board, setBoard] = useState("CBSE");
  const [year, setYear] = useState("");
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [extractionError, setExtractionError] = useState<string | null>(null);

  async function onFiles(list: FileList | null) {
    if (!list) return;
    const read = await Promise.all(
      Array.from(list).map(
        (file) =>
          new Promise<{ name: string; mimeType: string; dataUrl: string }>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({
                name: file.name,
                mimeType: file.type || "application/pdf",
                dataUrl: String(reader.result),
              });
            reader.onerror = () => reject(new Error("Could not read file"));
            reader.readAsDataURL(file);
          }),
      ),
    );
    setFiles((prev) => [...prev, ...read]);
  }

  async function handleExtract() {
    if (!text.trim() && files.length === 0) {
      toast.error("Paste some questions or add a file first.");
      return;
    }
    setExtractionError(null);
    setLoading(true);
    try {
      const result = await runExtract({
        data: { text, files, subject, classLevel, board, year },
      });
      if (result.error) {
        setExtractionError(result.error);
        toast.error(result.error);
        return;
      }
      const extracted = result.questions;

      const existing = getQuestions();
      const reviewed: ReviewItem[] = extracted.map((q, i) => {
        let best = 0;
        let match: (typeof existing)[number] | undefined;
        for (const e of existing) {
          const score = similarity(q.content, e.content);
          if (score > best) {
            best = score;
            match = e;
          }
        }
        const status = classify(best);
        return {
          ...q,
          options: q.options ?? [],
          figureDescription: q.figureDescription ?? "",
          tempId: `t-${Date.now()}-${i}`,
          selected: true,
          status,
          matchId: match?.id,
          matchPreview: status === "UNIQUE" ? undefined : match?.content.slice(0, 120),
        };
      });
      setItems(reviewed);
      toast.success(`${reviewed.length} questions extracted and checked for duplicates.`);
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : "Extraction failed. Your text and files are still here; please try again.";
      setExtractionError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  function patch(tempId: string, next: Partial<ReviewItem>) {
    setItems((prev) => prev.map((i) => (i.tempId === tempId ? { ...i, ...next } : i)));
  }

  function commit(all = false) {
    const chosen = all ? items : items.filter((i) => i.selected);
    if (chosen.length === 0) {
      toast.error("Select at least one question to save.");
      return;
    }
    addQuestions(
      chosen.map((q) => ({
        content: q.content,
        options: q.options,
        figureDescription: q.figureDescription,
        subject: q.subject || subject,
        classLevel: q.classLevel || classLevel,
        board: q.board || board,
        year: q.year ?? year,
        answer: q.answer,
        solution: q.solution,
        chapter: q.chapter,
        marks: q.marks,
        difficulty: q.difficulty,
        questionType: q.questionType,
      })),
    );
    setItems([]);
    setText("");
    setFiles([]);
    toast.success(`${chosen.length} questions added to your question bank.`);
  }

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="font-display text-2xl font-bold">Ingestion Terminal</h1>
        <p className="text-sm text-muted-foreground">
          Paste a paper or upload scans and PDFs. Questions come back structured, LaTeX-formatted
          and duplicate-checked.
        </p>
      </div>

      <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-xl border border-border bg-card p-4 shadow-paper">
          <label className="mb-2 block text-sm font-semibold">Paste question paper text</label>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={14}
            placeholder="Paste raw questions here. Numbering, options and sub-parts are cleaned up automatically."
            className={`${fieldClass} font-mono text-[13px]`}
          />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-input px-3 py-2 text-sm hover:bg-muted">
              <Upload className="size-4" />
              Add PDFs or scanned images
              <input
                type="file"
                multiple
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => void onFiles(e.target.files)}
              />
            </label>
            {files.map((f, i) => (
              <span
                key={f.name + i}
                className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-xs"
              >
                {f.name}
                <button
                  onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                  className="text-muted-foreground hover:text-destructive"
                  aria-label={`Remove ${f.name}`}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </span>
            ))}
          </div>
        </section>

        <aside className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-paper">
          <h2 className="font-display text-base font-bold">Scope</h2>
          <Select label="Subject" value={subject} onChange={setSubject} options={SUBJECTS} />
          <Select
            label="Class level"
            value={classLevel}
            onChange={setClassLevel}
            options={CLASS_LEVELS}
          />
          <Select label="Board / exam" value={board} onChange={setBoard} options={BOARDS} />
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Default year
            </label>
            <input value={year} onChange={(e) => setYear(e.target.value)} className={fieldClass} />
          </div>
          <button
            onClick={() => void handleExtract()}
            disabled={loading}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            {loading ? "Extracting…" : "Extract questions"}
          </button>
          <p className="text-xs text-muted-foreground">
            Large papers can take a minute. Keep this tab open while it works.
          </p>
        </aside>
      </div>

      {extractionError && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-semibold">Extraction paused</p>
            <p>{extractionError}</p>
            <p className="mt-1 text-muted-foreground">
              Your pasted text and selected files have been kept.
            </p>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <section className="mt-8 rounded-xl border border-border bg-card shadow-paper">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <h2 className="font-display text-lg font-bold">Pre-ingest review</h2>
              <p className="text-xs text-muted-foreground">
                {items.filter((i) => i.selected).length} of {items.length} selected ·{" "}
                {items.filter((i) => i.status !== "UNIQUE").length} possible duplicates
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setItems([])}
                className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted"
              >
                Discard all
              </button>
              <button
                onClick={() => commit(false)}
                className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted"
              >
                Save selected
              </button>
              <button
                onClick={() => commit(true)}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
              >
                <Check className="size-4" /> Save all {items.length} to question bank
              </button>
            </div>
          </header>

          <ul className="divide-y divide-border">
            {items.map((item) => (
              <li key={item.tempId} className="flex gap-4 p-4">
                <input
                  type="checkbox"
                  checked={item.selected}
                  onChange={(e) => patch(item.tempId, { selected: e.target.checked })}
                  className="mt-1 size-4 accent-[oklch(0.42_0.082_196)]"
                />
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`rounded-full border px-2 py-0.5 font-semibold ${statusStyles[item.status]}`}
                    >
                      {item.status}
                    </span>
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">
                      {item.marks} mark{item.marks === 1 ? "" : "s"}
                    </span>
                    <span className="rounded-full bg-muted px-2 py-0.5">{item.questionType}</span>
                    <input
                      value={item.chapter}
                      onChange={(e) => patch(item.tempId, { chapter: e.target.value })}
                      placeholder="Chapter"
                      className="rounded-full border border-input bg-card px-2 py-0.5 text-xs"
                    />
                    <select
                      value={item.difficulty}
                      onChange={(e) =>
                        patch(item.tempId, { difficulty: e.target.value as Difficulty })
                      }
                      className="rounded-full border border-input bg-card px-2 py-0.5 text-xs"
                    >
                      {DIFFICULTIES.map((d) => (
                        <option key={d}>{d}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      value={item.marks}
                      onChange={(e) => patch(item.tempId, { marks: Number(e.target.value) })}
                      className="w-16 rounded-full border border-input bg-card px-2 py-0.5 text-xs"
                    />
                  </div>
                  <MathText>{item.content}</MathText>
                  {item.options.length > 0 && (
                    <div className="mt-2 space-y-1 pl-1">
                      {item.options.map((opt, i) => (
                        <MathText key={i} className="text-sm">
                          {formatMcqOption(opt, i)}
                        </MathText>
                      ))}
                    </div>
                  )}
                  {item.figureDescription && (
                    <p className="mt-2 rounded-md bg-muted px-3 py-2 text-xs italic text-muted-foreground">
                      Figure: {item.figureDescription}
                    </p>
                  )}
                  {item.matchPreview && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Closest existing question: “{item.matchPreview}…”
                    </p>
                  )}
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-primary">Quick edit</summary>
                    <textarea
                      value={item.content}
                      onChange={(e) => patch(item.tempId, { content: e.target.value })}
                      rows={5}
                      className={`${fieldClass} mt-2 font-mono text-[13px]`}
                    />
                  </details>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AppShell>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly string[];
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-muted-foreground">{label}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </div>
  );
}
