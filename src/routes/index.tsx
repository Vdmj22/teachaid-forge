import { useWebMCP } from "use-webmcp-tool";
import { runWebMCPTool } from "@/lib/webmcp-telemetry";
import { useDeletedSyllabusUnlocked } from "@/lib/admin-settings";
import {
  dedupeUniqueQuestions,
  filterChaptersForStrictSubject,
  formatMcqOption,
  formatQuestionTypeLabel,
  formatStaffQuestionId,
  formatYearList,
  hasMissingMetadata,
  hasQuestionTag,
  hasRawBrMarkup,
  isDeletedSyllabusQuestion,
  isOneMarkNonMcq,
  isPossibleSpoilerFigure,
  matchesBoardFilter,
  matchesChapterFilter,
  matchesQuestionTypeFilter,
  matchesSourceFilter,
  matchesSubjectFilter,
  matchesTopicFilter,
  matchesYear,
  mcqAnswerIndex,
  mergeChapterTags,
  mergeYearLists,
  missingAnswer,
  needsFigureImage,
  NO_CHAPTER,
  NO_CLASS,
  NO_SOURCE,
  NO_SUBJECT,
  NO_TOPIC,
  NO_YEAR,
  normalizeChapterTags,
  normalizeQuestionType,
  ONE_MARK_NON_MCQ_FILTER,
  ONE_MARK_NON_MCQ_LABEL,
  questionChaptersInScope,
  questionMatchesScope,
  toggleQuestionTag,
  UNIQUE_QUESTION_TAG,
  yearList,
} from "@/lib/qbank";
import { buildSearchText } from "@/lib/bank-scale";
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
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  BookOpen,
  BrainCircuit,
  Check,
  ChevronDown,
  Copy,
  Eye,
  FileClock,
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

import { buildFigListExport } from "@/lib/figure-batch";
import { QuestionFigure } from "@/components/QuestionFigure";
import { ChapterTagsEditor } from "@/components/ChapterTagsEditor";

const MarkdownImportDialog = lazy(() =>
  import("@/components/MarkdownImportDialog").then((m) => ({ default: m.MarkdownImportDialog })),
);
const AutoSelectDialog = lazy(() =>
  import("@/components/AutoSelectDialog").then((m) => ({ default: m.AutoSelectDialog })),
);
const DuplicateMergeDialog = lazy(() =>
  import("@/components/DuplicateMergeDialog").then((m) => ({ default: m.DuplicateMergeDialog })),
);
const ImportFigFileModal = lazy(() =>
  import("@/components/ImportFigFileModal").then((m) => ({ default: m.ImportFigFileModal })),
);
const ImportLogsDialog = lazy(() =>
  import("@/components/ImportLogsView").then((m) => ({ default: m.ImportLogsDialog })),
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
import { deriveSolvePatch, questionsMissingSolution, runBatchSolveQueue, type BatchSolveProgress } from "@/lib/batch-solve";
import { solveQuestionFree } from "@/lib/solve.functions";
import { isQuestionUsedInContext, useUsedQuestionIds } from "@/lib/used-questions";
import { recordImportLog } from "@/lib/import-logs";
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
  moveQuestionFiguresToSolution,
  moveSolutionFigureToQuestion,
  restoreQuestions,
  toggleFavorite,
  updateMany,
  updateQuestion,
  useBankSyncStatus,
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
  formatSubjectList,
  formatTopicList,
  normaliseSubject,
  sourceList,
  subjectList,
  SUBJECTS,
  topicList,
  type ChapterTag,
  type Difficulty,
  type Question,
  type QuestionType,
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
  subject: string[];
  classLevel: string[];
  marks: string;
  year: string;
  chapter: string;
  topic: string[];
  difficulty: string;
  qtype: string;
  batch: string;
  brCodeOnly: boolean;
  needsFigure: boolean;
  possibleSpoilerFigure: boolean;
  noAnswer: boolean;
  missingMetaOnly: boolean;
  favoritesOnly: boolean;
  uniqueTaggedOnly: boolean;
  oneMarkNonMcqOnly: boolean;
  includeDeletedSyllabus: boolean;
  uniqueOnly: boolean;
  unusedOnly: boolean;
  showAll: boolean;
}

const DEFAULT_FILTERS: Filters = {
  query: "",
  board: "All",
  source: "All",
  subject: [],
  classLevel: [],
  marks: "All",
  year: "All",
  chapter: "All",
  topic: [],
  difficulty: "All",
  qtype: "All",
  batch: "",
  brCodeOnly: false,
  needsFigure: false,
  possibleSpoilerFigure: false,
  noAnswer: false,
  missingMetaOnly: false,
  favoritesOnly: false,
  uniqueTaggedOnly: false,
  oneMarkNonMcqOnly: false,
  includeDeletedSyllabus: false,
  uniqueOnly: false,
  unusedOnly: false,
  showAll: false,
};

function normaliseMultiFilter(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((v) => String(v).trim()).filter((v) => v && v.toLowerCase() !== "all")));
  }
  if (typeof raw === "string") {
    const clean = raw.trim();
    if (!clean || clean.toLowerCase() === "all") return [];
    return [clean];
  }
  return [];
}

function normaliseStoredFilters(raw: unknown): Filters {
  if (!raw || typeof raw !== "object") return DEFAULT_FILTERS;
  const r = raw as Record<string, unknown>;
  return {
    ...DEFAULT_FILTERS,
    ...(r as Partial<Filters>),
    subject: normaliseMultiFilter(r["subject"]),
    classLevel: normaliseMultiFilter(r["classLevel"]),
    topic: normaliseMultiFilter(r["topic"]),
    includeDeletedSyllabus: false,
  };
}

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
          matchesSubjectFilter(q.subject, ctx.subject),
      ),
    [questions, ctx],
  );

  const statsByChapter = useMemo(() => {
    const map = new Map<string, { count: number; topics: string[] }>();
    for (const q of scopeQuestions) {
      if (!q.chapter) continue;
      const entry = map.get(q.chapter) ?? { count: 0, topics: [] };
      entry.count++;
      for (const t of topicList(q.topic)) {
        if (!entry.topics.some((existing) => existing.toLowerCase() === t.toLowerCase())) {
          entry.topics.push(t);
        }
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
  const { usedIndex } = useUsedQuestionIds();
  const runSolution = useServerFn(generateSolution);
  const runSimilar = useServerFn(suggestSimilar);
  const runRefine = useServerFn(refineQuestions);
  const runDiagram = useServerFn(generateQuestionDiagram);

  const custom = useCustomChapters();
  const { school, role } = useSchool();
  const allowDelete = !school || role === "admin";
  const canBatchSolve = Boolean(school && (role === "admin" || role === "teacher"));
  const runFreeSolve = useServerFn(solveQuestionFree);
  const [batchSolveProgress, setBatchSolveProgress] = useState<BatchSolveProgress | null>(null);
  const batchSolveAbortRef = useRef(false);
  const [f, setF] = useState<Filters>(DEFAULT_FILTERS);
  const [filtersLoaded, setFiltersLoaded] = useState(false);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(FILTER_KEY);
      if (saved) setF(normaliseStoredFilters(JSON.parse(saved)));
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

  const deletedSyllabusUnlocked = useDeletedSyllabusUnlocked();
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
    possibleSpoilerFigure,
    noAnswer,
    missingMetaOnly,
    favoritesOnly,
    uniqueTaggedOnly,
    oneMarkNonMcqOnly,
    includeDeletedSyllabus,
    uniqueOnly,
    unusedOnly,
    showAll,
  } = f;
  const allowDeletedNow = deletedSyllabusUnlocked && includeDeletedSyllabus;

  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [movingFiguresBulk, setMovingFiguresBulk] = useState(false);
  const [editing, setEditing] = useState<Question | null>(null);
  const [assigningTargets, setAssigningTargets] = useState<Question[] | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [figImportOpen, setFigImportOpen] = useState(false);
  const [importLogsOpen, setImportLogsOpen] = useState(false);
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
  const syncStatus = useBankSyncStatus();
  const loading = !filtersLoaded || questionsLoading;

  const deletedSyllabusCount = useMemo(
    () => questions.filter((q) => isDeletedSyllabusQuestion(q)).length,
    [questions],
  );

  const visibleBank = useMemo(
    () => (allowDeletedNow ? questions : questions.filter((q) => !isDeletedSyllabusQuestion(q))),
    [questions, allowDeletedNow],
  );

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
    let spoilerFigCount = 0;
    let noAnsCount = 0;
    let noTopicCount = 0;
    let noChapterCount = 0;
    let noClassCount = 0;
    let noSubjectCount = 0;
    let missingMetaCount = 0;
    let favCount = 0;
    let uniqueTaggedCount = 0;
    let oneMarkNonMcqCount = 0;

    for (const q of visibleBank) {
      if (q.chapter.trim()) chapterSet.add(q.chapter);
      else noChapterCount++;

      const subs = subjectList(q.subject);
      if (subs.length === 0) noSubjectCount++;
      for (const s of subs) {
        subjectMap.set(s, (subjectMap.get(s) ?? 0) + 1);
      }

      const clss = classList(q.classLevel);
      if (clss.length === 0) noClassCount++;
      for (const cls of clss) {
        classMap.set(cls, (classMap.get(cls) ?? 0) + 1);
      }

      if (topicList(q.topic).length === 0) noTopicCount++;
      if (hasMissingMetadata(q)) missingMetaCount++;

      for (const b of boardList(q.board)) {
        boardMap.set(b, (boardMap.get(b) ?? 0) + 1);
      }
      for (const src of sourceList(q.source)) {
        sourceMap.set(src, (sourceMap.get(src) ?? 0) + 1);
      }
      if (q.importBatch && (!bestBatch || q.importBatch > bestBatch)) bestBatch = q.importBatch;
      if (hasRawBrMarkup(q)) brCount++;
      if (needsFigureImage(q)) figCount++;
      if (isPossibleSpoilerFigure(q)) spoilerFigCount++;
      if (missingAnswer(q)) noAnsCount++;
      if (favorites.has(q.id)) favCount++;
      if (hasQuestionTag(q, UNIQUE_QUESTION_TAG)) uniqueTaggedCount++;
      if (isOneMarkNonMcq(q)) oneMarkNonMcqCount++;
    }
    let bestBatchCount = 0;
    if (bestBatch) {
      for (const q of visibleBank) if (q.importBatch === bestBatch) bestBatchCount++;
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
      possibleSpoilerFigureCount: spoilerFigCount,
      noAnswerCount: noAnsCount,
      noTopicCount,
      noChapterCount,
      noClassCount,
      noSubjectCount,
      missingMetaCount,
      favoritesCount: favCount,
      uniqueTaggedCount,
      oneMarkNonMcqCount,
      deletedSyllabusCount,
      classCountMap: classMap,
      subjectCountMap: subjectMap,
      boards: sortEntries(boardMap),
      sources: sortEntries(sourceMap),
      classes: sortEntries(classMap),
      subjects: sortEntries(subjectMap),
    };
  }, [visibleBank, favorites, deletedSyllabusCount]);

  const {
    bankDuplicates,
    totalRedundant,
    scanning: dupScanning,
    scanDeferred: dupScanDeferred,
    triggerScan: triggerDupScan,
  } = useDuplicateScan(visibleBank, allowDelete);

  const searchIndex = useMemo(() => {
    const map = new Map<string, string>();
    for (const q of visibleBank) map.set(q.id, buildSearchText(q));
    return map;
  }, [visibleBank]);

  const years = useMemo(
    () => [NO_YEAR, ...Array.from(new Set(visibleBank.flatMap((q) => yearList(q.year)))).sort()],
    [visibleBank],
  );

  const boardOptions = useMemo(() => {
    const customBoards = visibleBank.flatMap((q) => boardList(q.board));
    return Array.from(new Set([...BOARDS, ...customBoards]));
  }, [visibleBank]);

  const sourceOptions = useMemo(() => {
    const customSources = visibleBank.flatMap((q) => sourceList(q.source));
    return Array.from(new Set([...BOOK_SOURCES, ...customSources]));
  }, [visibleBank]);

  const subjectOptions = useMemo(() => {
    const customSubjects = visibleBank.flatMap((q) => subjectList(q.subject));
    return Array.from(new Set([...SUBJECTS, ...customSubjects]));
  }, [visibleBank]);

  const allBankTopics = useMemo(
    () => Array.from(new Set(visibleBank.flatMap((q) => topicList(q.topic)))).sort(),
    [visibleBank],
  );

  /** Questions matching board/class/subject (including multi-chapter tags) — the scope chapter & topic options come from. */
  const scoped = useMemo(
    () =>
      visibleBank.filter((q) =>
        questionMatchesScope(q, { board, classLevel, subject }),
      ),
    [visibleBank, board, classLevel, subject],
  );

  const realSelectedClasses = useMemo(
    () => classLevel.filter((c) => c !== NO_CLASS),
    [classLevel],
  );
  const realSelectedSubjects = useMemo(
    () => subject.filter((s) => s !== NO_SUBJECT),
    [subject],
  );

  const syllabusChapters = useMemo(
    () =>
      realSelectedClasses.length > 0 && realSelectedSubjects.length > 0
        ? chaptersFor(board, formatClassList(realSelectedClasses), formatSubjectList(realSelectedSubjects), custom)
        : [],
    [board, realSelectedClasses, realSelectedSubjects, custom],
  );

  const chapterCounts = useMemo(() => {
    const m = new Map<string, number>();
    const scopeFilter = {
      classLevel: realSelectedClasses.length ? realSelectedClasses : undefined,
      subject: realSelectedSubjects.length ? realSelectedSubjects : undefined,
    };
    for (const q of scoped) {
      for (const ch of questionChaptersInScope(q, scopeFilter)) {
        m.set(ch, (m.get(ch) ?? 0) + 1);
      }
    }
    return m;
  }, [scoped, realSelectedClasses, realSelectedSubjects]);

  // Only show chapters belonging to the active (class, subject) scope that actually have >= 1 question.
  const chapters = useMemo(() => {
    const syl = syllabusChapters
      .map((c) => c.name)
      .filter((name) => (chapterCounts.get(name) ?? 0) > 0);
    const sylSet = new Set(syl.map((n) => n.toLowerCase()));
    const rawExtra = Array.from(chapterCounts.keys())
      .filter((c) => !sylSet.has(c.toLowerCase()))
      .sort();
    const extra = filterChaptersForStrictSubject(rawExtra, {
      board,
      classLevels: realSelectedClasses,
      subjects: realSelectedSubjects,
      custom,
    });
    return [...syl, ...extra];
  }, [syllabusChapters, chapterCounts, board, realSelectedClasses, realSelectedSubjects, custom]);

  const { topics, topicCountMap } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of scoped) {
      const chapOk =
        chapter === "All"
          ? true
          : chapter === NO_CHAPTER
            ? !q.chapter.trim()
            : questionMatchesScope(q, {
                classLevel: realSelectedClasses.length ? realSelectedClasses : undefined,
                subject: realSelectedSubjects.length ? realSelectedSubjects : undefined,
                chapter,
              });
      if (!chapOk) continue;
      for (const t of topicList(q.topic)) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return {
      topics: Array.from(counts.keys()).sort(),
      topicCountMap: counts,
    };
  }, [scoped, chapter, realSelectedClasses, realSelectedSubjects]);

  useEffect(() => {
    if (chapter !== "All" && chapter !== NO_CHAPTER && !chapters.includes(chapter)) {
      set({ chapter: "All", topic: [] });
      return;
    }
    if (topic.length > 0) {
      const next = topic.filter((t) => t === NO_TOPIC || topics.includes(t));
      if (next.length !== topic.length) set({ topic: next });
    }
  }, [chapters, topics, chapter, topic, set]);

  const activeFilters = useMemo(
    () =>
      (Object.keys(DEFAULT_FILTERS) as (keyof Filters)[]).filter((k) => {
        if (k === "showAll") return false;
        const val = f[k];
        return Array.isArray(val) ? val.length > 0 : val !== DEFAULT_FILTERS[k];
      }).length,
    [f],
  );

  /** True once the teacher has chosen at least one filter/quick-view or explicitly requested "Show all". */
  const shouldShowQuestions = activeFilters > 0 || showAll;

  const deferredQuery = useDeferredValue(query);

  const filtered = useMemo(() => {
    if (!shouldShowQuestions) return [];
    const q = deferredQuery.trim().toLowerCase();
    const list = scoped.filter((item) => {
      if (q && !(searchIndex.get(item.id) ?? buildSearchText(item)).includes(q)) {
        return false;
      }
      if (!matchesSourceFilter(item.source, source)) return false;
      if (!matchesYear(item.year, year)) return false;
      if (chapter === NO_CHAPTER) {
        if (item.chapter.trim()) return false;
      } else if (
        chapter !== "All" &&
        !questionMatchesScope(item, {
          classLevel: realSelectedClasses.length ? realSelectedClasses : undefined,
          subject: realSelectedSubjects.length ? realSelectedSubjects : undefined,
          chapter,
        })
      ) {
        return false;
      }
      if (!matchesTopicFilter(item.topic, topic)) return false;
      if (difficulty !== "All" && item.difficulty !== difficulty) return false;
      if (qtype !== "All" && !matchesQuestionTypeFilter(item, qtype)) return false;
      if (oneMarkNonMcqOnly && !isOneMarkNonMcq(item)) return false;
      if (batch && item.importBatch !== batch) return false;
      if (brCodeOnly && !hasRawBrMarkup(item)) return false;
      if (needsFigure && !needsFigureImage(item)) return false;
      if (possibleSpoilerFigure && !isPossibleSpoilerFigure(item)) return false;
      if (noAnswer && !missingAnswer(item)) return false;
      if (missingMetaOnly && !hasMissingMetadata(item)) return false;
      if (favoritesOnly && !favorites.has(item.id)) return false;
      if (uniqueTaggedOnly && !hasQuestionTag(item, UNIQUE_QUESTION_TAG)) return false;
      if (
        unusedOnly &&
        isQuestionUsedInContext(usedIndex, item, {
          classLevel: realSelectedClasses,
          subject: realSelectedSubjects,
        })
      ) {
        return false;
      }
      if (marks !== "All") {
        if (marks === "5+" ? item.marks < 5 : item.marks !== Number(marks)) return false;
      }
      return true;
    });
    return uniqueOnly ? dedupeUniqueQuestions(list) : list;
  }, [
    shouldShowQuestions,
    scoped,
    searchIndex,
    deferredQuery,
    source,
    year,
    chapter,
    realSelectedClasses,
    realSelectedSubjects,
    topic,
    difficulty,
    qtype,
    oneMarkNonMcqOnly,
    batch,
    marks,
    brCodeOnly,
    needsFigure,
    possibleSpoilerFigure,
    noAnswer,
    missingMetaOnly,
    favoritesOnly,
    uniqueTaggedOnly,
    uniqueOnly,
    unusedOnly,
    favorites,
    usedIndex,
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
      ["possibleSpoilerFigure", "Possible Spoiler Figure"],
      ["noAnswer", "Missing answer"],
      ["missingMetaOnly", "Missing metadata"],
      ["favoritesOnly", "Favorites"],
      ["uniqueTaggedOnly", "Unique tagged"],
      ["oneMarkNonMcqOnly", "1M Non-MCQ"],
      ["includeDeletedSyllabus", "Include Deleted Syllabus"],
      ["uniqueOnly", "Hide duplicates"],
      ["unusedOnly", "Unused only"],
    ];
    return labels
      .filter(([k]) => {
        const val = f[k];
        return Array.isArray(val) ? val.length > 0 : val !== DEFAULT_FILTERS[k];
      })
      .map(([, l]) => l);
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
  const selectedTargets = useMemo(
    () => (selected.length ? questions.filter((q) => selectedSet.has(q.id)) : []),
    [questions, selected.length, selectedSet],
  );
  const selectedMissingSolutions = useMemo(() => questionsMissingSolution(selectedTargets), [selectedTargets]);
  const filteredMissingSolutions = useMemo(() => questionsMissingSolution(filtered), [filtered]);

  const bulkTopicQuickOptions = useMemo(() => {
    if (!selectedTargets.length) return [];
    const seen = new Map<string, string>();
    const addTopicOpt = (t: string) => {
      const clean = t.trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    };
    for (const t of topics) addTopicOpt(t);
    for (const q of selectedTargets) {
      for (const t of topicList(q.topic)) addTopicOpt(t);
      const effBoard = q.board || (board === "All" ? "CBSE" : board);
      const effClass = q.classLevel || formatClassList(realSelectedClasses);
      const effSubject = q.subject || formatSubjectList(realSelectedSubjects);
      if (effClass && effSubject) {
        const chList = chaptersFor(effBoard, effClass, effSubject, custom);
        const matched = q.chapter.trim() ? matchChapter(q.chapter, null, chList) : null;
        const sourceChapters = matched ? [matched] : chList;
        for (const ch of sourceChapters) {
          for (const t of ch.topics) addTopicOpt(t);
        }
      }
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  }, [selectedTargets, topics, board, realSelectedClasses, realSelectedSubjects, custom]);

  function handleQuickAddClass(pickedClass: string) {
    if (!selectedTargets.length) return;
    const undoPatches = selectedTargets.map((q) => ({ id: q.id, patch: { classLevel: q.classLevel } }));
    const patches = selectedTargets.map((q) => ({
      id: q.id,
      patch: { classLevel: formatClassList([...classList(q.classLevel), pickedClass]) },
    }));
    void bulkPatchQuestions(patches).then((count) => {
      toast.success(`Added class “${pickedClass}” to ${count} question${count === 1 ? "" : "s"}.`, {
        action: { label: "Undo", onClick: () => void bulkPatchQuestions(undoPatches) },
      });
    });
  }

  function handleQuickAddSubject(pickedSubject: string) {
    if (!selectedTargets.length) return;
    const undoPatches = selectedTargets.map((q) => ({ id: q.id, patch: { subject: q.subject } }));
    const patches = selectedTargets.map((q) => ({
      id: q.id,
      patch: { subject: formatSubjectList([...subjectList(q.subject), pickedSubject]) },
    }));
    void bulkPatchQuestions(patches).then((count) => {
      toast.success(`Added subject “${pickedSubject}” to ${count} question${count === 1 ? "" : "s"}.`, {
        action: { label: "Undo", onClick: () => void bulkPatchQuestions(undoPatches) },
      });
    });
  }

  function handleQuickAddTopic(pickedTopic: string) {
    if (!selectedTargets.length) return;
    const undoPatches = selectedTargets.map((q) => ({ id: q.id, patch: { topic: q.topic ?? "" } }));
    const patches = selectedTargets.map((q) => ({
      id: q.id,
      patch: { topic: formatTopicList([...topicList(q.topic), pickedTopic]) },
    }));
    void bulkPatchQuestions(patches).then((count) => {
      toast.success(`Added topic “${pickedTopic}” to ${count} question${count === 1 ? "" : "s"}.`, {
        action: { label: "Undo", onClick: () => void bulkPatchQuestions(undoPatches) },
      });
    });
  }

  const selectedWithQuestionFigureIds = useMemo(
    () =>
      selectedTargets
        .filter((q) => Boolean(q.figureSvg?.trim() || q.diagramDataUrl?.trim() || q.hasDiagram))
        .map((q) => q.id),
    [selectedTargets],
  );

  async function handleBulkMoveToSolution() {
    if (!selectedWithQuestionFigureIds.length || movingFiguresBulk) return;
    setMovingFiguresBulk(true);
    try {
      const { moved } = await moveQuestionFiguresToSolution(selectedWithQuestionFigureIds);
      if (moved > 0) {
        toast.success(
          `Moved ${moved} figure${moved === 1 ? "" : "s"} from Question to Step-by-step Solution.`,
        );
        setSelected((prev) => prev.filter((id) => !selectedWithQuestionFigureIds.includes(id)));
      } else {
        toast.info("None of the selected questions have a question figure to move.");
      }
    } finally {
      setMovingFiguresBulk(false);
    }
  }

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

  async function handleBatchSolveMissing(targets: Question[]) {
    if (batchSolveProgress || batchBusy) return;
    if (!targets.length) {
      toast.info("All target questions already have solutions.");
      return;
    }
    if (!canBatchSolve) {
      toast.error("Sign in as a teacher or school admin to run batch AI solve.");
      return;
    }
    batchSolveAbortRef.current = false;
    setBatchSolveProgress({ done: 0, total: targets.length, solved: 0, failed: 0 });
    try {
      const res = await runBatchSolveQueue(
        targets,
        async (item) => {
          const solution = await runFreeSolve({
            data: {
              content: item.content,
              options: item.options,
              subject: item.subject || "Mathematics",
              classLevel: item.classLevel || "",
              marks: item.marks,
            },
          });
          updateQuestion(item.id, deriveSolvePatch(item, solution));
        },
        {
          isAborted: () => batchSolveAbortRef.current,
          onProgress: (p) => setBatchSolveProgress(p),
        },
      );
      if (res.status === "rate_limited") {
        toast.warning(
          `Solved ${res.solved} of ${res.total}; paused due to Gemini rate/daily limit (${res.remaining} remaining).`,
        );
      } else if (res.status === "stopped") {
        toast.info(
          `Batch solve stopped: saved ${res.solved} solution${res.solved === 1 ? "" : "s"} (${res.remaining} remaining).`,
        );
      } else if (res.status === "key_error") {
        toast.error(res.errorMessage || "Gemini key is not set up or invalid.");
      } else if (res.solved > 0) {
        toast.success(
          `Added ${res.solved} step-by-step solution${res.solved === 1 ? "" : "s"}.${res.failed > 0 ? ` ${res.failed} could not be solved.` : ""}`,
        );
      } else if (res.errorMessage) {
        toast.error(res.errorMessage);
      }
    } finally {
      batchSolveAbortRef.current = false;
      setBatchSolveProgress(null);
    }
  }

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
      const targetIds = new Set(modalAction.ids);
      const targets = questions.filter((q) => targetIds.has(q.id));
      const undoPatches = targets.map((q) => ({
        id: q.id,
        patch: { chapter: q.chapter, chapterKey: q.chapterKey ?? "" },
      }));
      const patches = targets.map((q) => {
        const effBoard = q.board || (board === "All" ? "CBSE" : board);
        const effClass = q.classLevel || formatClassList(realSelectedClasses);
        const effSubject = q.subject || formatSubjectList(realSelectedSubjects);
        const matched =
          effClass && effSubject
            ? matchChapter(value, null, chaptersFor(effBoard, effClass, effSubject, custom))
            : null;
        return {
          id: q.id,
          patch: {
            chapter: matched?.name ?? value.trim(),
            chapterKey: matched?.key ?? "",
          },
        };
      });
      void bulkPatchQuestions(patches).then((count) => {
        toast.success(`Chapter updated on ${count} question${count === 1 ? "" : "s"}.`, {
          action: { label: "Undo", onClick: () => void bulkPatchQuestions(undoPatches) },
        });
      });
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
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground tabular-nums">
            <span>
              {loading
                ? "Loading question bank…"
                : shouldShowQuestions
                  ? `${questions.length} stored · ${filtered.length} matching filters`
                  : `${questions.length} stored · pick a class, chapter, or quick filter below to browse`}
            </span>
            {!loading && syncStatus.syncing && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" />
                Syncing updates…
              </span>
            )}
            {!loading &&
              !syncStatus.syncing &&
              syncStatus.serverTotalCount !== null &&
              syncStatus.serverTotalCount > questions.length && (
                <span className="text-xs text-muted-foreground">
                  (Showing latest {questions.length.toLocaleString()} of{" "}
                  {syncStatus.serverTotalCount.toLocaleString()})
                </span>
              )}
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
              void recordImportLog({
                schoolId: school?.id ?? null,
                fileName: file.name || "figure-markdown.md",
                batchType: "SVG Figures",
                classLevel: formatClassList(realSelectedClasses),
                subject: formatSubjectList(realSelectedSubjects),
                addedCount: 0,
                updatedCount: hits.length,
                skippedCount: Math.max(0, found.length - hits.length),
                status: hits.length ? (found.length > hits.length ? "Partial" : "Success") : "Failed",
                notes: "Markdown figure roundtrip import",
              });
              if (hits.length) {
                toast.success(
                  `${hits.length} figures attached${found.length > hits.length ? ` · ${found.length - hits.length} unknown ids skipped` : ""}.`,
                );
              } else {
                toast.error("No diagrams found. Paste an <svg> or ![image](...) under each question id.");
              }
            }}
          />
          <button
            type="button"
            onClick={() => setImportLogsOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            <FileClock className="size-4 text-muted-foreground" /> Import Logs
          </button>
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
              <DropdownMenuItem onSelect={() => setImportLogsOpen(true)}>
                <FileClock className="size-4" /> View Import Logs
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Figures &amp; Syllabus</DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={() => {
                  const selectedSet = new Set(selected);
                  const { items, source } = buildFigListExport(questions, selectedSet);
                  if (!items.length) {
                    toast.error("No questions need a figure.");
                    return;
                  }
                  downloadTextFile(
                    "examforge-fig-list.json",
                    JSON.stringify(items, null, 2),
                    "application/json",
                  );
                  toast.success(
                    source === "selected"
                      ? `Exported ${items.length} selected question${items.length === 1 ? "" : "s"} to examforge-fig-list.json.`
                      : `Exported ${items.length} question${items.length === 1 ? "" : "s"} needing figures to examforge-fig-list.json.`,
                  );
                }}
              >
                <FileDown className="size-4" /> Export Fig List (
                {selected.length > 0 ? `${selected.length} selected` : stats.needsFigureCount})
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setFigImportOpen(true)}>
                <ImageIcon className="size-4" /> Import Fig File
              </DropdownMenuItem>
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
                <FileDown className="size-4" /> Export figure markdown (.md)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => figureInputRef.current?.click()}>
                <Upload className="size-4" /> Import figure markdown (.md)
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
          value={visibleBank.length}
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
          <MultiFacet
            label="Class"
            selected={classLevel}
            onChange={(v) => set({ classLevel: v })}
            options={CLASS_LEVELS}
            missingOption={NO_CLASS}
            counts={stats.classCountMap}
            missingCount={stats.noClassCount}
          />
          <MultiFacet
            label="Subject"
            selected={subject}
            onChange={(v) => set({ subject: v })}
            options={subjectOptions}
            missingOption={NO_SUBJECT}
            counts={stats.subjectCountMap}
            missingCount={stats.noSubjectCount}
          />
          <Facet
            value={chapter}
            onChange={(v) => set({ chapter: v, topic: [] })}
            options={[...chapters, NO_CHAPTER]}
            label="Chapter"
          />
          <MultiFacet
            label="Topic"
            selected={topic}
            onChange={(v) => set({ topic: v })}
            options={topics}
            missingOption={NO_TOPIC}
            counts={topicCountMap}
            missingCount={stats.noTopicCount}
          />
          <Facet value={marks} onChange={(v) => set({ marks: v })} options={["1", "2", "3", "4", "5+"]} label="Marks" />
          <Facet value={year} onChange={(v) => set({ year: v })} options={years} label="Year" />
          <Facet
            value={difficulty}
            onChange={(v) => set({ difficulty: v })}
            options={DIFFICULTIES}
            label="Difficulty"
          />
          <Facet
            value={qtype}
            onChange={(v) => set({ qtype: v })}
            options={[{ value: ONE_MARK_NON_MCQ_FILTER, label: ONE_MARK_NON_MCQ_LABEL }, ...QUESTION_TYPES]}
            label="Type"
          />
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
            onClick={() => set({ oneMarkNonMcqOnly: !oneMarkNonMcqOnly })}
            aria-pressed={oneMarkNonMcqOnly}
            title="1-mark VSA, Assertion-Reasoning, Fill-in-the-Blanks, and True/False (excludes MCQs)"
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
              oneMarkNonMcqOnly
                ? "border-primary bg-primary/10 text-primary"
                : "border-input bg-background hover:bg-muted"
            }`}
          >
            {ONE_MARK_NON_MCQ_LABEL} ({stats.oneMarkNonMcqCount})
          </button>
          {deletedSyllabusUnlocked && (
            <label
              title="Opt-in to include questions tagged DELETED (RD SHARMA) or Deleted(Syllabus) for this session"
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
                includeDeletedSyllabus
                  ? "border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300"
                  : "border-input bg-background hover:bg-muted"
              }`}
            >
              <input
                type="checkbox"
                checked={includeDeletedSyllabus}
                onChange={(e) => set({ includeDeletedSyllabus: e.target.checked })}
              />
              Include Deleted Syllabus ({stats.deletedSyllabusCount})
            </label>
          )}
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
            onClick={() => set({ possibleSpoilerFigure: !possibleSpoilerFigure })}
            aria-pressed={possibleSpoilerFigure}
            title="Questions with a diagram attached whose text asks students to draw, sketch, plot, construct, graph, or shade"
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
              possibleSpoilerFigure
                ? "border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300"
                : stats.possibleSpoilerFigureCount > 0
                  ? "border-amber-500/40 bg-amber-500/5 text-amber-800 hover:bg-amber-500/15 dark:text-amber-300"
                  : "border-input bg-background hover:bg-muted"
            }`}
          >
            <AlertTriangle className="size-3.5" />
            Possible Spoiler Figure ({stats.possibleSpoilerFigureCount})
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
          <button
            type="button"
            onClick={() =>
              set({
                topic: topic.includes(NO_TOPIC)
                  ? topic.filter((t) => t !== NO_TOPIC)
                  : [...topic, NO_TOPIC],
              })
            }
            aria-pressed={topic.includes(NO_TOPIC)}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
              topic.includes(NO_TOPIC)
                ? "border-primary bg-primary/10 text-primary"
                : "border-input bg-background hover:bg-muted"
            }`}
          >
            Missing topic ({stats.noTopicCount})
          </button>
          <button
            type="button"
            onClick={() => set({ chapter: chapter === NO_CHAPTER ? "All" : NO_CHAPTER, topic: [] })}
            aria-pressed={chapter === NO_CHAPTER}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
              chapter === NO_CHAPTER
                ? "border-primary bg-primary/10 text-primary"
                : "border-input bg-background hover:bg-muted"
            }`}
          >
            Missing chapter ({stats.noChapterCount})
          </button>
          {stats.noClassCount > 0 && (
            <button
              type="button"
              onClick={() =>
                set({
                  classLevel: classLevel.includes(NO_CLASS)
                    ? classLevel.filter((c) => c !== NO_CLASS)
                    : [...classLevel, NO_CLASS],
                })
              }
              aria-pressed={classLevel.includes(NO_CLASS)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
                classLevel.includes(NO_CLASS)
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-input bg-background hover:bg-muted"
              }`}
            >
              No class ({stats.noClassCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => set({ missingMetaOnly: !missingMetaOnly })}
            aria-pressed={missingMetaOnly}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
              missingMetaOnly
                ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "border-input bg-background hover:bg-muted"
            }`}
          >
            Missing metadata ({stats.missingMetaCount})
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
          {allowDelete && dupScanDeferred && !dupScanning && (
            <button
              type="button"
              onClick={triggerDupScan}
              className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted"
            >
              <GitMerge className="size-3.5" />
              Scan duplicates
            </button>
          )}
          {allowDelete && dupScanning && (
            <span className="inline-flex items-center gap-1 px-2 py-1 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              Checking duplicates…
            </span>
          )}
        </div>
        {realSelectedClasses.length > 0 && realSelectedSubjects.length > 0 && syllabusChapters.length === 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            No syllabus is configured for {board === "All" ? "" : `${board} `}
            {formatClassList(realSelectedClasses)} {formatSubjectList(realSelectedSubjects)}. Showing chapters found in
            your questions — admins can add the chapter list under Tools → Syllabus chapters.
          </p>
        )}
      </div>

      {selected.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <strong className="tabular-nums">{selected.length} selected</strong>
          {(possibleSpoilerFigure || selectedWithQuestionFigureIds.length > 0) && (
            <button
              type="button"
              disabled={movingFiguresBulk || selectedWithQuestionFigureIds.length === 0}
              onClick={() => void handleBulkMoveToSolution()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-amber-500/50 bg-amber-500/15 px-3 py-2 font-semibold text-amber-900 hover:bg-amber-500/25 disabled:opacity-50 dark:text-amber-200"
            >
              {movingFiguresBulk ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ArrowDownToLine className="size-4" />
              )}
              Move Selected to Solution ({selectedWithQuestionFigureIds.length})
            </button>
          )}
          <select
            defaultValue=""
            aria-label="Assign class to selected"
            onChange={(e) => {
              const picked = e.target.value;
              if (!picked) return;
              if (picked === "__assign__") setAssigningTargets(selectedTargets);
              else handleQuickAddClass(picked);
              e.target.value = "";
            }}
            className={fieldClass}
          >
            <option value="">Assign class…</option>
            {CLASS_LEVELS.map((cls) => (
              <option key={cls} value={cls}>
                + {cls}
              </option>
            ))}
            <option value="__assign__">Multiple / replace classes…</option>
          </select>
          <select
            defaultValue=""
            aria-label="Assign subject to selected"
            onChange={(e) => {
              const picked = e.target.value;
              if (!picked) return;
              if (picked === "__assign__") setAssigningTargets(selectedTargets);
              else handleQuickAddSubject(picked);
              e.target.value = "";
            }}
            className={fieldClass}
          >
            <option value="">Assign subject…</option>
            {subjectOptions.map((s) => (
              <option key={s} value={s}>
                + {s}
              </option>
            ))}
            <option value="__assign__">Multiple / custom subject…</option>
          </select>
          <select
            defaultValue=""
            aria-label="Assign topic to selected"
            onChange={(e) => {
              const picked = e.target.value;
              if (!picked) return;
              if (picked === "__assign__") setAssigningTargets(selectedTargets);
              else handleQuickAddTopic(picked);
              e.target.value = "";
            }}
            className={`${fieldClass} max-w-52`}
          >
            <option value="">Assign topic…</option>
            {bulkTopicQuickOptions.map((t) => (
              <option key={t} value={t}>
                + {t}
              </option>
            ))}
            <option value="__assign__">+ Custom / multiple topics…</option>
          </select>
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
              const allTagged = selectedTargets.every((q) => hasQuestionTag(q, UNIQUE_QUESTION_TAG));
              void bulkPatchQuestions(
                selectedTargets.map((q) => ({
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
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-3 py-2 hover:bg-muted"
          >
            <Gem className="size-4" /> Tag Unique
          </button>
          <button
            onClick={() => setModalAction({ kind: "retagChapter", ids: selected })}
            className="whitespace-nowrap rounded-md border border-input bg-card px-3 py-2 hover:bg-muted"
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
                setAssigningTargets(selectedTargets);
              } else {
                void bulkPatchQuestions(
                  selectedTargets.map((q) => ({
                    id: q.id,
                    patch: { source: formatSourceList([...sourceList(q.source), pickedSource]) },
                  })),
                );
                toast.success(
                  `Added book / source “${pickedSource}” to ${selectedTargets.length} question${selectedTargets.length === 1 ? "" : "s"}.`,
                );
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
            onClick={() => setAssigningTargets(selectedTargets)}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-md border border-primary/40 bg-card px-3 py-2 font-medium text-primary hover:bg-muted"
          >
            <Layers className="size-4" /> Assign class / subject / topic / scope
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
            disabled={batchBusy || Boolean(batchSolveProgress)}
            className="inline-flex items-center gap-2 rounded-md border border-input bg-card px-3 py-2 hover:bg-muted disabled:opacity-60"
          >
            {batchBusy ? <Loader2 className="size-4 animate-spin" /> : <BrainCircuit className="size-4" />}
            AI refine text
          </button>
          {canBatchSolve && selectedMissingSolutions.length > 0 && (
            <button
              type="button"
              onClick={() => void handleBatchSolveMissing(selectedMissingSolutions)}
              disabled={batchBusy || Boolean(batchSolveProgress)}
              className="inline-flex items-center gap-2 rounded-md border border-primary/40 bg-card px-3 py-2 font-medium text-primary hover:bg-muted disabled:opacity-60"
            >
              {batchSolveProgress ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              Solve missing ({selectedMissingSolutions.length})
            </button>
          )}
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
          {canBatchSolve && filteredMissingSolutions.length > 0 && !batchSolveProgress && (
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void handleBatchSolveMissing(filteredMissingSolutions)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/5 px-3 py-1.5 font-medium text-primary hover:bg-primary/10 disabled:opacity-60"
            >
              <Sparkles className="size-4" />
              Solve missing ({filteredMissingSolutions.length})
            </button>
          )}
        </div>
      )}

      {batchSolveProgress && (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/5 px-4 py-3 text-sm"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 text-xs font-medium">
                <span>
                  Solving missing solutions with school Gemini key ({batchSolveProgress.done} /{" "}
                  {batchSolveProgress.total})…
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {batchSolveProgress.solved} saved
                  {batchSolveProgress.failed > 0 ? ` · ${batchSolveProgress.failed} failed` : ""}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-300"
                  style={{
                    width: `${
                      batchSolveProgress.total > 0
                        ? Math.round((batchSolveProgress.done / batchSolveProgress.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              batchSolveAbortRef.current = true;
            }}
            className="inline-flex items-center gap-1 rounded-md border border-destructive/40 bg-card px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/10"
          >
            <X className="size-3.5" /> Stop &amp; keep saved
          </button>
        </div>
      )}

      {loading ? (
        <QuestionBankSkeleton />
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
                    onClick={() => set({ classLevel: [cls] })}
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
                    onClick={() => set({ subject: [sub] })}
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
                onClick={() => set({ oneMarkNonMcqOnly: true })}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium tabular-nums hover:border-primary hover:bg-primary/5"
              >
                {ONE_MARK_NON_MCQ_LABEL} ({stats.oneMarkNonMcqCount})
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
                onClick={() => set({ possibleSpoilerFigure: true })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-sm font-medium tabular-nums text-amber-800 hover:bg-amber-500/15 dark:text-amber-300"
              >
                <AlertTriangle className="size-3.5" />
                Possible Spoiler Figure ({stats.possibleSpoilerFigureCount})
              </button>
              <button
                type="button"
                onClick={() => set({ noAnswer: true })}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium hover:border-primary hover:bg-primary/5"
              >
                Missing answer ({stats.noAnswerCount})
              </button>
              <button
                type="button"
                onClick={() => set({ topic: [NO_TOPIC] })}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium tabular-nums hover:border-primary hover:bg-primary/5"
              >
                Missing topic ({stats.noTopicCount})
              </button>
              <button
                type="button"
                onClick={() => set({ chapter: NO_CHAPTER })}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium tabular-nums hover:border-primary hover:bg-primary/5"
              >
                Missing chapter ({stats.noChapterCount})
              </button>
              <button
                type="button"
                onClick={() => set({ missingMetaOnly: true })}
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-sm font-medium tabular-nums text-amber-800 hover:bg-amber-500/15 dark:text-amber-300"
              >
                Missing metadata ({stats.missingMetaCount})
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
                isUsed={isQuestionUsedInContext(usedIndex, item, {
                  classLevel: realSelectedClasses,
                  subject: realSelectedSubjects,
                })}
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
              classLevel: formatClassList(realSelectedClasses),
              subject: realSelectedSubjects[0] ?? "",
            }}
            onClose={() => setImportOpen(false)}
            onImported={(b) => {
              setF({ ...DEFAULT_FILTERS, batch: b });
              setPage(1);
            }}
          />
        </Suspense>
      )}
      {figImportOpen && (
        <Suspense fallback={null}>
          <ImportFigFileModal questions={questions} onClose={() => setFigImportOpen(false)} />
        </Suspense>
      )}
      {importLogsOpen && (
        <Suspense fallback={null}>
          <ImportLogsDialog onClose={() => setImportLogsOpen(false)} />
        </Suspense>
      )}
      {autoOpen && (
        <Suspense fallback={null}>
          <AutoSelectDialog
            defaults={{
              board,
              classLevel: realSelectedClasses[0] ?? "",
              subject: realSelectedSubjects[0] ?? "",
            }}
            onClose={() => setAutoOpen(false)}
          />
        </Suspense>
      )}
      {chaptersOpen && (
        <ChapterManager
          initial={{
            board: board === "All" ? "CBSE" : board,
            classLevel: realSelectedClasses[0] ?? "Class 10",
            subject: realSelectedSubjects[0] ?? "Mathematics",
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
          extraSubjects={subjectOptions}
          extraTopics={allBankTopics}
          extraSources={sourceOptions}
          existingYears={years.filter((y) => y !== NO_YEAR)}
          onClose={() => setEditing(null)}
        />
      )}
      {assigningTargets && (
        <AssignScopeDialog
          targets={assigningTargets}
          extraBoards={boardOptions}
          extraSubjects={subjectOptions}
          extraTopics={allBankTopics}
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

function QuestionBankSkeleton() {
  return (
    <div className="grid gap-4 xl:grid-cols-2" aria-busy="true" aria-label="Loading questions">
      {Array.from({ length: 6 }).map((_, idx) => (
        <div
          key={idx}
          className="flex flex-col rounded-xl border border-border bg-card p-4 shadow-paper"
        >
          <div className="mb-2 flex items-center gap-2">
            <div className="size-4 animate-pulse rounded bg-muted" />
            <div className="h-5 w-16 animate-pulse rounded-full bg-muted" />
            <div className="h-5 w-14 animate-pulse rounded-full bg-muted" />
            <div className="h-5 w-24 animate-pulse rounded-full bg-muted" />
          </div>
          <div className="mb-3 h-3.5 w-2/3 animate-pulse rounded bg-muted/80" />
          <div className="space-y-2">
            <div className="h-4 w-full animate-pulse rounded bg-muted/70" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-muted/70" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-muted/50" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <div className="h-7 w-20 animate-pulse rounded-md bg-muted/70" />
            <div className="h-7 w-28 animate-pulse rounded-md bg-muted/70" />
            <div className="h-7 w-24 animate-pulse rounded-md bg-muted/70" />
          </div>
        </div>
      ))}
    </div>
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
  const hasFigureMedia = Boolean(item.figureSvg?.trim() || item.diagramDataUrl || item.hasDiagram);
  const hasSolutionFigure = Boolean(item.solutionSvg?.trim() || item.solutionFigureUrl?.trim());
  const possibleSpoiler = isPossibleSpoilerFigure(item);
  const isUniqueTagged = hasQuestionTag(item, UNIQUE_QUESTION_TAG);
  const staffCode = formatStaffQuestionId(item);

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
        <span
          title="Staff-only Question ID (hidden from printouts, exports, and slides)"
          className="rounded border border-border bg-muted/80 px-1.5 py-0.5 font-mono text-[11px] font-medium tracking-tight text-muted-foreground"
        >
          {staffCode}
        </span>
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
        {possibleSpoiler && (
          <span
            title="This question asks students to draw/sketch/plot/construct, so the attached figure may spoil the answer."
            className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-800 dark:text-amber-300"
          >
            <AlertTriangle className="size-3" /> Possible spoiler figure
          </span>
        )}
        {isUsed && (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300">
            Used
          </span>
        )}
        <span className={`rounded-full px-2 py-0.5 font-medium ${diffColor[item.difficulty]}`}>{item.difficulty}</span>
        {item.chapter && <span className="rounded-full border border-border px-2 py-0.5">{item.chapter}</span>}
        <span className="rounded-full border border-border bg-card px-2 py-0.5 font-medium text-foreground">
          {formatQuestionTypeLabel(item)}
        </span>
        {isDeletedSyllabusQuestion(item) && (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-800 dark:text-amber-300">
            Deleted syllabus
          </span>
        )}
        {bankDuplicates.has(item.id) && (() => {
          const dup = bankDuplicates.get(item.id)!;
          return (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
              ⚠️ {dup.isExact ? `Duplicate (${dup.similarityPct}%)` : `Similar (${dup.similarityPct}%)`}
            </span>
          );
        })()}
      </div>
      <p className="mb-1.5 text-xs text-muted-foreground">
        {[item.board, item.classLevel, item.subject, item.topic, item.source].filter(Boolean).join(" · ")}
      </p>
      {(item.chapterTags?.length ?? 0) > 0 && (
        <p className="mb-2.5 text-[11px] text-muted-foreground">
          Also in:{" "}
          {item.chapterTags!
            .map((t) => `${t.classLevel} · ${t.subject} · ${t.chapter}`)
            .join("  |  ")}
        </p>
      )}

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
      {item.figureSvg?.trim() || item.diagramDataUrl ? (
        <QuestionFigure
          figureSvg={item.figureSvg}
          diagramDataUrl={item.diagramDataUrl}
          alt={item.figureDescription || "Generated question diagram"}
          className="mt-3 w-full rounded-md border border-border bg-white object-contain"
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
            updateQuestion(item.id, { diagramDataUrl: dataUrl, diagramMimeType: mime, needsFigure: false });
            toast.success("Figure saved with the question.");
          }}
          onRemove={() =>
            updateQuestion(item.id, {
              figureSvg: undefined,
              diagramDataUrl: undefined,
              diagramMimeType: undefined,
            })
          }
          onMoveToSolution={() => {
            void moveQuestionFiguresToSolution([item.id]).then(({ moved }) => {
              if (moved > 0) {
                toast.success("Moved figure to Step-by-step solution.");
              }
            });
          }}
        />
      )}
      {(item.solution?.trim() || hasSolutionFigure) && (
        <details className="mt-3 rounded-md border border-border p-3">
          <summary className="cursor-pointer text-sm font-semibold text-primary">
            Step-by-step solution{hasSolutionFigure ? " (includes figure)" : ""}
          </summary>
          {item.solution?.trim() && <MathText className="mt-2 text-sm">{item.solution}</MathText>}
          {hasSolutionFigure && (
            <div className="mt-2.5 rounded-md border border-border/70 bg-muted/20 p-2">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground">
                <span>Solution figure (hidden from student question)</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void moveSolutionFigureToQuestion(item.id).then((ok) => {
                        if (ok) toast.success("Moved figure back to question.");
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded border border-input bg-card px-2 py-0.5 text-[11px] text-foreground hover:bg-muted"
                  >
                    <ArrowUpFromLine className="size-3" /> Move back to Question
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateQuestion(item.id, { solutionSvg: undefined, solutionFigureUrl: undefined });
                      toast.success("Solution figure removed.");
                    }}
                    className="rounded border border-input bg-card px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    Remove
                  </button>
                </div>
              </div>
              <QuestionFigure
                figureSvg={item.solutionSvg}
                diagramDataUrl={item.solutionFigureUrl}
                alt={item.figureDescription || "Solution diagram"}
                className="w-full rounded-md border border-border bg-white object-contain"
              />
            </div>
          )}
        </details>
      )}

      <div className="mt-4 flex flex-wrap gap-2 text-xs">
        <Action onClick={() => onEdit(item)} icon={Pencil} label="Quick edit" />
        <Action onClick={() => onAssignScope(item)} icon={Layers} label="Class / Subject / Topic / Scope" />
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
  options: readonly (string | { value: string; label: string })[];
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass}>
      <option value="All">{label}: All</option>
      {options.map((o) => {
        const val = typeof o === "string" ? o : o.value;
        const lbl = typeof o === "string" ? o : o.label;
        return (
          <option key={val} value={val}>
            {label}: {lbl}
          </option>
        );
      })}
    </select>
  );
}

function MultiFacet({
  label,
  selected,
  onChange,
  options,
  missingOption,
  counts,
  missingCount,
}: {
  label: string;
  selected: readonly string[];
  onChange: (next: string[]) => void;
  options: readonly string[];
  missingOption?: string | undefined;
  counts?: ReadonlyMap<string, number> | undefined;
  missingCount?: number | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setSearch("");
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const allOptions = useMemo(
    () =>
      Array.from(
        new Set([...options, ...selected.filter((item) => !missingOption || item !== missingOption)]),
      ),
    [options, selected, missingOption],
  );

  const queryNorm = search.trim().toLowerCase();
  const visibleOptions = useMemo(
    () => (queryNorm ? allOptions.filter((o) => o.toLowerCase().includes(queryNorm)) : allOptions),
    [allOptions, queryNorm],
  );
  const showMissing =
    Boolean(missingOption) && (!queryNorm || missingOption!.toLowerCase().includes(queryNorm));

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const triggerText =
    selected.length === 0
      ? `${label}: All`
      : selected.length === 1
        ? `${label}: ${selected[0]}`
        : `${label}: ${selected.length} selected`;

  function toggleValue(val: string) {
    if (selectedSet.has(val)) {
      onChange(selected.filter((x) => x !== val));
    } else {
      onChange([...selected, val]);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          setOpen((v) => {
            if (v) setSearch("");
            return !v;
          });
        }}
        className={`${fieldClass} inline-flex max-w-60 items-center justify-between gap-1.5 whitespace-nowrap ${
          selected.length > 0 ? "border-primary bg-primary/10 text-primary" : ""
        }`}
      >
        <span className="truncate">{triggerText}</span>
        <ChevronDown className={`size-3.5 shrink-0 opacity-70 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          aria-label={label}
          className="absolute left-0 top-full z-40 mt-1.5 w-64 rounded-lg border border-border bg-card p-2 shadow-paper"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 px-1 text-xs">
            <span className="font-semibold text-muted-foreground">
              {selected.length > 0 ? `${selected.length} selected` : `All ${label.toLowerCase()}`}
            </span>
            <div className="flex items-center gap-2">
              {allOptions.length > 0 && selected.length < allOptions.length && (
                <button
                  type="button"
                  onClick={() => onChange(allOptions)}
                  className="font-medium text-primary hover:underline"
                >
                  Select all
                </button>
              )}
              {selected.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="font-medium text-muted-foreground hover:text-foreground hover:underline"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {allOptions.length + (missingOption ? 1 : 0) > 7 && (
            <div className="relative mb-1.5">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Filter ${label.toLowerCase()}…`}
                className="h-7 w-full rounded border border-input bg-background pl-7 pr-6 text-xs outline-none focus:ring-2 focus:ring-ring/40"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          )}

          <div className="max-h-60 space-y-0.5 overflow-auto">
            {visibleOptions.length === 0 && !showMissing ? (
              <p className="px-2 py-3 text-center text-xs text-muted-foreground">No matching {label.toLowerCase()}</p>
            ) : (
              visibleOptions.map((opt) => {
                const checked = selectedSet.has(opt);
                const cnt = counts?.get(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    role="option"
                    aria-selected={checked}
                    onClick={() => toggleValue(opt)}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                      checked ? "bg-primary/10 font-medium text-primary" : "text-foreground hover:bg-muted"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`flex size-3.5 shrink-0 items-center justify-center rounded border ${
                          checked ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background"
                        }`}
                      >
                        {checked && <Check className="size-2.5" />}
                      </span>
                      <span className="truncate">{opt}</span>
                    </span>
                    {cnt !== undefined && (
                      <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{cnt}</span>
                    )}
                  </button>
                );
              })
            )}

            {showMissing && missingOption && (
              <div className={visibleOptions.length > 0 ? "mt-1 border-t border-border pt-1" : ""}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selectedSet.has(missingOption)}
                  onClick={() => toggleValue(missingOption)}
                  className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                    selectedSet.has(missingOption)
                      ? "bg-primary/10 font-medium text-primary"
                      : "text-foreground hover:bg-muted"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={`flex size-3.5 shrink-0 items-center justify-center rounded border ${
                        selectedSet.has(missingOption)
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-background"
                      }`}
                    >
                      {selectedSet.has(missingOption) && <Check className="size-2.5" />}
                    </span>
                    <span className="truncate">{missingOption}</span>
                  </span>
                  {missingCount !== undefined && (
                    <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{missingCount}</span>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const DEFAULT_YEARS = ["2026", "2025", "2024", "2023", "2022", "2021", "2020", "2019", "2018"] as const;

function AssignScopeDialog({
  targets,
  extraBoards,
  extraSubjects,
  extraTopics,
  extraSources,
  existingYears,
  onClose,
}: {
  targets: Question[];
  extraBoards: readonly string[];
  extraSubjects: readonly string[];
  extraTopics: readonly string[];
  extraSources: readonly string[];
  existingYears: readonly string[];
  onClose: () => void;
}) {
  const custom = useCustomChapters();
  const single = targets.length === 1 ? targets[0]! : null;
  const [classMode, setClassMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");
  const [subjectMode, setSubjectMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");
  const [chapterMode, setChapterMode] = useState<"keep" | "set" | "clear">(single ? "set" : "keep");
  const [topicMode, setTopicMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");
  const [boardMode, setBoardMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");
  const [yearMode, setYearMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");
  const [sourceMode, setSourceMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");
  const [chapterTagsMode, setChapterTagsMode] = useState<"keep" | "add" | "replace">(single ? "replace" : "keep");

  const [selectedClasses, setSelectedClasses] = useState<string[]>(() =>
    single ? classList(single.classLevel) : [],
  );
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(() =>
    single ? subjectList(single.subject) : [],
  );
  const [chapterInput, setChapterInput] = useState<string>(() => (single ? single.chapter : ""));
  const [selectedTopics, setSelectedTopics] = useState<string[]>(() => (single ? topicList(single.topic) : []));
  const [selectedBoards, setSelectedBoards] = useState<string[]>(() => (single ? boardList(single.board) : []));
  const [selectedYears, setSelectedYears] = useState<string[]>(() => (single ? yearList(single.year) : []));
  const [selectedSources, setSelectedSources] = useState<string[]>(() => (single ? sourceList(single.source) : []));
  const [chapterTags, setChapterTags] = useState<ChapterTag[]>(() =>
    single ? normalizeChapterTags(single.chapterTags) : [],
  );

  const [customSubject, setCustomSubject] = useState("");
  const [customTopic, setCustomTopic] = useState("");
  const [customBoard, setCustomBoard] = useState("");
  const [customYear, setCustomYear] = useState("");
  const [customSource, setCustomSource] = useState("");
  const [busy, setBusy] = useState(false);

  const allSubjects = useMemo(
    () =>
      Array.from(
        new Set([
          ...SUBJECTS,
          ...extraSubjects,
          ...targets.flatMap((t) => subjectList(t.subject)),
          ...selectedSubjects,
        ]),
      ),
    [extraSubjects, targets, selectedSubjects],
  );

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

  const scopeBoards = useMemo(
    () =>
      selectedBoards.length > 0
        ? selectedBoards
        : Array.from(new Set(targets.flatMap((t) => boardList(t.board)))),
    [selectedBoards, targets],
  );
  const scopeClasses = useMemo(
    () =>
      selectedClasses.length > 0
        ? selectedClasses
        : Array.from(new Set(targets.flatMap((t) => classList(t.classLevel)))),
    [selectedClasses, targets],
  );
  const scopeSubjects = useMemo(
    () =>
      selectedSubjects.length > 0
        ? selectedSubjects
        : Array.from(new Set(targets.flatMap((t) => subjectList(t.subject)))),
    [selectedSubjects, targets],
  );

  const syllabusChapterSuggestions = useMemo(
    () =>
      chaptersFor(
        formatBoardList(scopeBoards) || "CBSE",
        formatClassList(scopeClasses),
        formatSubjectList(scopeSubjects),
        custom,
      ),
    [scopeBoards, scopeClasses, scopeSubjects, custom],
  );

  const chapterDatalistOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...syllabusChapterSuggestions.map((c) => c.name),
          ...targets.map((t) => t.chapter.trim()).filter(Boolean),
        ]),
      ),
    [syllabusChapterSuggestions, targets],
  );

  const topicQuickSuggestions = useMemo(() => {
    const out = new Set<string>();
    const activeChapters =
      chapterMode === "set" && chapterInput.trim()
        ? [chapterInput.trim()]
        : Array.from(new Set(targets.map((t) => t.chapter.trim()).filter(Boolean)));
    for (const chapName of activeChapters) {
      const matched = matchChapter(chapName, null, syllabusChapterSuggestions);
      if (matched) {
        for (const tp of matched.topics) out.add(tp);
      }
    }
    for (const t of targets) {
      for (const tp of topicList(t.topic)) out.add(tp);
    }
    for (const tp of selectedTopics) out.add(tp);
    return Array.from(out);
  }, [chapterMode, chapterInput, targets, syllabusChapterSuggestions, selectedTopics]);

  const topicDatalistOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...topicQuickSuggestions,
          ...syllabusChapterSuggestions.flatMap((c) => c.topics),
          ...extraTopics,
        ]),
      ),
    [topicQuickSuggestions, syllabusChapterSuggestions, extraTopics],
  );

  function toggleClass(cls: string) {
    setSelectedClasses((prev) => (prev.includes(cls) ? prev.filter((x) => x !== cls) : [...prev, cls]));
    if (!single && classMode === "keep") setClassMode("add");
  }

  function toggleSubject(sub: string) {
    setSelectedSubjects((prev) => (prev.includes(sub) ? prev.filter((x) => x !== sub) : [...prev, sub]));
    if (!single && subjectMode === "keep") setSubjectMode("add");
  }

  function toggleTopic(tp: string) {
    setSelectedTopics((prev) => (prev.includes(tp) ? prev.filter((x) => x !== tp) : [...prev, tp]));
    if (!single && topicMode === "keep") setTopicMode("add");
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

  function addCustomSubjects() {
    const parsed = subjectList(customSubject);
    if (!parsed.length) return;
    setSelectedSubjects((prev) => subjectList([...prev, ...parsed].join(", ")));
    if (!single && subjectMode === "keep") setSubjectMode("add");
    setCustomSubject("");
  }

  function addCustomTopics() {
    const parsed = topicList(customTopic);
    if (!parsed.length) return;
    setSelectedTopics((prev) => topicList([...prev, ...parsed].join("; ")));
    if (!single && topicMode === "keep") setTopicMode("add");
    setCustomTopic("");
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
    const nextSelectedSubjects = customSubject.trim()
      ? subjectList([...selectedSubjects, ...subjectList(customSubject)].join(", "))
      : selectedSubjects;
    const effectiveSubjectMode = !single && subjectMode === "keep" && customSubject.trim() ? "add" : subjectMode;

    const nextSelectedTopics = customTopic.trim()
      ? topicList([...selectedTopics, ...topicList(customTopic)].join("; "))
      : selectedTopics;
    const effectiveTopicMode = !single && topicMode === "keep" && customTopic.trim() ? "add" : topicMode;

    const nextSelectedBoards = customBoard.trim()
      ? boardList([...selectedBoards, customBoard.trim()].join(", "))
      : selectedBoards;
    const effectiveBoardMode = !single && boardMode === "keep" && customBoard.trim() ? "add" : boardMode;

    const nextSelectedYears = customYear.trim()
      ? yearList([...selectedYears, ...yearList(customYear)].join(", "))
      : selectedYears;
    const effectiveYearMode = !single && yearMode === "keep" && customYear.trim() ? "add" : yearMode;

    const nextSelectedSources = customSource.trim()
      ? sourceList([...selectedSources, ...sourceList(customSource)].join(", "))
      : selectedSources;
    const effectiveSourceMode = !single && sourceMode === "keep" && customSource.trim() ? "add" : sourceMode;

    if (classMode !== "keep" && selectedClasses.length === 0) {
      toast.error("Select at least one class or choose No change.");
      return;
    }
    if (effectiveSubjectMode !== "keep" && nextSelectedSubjects.length === 0) {
      toast.error("Select at least one subject or choose No change.");
      return;
    }
    if (chapterMode === "set" && !chapterInput.trim()) {
      toast.error("Enter a chapter name or choose No change.");
      return;
    }
    if (effectiveTopicMode === "add" && nextSelectedTopics.length === 0) {
      toast.error("Select or enter at least one topic to add, or choose No change.");
      return;
    }
    if (effectiveBoardMode !== "keep" && nextSelectedBoards.length === 0) {
      toast.error("Select at least one course/board or choose No change.");
      return;
    }
    if (effectiveYearMode === "add" && nextSelectedYears.length === 0) {
      toast.error("Select at least one year to add or choose No change.");
      return;
    }
    if (effectiveSourceMode === "add" && nextSelectedSources.length === 0) {
      toast.error("Select or enter at least one book/source to add, or choose No change.");
      return;
    }
    if (chapterTagsMode === "add" && chapterTags.length === 0) {
      toast.error("Add at least one extra chapter tag or choose No change.");
      return;
    }
    if (
      classMode === "keep" &&
      effectiveSubjectMode === "keep" &&
      chapterMode === "keep" &&
      effectiveTopicMode === "keep" &&
      effectiveBoardMode === "keep" &&
      effectiveYearMode === "keep" &&
      effectiveSourceMode === "keep" &&
      chapterTagsMode === "keep"
    ) {
      onClose();
      return;
    }

    setBusy(true);
    try {
      const undoPatches: Array<{ id: string; patch: Partial<Question> }> = [];
      const patches: Array<{ id: string; patch: Partial<Question> }> = [];

      for (const q of targets) {
        const patch: Partial<Question> = {};
        const nextClass =
          classMode === "keep"
            ? q.classLevel
            : classMode === "replace"
              ? formatClassList(selectedClasses)
              : formatClassList([...classList(q.classLevel), ...selectedClasses]);
        if (classMode !== "keep") patch.classLevel = nextClass;

        const nextSubject =
          effectiveSubjectMode === "keep"
            ? q.subject
            : effectiveSubjectMode === "replace"
              ? formatSubjectList(nextSelectedSubjects)
              : formatSubjectList([...subjectList(q.subject), ...nextSelectedSubjects]);
        if (effectiveSubjectMode !== "keep") patch.subject = nextSubject;

        const nextBoard =
          effectiveBoardMode === "keep"
            ? q.board
            : effectiveBoardMode === "replace"
              ? formatBoardList(nextSelectedBoards)
              : formatBoardList([...boardList(q.board), ...nextSelectedBoards]);
        if (effectiveBoardMode !== "keep") patch.board = nextBoard;

        if (chapterMode === "clear") {
          patch.chapter = "";
          patch.chapterKey = "";
        } else if (chapterMode === "set") {
          const cleanChap = chapterInput.trim();
          const matched = matchChapter(cleanChap, null, chaptersFor(nextBoard || "CBSE", nextClass, nextSubject, custom));
          patch.chapter = matched?.name ?? cleanChap;
          patch.chapterKey = matched?.key ?? "";
        } else if (
          (classMode !== "keep" || effectiveSubjectMode !== "keep" || effectiveBoardMode !== "keep") &&
          q.chapter.trim()
        ) {
          const matched = matchChapter(
            q.chapter,
            null,
            chaptersFor(nextBoard || "CBSE", nextClass, nextSubject, custom),
          );
          if (matched && matched.key !== (q.chapterKey ?? "")) {
            patch.chapterKey = matched.key;
          }
        }

        if (effectiveTopicMode !== "keep") {
          const nextTopic =
            effectiveTopicMode === "replace"
              ? formatTopicList(nextSelectedTopics)
              : formatTopicList([...topicList(q.topic), ...nextSelectedTopics]);
          patch.topic = nextTopic || undefined;
        }

        if (effectiveYearMode !== "keep") {
          patch.year =
            effectiveYearMode === "replace"
              ? formatYearList(nextSelectedYears)
              : mergeYearLists(q.year, formatYearList(nextSelectedYears));
        }

        if (effectiveSourceMode !== "keep") {
          const nextSource =
            effectiveSourceMode === "replace"
              ? formatSourceList(nextSelectedSources)
              : formatSourceList([...sourceList(q.source), ...nextSelectedSources]);
          patch.source = nextSource || undefined;
        }

        if (chapterTagsMode !== "keep") {
          patch.chapterTags =
            chapterTagsMode === "replace"
              ? normalizeChapterTags(chapterTags)
              : mergeChapterTags(q.chapterTags, chapterTags);
        }

        if (Object.keys(patch).length > 0) {
          const undoPatch: Partial<Question> = {};
          if ("classLevel" in patch) undoPatch.classLevel = q.classLevel;
          if ("subject" in patch) undoPatch.subject = q.subject;
          if ("chapter" in patch) undoPatch.chapter = q.chapter;
          if ("chapterKey" in patch) undoPatch.chapterKey = q.chapterKey ?? "";
          if ("topic" in patch) undoPatch.topic = q.topic;
          if ("board" in patch) undoPatch.board = q.board;
          if ("year" in patch) undoPatch.year = q.year;
          if ("source" in patch) undoPatch.source = q.source;
          if ("chapterTags" in patch) undoPatch.chapterTags = q.chapterTags ?? [];
          undoPatches.push({ id: q.id, patch: undoPatch });
          patches.push({ id: q.id, patch });
        }
      }

      const count = await bulkPatchQuestions(patches);
      onClose();
      toast.success(
        `Updated metadata on ${count} question${count === 1 ? "" : "s"}.`,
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
      aria-label="Assign classes, subjects, chapters, topics and scope"
    >
      <div className="max-h-[88vh] w-full max-w-2xl overflow-auto rounded-xl border border-border bg-card p-5 shadow-paper">
        <h2 className="font-display text-lg font-bold">
          Assign classes, subjects, chapters, topics &amp; scope ({targets.length}{" "}
          {targets.length === 1 ? "question" : "questions"})
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Questions can belong to multiple classes, subjects, topics, exams, years, and books and will match every
          assigned filter.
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
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Subjects</span>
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
                      onClick={() => setSubjectMode(m)}
                      className={`rounded px-2 py-1 font-medium transition-colors ${
                        subjectMode === m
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
              {allSubjects.map((sub) => {
                const active = selectedSubjects.includes(sub);
                return (
                  <button
                    key={sub}
                    type="button"
                    onClick={() => toggleSubject(sub)}
                    aria-pressed={active}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {sub}
                  </button>
                );
              })}
            </div>
            <form
              className="mt-2.5 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                addCustomSubjects();
              }}
            >
              <input
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                placeholder="Add custom subject (e.g. Applied Mathematics)…"
                className={`${fieldClass} h-8 flex-1 px-2.5 py-1 text-xs`}
              />
              <button
                type="submit"
                disabled={!customSubject.trim()}
                className="h-8 rounded-md border border-input px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                Add subject
              </button>
            </form>
          </section>

          <section className="rounded-lg border border-border p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Chapter</span>
              <div className="flex gap-1 text-xs">
                {(
                  single
                    ? ([
                        ["set", "Set chapter"],
                        ["clear", "Clear chapter"],
                      ] as const)
                    : ([
                        ["keep", "No change"],
                        ["set", "Set chapter"],
                        ["clear", "Clear chapter"],
                      ] as const)
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setChapterMode(m)}
                    className={`rounded px-2 py-1 font-medium transition-colors ${
                      chapterMode === m
                        ? "bg-primary text-primary-foreground"
                        : "border border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {chapterMode !== "clear" && (
              <div>
                <input
                  list="assign-chapter-suggestions"
                  value={chapterInput}
                  onChange={(e) => {
                    setChapterInput(e.target.value);
                    if (!single && chapterMode === "keep" && e.target.value.trim()) {
                      setChapterMode("set");
                    }
                  }}
                  placeholder="Type or choose a syllabus chapter…"
                  className={`${fieldClass} h-8 w-full px-2.5 py-1 text-xs`}
                />
                <datalist id="assign-chapter-suggestions">
                  {chapterDatalistOptions.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-border p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Topics</span>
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
                      onClick={() => setTopicMode(m)}
                      className={`rounded px-2 py-1 font-medium transition-colors ${
                        topicMode === m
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
            {topicQuickSuggestions.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {topicQuickSuggestions.map((tp) => {
                  const active = selectedTopics.includes(tp);
                  return (
                    <button
                      key={tp}
                      type="button"
                      onClick={() => toggleTopic(tp)}
                      aria-pressed={active}
                      className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-input bg-background hover:bg-muted"
                      }`}
                    >
                      {tp}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Pick a chapter above for syllabus topic suggestions, or add custom topic(s) below.
              </p>
            )}
            <form
              className="mt-2.5 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                addCustomTopics();
              }}
            >
              <input
                list="assign-topic-suggestions"
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                placeholder="Add topic(s), separated by ; for multiple…"
                className={`${fieldClass} h-8 flex-1 px-2.5 py-1 text-xs`}
              />
              <datalist id="assign-topic-suggestions">
                {topicDatalistOptions.map((tp) => (
                  <option key={tp} value={tp} />
                ))}
              </datalist>
              <button
                type="submit"
                disabled={!customTopic.trim()}
                className="h-8 rounded-md border border-input px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
              >
                Add topic
              </button>
            </form>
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

          <section className="rounded-lg border border-border p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Additional Chapter Tags (Cross-Grade / Multi-Chapter)
              </span>
              {!single && (
                <div className="flex gap-1 text-xs">
                  {(
                    [
                      ["keep", "No change"],
                      ["add", "Add tags"],
                      ["replace", "Replace existing"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setChapterTagsMode(m)}
                      className={`rounded px-2 py-1 font-medium transition-colors ${
                        chapterTagsMode === m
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
            <ChapterTagsEditor
              tags={chapterTags}
              onChange={(next) => {
                setChapterTags(next);
                if (!single && chapterTagsMode === "keep" && next.length > 0) setChapterTagsMode("add");
              }}
              defaultBoard={formatBoardList(scopeBoards) || "CBSE"}
              defaultClass={scopeClasses[0] || "Class 11"}
              defaultSubject={scopeSubjects[0] || "Mathematics"}
              extraSubjects={allSubjects}
            />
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
  extraSubjects,
  extraTopics,
  extraSources,
  existingYears,
  onClose,
}: {
  question: Question;
  extraBoards: readonly string[];
  extraSubjects: readonly string[];
  extraTopics: readonly string[];
  extraSources: readonly string[];
  existingYears: readonly string[];
  onClose: () => void;
}) {
  const custom = useCustomChapters();
  const [draft, setDraft] = useState<Question>(() => ({
    ...question,
    questionType: normalizeQuestionType(question.questionType, question.marks, question.options),
  }));
  const [selectedClasses, setSelectedClasses] = useState<string[]>(() => classList(question.classLevel));
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(() => subjectList(question.subject));
  const [selectedTopics, setSelectedTopics] = useState<string[]>(() => topicList(question.topic));
  const [selectedBoards, setSelectedBoards] = useState<string[]>(() => boardList(question.board));
  const [selectedYears, setSelectedYears] = useState<string[]>(() => yearList(question.year));
  const [selectedSources, setSelectedSources] = useState<string[]>(() => sourceList(question.source));
  const [chapterTags, setChapterTags] = useState<ChapterTag[]>(() => normalizeChapterTags(question.chapterTags));
  const [customSubject, setCustomSubject] = useState("");
  const [customTopic, setCustomTopic] = useState("");
  const [customBoard, setCustomBoard] = useState("");
  const [customYear, setCustomYear] = useState("");
  const [customSource, setCustomSource] = useState("");

  const allSubjects = useMemo(
    () => Array.from(new Set([...SUBJECTS, ...extraSubjects, ...selectedSubjects])),
    [extraSubjects, selectedSubjects],
  );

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
        formatSubjectList(selectedSubjects) || draft.subject,
        custom,
      ),
    [selectedBoards, selectedClasses, selectedSubjects, draft.board, draft.classLevel, draft.subject, custom],
  );

  const topicSuggestions = useMemo(() => {
    const ch =
      matchChapter(draft.chapter, null, chapterSuggestions) ??
      chapterSuggestions.find((c) => c.name === draft.chapter);
    return Array.from(new Set([...(ch?.topics ?? []), ...selectedTopics]));
  }, [chapterSuggestions, draft.chapter, selectedTopics]);

  const allTopicDatalist = useMemo(
    () =>
      Array.from(
        new Set([...topicSuggestions, ...chapterSuggestions.flatMap((c) => c.topics), ...extraTopics]),
      ),
    [topicSuggestions, chapterSuggestions, extraTopics],
  );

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
              Subjects (select one or more, or add custom)
            </p>
            <div className="flex flex-wrap gap-1">
              {allSubjects.map((sub) => {
                const active = selectedSubjects.includes(sub);
                return (
                  <button
                    key={sub}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setSelectedSubjects((prev) =>
                        prev.includes(sub) ? prev.filter((x) => x !== sub) : [...prev, sub],
                      )
                    }
                    className={`rounded border px-2 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background hover:bg-muted"
                    }`}
                  >
                    {sub}
                  </button>
                );
              })}
              <input
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customSubject.trim()) {
                    e.preventDefault();
                    const parsed = subjectList(customSubject);
                    if (parsed.length) setSelectedSubjects((prev) => subjectList([...prev, ...parsed].join(", ")));
                    setCustomSubject("");
                  }
                }}
                placeholder="+ Custom subject"
                className="h-7 w-32 rounded border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
              />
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

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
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
          <input
            type="number"
            min={1}
            value={draft.marks}
            onChange={(e) => setDraft({ ...draft, marks: Math.max(1, Number(e.target.value) || 1) })}
            className={`${fieldClass} w-full`}
          />
          <select
            aria-label="Question type"
            value={draft.questionType}
            onChange={(e) => setDraft({ ...draft, questionType: e.target.value as QuestionType })}
            className={`${fieldClass} w-full`}
          >
            {QUESTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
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

        <div className="mt-3 rounded-lg border border-border p-3">
          <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
            Topics (select one or more, or add custom)
          </p>
          <div className="flex flex-wrap gap-1">
            {topicSuggestions.map((tp) => {
              const active = selectedTopics.includes(tp);
              return (
                <button
                  key={tp}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setSelectedTopics((prev) => (prev.includes(tp) ? prev.filter((x) => x !== tp) : [...prev, tp]))
                  }
                  className={`rounded border px-2 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-input bg-background hover:bg-muted"
                  }`}
                >
                  {tp}
                </button>
              );
            })}
            <input
              list="edit-topic-suggestions"
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && customTopic.trim()) {
                  e.preventDefault();
                  const parsed = topicList(customTopic);
                  if (parsed.length) setSelectedTopics((prev) => topicList([...prev, ...parsed].join("; ")));
                  setCustomTopic("");
                }
              }}
              placeholder="+ Custom topic (use ; for multiple)"
              className="h-7 min-w-44 flex-1 rounded border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
            />
            <datalist id="edit-topic-suggestions">
              {allTopicDatalist.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="mt-3">
          <ChapterTagsEditor
            tags={chapterTags}
            onChange={setChapterTags}
            defaultBoard={formatBoardList(selectedBoards) || draft.board || "CBSE"}
            defaultClass={selectedClasses[0] || draft.classLevel || "Class 11"}
            defaultSubject={selectedSubjects[0] || draft.subject || "Mathematics"}
            extraSubjects={allSubjects}
          />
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
              const nextSubjects = customSubject.trim()
                ? subjectList([...selectedSubjects, ...subjectList(customSubject)].join(", "))
                : selectedSubjects;
              if (!nextSubjects.length) {
                toast.error("Select at least one subject.");
                return;
              }
              if (!selectedBoards.length) {
                toast.error("Select at least one course or board.");
                return;
              }
              const nextClass = formatClassList(selectedClasses);
              const nextSubject = formatSubjectList(nextSubjects);
              const nextBoard = formatBoardList(selectedBoards);
              const nextTopics = customTopic.trim()
                ? topicList([...selectedTopics, ...topicList(customTopic)].join("; "))
                : selectedTopics;
              const nextYears = customYear.trim()
                ? yearList([...selectedYears, ...yearList(customYear)].join(", "))
                : selectedYears;
              const nextSources = customSource.trim()
                ? sourceList([...selectedSources, ...sourceList(customSource)].join(", "))
                : selectedSources;
              const matched = matchChapter(
                draft.chapter,
                null,
                chaptersFor(nextBoard, nextClass, nextSubject, custom),
              );
              updateQuestion(question.id, {
                ...draft,
                classLevel: nextClass,
                subject: nextSubject,
                topic: formatTopicList(nextTopics) || undefined,
                board: nextBoard,
                year: formatYearList(nextYears),
                source: formatSourceList(nextSources) || undefined,
                chapter: matched?.name ?? draft.chapter,
                chapterKey: matched?.key ?? "",
                chapterTags: normalizeChapterTags(chapterTags),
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
  onMoveToSolution,
}: {
  hasImage: boolean;
  onImage: (dataUrl: string, mime: string) => void;
  onRemove: () => void;
  onMoveToSolution?: () => void;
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
        <button type="button" onClick={onRemove} className="rounded-md border border-input px-2 py-1 hover:bg-muted">
          Remove image
        </button>
      )}
      {hasImage && onMoveToSolution && (
        <button
          type="button"
          onClick={onMoveToSolution}
          className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 font-medium text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
        >
          <ArrowDownToLine className="size-3" />
          Move figure to Solution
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
