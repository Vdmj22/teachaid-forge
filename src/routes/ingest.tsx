import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertCircle, Check, Columns2, Loader2, Send, Sparkles, Trash2, Upload } from "lucide-react";
import { AppShell, Guard } from "@/components/AppShell";
import { SectionErrorBoundary } from "@/components/ErrorBoundary";
import { MathText } from "@/components/MathText";
import { extractQuestions } from "@/lib/ai.functions";
import { cleanQuestionContent, dupKey, formatMcqOption, formatYearList, mergeYearLists, normaliseMcqAnswer, questionScopeKey } from "@/lib/qbank";
import { recordImportLog } from "@/lib/import-logs";
import { classify, similarity } from "@/lib/similarity";
import { useSchool } from "@/lib/school";
import { addQuestionsAsync, bulkPatchQuestions, getQuestions } from "@/lib/store";
import { getTelegramBotStatus } from "@/lib/telegram-admin.functions";
import {
  chaptersFor,
  matchChapter,
  normaliseClass,
  syllabusPromptBlock,
  useCustomChapters,
} from "@/lib/syllabus";
import { extractYearAndCleanSource, resolveChapterCanonical } from "@/lib/taxonomy";
import {
  BOARDS,
  BOOK_SOURCES,
  CLASS_LEVELS,
  DIFFICULTIES,
  formatSourceList,
  sourceList,
  SUBJECTS,
  normaliseBoard,
  type Difficulty,
  type Question,
  type ReviewItem,
} from "@/lib/types";

export const Route = createFileRoute("/ingest")({
  head: () => ({
    meta: [
      { title: "Ingestion Terminal · ExamForge Studio — Mathematics by Ved Sir" },
      {
        name: "description",
        content:
          "Bulk-extract CBSE/ICSE questions from pasted text, PDFs, and scanned papers with LaTeX formatting and duplicate detection.",
      },
      { property: "og:title", content: "Ingestion Terminal · ExamForge Studio — Mathematics by Ved Sir" },
      {
        property: "og:description",
        content: "Bulk-extract exam questions from text, PDFs, and scans with duplicate detection.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <Guard need="canIngest">
      <IngestPage />
    </Guard>
  ),
});

const MAX_FILES = 10;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const statusStyles: Record<string, string> = {
  EXACT: "bg-destructive/10 text-destructive border-destructive/30",
  SIMILAR: "bg-warning/20 text-warning-foreground border-warning/40",
  VARIANT: "bg-accent/20 text-accent-foreground border-accent/40",
  UNIQUE: "bg-success/15 text-success border-success/30",
};

const fieldClass =
  "w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40";

const EXTRACTION_STAGES = [
  "Uploading text & files to parser…",
  "Reading equations, MCQ options & figure descriptions…",
  "Matching syllabus chapters & checking bank for duplicates…",
] as const;

function IngestPage() {
  const { role, school } = useSchool();
  const runExtract = useServerFn(extractQuestions);
  const fetchBotStatus = useServerFn(getTelegramBotStatus);
  const [botUsername, setBotUsername] = useState("VedSirExamBot");
  const custom = useCustomChapters();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<{ name: string; mimeType: string; dataUrl: string }[]>([]);
  const [subject, setSubject] = useState("Mathematics");
  const [classLevel, setClassLevel] = useState("Class 10");
  const [board, setBoard] = useState("CBSE");
  const [year, setYear] = useState("");
  const [source, setSource] = useState("");
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState(0);
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [matchesByTempId, setMatchesByTempId] = useState<Record<string, { existing: Question; score: number }>>({});
  const [comparingIds, setComparingIds] = useState<Set<string>>(new Set());
  const [extractionError, setExtractionError] = useState<string | null>(null);

  useEffect(() => {
    if (!school?.id) return;
    let active = true;
    void fetchBotStatus({ data: { schoolId: school.id } })
      .then((res) => {
        if (active && res?.botUsername) setBotUsername(res.botUsername);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [school?.id, fetchBotStatus]);

  useEffect(() => {
    if (!loading) {
      setStage(0);
      return;
    }
    const t1 = window.setTimeout(() => setStage(1), 2200);
    const t2 = window.setTimeout(() => setStage(2), 6500);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [loading]);

  async function onFiles(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list);
    const remainingSlots = MAX_FILES - files.length;
    if (remainingSlots <= 0) {
      toast.error(`You can attach up to ${MAX_FILES} files at once.`);
      return;
    }
    const valid: File[] = [];
    for (const file of incoming.slice(0, remainingSlots)) {
      if (file.size > MAX_FILE_BYTES) {
        toast.error(`${file.name} exceeds the 10 MB limit and was skipped.`);
        continue;
      }
      valid.push(file);
    }
    if (incoming.length > remainingSlots) {
      toast.info(`Only the first ${remainingSlots} file(s) were added (max ${MAX_FILES}).`);
    }
    if (!valid.length) return;
    try {
      const read = await Promise.all(
        valid.map(
          (file) =>
            new Promise<{ name: string; mimeType: string; dataUrl: string }>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                resolve({
                  name: file.name,
                  mimeType: file.type || "application/pdf",
                  dataUrl: String(reader.result),
                });
              reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
              reader.readAsDataURL(file);
            }),
        ),
      );
      setFiles((prev) => [...prev, ...read]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read selected file.");
    }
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
        data: {
          text,
          files,
          subject,
          classLevel,
          board,
          year,
          syllabusPrompt: syllabusPromptBlock(board, classLevel, subject, custom),
        },
      });
      if (result.error) {
        setExtractionError(result.error);
        toast.error(result.error);
        return;
      }
      const extracted = result.questions;

      const existing = getQuestions();
      const existingKeys = new Set(existing.map((e) => dupKey(e)));
      const nextMatches: Record<string, { existing: Question; score: number }> = {};
      const reviewed: ReviewItem[] = extracted.map((q, i) => {
        const normBoard = normaliseBoard(q.board || board) || board;
        const normClass = normaliseClass(q.classLevel || classLevel) || classLevel;
        const normSubject = q.subject || subject;
        const cleanContent = cleanQuestionContent(q.content);
        const options = (q.options ?? []).map((o) => o.replace(/<br\s*\/?>/gi, "\n").trim());
        const normalizedTax = resolveChapterCanonical(
          {
            board: normBoard,
            classLevel: normClass,
            subject: normSubject,
            chapter: q.chapter ?? "",
            topic: q.topic,
          },
          custom,
        );
        const answer = normaliseMcqAnswer(q.answer, options) ?? q.answer;
        const candidateKey = dupKey({
          content: cleanContent,
          options,
          subject: normSubject,
          classLevel: normClass,
          board: normBoard,
          chapter: normalizedTax.chapter,
          marks: Math.max(1, Number(q.marks) || 1),
          questionType: q.questionType,
          figureDescription: q.figureDescription ?? "",
        });

        const candidateScope = questionScopeKey(normClass, normSubject);
        let best = existingKeys.has(candidateKey) ? 1 : 0;
        let match: (typeof existing)[number] | undefined;
        if (best < 1) {
          for (const e of existing) {
            // Strictly scope duplicate checks to the exact same (class_level, subject).
            if (questionScopeKey(e.classLevel, e.subject) !== candidateScope) continue;
            const score = similarity(cleanContent, e.content, q.questionType, e.questionType);
            if (score > best) {
              best = score;
              match = e;
            }
          }
        } else {
          match = existing.find((e) => dupKey(e) === candidateKey);
        }
        const status = classify(best);
        const tempId = `t-${Date.now()}-${i}`;
        if (match && status !== "UNIQUE") {
          nextMatches[tempId] = { existing: match, score: best };
        }
        const cleanMeta = extractYearAndCleanSource(q.source ?? source, q.year ?? year);
        const itemYear = cleanMeta.year || q.year || year;
        const itemSource = cleanMeta.source || undefined;
        const addsNewYear =
          status === "EXACT" &&
          Boolean(match && itemYear && mergeYearLists(match.year, itemYear) !== formatYearList([match.year]));
        const addsNewSource =
          status === "EXACT" &&
          Boolean(
            match &&
              itemSource &&
              formatSourceList([...sourceList(match.source), itemSource]) !== formatSourceList([match.source]),
          );
        return {
          ...q,
          content: cleanContent,
          board: normBoard,
          classLevel: normClass,
          subject: normSubject,
          year: itemYear,
          source: itemSource,
          chapter: normalizedTax.chapter,
          chapterKey: normalizedTax.chapterKey,
          topic: normalizedTax.topic,
          answer,
          marks: Math.max(1, Number(q.marks) || 1),
          options,
          figureDescription: q.figureDescription ?? "",
          tempId,
          selected: status !== "EXACT" || addsNewYear || addsNewSource,
          status,
          matchId: match?.id,
          matchPreview: status === "UNIQUE" ? undefined : match?.content.slice(0, 120),
        };
      });
      setMatchesByTempId(nextMatches);
      setComparingIds(new Set());
      setItems(reviewed);
      const exactCount = reviewed.filter((r) => r.status === "EXACT" && !r.selected).length;
      const mergeCount = reviewed.filter((r) => r.status === "EXACT" && r.selected).length;
      toast.success(
        `${reviewed.length} questions extracted${exactCount ? ` (${exactCount} exact duplicate${exactCount === 1 ? "" : "s"} deselected)` : ""}${mergeCount ? ` · ${mergeCount} will add a new year` : ""}.`,
      );
    } catch (error) {
      const message =
        error instanceof Error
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

  async function commit(all = false) {
    if (saving) return;
    const chosen = all ? items : items.filter((i) => i.selected);
    if (chosen.length === 0) {
      toast.error("Select at least one question to save.");
      return;
    }
    setSaving(true);
    try {
      const existingByKey = new Map<string, Question>();
      for (const existing of getQuestions()) {
        if (!existingByKey.has(dupKey(existing))) existingByKey.set(dupKey(existing), existing);
      }

      const currentYearById = new Map<string, string>();
      const currentSourceById = new Map<string, string>();
      const mergeUpdates = new Map<string, { id: string; patch: Partial<Question> }>();
      const batchByKey = new Map<string, Omit<Question, "id" | "createdAt">>();
      const toInsert: Omit<Question, "id" | "createdAt">[] = [];
      let skipped = 0;

      for (const q of chosen) {
        const normBoard = normaliseBoard(q.board || board) || board;
        const normClass = normaliseClass(q.classLevel || classLevel) || classLevel;
        const normSubject = q.subject || subject;
        const matched = matchChapter(
          q.chapter ?? "",
          null,
          chaptersFor(normBoard, normClass, normSubject, custom),
        );
        const cleanCommitMeta = extractYearAndCleanSource(q.source ?? source, q.year ?? year);
        const candidate: Omit<Question, "id" | "createdAt"> = {
          content: cleanQuestionContent(q.content),
          options: (q.options ?? []).map((o) => o.replace(/<br\s*\/?>/gi, "\n").trim()),
          figureDescription: q.figureDescription,
          subject: normSubject,
          classLevel: normClass,
          board: normBoard,
          year: cleanCommitMeta.year,
          source: cleanCommitMeta.source || undefined,
          answer: normaliseMcqAnswer(q.answer, q.options) ?? q.answer,
          solution: q.solution,
          chapter: matched?.name ?? q.chapter,
          chapterKey: matched?.key ?? q.chapterKey,
          topic: q.topic || undefined,
          marks: Math.max(1, Number(q.marks) || 1),
          difficulty: q.difficulty,
          questionType: q.questionType,
        };

        const key = dupKey(candidate);
        const existing = existingByKey.get(key);
        if (existing) {
          const prevYear = currentYearById.get(existing.id) ?? existing.year;
          const prevSource = currentSourceById.get(existing.id) ?? existing.source ?? "";
          const mergedYear = mergeYearLists(prevYear, candidate.year);
          const mergedSource = formatSourceList([prevSource, candidate.source]);
          const nextPatch: Partial<Question> = { ...(mergeUpdates.get(existing.id)?.patch ?? {}) };
          let changed = false;
          if (mergedYear !== formatYearList([prevYear])) {
            currentYearById.set(existing.id, mergedYear);
            nextPatch.year = mergedYear;
            changed = true;
          }
          if (mergedSource && mergedSource !== formatSourceList([prevSource])) {
            currentSourceById.set(existing.id, mergedSource);
            nextPatch.source = mergedSource;
            changed = true;
          }
          if (changed) {
            mergeUpdates.set(existing.id, { id: existing.id, patch: nextPatch });
          } else {
            skipped++;
          }
          continue;
        }

        const queued = batchByKey.get(key);
        if (queued) {
          const mergedYear = mergeYearLists(queued.year, candidate.year);
          const mergedSource = formatSourceList([queued.source, candidate.source]);
          let changed = false;
          if (mergedYear !== queued.year) {
            queued.year = mergedYear;
            changed = true;
          }
          if (mergedSource && mergedSource !== formatSourceList([queued.source])) {
            queued.source = mergedSource;
            changed = true;
          }
          if (!changed) skipped++;
          continue;
        }

        batchByKey.set(key, candidate);
        toInsert.push(candidate);
      }

      if (!toInsert.length && !mergeUpdates.size) {
        toast.info("All chosen questions already exist in your question bank.");
        return;
      }

      if (mergeUpdates.size > 0) {
        await bulkPatchQuestions(Array.from(mergeUpdates.values()));
      }

      let createdCount = 0;
      if (toInsert.length > 0) {
        const { ok, created } = await addQuestionsAsync(toInsert);
        if (!ok) return;
        createdCount = created.length;
      }

      const fileLabel = files.length ? files.map((f) => f.name).join(", ") : "Pasted batch";
      const savedClasses = Array.from(new Set(chosen.map((c) => normaliseClass(c.classLevel || classLevel)).filter(Boolean)));
      const savedSubjects = Array.from(new Set(chosen.map((c) => c.subject || subject).filter(Boolean)));
      void recordImportLog({
        fileName: fileLabel,
        batchType: "Questions",
        classLevel: savedClasses.join(", ") || classLevel,
        subject: savedSubjects.join(", ") || subject,
        addedCount: createdCount,
        updatedCount: mergeUpdates.size,
        skippedCount: skipped,
        status: createdCount + mergeUpdates.size > 0 ? "Success" : "Partial",
        schoolId: school?.id ?? null,
      });

      setItems([]);
      setText("");
      setFiles([]);
      const parts: string[] = [];
      if (createdCount > 0) parts.push(`${createdCount} new question${createdCount === 1 ? "" : "s"} saved`);
      if (mergeUpdates.size > 0) {
        parts.push(`updated metadata on ${mergeUpdates.size} existing question${mergeUpdates.size === 1 ? "" : "s"}`);
      }
      if (skipped > 0) parts.push(`${skipped} duplicate${skipped === 1 ? "" : "s"} skipped`);
      toast.success(parts.join(" · "));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Ingestion Terminal</h1>
          <p className="text-sm text-muted-foreground">
            Paste a paper or upload scans and PDFs. Questions come back structured, LaTeX-formatted and duplicate-checked.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground shadow-paper">
          <Send className="size-3.5 shrink-0 text-primary" />
          <span>
            On mobile? Snap photos directly via{" "}
            <a href={`https://t.me/${botUsername}`} target="_blank" rel="noreferrer" className="font-medium text-foreground underline">
              @{botUsername}
            </a>
            {role === "admin" ? (
              <>
                {" "}·{" "}
                <Link to="/school" className="font-medium text-primary hover:underline">
                  Manage link
                </Link>
              </>
            ) : null}
          </span>
        </div>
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
                onChange={(e) => {
                  void onFiles(e.target.files);
                  e.target.value = "";
                }}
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
          <Select label="Class level" value={classLevel} onChange={setClassLevel} options={CLASS_LEVELS} />
          <Select label="Board / exam" value={board} onChange={setBoard} options={BOARDS} />
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Default year</label>
            <input value={year} onChange={(e) => setYear(e.target.value)} className={fieldClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Book / Source (optional)</label>
            <input
              list="ingest-book-sources"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="e.g. RD Sharma, ML Aggarwal, CBSE"
              className={fieldClass}
            />
            <datalist id="ingest-book-sources">
              {BOOK_SOURCES.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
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
            Large papers can take a minute. Keep this tab open while it works. Max {MAX_FILES} files (10 MB each).
          </p>
        </aside>
      </div>

      {loading && (
        <div className="mt-4 rounded-xl border border-primary/30 bg-card p-4 shadow-paper" aria-live="polite">
          <div className="flex items-center gap-2.5 text-sm font-medium text-foreground">
            <Loader2 className="size-4 animate-spin text-primary" />
            <span>{EXTRACTION_STAGES[stage]}</span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {EXTRACTION_STAGES.map((label, idx) => (
              <div
                key={label}
                className={`rounded-md border px-3 py-2 text-xs transition-colors ${
                  idx < stage
                    ? "border-success/40 bg-success/10 text-success"
                    : idx === stage
                      ? "border-primary/50 bg-primary/5 font-medium text-foreground"
                      : "border-border bg-muted/30 text-muted-foreground"
                }`}
              >
                <span className="font-mono tabular-nums">{idx + 1}. </span>
                {label.replace("…", "")}
              </div>
            ))}
          </div>
        </div>
      )}

      {extractionError && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-semibold">Extraction paused</p>
            <p>{extractionError}</p>
            <p className="mt-1 text-muted-foreground">Your pasted text and selected files have been kept.</p>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <SectionErrorBoundary name="ingest_review" title="Review list could not render" resetKey={items.length}>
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
                disabled={saving}
                onClick={() => setItems([])}
                className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted disabled:opacity-50"
              >
                Discard all
              </button>
              <button
                disabled={saving}
                onClick={() => void commit(false)}
                className="inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted disabled:opacity-50"
              >
                {saving && <Loader2 className="size-4 animate-spin" />} Save selected
              </button>
              <button
                disabled={saving}
                onClick={() => void commit(true)}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Save all{" "}
                {items.length} to question bank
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
                    <span className={`rounded-full border px-2 py-0.5 font-semibold ${statusStyles[item.status]}`}>
                      {item.status}
                    </span>
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">
                      {item.marks} mark{item.marks === 1 ? "" : "s"}
                    </span>
                    <span className="rounded-full bg-muted px-2 py-0.5">{item.questionType}</span>
                    {(() => {
                      const itemChapters = chaptersFor(
                        item.board || board,
                        item.classLevel || classLevel,
                        item.subject || subject,
                        custom,
                      );
                      const matchedCh =
                        itemChapters.find((c) => c.name === item.chapter) ??
                        matchChapter(item.chapter, null, itemChapters);
                      const topicList = matchedCh?.topics ?? [];
                      return (
                        <>
                          {itemChapters.length > 0 ? (
                            <select
                              aria-label="Chapter"
                              value={item.chapter}
                              onChange={(e) => {
                                const nextName = e.target.value;
                                const nextCh = itemChapters.find((c) => c.name === nextName);
                                patch(item.tempId, {
                                  chapter: nextName,
                                  chapterKey: nextCh?.key,
                                  topic:
                                    nextCh && item.topic && nextCh.topics.includes(item.topic)
                                      ? item.topic
                                      : undefined,
                                });
                              }}
                              className="rounded-md border border-input bg-card px-2 py-0.5 text-xs"
                            >
                              <option value="">Select chapter…</option>
                              {item.chapter && !itemChapters.some((c) => c.name === item.chapter) && (
                                <option value={item.chapter}>{item.chapter} (unmatched)</option>
                              )}
                              {itemChapters.map((c) => (
                                <option key={c.key} value={c.name}>
                                  {c.number}. {c.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              value={item.chapter}
                              onChange={(e) => patch(item.tempId, { chapter: e.target.value })}
                              placeholder="Chapter"
                              className="rounded-md border border-input bg-card px-2 py-0.5 text-xs"
                            />
                          )}
                          {topicList.length > 0 && (
                            <select
                              aria-label="Topic"
                              value={item.topic ?? ""}
                              onChange={(e) => patch(item.tempId, { topic: e.target.value || undefined })}
                              className="rounded-md border border-input bg-card px-2 py-0.5 text-xs"
                            >
                              <option value="">Topic…</option>
                              {item.topic && !topicList.includes(item.topic) && (
                                <option value={item.topic}>{item.topic} (legacy)</option>
                              )}
                              {topicList.map((t) => (
                                <option key={t} value={t}>
                                  {t}
                                </option>
                              ))}
                            </select>
                          )}
                        </>
                      );
                    })()}
                    <select
                      value={item.difficulty}
                      onChange={(e) => patch(item.tempId, { difficulty: e.target.value as Difficulty })}
                      className="rounded-md border border-input bg-card px-2 py-0.5 text-xs"
                    >
                      {DIFFICULTIES.map((d) => (
                        <option key={d}>{d}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={item.marks}
                      onChange={(e) => patch(item.tempId, { marks: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-16 rounded-md border border-input bg-card px-2 py-0.5 text-xs"
                    />
                    <input
                      aria-label="Year"
                      value={item.year ?? ""}
                      onChange={(e) => patch(item.tempId, { year: e.target.value })}
                      placeholder="Year (e.g. 2023)"
                      className="w-28 rounded-md border border-input bg-card px-2 py-0.5 text-xs"
                    />
                    <input
                      aria-label="Book / Source"
                      list="ingest-book-sources"
                      value={item.source ?? ""}
                      onChange={(e) => patch(item.tempId, { source: e.target.value || undefined })}
                      placeholder="Book / Source"
                      className="w-36 rounded-md border border-input bg-card px-2 py-0.5 text-xs"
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
                  {item.matchPreview && (() => {
                    const matchInfo = matchesByTempId[item.tempId];
                    const isComparing = comparingIds.has(item.tempId);
                    const pct = matchInfo ? Math.round(matchInfo.score * 100) : null;
                    const incomingYr = formatYearList([item.year ?? year]);
                    const addsYear =
                      item.status === "EXACT" &&
                      Boolean(
                        matchInfo &&
                          incomingYr &&
                          mergeYearLists(matchInfo.existing.year, incomingYr) !==
                            formatYearList([matchInfo.existing.year]),
                      );
                    return (
                      <div className="mt-2 space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {addsYear && matchInfo ? (
                            <span className="rounded bg-primary/10 px-2 py-0.5 font-medium text-primary">
                              Will add year {incomingYr} to existing ({matchInfo.existing.year || "No year"}) instead of duplicating
                            </span>
                          ) : null}
                          <span>
                            Closest existing{pct !== null ? ` (${pct}% match)` : ""}: “{item.matchPreview}…”
                          </span>
                          {matchInfo && (
                            <button
                              type="button"
                              onClick={() =>
                                setComparingIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(item.tempId)) next.delete(item.tempId);
                                  else next.add(item.tempId);
                                  return next;
                                })
                              }
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              <Columns2 className="size-3.5" />
                              {isComparing ? "Hide comparison" : "Compare side-by-side"}
                            </button>
                          )}
                        </div>
                        {isComparing && matchInfo && (
                          <div className="grid gap-3 rounded-lg border border-border bg-muted/30 p-3 md:grid-cols-2">
                            <div className="space-y-1.5">
                              <p className="text-xs font-semibold text-primary">
                                New extracted · {item.chapter || "No chapter"} · {item.marks}m
                              </p>
                              <MathText className="text-sm">{item.content}</MathText>
                              {item.options.length > 0 && (
                                <div className="space-y-0.5 pl-1 text-xs">
                                  {item.options.map((opt, idx) => (
                                    <MathText key={idx}>{formatMcqOption(opt, idx)}</MathText>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div className="space-y-1.5 border-t border-border pt-3 md:border-l md:border-t-0 md:pl-3 md:pt-0">
                              <p className="text-xs font-semibold text-muted-foreground">
                                Already in bank · {matchInfo.existing.chapter || "No chapter"} · {matchInfo.existing.marks}m
                                {matchInfo.existing.year ? ` · ${matchInfo.existing.year}` : ""}
                              </p>
                              <MathText className="text-sm">{matchInfo.existing.content}</MathText>
                              {matchInfo.existing.options.length > 0 && (
                                <div className="space-y-0.5 pl-1 text-xs">
                                  {matchInfo.existing.options.map((opt, idx) => (
                                    <MathText key={idx}>{formatMcqOption(opt, idx)}</MathText>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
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
        </SectionErrorBoundary>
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
