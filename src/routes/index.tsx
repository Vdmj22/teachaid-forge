import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useRef, useState } from "react";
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
} from "lucide-react";
import {
  downloadTextFile,
  markdownToQuestions,
  questionsToMarkdown,
} from "@/lib/markdown";
import { useSchool } from "@/lib/school";
import { AppShell } from "@/components/AppShell";
import { MathText } from "@/components/MathText";
import {
  generateQuestionDiagram,
  generateSolution,
  refineQuestions,
  suggestSimilar,
} from "@/lib/ai.functions";
import {
  addQuestions,
  addToWorksheet,
  deleteQuestions,
  restoreQuestions,
  updateMany,
  updateQuestion,
  useQuestions,
  useWorksheet,
} from "@/lib/store";
import {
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
    ],
  }),
  component: BankPage,
});

const fieldClass =
  "rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40";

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

  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState("All");
  const [classLevel, setClassLevel] = useState("All");
  const [marks, setMarks] = useState("All");
  const [year, setYear] = useState("All");
  const [chapter, setChapter] = useState("All");
  const [difficulty, setDifficulty] = useState("All");
  const [selected, setSelected] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Question | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const years = useMemo(
    () => Array.from(new Set(questions.map((q) => q.year).filter(Boolean))).sort(),
    [questions],
  );
  const chapters = useMemo(
    () => Array.from(new Set(questions.map((q) => q.chapter).filter(Boolean))).sort(),
    [questions],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return questions.filter((item) => {
      if (q && !(item.content + " " + item.chapter).toLowerCase().includes(q)) return false;
      if (subject !== "All" && item.subject !== subject) return false;
      if (classLevel !== "All" && item.classLevel !== classLevel) return false;
      if (year !== "All" && item.year !== year) return false;
      if (chapter !== "All" && item.chapter !== chapter) return false;
      if (difficulty !== "All" && item.difficulty !== difficulty) return false;
      if (marks !== "All") {
        if (marks === "5+" ? item.marks < 5 : item.marks !== Number(marks)) return false;
      }
      return true;
    });
  }, [questions, query, subject, classLevel, year, chapter, difficulty, marks]);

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

  async function importMarkdown(file: File) {
    try {
      const parsed = markdownToQuestions(await file.text());
      if (parsed.length === 0) {
        toast.error("No questions found in that Markdown file.");
        return;
      }
      addQuestions(parsed);
      toast.success(`${parsed.length} questions imported from Markdown.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read that file.");
    }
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
          <h1 className="font-display text-2xl font-bold">Question Bank</h1>
          <p className="text-sm text-muted-foreground">
            {questions.length} questions stored · {filtered.length} matching your filters
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".md,.markdown,text/markdown"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importMarkdown(file);
              e.target.value = "";
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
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
        </div>
      </div>

      <div className="mb-5 rounded-xl border border-border bg-card p-3 shadow-paper">
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search question text or chapter…"
            className={`${fieldClass} w-full pl-9`}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Facet value={subject} onChange={setSubject} options={SUBJECTS} label="Subject" />
          <Facet value={classLevel} onChange={setClassLevel} options={CLASS_LEVELS} label="Class" />
          <Facet
            value={marks}
            onChange={setMarks}
            options={["1", "2", "3", "4", "5+"]}
            label="Marks"
          />
          <Facet value={year} onChange={setYear} options={years} label="Year" />
          <Facet value={chapter} onChange={setChapter} options={chapters} label="Chapter" />
          <Facet
            value={difficulty}
            onChange={setDifficulty}
            options={DIFFICULTIES}
            label="Difficulty"
          />
        </div>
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

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-12 text-center">
          <h2 className="font-display text-lg font-bold">Nothing here yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Head to the Ingestion Terminal and paste a past paper to fill your bank.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {filtered.map((item) => (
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
                      {o}
                    </MathText>
                  ))}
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
                  className="mt-3 max-h-64 w-full rounded-md border border-border bg-card object-contain p-2"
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
