import { useWebMCP } from "use-webmcp-tool";
import { runWebMCPTool } from "@/lib/webmcp-telemetry";
import {
  dedupeUniqueQuestions,
  formatMcqOption,
  formatYearList,
  hasQuestionTag,
  hasRawBrMarkup,
  matchesBoardFilter,
  matchesSourceFilter,
  matchesYear,
  mcqAnswerIndex,
  mergeYearLists,
  missingAnswer,
  needsFigureImage,
  NO_SOURCE,
  NO_YEAR,
  toggleQuestionTag,
  UNIQUE_QUESTION_TAG,
  yearList,
} from "@/lib/qbank";
import { planTaxonomyBackfill, type TaxonomyBackfillSummary } from "@/lib/taxonomy";
import { useDuplicateScan } from "@/lib/use-duplicate-scan";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SectionErrorBoundary } from "@/components/ErrorBoundary";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { lazy, memo, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowRight,
  BookOpen,
  BrainCircuit,
  Check,
  ChevronDown,
  Copy,
  Eye,
  FileDown,
  Filter,
  Gem,
  GitMerge,
  ImageIcon,
  Layers,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  PlusCircle,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { GuestWelcome } from "@/components/GuestWelcome";
import { downloadTextFile, questionsToMarkdown, QUESTION_TYPES } from "@/lib/markdown";

const MarkdownImportDialog = lazy(() =>
  import("@/components/MarkdownImportDialog").then((m) => ({ default: m.MarkdownImportDialog })),
);
const AutoSelectDialog = lazy(() =>
  import("@/components/AutoSelectDialog").then((m) => ({ default: m.AutoSelectDialog })),
);
const DuplicateMergeDialog = lazy(() =>
  import("@/components/DuplicateMergeDialog").then((m) => ({ default: m.DuplicateMergeDialog })),
);
import {
  addCustomChapters,
  chaptersFor,
  classList,
  formatClassList,
  hasBuiltInSyllabus,
  matchChapter,
  matchesClassFilter,
  removeCustomChapter,
  renameSyllabusChapter,
  resetCustomChapters,
  updateChapterTopics,
  useCustomChapters,
} from "@/lib/syllabus";
import { canDelete, useSchool } from "@/lib/school";
import { AppShell, Guard, PageSkeleton } from "@/components/AppShell";
import { MathText } from "@/components/MathText";
import {
  generateQuestionDiagram,
  generateSolution,
  refineQuestions,
  suggestSimilar,
} from "@/lib/ai.functions";
import { useUsedQuestionIds } from "@/lib/used-questions";
import {
  figuresToMarkdown,
  parseFigureMarkdown,
  sanitizeImageDataUrl,
  svgCodeToDataUrl,
} from "@/lib/figure-roundtrip";
import {
  addQuestions,
  addToWorksheetChecked,
  bulkPatchQuestions,
  deleteQuestions,
  ensureDiagramsLoaded,
  restoreQuestions,
  toggleFavorite,
  updateMany,
  updateQuestion,
  useFavorites,
  useQuestions,
  useQuestionsLoading,
  useWorksheet,
} from "@/lib/store";
import {
  BOARDS,
  boardList,
  BOOK_SOURCES,
  CLASS_LEVELS,
  DIFFICULTIES,
  formatBoardList,
  formatSourceList,
  sourceList,
  SUBJECTS,
  type Difficulty,
  type Question,
} from "@/lib/types";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Question Bank · ExamForge Studio — Mathematics by Ved Sir" },
      {
        name: "description",
        content:
          "Search, filter, star, and curate CBSE/ICSE questions with live LaTeX rendering, AI solutions, and batch editing in ExamForge Studio for Mathematics by Ved Sir.",
      },
      { property: "og:title", content: "Question Bank · ExamForge Studio — Mathematics by Ved Sir" },
      {
        property: "og:description",
        content: "Search, filter, and curate CBSE/ICSE questions with live maths rendering in ExamForge Studio for Mathematics by Ved Sir.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomeRoute,
});

function HomeRoute() {
  const { ready, user } = useSchool();
  if (!ready) {
    return (
      <AppShell>
        <PageSkeleton />
      </AppShell>
    );
  }
  if (!user) {
    return (
      <AppShell>
        <GuestWelcome />
      </AppShell>
    );
  }
  return (
    <Guard need="canDirectBank">
      <BankPage />
    </Guard>
  );
}

function formatBatchLabel(batchId: string | undefined): string {
  if (!batchId) return "No Markdown imports yet";
  const cleaned = batchId.replace(/^md-/, "");
  const d = new Date(cleaned);
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  }
  return cleaned.replace("T", " ");
}

const fieldClass =
  "rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40";

const FILTER_KEY = "examforge.bankFilters.v2";
const PAGE_SIZE = 40;

interface Filters {
  query: string;
  board: string;
  source: string;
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
  favoritesOnly: boolean;
  uniqueTaggedOnly: boolean;
  uniqueOnly: boolean;
  unusedOnly: boolean;
  showAll: boolean;
}

const DEFAULT_FILTERS: Filters = {
  query: "",
  board: "All",
  source: "All",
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
  favoritesOnly: false,
  uniqueTaggedOnly: false,
  uniqueOnly: false,
  unusedOnly: false,
  showAll: false,
};

type BusyAction = { id: string; kind: "solution" | "similar" | "diagram" } | null;

type ModalAction =
  | { kind: "bulkDelete"; ids: string[] }
  | { kind: "retagChapter"; ids: string[] }
  | {
      kind: "normalizeTaxonomy";
      patches: Array<{ id: string; patch: Partial<Question> }>;
      summary: TaxonomyBackfillSummary;
    }
  | null;

function StatCard({
  label,
  value,
  hint,
  onClick,
  active,
}: {
  label: string;
  value: number;
  hint: string;
  onClick?: (() => void) | undefined;
  active?: boolean | undefined;
}) {
  const cls = `rounded-xl border px-4 py-3 text-left shadow-paper transition-colors ${
    active ? "border-primary bg-primary/5" : "border-border bg-card"
  } ${onClick ? "cursor-pointer hover:border-primary/50" : ""}`;
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cls}>
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="font-display text-2xl font-bold tabular-nums">{value}</p>
        <p className="truncate text-xs text-muted-foreground">{hint}</p>
      </button>
    );
  }
  return (
    <div className={cls}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="font-display text-2xl font-bold tabular-nums">{value}</p>
      <p className="truncate text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function ChapterManager({
  initial,
  questions,
  canEdit,
  onClose,
}: {
  initial: { board: string; classLevel: string; subject: string };
  questions: Question[];
  canEdit: boolean;
  onClose: () => void;
}) {
  const custom = useCustomChapters();
  const [ctx, setCtx] = useState(initial);
  const [session, setSession] = useState("2025-26");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [addingTopicKey, setAddingTopicKey] = useState<string | null>(null);
  const [topicDraft, setTopicDraft] = useState("");

  const list = chaptersFor(ctx.board, ctx.classLevel, ctx.subject, custom);
  const usingCustom = list.some((c) => c.custom);
  const hasBuiltIn = hasBuiltInSyllabus(ctx.board, ctx.classLevel, ctx.subject);

  const scopeQuestions = useMemo(
    () =>
      questions.filter(
        (q) =>
          matchesBoardFilter(q.board, ctx.board) &&
          matchesClassFilter(q.classLevel, ctx.classLevel) &&
          q.subject === ctx.subject,
      ),
    [questions, ctx],
  );

  const statsByChapter = useMemo(() => {
    const map = new Map<string, { count: number; topics: string[] }>();
    for (const q of scopeQuestions) {
      if (!q.chapter) continue;
      const entry = map.get(q.chapter) ?? { count: 0, topics: [] };
      entry.count++;
      if (q.topic?.trim() && !entry.topics.some((t) => t.toLowerCase() === q.topic!.trim().toLowerCase())) {
        entry.topics.push(q.topic.trim());
      }
      map.set(q.chapter, entry);
    }
    return map;
  }, [scopeQuestions]);

  async function save() {
    const names = text
      .split("\n")
      .map((l) => l.replace(/^\s*\d+[.):-]?\s*/, "").trim())
      .filter(Boolean);
    if (!names.length) return;
    setBusy(true);
    try {
      await addCustomChapters(
        names.map((name, i) => ({
          ...ctx,
          session,
          number: list.length + i + 1,
          name,
          topics: [],
        })),
      );
      setText("");
      toast.success(`${names.length} chapter${names.length === 1 ? "" : "s"} added.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save chapters.");
    } finally {
      setBusy(false);
    }
  }

  async function commitRename(oldName: string) {
    const nextName = renameValue.trim();
    if (!nextName || nextName === oldName) {
      setRenamingKey(null);
      return;
    }
    setBusy(true);
    try {
      const { chapter: updated, previousName } = await renameSyllabusChapter(ctx, oldName, nextName);
      const affected = scopeQuestions.filter((q) => q.chapter === previousName);
      if (affected.length) {
        await bulkPatchQuestions(
          affected.map((q) => ({
            id: q.id,
            patch: { chapter: updated.name, chapterKey: updated.key },
          })),
        );
      }
      setRenamingKey(null);
      toast.success(
        affected.length
          ? `Renamed to “${updated.name}” and updated ${affected.length} question${affected.length === 1 ? "" : "s"}.`
          : `Renamed to “${updated.name}”.`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not rename chapter.");
    } finally {
      setBusy(false);
    }
  }

  async function addTopicToChapter(chapterName: string, currentTopics: string[], newTopic: string) {
    const clean = newTopic.trim();
    if (!clean) return;
    setBusy(true);
    try {
      await updateChapterTopics(ctx, chapterName, [...currentTopics, clean]);
      setTopicDraft("");
      setAddingTopicKey(null);
      toast.success(`Added topic “${clean}”.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add topic.");
    } finally {
      setBusy(false);
    }
  }

  async function removeTopicFromChapter(chapterName: string, currentTopics: string[], topicToRemove: string) {
    setBusy(true);
    try {
      await updateChapterTopics(
        ctx,
        chapterName,
        currentTopics.filter((t) => t !== topicToRemove),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove topic.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResetBuiltIn() {
    setBusy(true);
    try {
      await resetCustomChapters(ctx);
      setRenamingKey(null);
      setAddingTopicKey(null);
      toast.success("Restored built-in syllabus for this board, class and subject.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not reset syllabus.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4"
      role="dialog"
      aria-label="Syllabus chapters and topics"
    >
      <div className="max-h-[88vh] w-full max-w-3xl overflow-auto rounded-xl border border-border bg-card p-5 shadow-paper">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold">Syllabus chapters &amp; topics</h2>
            <p className="text-xs text-muted-foreground">
              View topics under every chapter, rename chapters across your bank, or manage custom chapters.
            </p>
          </div>
          {canEdit && usingCustom && hasBuiltIn && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResetBuiltIn()}
              className="inline-flex items-center gap-1.5 rounded-md border border-input px-2.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              <RotateCcw className="size-3.5" /> Reset to built-in
            </button>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <select
            className={fieldClass}
            value={ctx.board}
            onChange={(e) => {
              setCtx({ ...ctx, board: e.target.value });
              setRenamingKey(null);
              setAddingTopicKey(null);
            }}
          >
            {BOARDS.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
          <select
            className={fieldClass}
            value={ctx.classLevel}
            onChange={(e) => {
              setCtx({ ...ctx, classLevel: e.target.value });
              setRenamingKey(null);
              setAddingTopicKey(null);
            }}
          >
            {CLASS_LEVELS.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
          <select
            className={fieldClass}
            value={ctx.subject}
            onChange={(e) => {
              setCtx({ ...ctx, subject: e.target.value });
              setRenamingKey(null);
              setAddingTopicKey(null);
            }}
          >
            {SUBJECTS.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          {list.length === 0
            ? "No syllabus configured yet for this board, class and subject."
            : usingCustom
              ? `School syllabus (${list.length} chapters) · changes sync across filters and questions:`
              : `Built-in ${list[0]?.board} syllabus (${list[0]?.session} · ${list.length} chapters):`}
        </p>

        <ol className="mt-2 max-h-80 divide-y divide-border overflow-auto rounded-lg border border-border bg-background/50">
          {list.map((c) => {
            const chapterStat = statsByChapter.get(c.name);
            const qCount = chapterStat?.count ?? 0;
            const topicSet = new Set(c.topics.map((t) => t.toLowerCase()));
            const bankOnlyTopics = (chapterStat?.topics ?? []).filter((t) => !topicSet.has(t.toLowerCase()));
            const isRenaming = renamingKey === c.key;
            const isAddingTopic = addingTopicKey === c.key;

            return (
              <li key={c.key} className="px-3 py-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-6 text-right text-xs font-medium text-muted-foreground tabular-nums">
                    {c.number}.
                  </span>
                  {isRenaming ? (
                    <form
                      className="flex flex-1 flex-wrap items-center gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void commitRename(c.name);
                      }}
                    >
                      <input
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        className={`${fieldClass} h-8 flex-1 px-2 py-1 text-sm`}
                        aria-label={`Rename ${c.name}`}
                      />
                      <button
                        type="submit"
                        disabled={busy || !renameValue.trim()}
                        className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                      >
                        <Check className="size-3.5" /> Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingKey(null)}
                        className="inline-flex h-8 items-center rounded-md border border-input px-2 text-xs hover:bg-muted"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <span className="flex-1 font-medium">{c.name}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {qCount} {qCount === 1 ? "question" : "questions"}
                      </span>
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setRenamingKey(c.key);
                              setRenameValue(c.name);
                            }}
                            title="Rename chapter"
                            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                          >
                            <Pencil className="size-3" /> Rename
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setAddingTopicKey(isAddingTopic ? null : c.key);
                              setTopicDraft("");
                            }}
                            title="Add topic to this chapter"
                            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                          >
                            <Plus className="size-3" /> Topic
                          </button>
                        </>
                      )}
                      {c.custom && canEdit && (
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Remove ${c.name}`}
                          onClick={() => void removeCustomChapter(c.key)}
                          className="rounded p-1 text-destructive hover:bg-destructive/10 disabled:opacity-50"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>

                {(c.topics.length > 0 || bankOnlyTopics.length > 0 || isAddingTopic) && (
                  <div className="mt-1.5 pl-8 text-xs">
                    {c.topics.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
                        <span className="font-medium text-foreground/80">Topics:</span>
                        {c.topics.map((t, idx) => (
                          <span key={t} className="inline-flex items-center gap-1">
                            <span>
                              {t}
                              {!canEdit && idx < c.topics.length - 1 ? " ·" : ""}
                            </span>
                            {canEdit && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void removeTopicFromChapter(c.name, c.topics, t)}
                                aria-label={`Remove topic ${t}`}
                                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
                              >
                                <X className="size-3" />
                              </button>
                            )}
                            {canEdit && idx < c.topics.length - 1 && (
                              <span aria-hidden="true" className="text-border">
                                ·
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    )}

                    {bankOnlyTopics.length > 0 && (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-muted-foreground">
                        <span>In questions:</span>
                        {bankOnlyTopics.map((t) => (
                          <span key={t} className="inline-flex items-center gap-1">
                            <span>{t}</span>
                            {canEdit && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void addTopicToChapter(c.name, c.topics, t)}
                                className="font-medium text-primary hover:underline"
                              >
                                + Add
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}

                    {isAddingTopic && canEdit && (
                      <form
                        className="mt-1.5 flex items-center gap-1.5"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void addTopicToChapter(c.name, c.topics, topicDraft);
                        }}
                      >
                        <input
                          autoFocus
                          value={topicDraft}
                          onChange={(e) => setTopicDraft(e.target.value)}
                          placeholder="New topic name…"
                          className={`${fieldClass} h-7 flex-1 px-2 py-1 text-xs`}
                        />
                        <button
                          type="submit"
                          disabled={busy || !topicDraft.trim()}
                          className="h-7 rounded-md bg-primary px-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddingTopicKey(null);
                            setTopicDraft("");
                          }}
                          className="h-7 rounded-md border border-input px-2 text-xs hover:bg-muted"
                        >
                          Cancel
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        {canEdit ? (
          <div className="mt-4">
            <p className="text-xs font-semibold">Add chapters (one per line)</p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              className={`${fieldClass} mt-1 w-full`}
              placeholder={"1. Relations and Functions\n2. Inverse Trigonometric Functions"}
            />
            <div className="mt-2 flex items-center gap-2">
              <input
                value={session}
                onChange={(e) => setSession(e.target.value)}
                className={`${fieldClass} w-28`}
                aria-label="Session"
              />
              <button
                type="button"
                disabled={busy || !text.trim()}
                onClick={() => void save()}
                className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                Add chapters
              </button>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-xs text-muted-foreground">Only school admins can change the chapter list.</p>
        )}
        <div className="mt-4 text-right">
          <button onClick={onClose} className="rounded-md border border-input px-4 py-2 text-sm">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

const diffColor: Record<Difficulty, string> = {
  Easy: "bg-success/15 text-success",
  Medium: "bg-warning/25 text-warning-foreground",
  Hard: "bg-destructive/10 text-destructive",
  HOTS: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
};

function BankPage() {
  const questions = useQuestions();
  const worksheet = useWorksheet();
  const favorites = useFavorites();
  const { usedIds } = useUsedQuestionIds();
  const runSolution = useServerFn(generateSolution);
  const runSimilar = useServerFn(suggestSimilar);
  const runRefine = useServerFn(refineQuestions);
  const runDiagram = useServerFn(generateQuestionDiagram);

  const custom = useCustomChapters();
  const { school, role } = useSchool();
  const allowDelete = !school || role === "admin";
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
    if (filtersLoaded) {
      try {
        window.sessionStorage.setItem(FILTER_KEY, JSON.stringify(f));
      } catch {
        /* ignore */
      }
    }
  }, [f, filtersLoaded]);

  const set = useCallback((patch: Partial<Filters>) => {
    setF((prev) => ({ ...prev, ...patch }));
    setPage(1);
  }, []);

  const {
    query,
    board,
    source,
    subject,
    classLevel,
    marks,
    year,
    chapter,
    topic,
    difficulty,
    qtype,
    batch,
    brCodeOnly,
    needsFigure,
    noAnswer,
    favoritesOnly,
    uniqueTaggedOnly,
    uniqueOnly,
    unusedOnly,
    showAll,
  } = f;

  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [editing, setEditing] = useState<Question | null>(null);
  const [assigningTargets, setAssigningTargets] = useState<Question[] | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [modalAction, setModalAction] = useState<ModalAction>(null);
  const [mergeDialog, setMergeDialog] = useState<
    { mode: "scan" } | { mode: "manual"; targets: Question[] } | null
  >(null);
  const figureInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.target instanceof HTMLElement &&
        (e.target.matches("input, textarea, select") || e.target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const questionsLoading = useQuestionsLoading();
  const loading = !filtersLoaded || questionsLoading;

  // Single-pass memoized bank statistics (replaces O(N^2) latestBatch and repeated filter passes).
  const stats = useMemo(() => {
    const chapterSet = new Set<string>();
    const subjectMap = new Map<string, number>();
    const classMap = new Map<string, number>();
    const boardMap = new Map<string, number>();
    const sourceMap = new Map<string, number>();
    let bestBatch: string | undefined;
    let brCount = 0;
    let figCount = 0;
    let noAnsCount = 0;
    let favCount = 0;
    let uniqueTaggedCount = 0;

    for (const q of questions) {
      if (q.chapter) chapterSet.add(q.chapter);
      if (q.subject) subjectMap.set(q.subject, (subjectMap.get(q.subject) ?? 0) + 1);
      for (const cls of classList(q.classLevel)) {
        classMap.set(cls, (classMap.get(cls) ?? 0) + 1);
      }
      for (const b of boardList(q.board)) {
        boardMap.set(b, (boardMap.get(b) ?? 0) + 1);
      }
      for (const src of sourceList(q.source)) {
        sourceMap.set(src, (sourceMap.get(src) ?? 0) + 1);
      }
      if (q.importBatch && (!bestBatch || q.importBatch > bestBatch)) bestBatch = q.importBatch;
      if (hasRawBrMarkup(q)) brCount++;
      if (needsFigureImage(q)) figCount++;
      if (missingAnswer(q)) noAnsCount++;
      if (favorites.has(q.id)) favCount++;
      if (hasQuestionTag(q, UNIQUE_QUESTION_TAG)) uniqueTaggedCount++;
    }
    let bestBatchCount = 0;
    if (bestBatch) {
      for (const q of questions) if (q.importBatch === bestBatch) bestBatchCount++;
    }
    const sortEntries = (m: Map<string, number>) =>
      Array.from(m.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

    return {
      chaptersCount: chapterSet.size,
      subjectsCount: subjectMap.size,
      classesCount: classMap.size,
      latestBatchId: bestBatch,
      latestBatchCount: bestBatchCount,
      brMarkupCount: brCount,
      needsFigureCount: figCount,
      noAnswerCount: noAnsCount,
      favoritesCount: favCount,
      uniqueTaggedCount,
      boards: sortEntries(boardMap),
      sources: sortEntries(sourceMap),
      classes: sortEntries(classMap),
      subjects: sortEntries(subjectMap),
    };
  }, [questions, favorites]);

  const { bankDuplicates, totalRedundant } = useDuplicateScan(questions, allowDelete);

  const years = useMemo(
    () => [NO_YEAR, ...Array.from(new Set(questions.flatMap((q) => yearList(q.year)))).sort()],
    [questions],
  );

  const boardOptions = useMemo(() => {
    const customBoards = questions.flatMap((q) => boardList(q.board));
    return Array.from(new Set([...BOARDS, ...customBoards]));
  }, [questions]);

  const sourceOptions = useMemo(() => {
    const customSources = questions.flatMap((q) => sourceList(q.source));
    return Array.from(new Set([...BOOK_SOURCES, ...customSources]));
  }, [questions]);

  /** Questions matching board/class/subject only — the scope chapter & topic options come from. */
  const scoped = useMemo(
    () =>
      questions.filter(
        (q) =>
          matchesBoardFilter(q.board, board) &&
          matchesClassFilter(q.classLevel, classLevel) &&
          (subject === "All" || q.subject === subject),
      ),
    [questions, board, classLevel, subject],
  );

  const syllabusChapters = useMemo(
    () => (classLevel !== "All" && subject !== "All" ? chaptersFor(board, classLevel, subject, custom) : []),
    [board, classLevel, subject, custom],
  );

  const chapterCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const q of scoped) {
      if (q.chapter) m.set(q.chapter, (m.get(q.chapter) ?? 0) + 1);
    }
    return m;
  }, [scoped]);

  // Only show chapters that actually have at least 1 question in the current scope.
  const chapters = useMemo(() => {
    const syl = syllabusChapters
      .map((c) => c.name)
      .filter((name) => (chapterCounts.get(name) ?? 0) > 0);
    const sylSet = new Set(syl);
    const extra = Array.from(chapterCounts.keys())
      .filter((c) => !sylSet.has(c))
      .sort();
    return [...syl, ...extra];
  }, [syllabusChapters, chapterCounts]);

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

  useEffect(() => {
    if (chapter !== "All" && !chapters.includes(chapter)) set({ chapter: "All", topic: "All" });
    else if (topic !== "All" && !topics.includes(topic)) set({ topic: "All" });
  }, [chapters, topics, chapter, topic, set]);

  const activeFilters = useMemo(
    () =>
      (Object.keys(DEFAULT_FILTERS) as (keyof Filters)[]).filter(
        (k) => k !== "showAll" && f[k] !== DEFAULT_FILTERS[k],
      ).length,
    [f],
  );

  /** True once the teacher has chosen at least one filter/quick-view or explicitly requested "Show all". */
  const shouldShowQuestions = activeFilters > 0 || showAll;

  const deferredQuery = useDeferredValue(query);

  const filtered = useMemo(() => {
    if (!shouldShowQuestions) return [];
    const q = deferredQuery.trim().toLowerCase();
    const list = scoped.filter((item) => {
      if (
        q &&
        !`${item.content} ${item.chapter} ${item.topic ?? ""} ${item.subtopic ?? ""} ${item.source ?? ""} ${(item.tags ?? []).join(" ")}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      if (!matchesSourceFilter(item.source, source)) return false;
      if (!matchesYear(item.year, year)) return false;
      if (chapter !== "All" && item.chapter !== chapter) return false;
      if (topic !== "All" && item.topic !== topic) return false;
      if (difficulty !== "All" && item.difficulty !== difficulty) return false;
      if (qtype !== "All" && item.questionType !== qtype) return false;
      if (batch && item.importBatch !== batch) return false;
      if (brCodeOnly && !hasRawBrMarkup(item)) return false;
      if (needsFigure && !needsFigureImage(item)) return false;
      if (noAnswer && !missingAnswer(item)) return false;
      if (favoritesOnly && !favorites.has(item.id)) return false;
      if (uniqueTaggedOnly && !hasQuestionTag(item, UNIQUE_QUESTION_TAG)) return false;
      if (unusedOnly && usedIds.has(item.id)) return false;
      if (marks !== "All") {
        if (marks === "5+" ? item.marks < 5 : item.marks !== Number(marks)) return false;
      }
      return true;
    });
    return uniqueOnly ? dedupeUniqueQuestions(list) : list;
  }, [
    shouldShowQuestions,
    scoped,
    deferredQuery,
    source,
    year,
    chapter,
    topic,
    difficulty,
    qtype,
    batch,
    marks,
    brCodeOnly,
    needsFigure,
    noAnswer,
    favoritesOnly,
    uniqueTaggedOnly,
    uniqueOnly,
    unusedOnly,
    favorites,
    usedIds,
  ]);

  // Prune stale selections when questions or filters change.
  useEffect(() => {
    if (!selected.length) return;
    const validIds = new Set(filtered.map((q) => q.id));
    setSelected((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [filtered, selected.length]);

  const blockers = useMemo(() => {
    if (!shouldShowQuestions || filtered.length || !questions.length) return [];
    const labels: [keyof Filters, string][] = [
      ["board", "Board"],
      ["source", "Book / Source"],
      ["classLevel", "Class"],
      ["subject", "Subject"],
      ["chapter", "Chapter"],
      ["topic", "Topic"],
      ["marks", "Marks"],
      ["year", "Year"],
      ["difficulty", "Difficulty"],
      ["qtype", "Type"],
      ["query", "Search"],
      ["batch", "Import batch"],
      ["brCodeOnly", "BR markup"],
      ["needsFigure", "Needs figure"],
      ["noAnswer", "Missing answer"],
      ["favoritesOnly", "Favorites"],
      ["uniqueTaggedOnly", "Unique tagged"],
      ["uniqueOnly", "Hide duplicates"],
      ["unusedOnly", "Unused only"],
    ];
    return labels.filter(([k]) => f[k] !== DEFAULT_FILTERS[k]).map(([, l]) => l);
  }, [shouldShowQuestions, filtered.length, questions.length, f]);

  const shown = useMemo(() => filtered.slice(0, page * PAGE_SIZE), [filtered, page]);

  // Lazily load diagrams ONLY for visible questions — eliminates startup lag and Needs-figure flicker.
  useEffect(() => {
    if (!shouldShowQuestions || !shown.length) return;
    void ensureDiagramsLoaded(shown.map((q) => q.id));
  }, [shouldShowQuestions, shown]);

  useWebMCP({
    name: "read_visible_questions",
    description:
      "Read questions currently displayed in the Question Bank, respecting its filters and displayed page.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: () =>
      runWebMCPTool("read_visible_questions", () =>
        loading
          ? "Questions are loading."
          : !shouldShowQuestions
            ? "No filter selected yet. Choose a class, subject, chapter, or Show all to display questions."
            : shown.length
              ? shown.map((q) => `${q.id}: ${q.content} (${q.subject}, ${q.classLevel}, ${q.marks} marks)`).join("\n")
              : "No questions are displayed.",
      ),
  });

  const inWorksheet = useMemo(() => new Set(Object.values(worksheet.sections).flat()), [worksheet.sections]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const toggleSelect = useCallback((id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const allFilteredSelected = filtered.length > 0 && filtered.every((q) => selectedSet.has(q.id));

  function toggleSelectAll() {
    setSelected(allFilteredSelected ? [] : filtered.map((q) => q.id));
  }

  function addManyToWorksheet(items: Question[]) {
    if (items.length === 0) {
      toast.error("No questions to add.");
      return;
    }
    let added = 0;
    for (const q of items) {
      if (addToWorksheetChecked(q).added) added++;
    }
    const skipped = items.length - added;
    if (added === 0) toast.info("All selected questions are already in the worksheet.");
    else if (skipped > 0) toast.success(`Added ${added} questions (${skipped} already in worksheet).`);
    else toast.success(`${added} questions added to the worksheet.`);
  }

  function exportMarkdown(items: Question[]) {
    if (items.length === 0) {
      toast.error("No questions to export.");
      return;
    }
    downloadTextFile(`examforge-questions-${Date.now()}.md`, questionsToMarkdown(items));
    toast.success(`${items.length} questions exported as Markdown.`);
  }

  const handleSolution = useCallback(
    async (item: Question) => {
      if (busyAction) return;
      setBusyAction({ id: item.id, kind: "solution" });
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
        setBusyAction(null);
      }
    },
    [busyAction, runSolution],
  );

  const handleSimilar = useCallback(
    async (item: Question) => {
      if (busyAction) return;
      setBusyAction({ id: item.id, kind: "similar" });
      try {
        const generated = await runSimilar({
          data: {
            content: item.content,
            subject: item.subject,
            classLevel: item.classLevel,
            marks: item.marks,
            chapter: item.chapter,
          },
        });
        addQuestions(
          generated.map((g) => ({
            content: g.content,
            options: g.options ?? [],
            figureDescription: g.figureDescription ?? "",
            subject: item.subject,
            classLevel: item.classLevel,
            board: item.board,
            year: item.year,
            source: item.source,
            chapter: g.chapter || item.chapter,
            chapterKey: item.chapterKey,
            marks: g.marks || item.marks,
            difficulty: g.difficulty ?? item.difficulty,
            questionType: g.questionType ?? item.questionType,
          })),
        );
        toast.success(`${generated.length} similar questions added.`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not create similar questions.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, runSimilar],
  );

  const handleDiagram = useCallback(
    async (item: Question) => {
      if (busyAction) return;
      if (!item.figureDescription.trim()) {
        toast.error("Add a figure description before generating a diagram.");
        return;
      }
      setBusyAction({ id: item.id, kind: "diagram" });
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
        setBusyAction(null);
      }
    },
    [busyAction, runDiagram],
  );

  async function handleBatchRefine() {
    if (batchBusy) return;
    const chosen = questions.filter((q) => selectedSet.has(q.id));
    if (!chosen.length) {
      toast.error("Select at least one question to refine.");
      return;
    }
    setBatchBusy(true);
    try {
      const CHUNK = 50;
      let updated = 0;
      for (let i = 0; i < chosen.length; i += CHUNK) {
        const slice = chosen.slice(i, i + CHUNK);
        const refined = await runRefine({ data: { contents: slice.map((c) => c.content) } });
        slice.forEach((c, idx) => {
          if (refined[idx]) {
            updateQuestion(c.id, { content: refined[idx]! });
            updated++;
          }
        });
      }
      toast.success(`${updated} selected questions refined.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Refinement failed.");
    } finally {
      setBatchBusy(false);
    }
  }

  function handleConfirmModal(value?: string) {
    if (!modalAction) return;
    if (modalAction.kind === "bulkDelete") {
      const removed = deleteQuestions(modalAction.ids);
      setSelected([]);
      toast.success(`${removed.length} questions deleted.`, {
        action: { label: "Undo", onClick: () => restoreQuestions(removed) },
      });
    } else if (modalAction.kind === "retagChapter" && value) {
      const targetBoard = board === "All" ? "CBSE" : board;
      const targetClass = classLevel === "All" ? "" : classLevel;
      const targetSubject = subject === "All" ? "" : subject;
      const matched =
        targetClass && targetSubject
          ? matchChapter(value, null, chaptersFor(targetBoard, targetClass, targetSubject, custom))
          : null;
      updateMany(modalAction.ids, {
        chapter: matched?.name ?? value,
        chapterKey: matched?.key ?? "",
      });
      toast.success("Chapter re-tagged.");
    } else if (modalAction.kind === "normalizeTaxonomy") {
      const { patches } = modalAction;
      setModalAction(null);
      setBatchBusy(true);
      void bulkPatchQuestions(patches)
        .then((updated) => {
          toast.success(`Normalized ${updated} question${updated === 1 ? "" : "s"}.`);
        })
        .catch((err) => {
          toast.error(err instanceof Error ? err.message : "Taxonomy normalization failed.");
        })
        .finally(() => {
          setBatchBusy(false);
        });
      return;
    }
    setModalAction(null);
  }

  const handleToggleFavorite = useCallback((id: string) => {
    const nowFav = toggleFavorite(id);
    toast.success(nowFav ? "Added to Favorites." : "Removed from Favorites.");
  }, []);

  const handleToggleUnique = useCallback((item: Question) => {
    const { tags, added } = toggleQuestionTag(item.tags, UNIQUE_QUESTION_TAG);
    updateQuestion(item.id, { tags });
    toast.success(added ? "Tagged as Unique question." : "Removed Unique tag.");
  }, []);

  const handleAddSingleToWorksheet = useCallback((item: Question) => {
    const { section, added } = addToWorksheetChecked(item);
    if (added) toast.success(`Added to Section ${section}.`);
    else toast.info(`Already in worksheet (Section ${section}).`);
  }, []);

  return (
    <AppShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold md:text-3xl">Question Bank</h1>
          <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
            {loading
              ? "Loading question bank…"
              : shouldShowQuestions
                ? `${questions.length} stored · ${filtered.length} matching filters`
                : `${questions.length} stored · pick a class, chapter, or quick filter below to browse`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/ingest"
            className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-paper transition-opacity hover:opacity-90"
          >
            <Sparkles className="size-4" /> Ingest questions
          </Link>
          <button
            type="button"
            onClick={() => setAutoOpen(true)}
            className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground transition-opacity hover:opacity-90"
          >
            <Wand2 className="size-4" /> Auto-Select
          </button>
          <input
            ref={figureInputRef}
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
              if (hits.length) {
                toast.success(
                  `${hits.length} figures attached${found.length > hits.length ? ` · ${found.length - hits.length} unknown ids skipped` : ""}.`,
                );
              } else {
                toast.error("No diagrams found. Paste an <svg> or ![image](...) under each question id.");
              }
            }}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                <MoreHorizontal className="size-4" />
                Tools
                <ChevronDown className="size-3.5 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Import &amp; Export</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                <Upload className="size-4" /> Import Markdown (.md)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => exportMarkdown(shouldShowQuestions ? filtered : scoped)}>
                <FileDown className="size-4" /> Export Markdown (.md)
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Figures &amp; Syllabus</DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={() => {
                  const items = questions.filter(needsFigureImage);
                  if (!items.length) {
                    toast.error("No questions need a figure.");
                    return;
                  }
                  downloadTextFile(`examforge-figures-${Date.now()}.md`, figuresToMarkdown(items));
                  toast.success(`${items.length} figure requests exported.`);
                }}
              >
                <FileDown className="size-4" /> Export figure list ({stats.needsFigureCount})
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => figureInputRef.current?.click()}>
                <ImageIcon className="size-4" /> Import figures file
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setChaptersOpen(true)}>
                <BookOpen className="size-4" /> Syllabus chapters…
              </DropdownMenuItem>
              {allowDelete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setMergeDialog({ mode: "scan" })}>
                    <GitMerge className="size-4" /> Find &amp; merge duplicates
                    {totalRedundant > 0 ? ` (${totalRedundant})` : ""}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      const plan = planTaxonomyBackfill(questions, custom);
                      if (!plan.patches.length) {
                        toast.info("All questions already follow canonical taxonomy and formatting.");
                        return;
                      }
                      setModalAction({
                        kind: "normalizeTaxonomy",
                        patches: plan.patches,
                        summary: plan.summary,
                      });
                    }}
                  >
                    <Sparkles className="size-4" /> Normalize taxonomy &amp; formatting…
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard
          label="Questions"
          value={questions.length}
          hint={school ? "School bank" : "On this device"}
          onClick={() => set({ showAll: true })}
          active={showAll && activeFilters === 0}
        />
        <StatCard label="Chapters" value={stats.chaptersCount} hint="tagged in the bank" />
        <StatCard label="Subjects" value={stats.subjectsCount} hint={`${stats.classesCount} classes`} />
        <StatCard
          label="Last import"
          value={stats.latestBatchCount}
          hint={formatBatchLabel(stats.latestBatchId)}
          onClick={
            stats.latestBatchId
              ? () => set({ batch: batch === stats.latestBatchId ? "" : stats.latestBatchId! })
              : undefined
          }
          active={Boolean(batch && batch === stats.latestBatchId)}
        />
      </div>

      <div className="mb-5 rounded-xl border border-border bg-card p-3.5 shadow-paper">
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder="Search question text, chapter, topic or keyword…"
            aria-label="Search questions"
            className={`${fieldClass} w-full pl-9 pr-10`}
          />
          <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-block">
            /
          </kbd>
        </div>
        <div className="flex flex-wrap gap-2">
          <Facet value={board} onChange={(v) => set({ board: v })} options={boardOptions} label="Board" />
          <Facet
            value={source}
            onChange={(v) => set({ source: v })}
            options={[...sourceOptions, NO_SOURCE]}
            label="Book / Source"
          />
          <Facet value={classLevel} onChange={(v) => set({ classLevel: v })} options={CLASS_LEVELS} label="Class" />
          <Facet value={subject} onChange={(v) => set({ subject: v })} options={SUBJECTS} label="Subject" />
          <Facet
            value={chapter}
            onChange={(v) => set({ chapter: v, topic: "All" })}
            options={chapters}
            label="Chapter"
          />
          {topics.length > 0 && <Facet value={topic} onChange={(v) => set({ topic: v })} options={topics} label="Topic" />}
          <Facet value={marks} onChange={(v) => set({ marks: v })} options={["1", "2", "3", "4", "5+"]} label="Marks" />
          <Facet value={year} onChange={(v) => set({ year: v })} options={years} label="Year" />
          <Facet
            value={difficulty}
            onChange={(v) => set({ difficulty: v })}
            options={DIFFICULTIES}
            label="Difficulty"
          />
          <Facet value={qtype} onChange={(v) => set({ qtype: v })} options={QUESTION_TYPES} label="Type" />
          {batch && (
            <button
              type="button"
              onClick={() => set({ batch: "" })}
              className="rounded-md border border-primary bg-primary/10 px-2.5 py-1.5 text-xs font-medium text-primary"
            >
              Last import ✕
            </button>
          )}
          {(activeFilters > 0 || showAll) && (
            <button
              type="button"
              onClick={() => {
                setF(DEFAULT_FILTERS);
                setPage(1);
                setSelected([]);
              }}
              className="ml-auto rounded-md px-3 py-1.5 text-sm font-medium text-primary hover:bg-muted"
            >
              Reset{activeFilters > 0 ? ` (${activeFilters})` : ""}
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
          <span className="mr-1 text-xs font-medium text-muted-foreground">Quick filters:</span>
          <button
            type="button"
            onClick={() => set({ favoritesOnly: !favoritesOnly })}
            aria-pressed={favoritesOnly}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
              favoritesOnly
                ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "border-input bg-background hover:bg-muted"
            }`}
          >
            <Star className={`size-3.5 ${favoritesOnly ? "fill-amber-500 text-amber-500" : ""}`} />
            Favorites ({stats.favoritesCount})
          </button>
          <button
            type="button"
            onClick={() => set({ uniqueTaggedOnly: !uniqueTaggedOnly })}
            aria-pressed={uniqueTaggedOnly}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
              uniqueTaggedOnly
                ? "border-primary bg-primary/10 text-primary"
                : "border-input bg-background hover:bg-muted"
            }`}
          >
            <Gem className="size-3.5" />
            Unique tagged ({stats.uniqueTaggedCount})
          </button>
          <button
            type="button"
            onClick={() => set({ uniqueOnly: !uniqueOnly })}
            aria-pressed={uniqueOnly}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              uniqueOnly ? "border-primary bg-primary/10 text-primary" : "border-input bg-background hover:bg-muted"
            }`}
          >
            Hide duplicates
          </button>
          <button
            type="button"
            onClick={() => set({ unusedOnly: !unusedOnly })}
            aria-pressed={unusedOnly}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              unusedOnly ? "border-primary bg-primary/10 text-primary" : "border-input bg-background hover:bg-muted"
            }`}
          >
            Unused only
          </button>
          <button
            type="button"
            onClick={() => set({ needsFigure: !needsFigure })}
            aria-pressed={needsFigure}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
              needsFigure ? "border-primary bg-primary/10 text-primary" : "border-input bg-background hover:bg-muted"
            }`}
          >
            <ImageIcon className="size-3.5" />
            Needs figure ({stats.needsFigureCount})
          </button>
          <button
            type="button"
            onClick={() => set({ noAnswer: !noAnswer })}
            aria-pressed={noAnswer}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
              noAnswer ? "border-primary bg-primary/10 text-primary" : "border-input bg-background hover:bg-muted"
            }`}
          >
            Missing answer ({stats.noAnswerCount})
          </button>
          {stats.brMarkupCount > 0 && (
            <button
              type="button"
              onClick={() => set({ brCodeOnly: !brCodeOnly })}
              aria-pressed={brCodeOnly}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
                brCodeOnly
                  ? "border-destructive bg-destructive/10 text-destructive"
                  : "border-input bg-background hover:bg-muted"
              }`}
            >
              Formatting fixes ({stats.brMarkupCount})
            </button>
          )}
          {allowDelete && totalRedundant > 0 && (
            <button
              type="button"
              onClick={() => setMergeDialog({ mode: "scan" })}
              className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary tabular-nums transition-colors hover:bg-primary/10"
            >
              <GitMerge className="size-3.5" />
              Merge duplicates ({totalRedundant})
            </button>
          )}
        </div>
        {classLevel !== "All" && subject !== "All" && syllabusChapters.length === 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            No syllabus is configured for {board === "All" ? "" : `${board} `}
            {classLevel} {subject}. Showing chapters found in your questions — admins can add the chapter list under
            Tools → Syllabus chapters.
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
          <select
            defaultValue=""
            aria-label="Set difficulty for selected"
            onChange={(e) => {
              if (!e.target.value) return;
              const nextDiff = e.target.value as Difficulty;
              updateMany(selected, { difficulty: nextDiff });
              toast.success(`Difficulty set to ${nextDiff}.`);
              e.target.value = "";
            }}
            className={fieldClass}
          >
            <option value="">Set difficulty…</option>
            {DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              const targets = questions.filter((q) => selectedSet.has(q.id));
              const allTagged = targets.every((q) => hasQuestionTag(q, UNIQUE_QUESTION_TAG));
              void bulkPatchQuestions(
                targets.map((q) => ({
                  id: q.id,
                  patch: {
                    tags: allTagged
                      ? (q.tags ?? []).filter((t) => t.trim().toLowerCase() !== UNIQUE_QUESTION_TAG.toLowerCase())
                      : hasQuestionTag(q, UNIQUE_QUESTION_TAG)
                        ? (q.tags ?? [])
                        : [...(q.tags ?? []), UNIQUE_QUESTION_TAG],
                  },
                })),
              );
              toast.success(
                allTagged ? "Removed Unique tag from selected questions." : "Tagged selected questions as Unique.",
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-2 hover:bg-muted"
          >
            <Gem className="size-4" /> Tag Unique
          </button>
          <button
            onClick={() => setModalAction({ kind: "retagChapter", ids: selected })}
            className="rounded-md border border-input bg-card px-3 py-2 hover:bg-muted"
          >
            Re-tag chapter
          </button>
          <select
            defaultValue=""
            aria-label="Set book or source for selected"
            onChange={(e) => {
              const pickedSource = e.target.value;
              if (!pickedSource) return;
              if (pickedSource === "__custom__") {
                setAssigningTargets(questions.filter((q) => selectedSet.has(q.id)));
              } else {
                const targets = questions.filter((q) => selectedSet.has(q.id));
                void bulkPatchQuestions(
                  targets.map((q) => ({
                    id: q.id,
                    patch: { source: formatSourceList([...sourceList(q.source), pickedSource]) },
                  })),
                );
                toast.success(`Added book / source “${pickedSource}” to ${targets.length} question${targets.length === 1 ? "" : "s"}.`);
              }
              e.target.value = "";
            }}
            className={fieldClass}
          >
            <option value="">Add book / source…</option>
            {sourceOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            <option value="__custom__">+ Custom book / source…</option>
          </select>
          <button
            type="button"
            onClick={() => setAssigningTargets(questions.filter((q) => selectedSet.has(q.id)))}
            className="inline-flex items-center gap-2 rounded-md border border-input bg-card px-3 py-2 hover:bg-muted"
          >
            <Layers className="size-4" /> Assign class / course / year / book
          </button>
          <button
            onClick={() => addManyToWorksheet(questions.filter((q) => selectedSet.has(q.id)))}
            className="inline-flex items-center gap-2 rounded-md border border-input bg-card px-3 py-2 hover:bg-muted"
          >
            <PlusCircle className="size-4" /> Add to worksheet
          </button>
          <button
            onClick={() => exportMarkdown(questions.filter((q) => selectedSet.has(q.id)))}
            className="inline-flex items-center gap-2 rounded-md border border-input bg-card px-3 py-2 hover:bg-muted"
          >
            <FileDown className="size-4" /> Export .md
          </button>
          <button
            onClick={() => void handleBatchRefine()}
            disabled={batchBusy}
            className="inline-flex items-center gap-2 rounded-md border border-input bg-card px-3 py-2 hover:bg-muted disabled:opacity-60"
          >
            {batchBusy ? <Loader2 className="size-4 animate-spin" /> : <BrainCircuit className="size-4" />}
            AI refine text
          </button>
          {allowDelete && selected.length >= 2 && (
            <button
              type="button"
              onClick={() =>
                setMergeDialog({
                  mode: "manual",
                  targets: questions.filter((q) => selectedSet.has(q.id)),
                })
              }
              className="inline-flex items-center gap-2 rounded-md border border-input bg-card px-3 py-2 font-medium hover:bg-muted"
            >
              <GitMerge className="size-4" /> Merge selected
            </button>
          )}
          {allowDelete && (
            <button
              onClick={() => setModalAction({ kind: "bulkDelete", ids: selected })}
              className="inline-flex items-center gap-2 rounded-md bg-destructive px-3 py-2 font-medium text-destructive-foreground hover:opacity-90"
            >
              <Trash2 className="size-4" /> Delete
            </button>
          )}
          <button onClick={() => setSelected([])} className="ml-auto text-muted-foreground">
            Clear selection
          </button>
        </div>
      )}

      {shouldShowQuestions && filtered.length > 0 && (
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
              const targetChapter = e.target.value;
              if (!targetChapter) return;
              addManyToWorksheet(scoped.filter((q) => q.chapter === targetChapter));
              e.target.value = "";
            }}
            className={fieldClass}
          >
            <option value="">Add a whole chapter…</option>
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
      ) : questions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-12 text-center">
          <h2 className="font-display text-lg font-bold">Nothing here yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Import a Markdown file or paste a past paper in the Ingestion Terminal to fill your bank.
          </p>
        </div>
      ) : !shouldShowQuestions ? (
        <div className="rounded-xl border border-border bg-card p-6 shadow-paper">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
                <Filter className="size-3.5" /> Choose what to browse
              </p>
              <h2 className="mt-1 font-display text-xl font-bold">
                Pick a class, subject, or quick filter to load questions
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Keeps your workspace fast — questions load only when you pick a filter or click Show all.
              </p>
            </div>
            <button
              type="button"
              onClick={() => set({ showAll: true })}
              className="inline-flex items-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-muted"
            >
              <Eye className="size-4" /> Show all {questions.length} questions
            </button>
          </div>

          <div className="mt-5 grid gap-5 md:grid-cols-3">
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">By Class</h3>
              <div className="flex flex-wrap gap-2">
                {stats.classes.map(([cls, count]) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => set({ classLevel: cls })}
                    className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:border-primary hover:bg-primary/5"
                  >
                    {cls} <span className="ml-1 text-xs text-muted-foreground">({count})</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">By Subject</h3>
              <div className="flex flex-wrap gap-2">
                {stats.subjects.map(([sub, count]) => (
                  <button
                    key={sub}
                    type="button"
                    onClick={() => set({ subject: sub })}
                    className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:border-primary hover:bg-primary/5"
                  >
                    {sub} <span className="ml-1 text-xs text-muted-foreground">({count})</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                By Board / Exam
              </h3>
              <div className="flex flex-wrap gap-2">
                {stats.boards.map(([b, count]) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => set({ board: b })}
                    className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:border-primary hover:bg-primary/5"
                  >
                    {b} <span className="ml-1 text-xs text-muted-foreground">({count})</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {stats.sources.length > 0 && (
            <div className="mt-5 border-t border-border pt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                By Book / Source
              </h3>
              <div className="flex flex-wrap gap-2">
                {stats.sources.map(([src, count]) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => set({ source: src })}
                    className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:border-primary hover:bg-primary/5"
                  >
                    {src} <span className="ml-1 text-xs text-muted-foreground">({count})</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5 border-t border-border pt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Quick Views</h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => set({ favoritesOnly: true })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-sm font-medium text-amber-800 hover:bg-amber-500/15 dark:text-amber-300"
              >
                <Star className="size-3.5 fill-amber-500 text-amber-500" />
                Favorites ({stats.favoritesCount})
              </button>
              <button
                type="button"
                onClick={() => set({ uniqueTaggedOnly: true })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/5 px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary/10"
              >
                <Gem className="size-3.5" />
                Unique tagged ({stats.uniqueTaggedCount})
              </button>
              <button
                type="button"
                onClick={() => set({ difficulty: "HOTS" })}
                className="rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-1.5 text-sm font-medium text-violet-700 hover:bg-violet-500/15 dark:text-violet-300"
              >
                HOTS questions
              </button>
              <button
                type="button"
                onClick={() => set({ uniqueOnly: true })}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium hover:border-primary hover:bg-primary/5"
              >
                Hide duplicates
              </button>
              <button
                type="button"
                onClick={() => set({ unusedOnly: true })}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium hover:border-primary hover:bg-primary/5"
              >
                Unused questions only
              </button>
              <button
                type="button"
                onClick={() => set({ needsFigure: true })}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium hover:border-primary hover:bg-primary/5"
              >
                Needs figure ({stats.needsFigureCount})
              </button>
              <button
                type="button"
                onClick={() => set({ noAnswer: true })}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium hover:border-primary hover:bg-primary/5"
              >
                Missing answer ({stats.noAnswerCount})
              </button>
              {stats.latestBatchId && (
                <button
                  type="button"
                  onClick={() => set({ batch: stats.latestBatchId! })}
                  className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium hover:border-primary hover:bg-primary/5"
                >
                  Last import ({stats.latestBatchCount})
                </button>
              )}
            </div>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-12 text-center">
          <h2 className="font-display text-lg font-bold">No questions match these filters</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Filters in use: {blockers.join(", ")}. Your bank has {scoped.length} questions for the chosen board, class
            and subject.
          </p>
          <button
            onClick={() => {
              setF(DEFAULT_FILTERS);
              setPage(1);
            }}
            className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <SectionErrorBoundary name="question_bank_grid" title="Question list could not render" resetKey={shown.length}>
          <div className="grid gap-4 xl:grid-cols-2">
            {shown.map((item) => (
              <QuestionCard
                key={item.id}
                item={item}
                bankDuplicates={bankDuplicates}
                isSelected={selectedSet.has(item.id)}
                isFavorite={favorites.has(item.id)}
                isInWorksheet={inWorksheet.has(item.id)}
                isUsed={usedIds.has(item.id)}
                busyKind={busyAction?.id === item.id ? busyAction.kind : null}
                anyBusy={busyAction !== null}
                onToggleSelect={toggleSelect}
                onToggleFavorite={handleToggleFavorite}
                onToggleUnique={handleToggleUnique}
                onEdit={setEditing}
                onAssignScope={(q) => setAssigningTargets([q])}
                onSolution={handleSolution}
                onSimilar={handleSimilar}
                onDiagram={handleDiagram}
                onAddToWorksheet={handleAddSingleToWorksheet}
              />
            ))}
          </div>
        </SectionErrorBoundary>
      )}

      {!loading && shouldShowQuestions && shown.length < filtered.length && (
        <div className="mt-4 text-center">
          <button
            onClick={() => setPage((p) => p + 1)}
            className="rounded-md border border-input px-4 py-2 text-sm hover:bg-muted"
          >
            Show more ({filtered.length - shown.length} remaining)
          </button>
        </div>
      )}
      {importOpen && (
        <Suspense fallback={null}>
          <MarkdownImportDialog
            defaults={{
              board: board === "All" ? "CBSE" : board,
              classLevel: classLevel === "All" ? "" : classLevel,
              subject: subject === "All" ? "" : subject,
            }}
            onClose={() => setImportOpen(false)}
            onImported={(b) => {
              setF({ ...DEFAULT_FILTERS, batch: b });
              setPage(1);
            }}
          />
        </Suspense>
      )}
      {autoOpen && (
        <Suspense fallback={null}>
          <AutoSelectDialog
            defaults={{
              board,
              classLevel: classLevel === "All" ? "" : classLevel,
              subject: subject === "All" ? "" : subject,
            }}
            onClose={() => setAutoOpen(false)}
          />
        </Suspense>
      )}
      {chaptersOpen && (
        <ChapterManager
          initial={{
            board: board === "All" ? "CBSE" : board,
            classLevel: classLevel === "All" ? "Class 10" : classLevel,
            subject: subject === "All" ? "Mathematics" : subject,
          }}
          questions={questions}
          canEdit={allowDelete}
          onClose={() => setChaptersOpen(false)}
        />
      )}
      {editing && (
        <EditDialog
          question={editing}
          extraBoards={boardOptions}
          extraSources={sourceOptions}
          existingYears={years.filter((y) => y !== NO_YEAR)}
          onClose={() => setEditing(null)}
        />
      )}
      {assigningTargets && (
        <AssignScopeDialog
          targets={assigningTargets}
          extraBoards={boardOptions}
          extraSources={sourceOptions}
          existingYears={years.filter((y) => y !== NO_YEAR)}
          onClose={() => setAssigningTargets(null)}
        />
      )}
      {mergeDialog && (
        <Suspense fallback={null}>
          <DuplicateMergeDialog
            questions={questions}
            schoolId={school?.id ?? null}
            manualQuestions={mergeDialog.mode === "manual" ? mergeDialog.targets : null}
            onMerged={(removedIds) => {
              if (!removedIds.length) return;
              const removedSet = new Set(removedIds);
              setSelected((prev) => prev.filter((id) => !removedSet.has(id)));
            }}
            onClose={() => setMergeDialog(null)}
          />
        </Suspense>
      )}
      <ConfirmDialog
        open={modalAction !== null}
        title={
          modalAction?.kind === "bulkDelete"
            ? `Delete ${modalAction.ids.length} questions?`
            : modalAction?.kind === "normalizeTaxonomy"
              ? `Normalize ${modalAction.summary.questionsToUpdate} question${modalAction.summary.questionsToUpdate === 1 ? "" : "s"}?`
              : "Re-tag chapter"
        }
        description={
          modalAction?.kind === "bulkDelete"
            ? "Selected questions will be removed from the bank and current draft. You can undo from the confirmation toast."
            : modalAction?.kind === "normalizeTaxonomy"
              ? `Updates ${modalAction.summary.questionsToUpdate} of ${modalAction.summary.totalScanned} questions: ${modalAction.summary.chaptersFixed} chapters fixed, ${modalAction.summary.chapterKeysBackfilled} chapter keys linked, ${modalAction.summary.sourcesCleaned} book/source tags cleaned, ${modalAction.summary.yearsExtracted} years extracted, ${modalAction.summary.classesNormalized} class labels normalized, ${modalAction.summary.contentCleaned} formatting fixes.`
              : `Enter the chapter name to apply to ${modalAction?.ids.length ?? 0} selected questions.`
        }
        confirmLabel={
          modalAction?.kind === "bulkDelete"
            ? "Delete"
            : modalAction?.kind === "normalizeTaxonomy"
              ? "Normalize now"
              : "Apply chapter"
        }
        destructive={modalAction?.kind === "bulkDelete"}
        prompt={
          modalAction?.kind === "retagChapter"
            ? { label: "Chapter name", placeholder: "e.g. Quadratic Equations", required: true }
            : undefined
        }
        onConfirm={handleConfirmModal}
        onCancel={() => setModalAction(null)}
      />
      {inWorksheet.size > 0 && (
        <div className="no-print fixed bottom-20 right-4 z-30 md:bottom-6 md:right-6">
          <Link
            to="/designer"
            className="inline-flex items-center gap-2 rounded-lg border border-primary/20 bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-lg transition-opacity hover:opacity-95 tabular-nums"
          >
            <span>{inWorksheet.size} in worksheet</span>
            <ArrowRight className="size-4" />
          </Link>
        </div>
      )}
    </AppShell>
  );
}

const QuestionCard = memo(function QuestionCard({
  item,
  bankDuplicates,
  isSelected,
  isFavorite,
  isInWorksheet,
  isUsed,
  busyKind,
  anyBusy,
  onToggleSelect,
  onToggleFavorite,
  onToggleUnique,
  onEdit,
  onAssignScope,
  onSolution,
  onSimilar,
  onDiagram,
  onAddToWorksheet,
}: {
  item: Question;
  bankDuplicates: Map<string, { similarityPct: number; isExact: boolean }>;
  isSelected: boolean;
  isFavorite: boolean;
  isInWorksheet: boolean;
  isUsed: boolean;
  busyKind: "solution" | "similar" | "diagram" | null;
  anyBusy: boolean;
  onToggleSelect: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onToggleUnique: (q: Question) => void;
  onEdit: (q: Question) => void;
  onAssignScope: (q: Question) => void;
  onSolution: (q: Question) => void;
  onSimilar: (q: Question) => void;
  onDiagram: (q: Question) => void;
  onAddToWorksheet: (q: Question) => void;
}) {
  const answerText = item.answer?.trim();
  const hasSolved = Boolean(item.solution?.trim());
  const hasFigureMedia = Boolean(item.diagramDataUrl || item.hasDiagram);
  const isUniqueTagged = hasQuestionTag(item, UNIQUE_QUESTION_TAG);

  return (
    <article className="flex flex-col rounded-xl border border-border bg-card p-4 shadow-paper [content-visibility:auto] [contain-intrinsic-size:auto_320px]">
      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect(item.id)}
          aria-label="Select question"
          className="size-4 accent-[oklch(0.42_0.082_196)]"
        />
        <button
          type="button"
          onClick={() => onToggleFavorite(item.id)}
          aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
          aria-pressed={isFavorite}
          className={`rounded p-0.5 transition-colors hover:bg-muted ${
            isFavorite ? "text-amber-500" : "text-muted-foreground"
          }`}
        >
          <Star className={`size-4 ${isFavorite ? "fill-amber-500" : ""}`} />
        </button>
        <button
          type="button"
          onClick={() => onToggleUnique(item)}
          aria-label={isUniqueTagged ? "Remove Unique question tag" : "Tag as Unique question"}
          aria-pressed={isUniqueTagged}
          title={isUniqueTagged ? "Unique question (click to remove)" : "Tag as Unique question"}
          className={`rounded p-0.5 transition-colors hover:bg-muted ${
            isUniqueTagged ? "text-primary" : "text-muted-foreground"
          }`}
        >
          <Gem className="size-4" />
        </button>
        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">
          {item.marks} mark{item.marks === 1 ? "" : "s"}
        </span>
        {isUniqueTagged && (
          <span className="rounded-full bg-primary/15 px-2 py-0.5 font-semibold text-primary">Unique</span>
        )}
        {item.year && <span className="rounded-full bg-muted px-2 py-0.5">{item.year}</span>}
        {missingAnswer(item) ? (
          <span className="rounded-full bg-destructive/10 px-2 py-0.5 font-medium text-destructive">No answer</span>
        ) : answerText ? (
          <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
            Ans: {answerText.length > 30 ? answerText.slice(0, 30) + "…" : answerText}
          </span>
        ) : hasSolved ? (
          <span className="rounded-full bg-success/15 px-2 py-0.5 font-medium text-success">Solved</span>
        ) : null}
        {hasRawBrMarkup(item) && (
          <span className="rounded-full bg-destructive/10 px-2 py-0.5 font-medium text-destructive">BR markup issue</span>
        )}
        {isUsed && (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300">
            Used
          </span>
        )}
        <span className={`rounded-full px-2 py-0.5 font-medium ${diffColor[item.difficulty]}`}>{item.difficulty}</span>
        {item.chapter && <span className="rounded-full border border-border px-2 py-0.5">{item.chapter}</span>}
        <span className="rounded-full bg-muted px-2 py-0.5">{item.questionType}</span>
        {bankDuplicates.has(item.id) && (() => {
          const dup = bankDuplicates.get(item.id)!;
          return (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
              ⚠️ {dup.isExact ? `Duplicate (${dup.similarityPct}%)` : `Similar (${dup.similarityPct}%)`}
            </span>
          );
        })()}
      </div>
      <p className="mb-2.5 text-xs text-muted-foreground">
        {[item.board, item.classLevel, item.subject, item.topic, item.source].filter(Boolean).join(" · ")}
      </p>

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
                className={`h-6 rounded-full px-2.5 py-0.5 font-medium ${
                  on
                    ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground"
                    : "border-input hover:bg-muted"
                }`}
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
      {item.diagramDataUrl ? (
        <img
          src={item.diagramDataUrl}
          alt={item.figureDescription || "Generated question diagram"}
          loading="lazy"
          className="mt-3 max-h-64 w-full rounded-md border border-border bg-white object-contain p-2"
        />
      ) : item.hasDiagram ? (
        <div className="mt-3 flex h-24 items-center justify-center gap-2 rounded-md border border-border bg-muted/30 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Loading figure…
        </div>
      ) : null}
      {(item.figureDescription || hasFigureMedia) && (
        <FigureDrop
          hasImage={hasFigureMedia}
          onImage={(dataUrl, mime) => {
            updateQuestion(item.id, { diagramDataUrl: dataUrl, diagramMimeType: mime });
            toast.success("Figure saved with the question.");
          }}
          onRemove={() => updateQuestion(item.id, { diagramDataUrl: undefined, diagramMimeType: undefined })}
        />
      )}
      {item.solution && (
        <details className="mt-3 rounded-md border border-border p-3">
          <summary className="cursor-pointer text-sm font-semibold text-primary">Step-by-step solution</summary>
          <MathText className="mt-2 text-sm">{item.solution}</MathText>
        </details>
      )}

      <div className="mt-4 flex flex-wrap gap-2 text-xs">
        <Action onClick={() => onEdit(item)} icon={Pencil} label="Quick edit" />
        <Action onClick={() => onAssignScope(item)} icon={Layers} label="Class / Course / Year / Book" />
        <Action
          onClick={() => void onSolution(item)}
          icon={busyKind === "solution" ? Loader2 : BrainCircuit}
          label="AI solution"
          spinning={busyKind === "solution"}
          disabled={anyBusy}
        />
        <Action
          onClick={() => void onSimilar(item)}
          icon={busyKind === "similar" ? Loader2 : Copy}
          label="3 similar"
          spinning={busyKind === "similar"}
          disabled={anyBusy}
        />
        {item.figureDescription && (
          <Action
            onClick={() => void onDiagram(item)}
            icon={busyKind === "diagram" ? Loader2 : ImageIcon}
            label={hasFigureMedia ? "Regenerate diagram" : "Generate diagram"}
            spinning={busyKind === "diagram"}
            disabled={anyBusy}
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
          onClick={() => onAddToWorksheet(item)}
          className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 font-medium text-accent-foreground hover:opacity-90"
        >
          <PlusCircle className="size-3.5" />
          {isInWorksheet ? "In worksheet" : "Add to worksheet"}
        </button>
      </div>
    </article>
  );
});

function Action({
  onClick,
  icon: Icon,
  label,
  spinning,
  disabled,
}: {
  onClick: () => void;
  icon: typeof Pencil;
  label: string;
  spinning?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-md border border-input px-2.5 py-1.5 hover:bg-muted disabled:opacity-50"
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

const DEFAULT_YEARS = ["2026", "2025", "2024", "2023", "2022", "2021", "2020", "2019", "2018"] as const;

function AssignScopeDialog({
  targets,
  extraBoards,
  extraSources,
  existingYears,
  onClose,
}: {
  targets: Question[];
  extraBoards: readonly string[];
  extraSources: readonly string[];
  existingYears: readonly string[];
  onClose: () => void;
}) {
  const single = targets.length === 1 ? targets[0]! : null;
  const [classMode, setClassMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");
  const [boardMode, setBoardMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");
  const [yearMode, setYearMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");
  const [sourceMode, setSourceMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");
  const [selectedClasses, setSelectedClasses] = useState<string[]>(() =>
    single ? classList(single.classLevel) : [],
  );
  const [selectedBoards, setSelectedBoards] = useState<string[]>(() =>
    single ? boardList(single.board) : [],
  );
  const [selectedYears, setSelectedYears] = useState<string[]>(() =>
    single ? yearList(single.year) : [],
  );
  const [selectedSources, setSelectedSources] = useState<string[]>(() =>
    single ? sourceList(single.source) : [],
  );
  const [customBoard, setCustomBoard] = useState("");
  const [customYear, setCustomYear] = useState("");
  const [customSource, setCustomSource] = useState("");
  const [busy, setBusy] = useState(false);

  const allBoards = useMemo(
    () =>
      Array.from(
        new Set([
          ...BOARDS,
          ...extraBoards,
          ...targets.flatMap((t) => boardList(t.board)),
          ...selectedBoards,
        ]),
      ),
    [extraBoards, targets, selectedBoards],
  );

  const allYears = useMemo(
    () =>
      Array.from(
        new Set([
          ...DEFAULT_YEARS,
          ...existingYears,
          ...targets.flatMap((t) => yearList(t.year)),
          ...selectedYears,
        ]),
      ).sort(),
    [existingYears, targets, selectedYears],
  );

  const allSources = useMemo(
    () =>
      Array.from(
        new Set([
          ...BOOK_SOURCES,
          ...extraSources,
          ...targets.flatMap((t) => sourceList(t.source)),
          ...selectedSources,
        ]),
      ),
    [extraSources, targets, selectedSources],
  );

  function toggleClass(cls: string) {
    setSelectedClasses((prev) => (prev.includes(cls) ? prev.filter((x) => x !== cls) : [...prev, cls]));
    if (!single && classMode === "keep") setClassMode("add");
  }

  function toggleBoard(b: string) {
    setSelectedBoards((prev) => (prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]));
    if (!single && boardMode === "keep") setBoardMode("add");
  }

  function toggleYear(y: string) {
    setSelectedYears((prev) => (prev.includes(y) ? prev.filter((x) => x !== y) : [...prev, y]));
    if (!single && yearMode === "keep") setYearMode("add");
  }

  function toggleSource(s: string) {
    setSelectedSources((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
    if (!single && sourceMode === "keep") setSourceMode("add");
  }

  function addCustomCourse() {
    const clean = customBoard.trim();
    if (!clean) return;
    if (!selectedBoards.some((b) => b.toLowerCase() === clean.toLowerCase())) {
      setSelectedBoards((prev) => [...prev, clean]);
    }
    if (!single && boardMode === "keep") setBoardMode("add");
    setCustomBoard("");
  }

  function addCustomYears() {
    const parsed = yearList(customYear);
    if (!parsed.length) return;
    setSelectedYears((prev) => yearList([...prev, ...parsed].join(", ")));
    if (!single && yearMode === "keep") setYearMode("add");
    setCustomYear("");
  }

  function addCustomSources() {
    const parsed = sourceList(customSource);
    if (!parsed.length) return;
    setSelectedSources((prev) => sourceList([...prev, ...parsed].join(", ")));
    if (!single && sourceMode === "keep") setSourceMode("add");
    setCustomSource("");
  }

  async function apply() {
    if (classMode !== "keep" && selectedClasses.length === 0) {
      toast.error("Select at least one class or choose No change.");
      return;
    }
    if (boardMode !== "keep" && selectedBoards.length === 0) {
      toast.error("Select at least one course/board or choose No change.");
      return;
    }
    if (yearMode === "add" && selectedYears.length === 0) {
      toast.error("Select at least one year to add or choose No change.");
      return;
    }
    const nextSelectedSources = customSource.trim()
      ? sourceList([...selectedSources, ...sourceList(customSource)].join(", "))
      : selectedSources;
    const effectiveSourceMode = !single && sourceMode === "keep" && customSource.trim() ? "add" : sourceMode;
    if (effectiveSourceMode === "add" && nextSelectedSources.length === 0) {
      toast.error("Select or enter at least one book/source to add, or choose No change.");
      return;
    }
    if (classMode === "keep" && boardMode === "keep" && yearMode === "keep" && effectiveSourceMode === "keep") {
      onClose();
      return;
    }

    setBusy(true);
    try {
      const undoPatches: Array<{ id: string; patch: Partial<Question> }> = [];
      const patches: Array<{ id: string; patch: Partial<Question> }> = [];

      for (const q of targets) {
        const patch: Partial<Question> = {};
        if (classMode !== "keep") {
          patch.classLevel =
            classMode === "replace"
              ? formatClassList(selectedClasses)
              : formatClassList([...classList(q.classLevel), ...selectedClasses]);
        }
        if (boardMode !== "keep") {
          patch.board =
            boardMode === "replace"
              ? formatBoardList(selectedBoards)
              : formatBoardList([...boardList(q.board), ...selectedBoards]);
        }
        if (yearMode !== "keep") {
          patch.year =
            yearMode === "replace"
              ? formatYearList(selectedYears)
              : mergeYearLists(q.year, formatYearList(selectedYears));
        }
        if (effectiveSourceMode !== "keep") {
          const nextSource =
            effectiveSourceMode === "replace"
              ? formatSourceList(nextSelectedSources)
              : formatSourceList([...sourceList(q.source), ...nextSelectedSources]);
          patch.source = nextSource || undefined;
        }
        if (Object.keys(patch).length > 0) {
          undoPatches.push({
            id: q.id,
            patch: { classLevel: q.classLevel, board: q.board, year: q.year, source: q.source },
          });
          patches.push({ id: q.id, patch });
        }
      }

      const count = await bulkPatchQuestions(patches);
      onClose();
      toast.success(
        `Updated class / course / year / book on ${count} question${count === 1 ? "" : "s"}.`,
        undoPatches.length
          ? {
              action: {
                label: "Undo",
                onClick: () => void bulkPatchQuestions(undoPatches),
              },
            }
          : undefined,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update assignments.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4"
      role="dialog"
      aria-label="Assign classes, courses, years and books"
    >
      <div className="max-h-[88vh] w-full max-w-xl overflow-auto rounded-xl border border-border bg-card p-5 shadow-paper">
        <h2 className="font-display text-lg font-bold">
          Assign classes, courses, years &amp; books ({targets.length}{" "}
          {targets.length === 1 ? "question" : "questions"})
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          A question can belong to multiple classes, exams, years, and books (such as RD Sharma, ML Aggarwal, CBSE,
          ICSE) and will appear under every assigned filter.
        </p>

        <div className="mt-4 space-y-4">
          <section className="rounded-lg border border-border p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Classes</span>
              {!single && (
                <div className="flex gap-1 text-xs">
                  {(
                    [
                      ["keep", "No change"],
                      ["add", "Add selected"],
                      ["replace", "Replace existing"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setClassMode(m)}
                      className={`rounded px-2 py-1 font-medium transition-colors ${
                        classMode === m
                          ? "bg-primary text-primary-foreground"
                          : "border border-input bg-background hover:bg-muted"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
              {CLASS_LEVELS.map((cls) => {
                const active = selectedClasses.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => toggleClass(cls)}
                    aria-pressed={active}
                    className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {cls}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-lg border border-border p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Courses / Boards
              </span>
              {!single && (
                <div className="flex gap-1 text-xs">
                  {(
                    [
                      ["keep", "No change"],
                      ["add", "Add selected"],
                      ["replace", "Replace existing"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setBoardMode(m)}
                      className={`rounded px-2 py-1 font-medium transition-colors ${
                        boardMode === m
                          ? "bg-primary text-primary-foreground"
                          : "border border-input bg-background hover:bg-muted"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allBoards.map((b) => {
                const active = selectedBoards.includes(b);
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => toggleBoard(b)}
                    aria-pressed={active}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {b}
                  </button>
                );
              })}
            </div>
            <form
              className="mt-2.5 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                addCustomCourse();
              }}
            >
              <input
                value={customBoard}
                onChange={(e) => setCustomBoard(e.target.value)}
                placeholder="Add custom course (e.g. NDA, Olympiad)…"
                className={`${fieldClass} h-8 flex-1 px-2.5 py-1 text-xs`}
              />
              <button
                type="submit"
                disabled={!customBoard.trim()}
                className="h-8 rounded-md border border-input px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                Add course
              </button>
            </form>
          </section>

          <section className="rounded-lg border border-border p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Years</span>
              {!single && (
                <div className="flex gap-1 text-xs">
                  {(
                    [
                      ["keep", "No change"],
                      ["add", "Add selected"],
                      ["replace", "Replace existing"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setYearMode(m)}
                      className={`rounded px-2 py-1 font-medium transition-colors ${
                        yearMode === m
                          ? "bg-primary text-primary-foreground"
                          : "border border-input bg-background hover:bg-muted"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allYears.map((y) => {
                const active = selectedYears.includes(y);
                return (
                  <button
                    key={y}
                    type="button"
                    onClick={() => toggleYear(y)}
                    aria-pressed={active}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium tabular-nums transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {y}
                  </button>
                );
              })}
            </div>
            <form
              className="mt-2.5 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                addCustomYears();
              }}
            >
              <input
                value={customYear}
                onChange={(e) => setCustomYear(e.target.value)}
                placeholder="Add year(s), e.g. 2017, 2024…"
                className={`${fieldClass} h-8 flex-1 px-2.5 py-1 text-xs`}
              />
              <button
                type="submit"
                disabled={!customYear.trim()}
                className="h-8 rounded-md border border-input px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                Add year
              </button>
            </form>
          </section>

          <section className="rounded-lg border border-border p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Book / Source
              </span>
              {!single && (
                <div className="flex gap-1 text-xs">
                  {(
                    [
                      ["keep", "No change"],
                      ["add", "Add selected"],
                      ["replace", "Replace existing"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSourceMode(m)}
                      className={`rounded px-2 py-1 font-medium transition-colors ${
                        sourceMode === m
                          ? "bg-primary text-primary-foreground"
                          : "border border-input bg-background hover:bg-muted"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allSources.map((src) => {
                const active = selectedSources.includes(src);
                return (
                  <button
                    key={src}
                    type="button"
                    onClick={() => toggleSource(src)}
                    aria-pressed={active}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {src}
                  </button>
                );
              })}
            </div>
            <form
              className="mt-2.5 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                addCustomSources();
              }}
            >
              <input
                value={customSource}
                onChange={(e) => setCustomSource(e.target.value)}
                placeholder="Add custom book or source (e.g. Selina, S. Chand)…"
                className={`${fieldClass} h-8 flex-1 px-2.5 py-1 text-xs`}
              />
              <button
                type="submit"
                disabled={!customSource.trim()}
                className="h-8 rounded-md border border-input px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                Add book
              </button>
            </form>
          </section>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-input px-4 py-2 text-sm">
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void apply()}
            className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {busy ? "Saving…" : "Apply"}
          </button>
        </div>
      </div>
    </div>
  );
}

function EditDialog({
  question,
  extraBoards,
  extraSources,
  existingYears,
  onClose,
}: {
  question: Question;
  extraBoards: readonly string[];
  extraSources: readonly string[];
  existingYears: readonly string[];
  onClose: () => void;
}) {
  const custom = useCustomChapters();
  const [draft, setDraft] = useState(question);
  const [selectedClasses, setSelectedClasses] = useState<string[]>(() => classList(question.classLevel));
  const [selectedBoards, setSelectedBoards] = useState<string[]>(() => boardList(question.board));
  const [selectedYears, setSelectedYears] = useState<string[]>(() => yearList(question.year));
  const [selectedSources, setSelectedSources] = useState<string[]>(() => sourceList(question.source));
  const [customBoard, setCustomBoard] = useState("");
  const [customYear, setCustomYear] = useState("");
  const [customSource, setCustomSource] = useState("");

  const allBoards = useMemo(
    () => Array.from(new Set([...BOARDS, ...extraBoards, ...selectedBoards])),
    [extraBoards, selectedBoards],
  );

  const allYears = useMemo(
    () => Array.from(new Set([...DEFAULT_YEARS, ...existingYears, ...selectedYears])).sort(),
    [existingYears, selectedYears],
  );

  const allSources = useMemo(
    () => Array.from(new Set([...BOOK_SOURCES, ...extraSources, ...selectedSources])),
    [extraSources, selectedSources],
  );

  const chapterSuggestions = useMemo(
    () =>
      chaptersFor(
        formatBoardList(selectedBoards) || draft.board,
        formatClassList(selectedClasses) || draft.classLevel,
        draft.subject,
        custom,
      ),
    [selectedBoards, selectedClasses, draft.board, draft.classLevel, draft.subject, custom],
  );

  const topicSuggestions = useMemo(() => {
    const ch = chapterSuggestions.find((c) => c.name === draft.chapter);
    return ch?.topics ?? [];
  }, [chapterSuggestions, draft.chapter]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4">
      <div className="max-h-[88vh] w-full max-w-2xl overflow-auto rounded-xl border border-border bg-card p-5 shadow-paper">
        <h2 className="font-display text-lg font-bold">Quick edit</h2>
        <textarea
          value={draft.content}
          onChange={(e) => setDraft({ ...draft, content: e.target.value })}
          rows={6}
          className={`${fieldClass} mt-3 w-full font-mono text-[13px]`}
        />

        <div className="mt-3 space-y-2.5 rounded-lg border border-border p-3">
          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Classes (select one or more)</p>
            <div className="flex flex-wrap gap-1">
              {CLASS_LEVELS.map((cls) => {
                const active = selectedClasses.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setSelectedClasses((prev) =>
                        prev.includes(cls) ? prev.filter((x) => x !== cls) : [...prev, cls],
                      )
                    }
                    className={`rounded border px-2 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {cls}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
              Courses / Boards (select one or more)
            </p>
            <div className="flex flex-wrap gap-1">
              {allBoards.map((b) => {
                const active = selectedBoards.includes(b);
                return (
                  <button
                    key={b}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setSelectedBoards((prev) =>
                        prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b],
                      )
                    }
                    className={`rounded border px-2 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {b}
                  </button>
                );
              })}
              <input
                value={customBoard}
                onChange={(e) => setCustomBoard(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customBoard.trim()) {
                    e.preventDefault();
                    const clean = customBoard.trim();
                    if (!selectedBoards.some((b) => b.toLowerCase() === clean.toLowerCase())) {
                      setSelectedBoards((prev) => [...prev, clean]);
                    }
                    setCustomBoard("");
                  }
                }}
                placeholder="+ Custom course"
                className="h-7 w-32 rounded border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Years (select one or more)</p>
            <div className="flex flex-wrap gap-1">
              {allYears.map((y) => {
                const active = selectedYears.includes(y);
                return (
                  <button
                    key={y}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setSelectedYears((prev) => (prev.includes(y) ? prev.filter((x) => x !== y) : [...prev, y]))
                    }
                    className={`rounded border px-2 py-1 text-xs font-medium tabular-nums transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {y}
                  </button>
                );
              })}
              <input
                value={customYear}
                onChange={(e) => setCustomYear(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customYear.trim()) {
                    e.preventDefault();
                    const parsed = yearList(customYear);
                    if (parsed.length) setSelectedYears((prev) => yearList([...prev, ...parsed].join(", ")));
                    setCustomYear("");
                  }
                }}
                placeholder="+ Add year"
                className="h-7 w-28 rounded border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
              Book / Source (select one or more, or add custom)
            </p>
            <div className="flex flex-wrap gap-1">
              {allSources.map((src) => {
                const active = selectedSources.includes(src);
                return (
                  <button
                    key={src}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setSelectedSources((prev) =>
                        prev.includes(src) ? prev.filter((x) => x !== src) : [...prev, src],
                      )
                    }
                    className={`rounded border px-2 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {src}
                  </button>
                );
              })}
              <input
                value={customSource}
                onChange={(e) => setCustomSource(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customSource.trim()) {
                    e.preventDefault();
                    const parsed = sourceList(customSource);
                    if (parsed.length) setSelectedSources((prev) => sourceList([...prev, ...parsed].join(", ")));
                    setCustomSource("");
                  }
                }}
                placeholder="+ Custom book"
                className="h-7 w-32 rounded border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <select
            value={draft.subject}
            onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
            className={`${fieldClass} w-full`}
          >
            {Array.from(new Set([...SUBJECTS, draft.subject].filter(Boolean))).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <div>
            <input
              list="edit-chapter-suggestions"
              value={draft.chapter}
              onChange={(e) => setDraft({ ...draft, chapter: e.target.value })}
              placeholder="Chapter"
              className={`${fieldClass} w-full`}
            />
            <datalist id="edit-chapter-suggestions">
              {chapterSuggestions.map((c) => (
                <option key={c.key} value={c.name} />
              ))}
            </datalist>
          </div>
          <div>
            <input
              list="edit-topic-suggestions"
              value={draft.topic ?? ""}
              onChange={(e) => setDraft({ ...draft, topic: e.target.value || undefined })}
              placeholder="Topic"
              className={`${fieldClass} w-full`}
            />
            <datalist id="edit-topic-suggestions">
              {topicSuggestions.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <input
            type="number"
            min={1}
            value={draft.marks}
            onChange={(e) => setDraft({ ...draft, marks: Math.max(1, Number(e.target.value) || 1) })}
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
              if (!selectedClasses.length) {
                toast.error("Select at least one class.");
                return;
              }
              if (!selectedBoards.length) {
                toast.error("Select at least one course or board.");
                return;
              }
              const nextClass = formatClassList(selectedClasses);
              const nextBoard = formatBoardList(selectedBoards);
              const nextYears = customYear.trim()
                ? yearList([...selectedYears, ...yearList(customYear)].join(", "))
                : selectedYears;
              const nextSources = customSource.trim()
                ? sourceList([...selectedSources, ...sourceList(customSource)].join(", "))
                : selectedSources;
              const matched = matchChapter(
                draft.chapter,
                null,
                chaptersFor(nextBoard, nextClass, draft.subject, custom),
              );
              updateQuestion(question.id, {
                ...draft,
                classLevel: nextClass,
                board: nextBoard,
                year: formatYearList(nextYears),
                source: formatSourceList(nextSources) || undefined,
                chapter: matched?.name ?? draft.chapter,
                chapterKey: matched?.key ?? "",
              });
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
  reader.onload = () => {
    const safe = sanitizeImageDataUrl(String(reader.result));
    if (!safe) {
      toast.error("Unsupported or unsafe image file.");
      return;
    }
    done(safe.dataUrl, safe.mime);
  };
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
    if (!url) {
      toast.error("No <svg>...</svg> code found.");
      return;
    }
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
      <button
        onClick={() => setSvgOpen((v) => !v)}
        className="rounded-md border border-input px-2 py-1 font-medium text-foreground hover:bg-muted"
      >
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
            <button
              onClick={() => applySvg(svgCode)}
              className="rounded-md bg-primary px-3 py-1 font-medium text-primary-foreground"
            >
              Attach SVG
            </button>
            <button onClick={() => setSvgOpen(false)} className="rounded-md border border-input px-3 py-1">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
