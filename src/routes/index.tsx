import { useWebMCP } from "use-webmcp-tool";
import { runWebMCPTool } from "@/lib/webmcp-telemetry";
import { yearList, matchesYear, NO_YEAR, mcqAnswerIndex, formatMcqOption } from "@/lib/qbank";
import { Button } from "@/components/ui/button";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  BrainCircuit,
  Copy,
  FileDown,
  ImageIcon,
  Loader2,
  Pencil,
  PlusCircle,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { downloadTextFile, questionsToMarkdown, QUESTION_TYPES } from "@/lib/markdown";
import { MarkdownImportDialog } from "@/components/MarkdownImportDialog";
import { AutoSelectDialog } from "@/components/AutoSelectDialog";
import {
  addCustomChapters,
  chaptersFor,
  normaliseClass,
  removeCustomChapter,
  useCustomChapters,
} from "@/lib/syllabus";
import { canDelete, useSchool } from "@/lib/school";
import { AppShell, Guard } from "@/components/AppShell";
import { MathText } from "@/components/MathText";
import {
  generateQuestionDiagram,
  generateSolution,
  refineQuestions,
  suggestSimilar,
} from "@/lib/ai.functions";
import { collectUsedQuestionIds, findDuplicateIds, hasRawBrMarkup, missingAnswer, needsFigureImage } from "@/lib/qbank";
import { loadUsedQuestionIds } from "@/lib/used-questions";
import { figuresToMarkdown, parseFigureMarkdown, svgCodeToDataUrl } from "@/lib/figure-roundtrip";
import {
  addQuestions,
  isCloudBank,
  addToWorksheet,
  deleteQuestions,
  restoreQuestions,
  updateMany,
  updateQuestion,
  useQuestions,
  useQuestionsLoading,
  useWorksheet,
} from "@/lib/store";
import {
  BOARDS,
  CLASS_LEVELS,
  DIFFICULTIES,
  SUBJECTS,
  type Difficulty,
  type Question,
} from "@/lib/types";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Question Bank · ExamForge Studio" },
      {
        name: "description",
        content:
          "Search, tag and curate a CBSE/ICSE question repository with live LaTeX rendering, AI solutions and batch editing.",
      },
      { property: "og:title", content: "Question Bank · ExamForge Studio" },
      {
        property: "og:description",
        content: "Curate a searchable CBSE/ICSE question repository with live maths rendering.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <Guard need="canDirectBank"><BankPage /></Guard>,
});

const fieldClass =
  "rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40";

const FILTER_KEY = "examforge.bankFilters.v1";
const PAGE_SIZE = 40;
interface Filters {
  query: string;
  board: string;
  subject: string;
  classLevel: string;
  marks: string;
  year: string;
  chapter: string;
  topic: string;
  difficulty: string;
  qtype: string;
  batch: string;
  brCodeOnly: boolean;
  needsFigure: boolean;
  noAnswer: boolean;
}
const DEFAULT_FILTERS: Filters = {
  query: "",
  board: "All",
  subject: "All",
  classLevel: "All",
  marks: "All",
  year: "All",
  chapter: "All",
  topic: "All",
  difficulty: "All",
  qtype: "All",
  batch: "",
  brCodeOnly: false,
  needsFigure: false,
  noAnswer: false,
};

function latestBatch(qs: Question[]) {
  let best: string | undefined;
  for (const q of qs) if (q.importBatch && (!best || q.importBatch > best)) best = q.importBatch;
  return best;
}

function StatCard({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3 shadow-paper">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="font-display text-2xl font-bold">{value}</p>
      <p className="truncate text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function ChapterManager({
  initial,
  canEdit,
  onClose,
}: {
  initial: { board: string; classLevel: string; subject: string };
  canEdit: boolean;
  onClose: () => void;
}) {
  const custom = useCustomChapters();
  const [ctx, setCtx] = useState(initial);
  const [session, setSession] = useState("2025-26");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const list = chaptersFor(ctx.board, ctx.classLevel, ctx.subject, custom);
  const usingCustom = list.some((c) => c.custom);
  async function save() {
    const names = text.split("\n").map((l) => l.replace(/^\s*\d+[.):-]?\s*/, "").trim()).filter(Boolean);
    if (!names.length) return;
    setBusy(true);
    try {
      await addCustomChapters(
        names.map((name, i) => ({ ...ctx, session, number: (usingCustom ? list.length : 0) + i + 1, name, topics: [] })),
      );
      setText("");
      toast.success(`${names.length} chapters saved.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save chapters.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4" role="dialog" aria-label="Syllabus chapters">
      <div className="max-h-[85vh] w-full max-w-2xl overflow-auto rounded-xl border border-border bg-card p-5 shadow-paper">
        <h2 className="font-display text-lg font-bold">Syllabus chapters</h2>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <select className={fieldClass} value={ctx.board} onChange={(e) => setCtx({ ...ctx, board: e.target.value })}>
            {BOARDS.map((b) => <option key={b}>{b}</option>)}
          </select>
          <select className={fieldClass} value={ctx.classLevel} onChange={(e) => setCtx({ ...ctx, classLevel: e.target.value })}>
            {CLASS_LEVELS.map((b) => <option key={b}>{b}</option>)}
          </select>
          <select className={fieldClass} value={ctx.subject} onChange={(e) => setCtx({ ...ctx, subject: e.target.value })}>
            {SUBJECTS.map((b) => <option key={b}>{b}</option>)}
          </select>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {list.length === 0 ? "No syllabus configured yet." : usingCustom ? "Your school’s custom chapter list:" : `Built-in ${list[0]?.board} syllabus (${list[0]?.session}):`}
        </p>
        <ol className="mt-1 max-h-60 space-y-0.5 overflow-auto text-sm">
          {list.map((c) => (
            <li key={c.key} className="flex items-center gap-2">
              <span className="w-6 text-right text-muted-foreground">{c.number}.</span>
              <span className="flex-1">{c.name}</span>
              {c.custom && canEdit && (
                <button aria-label={`Remove ${c.name}`} onClick={() => void removeCustomChapter(c.key)} className="text-destructive">
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ol>
        {canEdit ? (
          <div className="mt-4">
            <p className="text-xs font-semibold">Add chapters (one per line). A custom list replaces the built-in one for this board, class and subject.</p>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} className={`${fieldClass} mt-1 w-full`} placeholder={"1. Relations and Functions\n2. Inverse Trigonometric Functions"} />
            <div className="mt-2 flex items-center gap-2">
              <input value={session} onChange={(e) => setSession(e.target.value)} className={`${fieldClass} w-28`} aria-label="Session" />
              <button disabled={busy} onClick={() => void save()} className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">Save chapters</button>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-xs text-muted-foreground">Only school admins can change the chapter list.</p>
        )}
        <div className="mt-4 text-right">
          <button onClick={onClose} className="rounded-md border border-input px-4 py-2 text-sm">Close</button>
        </div>
      </div>
    </div>
  );
}

const diffColor: Record<Difficulty, string> = {
  Easy: "bg-success/15 text-success",
  Medium: "bg-warning/25 text-warning-foreground",
  Hard: "bg-destructive/10 text-destructive",
};

function BankPage() {
  const questions = useQuestions();
  const worksheet = useWorksheet();
  const runSolution = useServerFn(generateSolution);
  const runSimilar = useServerFn(suggestSimilar);
  const runRefine = useServerFn(refineQuestions);
  const runDiagram = useServerFn(generateQuestionDiagram);

  const custom = useCustomChapters();
  const [f, setF] = useState<Filters>(DEFAULT_FILTERS);
  const [filtersLoaded, setFiltersLoaded] = useState(false);
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(FILTER_KEY);
      if (saved) setF({ ...DEFAULT_FILTERS, ...(JSON.parse(saved) as Partial<Filters>) });
    } catch {
      /* ignore */
    }
    setFiltersLoaded(true);
  }, []);
  useEffect(() => {
    if (filtersLoaded) window.sessionStorage.setItem(FILTER_KEY, JSON.stringify(f));
  }, [f, filtersLoaded]);
  const set = (patch: Partial<Filters>) => {
    setF((prev) => ({ ...prev, ...patch }));
    setPage(1);
  };
  const { query, board, subject, classLevel, marks, year, chapter, topic, difficulty, qtype, batch, brCodeOnly, needsFigure, noAnswer } = f;
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Question | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const questionsLoading = useQuestionsLoading();
  const loading = !filtersLoaded || questionsLoading;

  const years = useMemo(
    () => [NO_YEAR, ...Array.from(new Set(questions.flatMap((q) => yearList(q.year)))).sort()],
    [questions],
  );
  /** Questions matching board/class/subject only — the scope chapter & topic options come from. */
  const scoped = useMemo(
    () =>
      questions.filter(
        (q) =>
          (board === "All" || q.board === board) &&
          (classLevel === "All" || normaliseClass(q.classLevel) === classLevel) &&
          (subject === "All" || q.subject === subject),
      ),
    [questions, board, classLevel, subject],
  );
  const syllabusChapters = useMemo(
    () =>
      classLevel !== "All" && subject !== "All"
        ? chaptersFor(board, classLevel, subject, custom)
        : [],
    [board, classLevel, subject, custom],
  );
  const chapters = useMemo(() => {
    const fromBank = scoped.map((q) => q.chapter).filter(Boolean);
    const syl = syllabusChapters.map((c) => c.name);
    const extra = Array.from(new Set(fromBank.filter((c) => !syl.includes(c)))).sort();
    return [...syl, ...extra];
  }, [scoped, syllabusChapters]);
  const topics = useMemo(
    () =>
      Array.from(
        new Set(
          scoped
            .filter((q) => chapter === "All" || q.chapter === chapter)
            .map((q) => q.topic ?? "")
            .filter(Boolean),
        ),
      ).sort(),
    [scoped, chapter],
  );
  // Reset selections that are no longer valid for the chosen class/subject/chapter.
  useEffect(() => {
    if (chapter !== "All" && !chapters.includes(chapter)) set({ chapter: "All", topic: "All" });
    else if (topic !== "All" && !topics.includes(topic)) set({ topic: "All" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapters, topics]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scoped.filter((item) => {
      if (
        q &&
        !`${item.content} ${item.chapter} ${item.topic ?? ""} ${item.subtopic ?? ""} ${(item.tags ?? []).join(" ")}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      if (!matchesYear(item.year, year)) return false;
      if (chapter !== "All" && item.chapter !== chapter) return false;
      if (topic !== "All" && item.topic !== topic) return false;
      if (difficulty !== "All" && item.difficulty !== difficulty) return false;
      if (qtype !== "All" && item.questionType !== qtype) return false;
      if (batch && item.importBatch !== batch) return false;
      if (brCodeOnly && !hasRawBrMarkup(item)) return false;
      if (needsFigure && !needsFigureImage(item)) return false;
      if (noAnswer && !missingAnswer(item)) return false;
      if (marks !== "All") {
        if (marks === "5+" ? item.marks < 5 : item.marks !== Number(marks)) return false;
      }
      return true;
    });
  }, [scoped, query, year, chapter, topic, difficulty, qtype, batch, marks, brCodeOnly, needsFigure, noAnswer]);

  /** Explains which filter removes everything when nothing matches. */
  const blockers = useMemo(() => {
    if (filtered.length || !questions.length) return [];
    const labels: [keyof Filters, string][] = [
      ["board", "Board"], ["classLevel", "Class"], ["subject", "Subject"], ["chapter", "Chapter"],
      ["topic", "Topic"], ["marks", "Marks"], ["year", "Year"], ["difficulty", "Difficulty"],
      ["qtype", "Type"], ["query", "Search"], ["batch", "Import batch"],
      ["brCodeOnly", "BR markup"],
      ["needsFigure", "Needs figure"],
      ["noAnswer", "Missing answer"],
    ];
    return labels.filter(([k]) => f[k] !== DEFAULT_FILTERS[k]).map(([, l]) => l);
  }, [filtered.length, questions.length, f]);

  const shown = filtered.slice(0, page * PAGE_SIZE);
  useWebMCP({
    name: "read_visible_questions",
    description: "Read questions currently displayed in the Question Bank, respecting its filters and displayed page.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: () => runWebMCPTool("read_visible_questions", () => loading ? "Questions are loading." : shown.length ? shown.map(q => `${q.id}: ${q.content} (${q.subject}, ${q.classLevel}, ${q.marks} marks)`).join("\n") : "No questions are displayed."),
  });
  const brMarkupCount = useMemo(() => questions.filter(hasRawBrMarkup).length, [questions]);
  const needsFigureCount = useMemo(() => questions.filter(needsFigureImage).length, [questions]);
  const noAnswerCount = useMemo(() => questions.filter(missingAnswer).length, [questions]);
  const activeFilters = (Object.keys(DEFAULT_FILTERS) as (keyof Filters)[]).filter(
    (k) => f[k] !== DEFAULT_FILTERS[k],
  ).length;

  const inWorksheet = useMemo(
    () => new Set(Object.values(worksheet.sections).flat()),
    [worksheet.sections],
  );

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((q) => selected.includes(q.id));

  function toggleSelectAll() {
    setSelected(allFilteredSelected ? [] : filtered.map((q) => q.id));
  }

  function addManyToWorksheet(items: Question[]) {
    if (items.length === 0) {
      toast.error("No questions to add.");
      return;
    }
    items.forEach((q) => addToWorksheet(q));
    toast.success(`${items.length} questions added to the worksheet.`);
  }

  function exportMarkdown(items: Question[]) {
    if (items.length === 0) {
      toast.error("No questions to export.");
      return;
    }
    downloadTextFile(`examforge-questions-${Date.now()}.md`, questionsToMarkdown(items));
    toast.success(`${items.length} questions exported as Markdown.`);
  }

  async function handleSolution(item: Question) {
    setBusyId(item.id);
    try {
      const solution = await runSolution({
        data: {
          content: item.content,
          subject: item.subject,
          classLevel: item.classLevel,
          marks: item.marks,
        },
      });
      updateQuestion(item.id, { solution });
      toast.success("Step-by-step solution added.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not generate the solution.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSimilar(item: Question) {
    setBusyId(item.id);
    try {
      const generated = (await runSimilar({
        data: {
          content: item.content,
          subject: item.subject,
          classLevel: item.classLevel,
          marks: item.marks,
          chapter: item.chapter,
        },
      }));
      addQuestions(
        generated.map((g) => ({
          content: g.content,
          options: g.options ?? [],
          figureDescription: g.figureDescription ?? "",
          subject: item.subject,
          classLevel: item.classLevel,
          board: item.board,
          year: item.year,
          chapter: g.chapter || item.chapter,
          marks: g.marks || item.marks,
          difficulty: g.difficulty ?? item.difficulty,
          questionType: g.questionType ?? item.questionType,
        })),
      );
      toast.success(`${generated.length} similar questions added.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create similar questions.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDiagram(item: Question) {
    if (!item.figureDescription.trim()) {
      toast.error("Add a figure description before generating a diagram.");
      return;
    }
    setBusyId(item.id);
    try {
      const diagram = await runDiagram({
        data: { content: item.content, figureDescription: item.figureDescription },
      });
      updateQuestion(item.id, {
        diagramDataUrl: diagram.dataUrl,
        diagramMimeType: diagram.mimeType,
      });
      toast.success("Diagram generated and saved with the question.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not generate the diagram.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleBatchRefine() {
    setBatchBusy(true);
    try {
      const chosen = questions.filter((q) => selected.includes(q.id));
      const refined = await runRefine({ data: { contents: chosen.map((c) => c.content) } });
      chosen.forEach((c, i) => {
        if (refined[i]) updateQuestion(c.id, { content: refined[i]! });
      });
      toast.success("Selected questions refined.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Refinement failed.");
    } finally {
      setBatchBusy(false);
    }
  }

  const { school, role } = useSchool();
  const allowDelete = !school || role === "admin";
  const [dedupBusy, setDedupBusy] = useState(false);
  async function handleRemoveDuplicates() {
    if (dedupBusy) return;
    setDedupBusy(true);
    try {
      const protectedIds = await loadUsedQuestionIds(school?.id ?? null);
      for (const id of collectUsedQuestionIds([{ sections: worksheet.sections }])) protectedIds.add(id);
      const ids = findDuplicateIds(questions, protectedIds);
      if (!ids.length) {
        toast.info("No removable duplicates. Questions used in saved papers or the current draft are kept.");
        return;
      }
      if (!window.confirm(`Remove ${ids.length} exact duplicate question${ids.length === 1 ? "" : "s"}? Questions used in saved papers or the current draft will be kept.`)) return;
      const removed = deleteQuestions(ids);
      toast.success(`Removed ${removed.length} duplicate question${removed.length === 1 ? "" : "s"}.`, {
        action: { label: "Undo", onClick: () => restoreQuestions(removed) },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not check saved papers. Nothing was deleted.");
    } finally {
      setDedupBusy(false);
    }
  }
  function handleBulkDelete() {
    if (!window.confirm(`Delete ${selected.length} questions? This can be undone from the toast.`))
      return;
    const removed = deleteQuestions(selected);
    setSelected([]);
    toast.success(`${removed.length} questions deleted.`, {
      action: { label: "Undo", onClick: () => restoreQuestions(removed) },
    });
  }

  return (
    <AppShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Library</p>
          <h1 className="font-display text-2xl font-bold md:text-3xl">Question Bank</h1>
          <p className="text-sm text-muted-foreground">
            {loading
              ? "Loading question bank…"
              : `${questions.length} questions stored · ${filtered.length} matching your filters`}
          </p>
        </div>
        <div className="-mx-4 flex w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 pb-1 [&>*]:shrink-0 [&>*]:whitespace-nowrap md:mx-0 md:w-auto md:flex-wrap md:overflow-visible md:px-0">
          <button
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-2 rounded-md border border-input px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            <Upload className="size-4" /> Import .md
          </button>
          <button
            onClick={() => exportMarkdown(filtered)}
            className="inline-flex items-center gap-2 rounded-md border border-input px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            <FileDown className="size-4" /> Export .md
          </button>
          <button
            onClick={() => {
              setF(brCodeOnly ? DEFAULT_FILTERS : { ...DEFAULT_FILTERS, brCodeOnly: true });
              setPage(1);
              setSelected([]);
            }}
            aria-pressed={brCodeOnly}
            className={`inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium ${brCodeOnly ? "border-destructive bg-destructive/10 text-destructive" : "border-input hover:bg-muted"}`}
          >
            {brCodeOnly ? "All questions" : `Find BR markup · ${brMarkupCount}`}
          </button>
          {canDelete() && (() => {
            const dupIds = findDuplicateIds(questions);
            if (!dupIds.length) return null;
            return (
              <Button
                disabled={dedupBusy}
                onClick={() => void handleRemoveDuplicates()}
                className="inline-flex items-center gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm font-medium text-destructive hover:bg-destructive/15"
              >
                Remove duplicates · {dupIds.length}
              </Button>
            );
          })()}
          <button
            onClick={() => {
              setF(noAnswer ? DEFAULT_FILTERS : { ...DEFAULT_FILTERS, noAnswer: true });
              setPage(1);
              setSelected([]);
            }}
            aria-pressed={noAnswer}
            className={`inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium ${noAnswer ? "border-primary bg-primary/10 text-primary" : "border-input hover:bg-muted"}`}
          >
            {noAnswer ? "All questions" : `Missing answer · ${noAnswerCount}`}
          </button>
          <button
            onClick={() => {
              setF(needsFigure ? DEFAULT_FILTERS : { ...DEFAULT_FILTERS, needsFigure: true });
              setPage(1);
              setSelected([]);
            }}
            aria-pressed={needsFigure}
            className={`inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium ${needsFigure ? "border-primary bg-primary/10 text-primary" : "border-input hover:bg-muted"}`}
          >
            <ImageIcon className="size-4" />
            {needsFigure ? "All questions" : `Needs figure · ${needsFigureCount}`}
          </button>
          <button
            onClick={() => {
              const items = questions.filter(needsFigureImage);
              if (!items.length) {
                toast.error("No questions need a figure.");
                return;
              }
              downloadTextFile(`examforge-figures-${Date.now()}.md`, figuresToMarkdown(items));
              toast.success(`${items.length} figure requests exported.`);
            }}
            className="inline-flex items-center gap-2 rounded-md border border-input px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            <FileDown className="size-4" /> Export figure list
          </button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-4 py-2 text-sm font-medium hover:bg-muted">
            <Upload className="size-4" /> Import figures
            <input
              type="file"
              accept=".md,.markdown,.html,.htm,.txt"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                const found = parseFigureMarkdown(await file.text());
                const ids = new Set(questions.map((q) => q.id));
                const hits = found.filter((x) => ids.has(x.id));
                hits.forEach((x) => updateQuestion(x.id, { diagramDataUrl: x.dataUrl, diagramMimeType: x.mime }));
                if (hits.length) toast.success(`${hits.length} figures attached${found.length > hits.length ? ` · ${found.length - hits.length} unknown ids skipped` : ""}.`);
                else toast.error("No diagrams found. Paste an <svg> or ![image](...) under each question id.");
              }}
            />
          </label>
          <Link
            to="/ingest"
            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
          >
            <Sparkles className="size-4" /> Ingest questions
          </Link>
          <Link
            to="/designer"
            className="inline-flex items-center gap-2 rounded-md border border-input px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Worksheet ({inWorksheet.size})
          </Link>
          <button
            onClick={() => setAutoOpen(true)}
            className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground hover:opacity-90"
          >
            <Wand2 className="size-4" /> Auto-Select Questions
          </button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Questions" value={questions.length} hint={isCloudBank() ? "School bank" : "On this device"} />
        <StatCard label="Chapters" value={new Set(questions.map((q) => q.chapter).filter(Boolean)).size} hint="tagged in the bank" />
        <StatCard label="Subjects" value={new Set(questions.map((q) => q.subject).filter(Boolean)).size} hint={`${new Set(questions.map((q) => q.classLevel)).size} classes`} />
        <StatCard
          label="Last import"
          value={questions.filter((q) => q.importBatch && q.importBatch === latestBatch(questions)).length}
          hint={latestBatch(questions) ? latestBatch(questions)!.replace("md-", "").replace("T", " ") : "No Markdown imports yet"}
        />
      </div>

      <div className="mb-5 rounded-xl border border-border bg-card p-3 shadow-paper">
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder="Search question text, chapter, topic or keyword…"
            aria-label="Search questions"
            className={`${fieldClass} w-full pl-9`}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Facet value={board} onChange={(v) => set({ board: v })} options={BOARDS} label="Board" />
          <Facet value={classLevel} onChange={(v) => set({ classLevel: v })} options={CLASS_LEVELS} label="Class" />
          <Facet value={subject} onChange={(v) => set({ subject: v })} options={SUBJECTS} label="Subject" />
          <Facet value={chapter} onChange={(v) => set({ chapter: v, topic: "All" })} options={chapters} label="Chapter" />
          {topics.length > 0 && <Facet value={topic} onChange={(v) => set({ topic: v })} options={topics} label="Topic" />}
          <Facet value={marks} onChange={(v) => set({ marks: v })} options={["1", "2", "3", "4", "5+"]} label="Marks" />
          <Facet value={year} onChange={(v) => set({ year: v })} options={years} label="Year" />
          <Facet value={difficulty} onChange={(v) => set({ difficulty: v })} options={DIFFICULTIES} label="Difficulty" />
          <Facet value={qtype} onChange={(v) => set({ qtype: v })} options={QUESTION_TYPES} label="Type" />
          {batch && (
            <button onClick={() => set({ batch: "" })} className="rounded-full border border-primary px-3 py-1 text-xs text-primary">
              Showing last import ✕
            </button>
          )}
          {activeFilters > 0 && (
            <button onClick={() => { setF(DEFAULT_FILTERS); setPage(1); }} className="rounded-md px-3 py-2 text-sm text-primary hover:bg-muted">
              Reset filters ({activeFilters})
            </button>
          )}
          <button onClick={() => setChaptersOpen(true)} className="ml-auto rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted">
            Syllabus chapters…
          </button>
        </div>
        {classLevel !== "All" && subject !== "All" && syllabusChapters.length === 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            No syllabus is configured for {board === "All" ? "" : `${board} `}{classLevel} {subject}. Showing chapters found in your questions — admins can add the chapter list under “Syllabus chapters…”.
          </p>
        )}
      </div>

      {selected.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <strong>{selected.length} selected</strong>
          <select
            defaultValue=""
            onChange={(e) => {
              if (!e.target.value) return;
              updateMany(selected, { marks: Number(e.target.value) });
              toast.success("Marks updated.");
              e.target.value = "";
            }}
            className={fieldClass}
          >
            <option value="">Set marks…</option>
            {[1, 2, 3, 4, 5, 6].map((m) => (
              <option key={m} value={m}>
                {m} mark{m === 1 ? "" : "s"}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              const next = window.prompt("Re-tag selected questions with chapter:");
              if (next) {
                updateMany(selected, { chapter: next });
                toast.success("Chapter re-tagged.");
              }
            }}
            className="rounded-md border border-input bg-card px-3 py-2 hover:bg-muted"
          >
            Re-tag chapter
          </button>
          <button
            onClick={() => addManyToWorksheet(questions.filter((q) => selected.includes(q.id)))}
            className="inline-flex items-center gap-2 rounded-md border border-input bg-card px-3 py-2 hover:bg-muted"
          >
            <PlusCircle className="size-4" /> Add to worksheet
          </button>
          <button
            onClick={() => exportMarkdown(questions.filter((q) => selected.includes(q.id)))}
            className="inline-flex items-center gap-2 rounded-md border border-input bg-card px-3 py-2 hover:bg-muted"
          >
            <FileDown className="size-4" /> Export .md
          </button>
          <button
            onClick={() => void handleBatchRefine()}
            disabled={batchBusy}
            className="inline-flex items-center gap-2 rounded-md border border-input bg-card px-3 py-2 hover:bg-muted disabled:opacity-60"
          >
            {batchBusy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <BrainCircuit className="size-4" />
            )}
            AI refine text
          </button>
          {allowDelete && <button
            onClick={handleBulkDelete}
            className="inline-flex items-center gap-2 rounded-md bg-destructive px-3 py-2 font-medium text-destructive-foreground hover:opacity-90"
          >
            <Trash2 className="size-4" /> Delete
          </button>}
          <button onClick={() => setSelected([])} className="ml-auto text-muted-foreground">
            Clear selection
          </button>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleSelectAll}
              className="size-4 accent-[oklch(0.42_0.082_196)]"
            />
            Select all {filtered.length} shown
            {chapter !== "All" ? ` in “${chapter}”` : ""}
          </label>
          <button
            onClick={() => addManyToWorksheet(filtered)}
            className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-1.5 hover:bg-muted"
          >
            <PlusCircle className="size-4" />
            Add all shown to worksheet
          </button>
          <select
            defaultValue=""
            onChange={(e) => {
              const topic = e.target.value;
              if (!topic) return;
              addManyToWorksheet(questions.filter((q) => q.chapter === topic));
              e.target.value = "";
            }}
            className={fieldClass}
          >
            <option value="">Add a whole topic…</option>
            {chapters.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card p-12 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading questions…
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-12 text-center">
          {questions.length === 0 ? (
            <>
              <h2 className="font-display text-lg font-bold">Nothing here yet</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Import a Markdown file or paste a past paper in the Ingestion Terminal to fill your bank.
              </p>
            </>
          ) : (
            <>
              <h2 className="font-display text-lg font-bold">No questions match these filters</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Filters in use: {blockers.join(", ")}. Your bank has {scoped.length} questions for the chosen board, class and subject.
              </p>
              <button onClick={() => { setF(DEFAULT_FILTERS); setPage(1); }} className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
                Reset filters
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {shown.map((item) => (
            <article
              key={item.id}
              className="flex flex-col rounded-xl border border-border bg-card p-4 shadow-paper"
            >
              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={selected.includes(item.id)}
                  onChange={() => toggle(item.id)}
                  className="size-4 accent-[oklch(0.42_0.082_196)]"
                />
                <span className="rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">
                  {item.marks} mark{item.marks === 1 ? "" : "s"}
                </span>
                {item.year && <span className="rounded-full bg-muted px-2 py-0.5">{item.year}</span>}
                {missingAnswer(item) ? (
                  <span className="rounded-full bg-destructive/10 px-2 py-0.5 font-medium text-destructive">No answer</span>
                ) : (
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">Ans: {(item.answer?.length ?? 0) > 30 ? item.answer?.slice(0, 30) + "…" : item.answer}</span>
                )}
                {hasRawBrMarkup(item) && <span className="rounded-full bg-destructive/10 px-2 py-0.5 font-medium text-destructive">BR markup issue</span>}
                <span className={`rounded-full px-2 py-0.5 font-medium ${diffColor[item.difficulty]}`}>
                  {item.difficulty}
                </span>
                {item.chapter && (
                  <span className="rounded-full border border-border px-2 py-0.5">
                    {item.chapter}
                  </span>
                )}
                <span className="rounded-full bg-muted px-2 py-0.5">{item.questionType}</span>
              </div>

              <MathText>{item.content}</MathText>
              {item.options.length > 0 && (
                <div className="mt-2 space-y-1 pl-1">
                  {item.options.map((o, i) => (
                    <MathText key={i} className="text-sm">
                      {formatMcqOption(o, i)}
                    </MathText>
                  ))}
                </div>
              )}
              {item.options.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-muted-foreground">Answer:</span>
                  {item.options.map((_, i) => {
                    const key = `(${String.fromCharCode(97 + i)})`;
                    const on = mcqAnswerIndex(item.answer, item.options) === i;
                    return (
                      <Button
                        key={key}
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          updateQuestion(item.id, { answer: on ? undefined : key });
                          if (!on) toast.success(`Answer set to ${key}.`);
                        }}
                        aria-pressed={on}
                        className={`h-6 rounded-full px-2.5 py-0.5 font-medium ${on ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground" : "border-input hover:bg-muted"}`}
                      >
                        {key}
                      </Button>
                    );
                  })}
                </div>
              )}
              {item.figureDescription && (
                <p className="mt-2 rounded-md bg-muted px-3 py-2 text-xs italic text-muted-foreground">
                  Figure: {item.figureDescription}
                </p>
              )}
              {item.diagramDataUrl && (
                <img
                  src={item.diagramDataUrl}
                  alt={item.figureDescription || "Generated question diagram"}
                  className="mt-3 max-h-64 w-full rounded-md border border-border bg-white object-contain p-2"
                />
              )}
              {(item.figureDescription || item.diagramDataUrl) && (
                <FigureDrop
                  hasImage={Boolean(item.diagramDataUrl)}
                  onImage={(dataUrl, mime) => {
                    updateQuestion(item.id, { diagramDataUrl: dataUrl, diagramMimeType: mime });
                    toast.success("Figure saved with the question.");
                  }}
                  onRemove={() => updateQuestion(item.id, { diagramDataUrl: undefined, diagramMimeType: undefined })}
                />
              )}
              {item.solution && (
                <details className="mt-3 rounded-md border border-border p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-primary">
                    Step-by-step solution
                  </summary>
                  <MathText className="mt-2 text-sm">{item.solution}</MathText>
                </details>
              )}

              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                <Action onClick={() => setEditing(item)} icon={Pencil} label="Quick edit" />
                <Action
                  onClick={() => void handleSolution(item)}
                  icon={busyId === item.id ? Loader2 : BrainCircuit}
                  label="AI solution"
                  spinning={busyId === item.id}
                />
                <Action
                  onClick={() => void handleSimilar(item)}
                  icon={Copy}
                  label="3 similar"
                  spinning={false}
                />
                {item.figureDescription && (
                  <Action
                    onClick={() => void handleDiagram(item)}
                    icon={busyId === item.id ? Loader2 : ImageIcon}
                    label={item.diagramDataUrl ? "Regenerate diagram" : "Generate diagram"}
                    spinning={busyId === item.id}
                  />
                )}
                <a
                  href={`https://www.google.com/search?q=${encodeURIComponent(item.content.replace(/\$/g, "").slice(0, 200))}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-input px-2.5 py-1.5 hover:bg-muted"
                >
                  <Search className="size-3.5" /> Fact-check
                </a>
                <button
                  onClick={() => {
                    const section = addToWorksheet(item);
                    toast.success(`Added to Section ${section}.`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 font-medium text-accent-foreground hover:opacity-90"
                >
                  <PlusCircle className="size-3.5" />
                  {inWorksheet.has(item.id) ? "In worksheet" : "Add to worksheet"}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && shown.length < filtered.length && (
        <div className="mt-4 text-center">
          <button onClick={() => setPage(page + 1)} className="rounded-md border border-input px-4 py-2 text-sm hover:bg-muted">
            Show more ({filtered.length - shown.length} remaining)
          </button>
        </div>
      )}
      {importOpen && (
        <MarkdownImportDialog
          defaults={{
            board: board === "All" ? "CBSE" : board,
            classLevel: classLevel === "All" ? "" : classLevel,
            subject: subject === "All" ? "" : subject,
          }}
          onClose={() => setImportOpen(false)}
          onImported={(b) => { setF({ ...DEFAULT_FILTERS, batch: b }); setPage(1); }}
        />
      )}
      {autoOpen && (
        <AutoSelectDialog
          defaults={{ board, classLevel: classLevel === "All" ? "" : classLevel, subject: subject === "All" ? "" : subject }}
          onClose={() => setAutoOpen(false)}
        />
      )}
      {chaptersOpen && (
        <ChapterManager
          initial={{ board: board === "All" ? "CBSE" : board, classLevel: classLevel === "All" ? "Class 10" : classLevel, subject: subject === "All" ? "Mathematics" : subject }}
          canEdit={allowDelete}
          onClose={() => setChaptersOpen(false)}
        />
      )}
      {editing && <EditDialog question={editing} onClose={() => setEditing(null)} />}
    </AppShell>
  );
}

function Action({
  onClick,
  icon: Icon,
  label,
  spinning,
}: {
  onClick: () => void;
  icon: typeof Pencil;
  label: string;
  spinning?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-md border border-input px-2.5 py-1.5 hover:bg-muted"
    >
      <Icon className={`size-3.5 ${spinning ? "animate-spin" : ""}`} /> {label}
    </button>
  );
}

function Facet({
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
    <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass}>
      <option value="All">{label}: All</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {label}: {o}
        </option>
      ))}
    </select>
  );
}

function EditDialog({ question, onClose }: { question: Question; onClose: () => void }) {
  const [draft, setDraft] = useState(question);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4">
      <div className="max-h-[85vh] w-full max-w-2xl overflow-auto rounded-xl border border-border bg-card p-5 shadow-paper">
        <h2 className="font-display text-lg font-bold">Quick edit</h2>
        <textarea
          value={draft.content}
          onChange={(e) => setDraft({ ...draft, content: e.target.value })}
          rows={8}
          className={`${fieldClass} mt-3 w-full font-mono text-[13px]`}
        />
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <input
            value={draft.chapter}
            onChange={(e) => setDraft({ ...draft, chapter: e.target.value })}
            placeholder="Chapter"
            className={`${fieldClass} w-full`}
          />
          <input
            type="number"
            value={draft.marks}
            onChange={(e) => setDraft({ ...draft, marks: Number(e.target.value) })}
            className={`${fieldClass} w-full`}
          />
          <input
            value={draft.year}
            onChange={(e) => setDraft({ ...draft, year: e.target.value })}
            placeholder="Year"
            className={`${fieldClass} w-full`}
          />
          <select
            value={draft.difficulty}
            onChange={(e) => setDraft({ ...draft, difficulty: e.target.value as Difficulty })}
            className={`${fieldClass} w-full`}
          >
            {DIFFICULTIES.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </div>
        <label className="mt-3 block text-xs font-semibold text-muted-foreground">
          Answer key
          <input
            value={draft.answer ?? ""}
            onChange={(e) => setDraft({ ...draft, answer: e.target.value || undefined })}
            placeholder="e.g. (b) or x = 4"
            className={`${fieldClass} mt-1 w-full font-normal text-foreground`}
          />
        </label>
        <div className="mt-4 rounded-md border border-border bg-background p-3">
          <p className="mb-1 text-xs font-semibold text-muted-foreground">Live preview</p>
          <MathText>{draft.content}</MathText>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-md border border-input px-4 py-2 text-sm">
            Cancel
          </button>
          <button
            onClick={() => {
              updateQuestion(question.id, draft);
              toast.success("Question updated.");
              onClose();
            }}
            className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            Save changes
          </button>
        </div>
      </div>
    </div>
  );
}


function readImage(file: File, done: (dataUrl: string, mime: string) => void) {
  if (!file.type.startsWith("image/")) {
    toast.error("Please choose an image file.");
    return;
  }
  if (file.size > 4 * 1024 * 1024) {
    toast.error("Image is larger than 4 MB.");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result), file.type);
  reader.readAsDataURL(file);
}

function FigureDrop({
  hasImage,
  onImage,
  onRemove,
}: {
  hasImage: boolean;
  onImage: (dataUrl: string, mime: string) => void;
  onRemove: () => void;
}) {
  const [svgOpen, setSvgOpen] = useState(false);
  const [svgCode, setSvgCode] = useState("");
  const applySvg = (code: string) => {
    const url = svgCodeToDataUrl(code);
    if (!url) { toast.error("No <svg>...</svg> code found."); return; }
    onImage(url, "image/svg+xml");
    setSvgCode("");
    setSvgOpen(false);
    toast.success("SVG diagram attached.");
  };
  return (
    <div
      tabIndex={0}
      onPaste={(e) => {
        if ((e.target as HTMLElement).tagName === "TEXTAREA") return;
        const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
        if (file) {
          e.preventDefault();
          readImage(file, onImage);
          return;
        }
        const text = e.clipboardData.getData("text");
        if (/<svg\b/i.test(text)) {
          e.preventDefault();
          applySvg(text);
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files[0];
        if (file) readImage(file, onImage);
      }}
      className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-dashed border-input px-3 py-2 text-xs text-muted-foreground focus:border-primary focus:outline-none"
    >
      <span>Click here and press Ctrl+V to paste a figure, drop an image, or</span>
      <label className="cursor-pointer rounded-md border border-input px-2 py-1 font-medium text-foreground hover:bg-muted">
        {hasImage ? "Replace image" : "Upload image"}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) readImage(file, onImage);
            e.target.value = "";
          }}
        />
      </label>
      <button onClick={() => setSvgOpen((v) => !v)} className="rounded-md border border-input px-2 py-1 font-medium text-foreground hover:bg-muted">
        Paste SVG code
      </button>
      {hasImage && (
        <button onClick={onRemove} className="rounded-md border border-input px-2 py-1 hover:bg-muted">
          Remove image
        </button>
      )}
      {svgOpen && (
        <div className="flex w-full flex-col gap-2">
          <textarea
            value={svgCode}
            onChange={(e) => setSvgCode(e.target.value)}
            placeholder="<svg viewBox=...>...</svg>"
            rows={6}
            className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs text-foreground"
          />
          <div className="flex gap-2">
            <button onClick={() => applySvg(svgCode)} className="rounded-md bg-primary px-3 py-1 font-medium text-primary-foreground">Attach SVG</button>
            <button onClick={() => setSvgOpen(false)} className="rounded-md border border-input px-3 py-1">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
