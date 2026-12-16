import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitMerge,
  Loader2,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { MathText } from "@/components/MathText";
import {
  buildMergedQuestionPatch,
  collectUsedQuestionIds,
  findDuplicateGroups,
  formatMcqOption,
  planGroupMerge,
  type DuplicateGroup,
  type MergeGroupPlan,
} from "@/lib/qbank";
import {
  bulkPatchQuestions,
  deleteQuestions,
  ensureDiagramsLoaded,
  getQuestions,
  getWorksheetSections,
  restoreQuestions,
} from "@/lib/store";
import { formatClassList, classList } from "@/lib/syllabus";
import { boardList, formatBoardList, formatSubjectList, subjectList, type Question } from "@/lib/types";
import { loadUsedQuestionIds } from "@/lib/used-questions";

export interface DuplicateMergeDialogProps {
  questions: Question[];
  schoolId: string | null;
  manualQuestions?: Question[] | null | undefined;
  onMerged?: ((removedIds: string[]) => void) | undefined;
  onClose: () => void;
}

const GROUPS_PER_PAGE = 40;
type ScopeFilter = "all" | "scope-only" | "chapter-marks";

function copyMetaParts(q: Question): string[] {
  const parts: string[] = [];
  if (q.board.trim()) parts.push(q.board.trim());
  if (q.classLevel.trim()) parts.push(q.classLevel.trim());
  if (q.subject.trim()) parts.push(q.subject.trim());
  if (q.year.trim()) parts.push(q.year.trim());
  else parts.push("No year");
  parts.push(`${q.marks}m`);
  if (q.chapter.trim()) parts.push(q.chapter.trim());
  if (q.topic?.trim()) parts.push(q.topic.trim());
  return parts;
}

function copyAssetParts(q: Question): string[] {
  const parts: string[] = [];
  if (q.answer?.trim()) parts.push("Answer");
  if (q.solution?.trim()) parts.push("Solution");
  if (q.diagramDataUrl || q.hasDiagram) parts.push("Diagram");
  return parts;
}

function previewMergedQuestion(
  primary: Question,
  copies: Question[],
  mergeScope: boolean,
): Question {
  const patch = buildMergedQuestionPatch(primary, copies, { mergeScope });
  const mergedHasDiagram =
    Boolean(primary.diagramDataUrl || primary.hasDiagram) ||
    copies.some((c) => Boolean(c.diagramDataUrl || c.hasDiagram));
  return {
    ...primary,
    ...patch,
    hasDiagram: mergedHasDiagram || primary.hasDiagram,
  };
}

function classifyCrossScope(group: DuplicateGroup) {
  const boards = new Set(group.questions.map((q) => formatBoardList(boardList(q.board))));
  const classes = new Set(group.questions.map((q) => formatClassList(classList(q.classLevel))));
  const chapters = new Set(group.questions.map((q) => q.chapter.trim().toLowerCase()));
  const marks = new Set(group.questions.map((q) => q.marks));
  const subjects = new Set(group.questions.map((q) => formatSubjectList(subjectList(q.subject)).toLowerCase()));
  const types = new Set(group.questions.map((q) => q.questionType));
  const diffChapterOrMarks =
    chapters.size > 1 || marks.size > 1 || subjects.size > 1 || types.size > 1;
  const diffScope = boards.size > 1 || classes.size > 1;
  return {
    scopeOnly: diffScope && !diffChapterOrMarks,
    diffChapterOrMarks,
  };
}

function formatUndoSummary(
  mergedGroups: number,
  removedCount: number,
  keptProtectedCount: number,
): string {
  const parts: string[] = [];
  if (mergedGroups > 0) {
    parts.push(`Merged ${mergedGroups} duplicate group${mergedGroups === 1 ? "" : "s"}`);
  }
  if (removedCount > 0) {
    parts.push(`removed ${removedCount} extra cop${removedCount === 1 ? "y" : "ies"}`);
  }
  let msg = parts.length ? `${parts.join(" · ")}.` : "Updated surviving question metadata.";
  if (keptProtectedCount > 0) {
    msg += ` ${keptProtectedCount} cop${keptProtectedCount === 1 ? "y" : "ies"} used in saved papers kept safe.`;
  }
  return msg;
}

export function DuplicateMergeDialog({
  questions,
  schoolId,
  manualQuestions,
  onMerged,
  onClose,
}: DuplicateMergeDialogProps) {
  const isManual = Boolean(manualQuestions && manualQuestions.length >= 2);
  const [protectedIds, setProtectedIds] = useState<ReadonlySet<string> | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"exact" | "cross-scope">("exact");
  const [tabTouched, setTabTouched] = useState(false);
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [primaryByGroup, setPrimaryByGroup] = useState<Record<string, string>>({});
  const [selectedGroups, setSelectedGroups] = useState<Record<string, boolean>>({});
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [confirmMergeAll, setConfirmMergeAll] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [visibleCount, setVisibleCount] = useState(GROUPS_PER_PAGE);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyKey) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busyKey, onClose]);

  useEffect(() => {
    let active = true;
    setCheckError(null);
    void (async () => {
      try {
        const used = await loadUsedQuestionIds(schoolId);
        for (const id of collectUsedQuestionIds([{ sections: getWorksheetSections() }])) {
          used.add(id);
        }
        if (active) setProtectedIds(used);
      } catch (err) {
        if (active) {
          setCheckError(
            err instanceof Error
              ? err.message
              : "Could not verify saved papers. Merge is paused so referenced questions stay safe.",
          );
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [schoolId]);

  const effectiveProtected = useMemo(
    () => protectedIds ?? new Set<string>(),
    [protectedIds],
  );

  const scan = useMemo(
    () => (isManual ? null : findDuplicateGroups(questions, effectiveProtected)),
    [isManual, questions, effectiveProtected],
  );

  useEffect(() => {
    if (!scan || tabTouched) return;
    if (scan.exactGroups.length > 0) setActiveTab("exact");
    else if (scan.crossScopeGroups.length > 0) setActiveTab("cross-scope");
  }, [scan, tabTouched]);

  const crossScopeCounts = useMemo(() => {
    if (!scan) return { scopeOnly: 0, chapterMarks: 0 };
    let scopeOnly = 0;
    let chapterMarks = 0;
    for (const g of scan.crossScopeGroups) {
      const c = classifyCrossScope(g);
      if (c.scopeOnly) scopeOnly++;
      if (c.diffChapterOrMarks) chapterMarks++;
    }
    return { scopeOnly, chapterMarks };
  }, [scan]);

  const manualGroup = useMemo<DuplicateGroup | null>(() => {
    if (!isManual || !manualQuestions) return null;
    const byId = new Map(questions.map((q) => [q.id, q]));
    const live = manualQuestions
      .map((q) => byId.get(q.id) ?? q)
      .filter((q, idx, arr) => arr.findIndex((x) => x.id === q.id) === idx);
    if (live.length < 2) return null;
    const ordered = [...live].sort((a, b) => {
      const aProt = effectiveProtected.has(a.id) ? 1 : 0;
      const bProt = effectiveProtected.has(b.id) ? 1 : 0;
      if (bProt !== aProt) return bProt - aProt;
      return a.createdAt - b.createdAt;
    });
    return {
      key: "manual",
      kind: "cross-scope",
      questions: ordered,
      primaryId: ordered[0]!.id,
      removableIds: ordered.slice(1).filter((q) => !effectiveProtected.has(q.id)).map((q) => q.id),
      protectedIds: ordered.filter((q) => effectiveProtected.has(q.id)).map((q) => q.id),
      differences: [`${ordered.length} selected questions`],
    };
  }, [isManual, manualQuestions, questions, effectiveProtected]);

  const tabGroups = useMemo(() => {
    if (!scan) return [];
    let base = activeTab === "exact" ? scan.exactGroups : scan.crossScopeGroups;
    if (activeTab === "cross-scope" && scopeFilter !== "all") {
      base = base.filter((g) => {
        const c = classifyCrossScope(g);
        return scopeFilter === "scope-only" ? c.scopeOnly : c.diffChapterOrMarks;
      });
    }
    const needle = filterText.trim().toLowerCase();
    if (!needle) return base;
    return base.filter(
      (g) =>
        g.questions.some(
          (q) =>
            q.content.toLowerCase().includes(needle) ||
            q.chapter.toLowerCase().includes(needle) ||
            q.board.toLowerCase().includes(needle) ||
            q.classLevel.toLowerCase().includes(needle) ||
            q.year.toLowerCase().includes(needle),
        ) || g.differences.some((d) => d.toLowerCase().includes(needle)),
    );
  }, [scan, activeTab, scopeFilter, filterText]);

  const selectedInTab = useMemo(
    () => tabGroups.filter((g) => Boolean(selectedGroups[g.key])),
    [tabGroups, selectedGroups],
  );

  const tabRemovableCount = useMemo(
    () => tabGroups.reduce((sum, g) => sum + g.removableIds.length, 0),
    [tabGroups],
  );

  const visibleGroups = useMemo(
    () => tabGroups.slice(0, visibleCount),
    [tabGroups, visibleCount],
  );

  const allVisibleExpanded =
    visibleGroups.length > 0 && visibleGroups.every((g) => Boolean(expandedGroups[g.key]));

  function getPrimaryId(group: DuplicateGroup): string {
    const chosen = primaryByGroup[group.key];
    if (chosen && group.questions.some((q) => q.id === chosen)) return chosen;
    return group.primaryId;
  }

  async function executeMerge(
    groupsToMerge: Array<{ group: DuplicateGroup; mergeScope: boolean }>,
    actionKey: string,
    closeAfter = false,
  ) {
    if (!groupsToMerge.length || busyKey) return;
    setBusyKey(actionKey);
    setConfirmMergeAll(false);
    try {
      const freshProtected = await loadUsedQuestionIds(schoolId);
      for (const id of collectUsedQuestionIds([{ sections: getWorksheetSections() }])) {
        freshProtected.add(id);
      }
      setProtectedIds(freshProtected);

      const involvedIds = Array.from(
        new Set(groupsToMerge.flatMap(({ group }) => group.questions.map((q) => q.id))),
      );
      await ensureDiagramsLoaded(involvedIds);

      const liveById = new Map(getQuestions().map((q) => [q.id, q]));
      const consumedIds = new Set<string>();
      const patches: Array<{ id: string; patch: Partial<Question> }> = [];
      const undoPatches: Array<{ id: string; patch: Partial<Question> }> = [];
      const deleteIds: string[] = [];
      let mergedGroups = 0;
      let keptProtectedCount = 0;

      for (const { group, mergeScope } of groupsToMerge) {
        const liveCopies = group.questions
          .map((q) => liveById.get(q.id))
          .filter((q): q is Question => q !== undefined && !consumedIds.has(q.id));
        if (liveCopies.length < 2) continue;

        const chosenPrimary = getPrimaryId(group);
        const plan: MergeGroupPlan | null = planGroupMerge(
          liveCopies,
          liveCopies.some((q) => q.id === chosenPrimary) ? chosenPrimary : liveCopies[0]!.id,
          freshProtected,
          { mergeScope },
        );
        if (!plan) continue;

        const hasPatch = Object.keys(plan.patch).length > 0;
        if (!hasPatch && plan.deleteIds.length === 0) {
          keptProtectedCount += plan.keptProtectedIds.length;
          continue;
        }

        mergedGroups++;
        keptProtectedCount += plan.keptProtectedIds.length;
        consumedIds.add(plan.primaryId);
        for (const id of plan.deleteIds) {
          consumedIds.add(id);
          deleteIds.push(id);
        }
        if (hasPatch) {
          patches.push({ id: plan.primaryId, patch: plan.patch });
          undoPatches.push({ id: plan.primaryId, patch: plan.undoPatch });
        }
      }

      if (mergedGroups === 0 && deleteIds.length === 0) {
        toast.info(
          keptProtectedCount > 0
            ? "All copies in this group are used in saved papers or the current draft, so none were removed."
            : "Nothing to merge in the selected group.",
        );
        return;
      }

      if (patches.length) {
        await bulkPatchQuestions(patches);
      }
      const removed = deleteIds.length ? deleteQuestions(deleteIds) : [];
      if (removed.length) {
        onMerged?.(removed.map((q) => q.id));
      }

      setSelectedGroups((prev) => {
        const next = { ...prev };
        for (const { group } of groupsToMerge) delete next[group.key];
        return next;
      });

      toast.success(formatUndoSummary(mergedGroups, removed.length, keptProtectedCount), {
        action: {
          label: "Undo",
          onClick: () => {
            if (removed.length) restoreQuestions(removed);
            if (undoPatches.length) void bulkPatchQuestions(undoPatches);
            toast.success("Merge undone.");
          },
        },
      });

      if (closeAfter) onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not complete merge.");
    } finally {
      setBusyKey(null);
    }
  }

  function renderExpandedBody(
    group: DuplicateGroup,
    primary: Question,
    others: Question[],
    mergeScope: boolean,
  ) {
    const mergedPreview = previewMergedQuestion(primary, others, mergeScope);
    const removableCount = others.filter((q) => !effectiveProtected.has(q.id)).length;
    const lockedCount = others.length - removableCount;
    const previewAssets = copyAssetParts(mergedPreview);

    return (
      <div className="border-t border-border bg-background/60">
        <div className="px-4 py-3">
          <div className="line-clamp-4 text-sm leading-relaxed text-foreground">
            <MathText>{primary.content}</MathText>
          </div>
          {primary.options.length > 0 && (
            <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
              {primary.options.map((opt, idx) => (
                <div key={idx} className="truncate">
                  <MathText>{formatMcqOption(opt, idx)}</MathText>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-y border-border bg-muted/35 px-4 py-2 text-xs">
          <span className="font-semibold text-foreground">Merged result: </span>
          <span className="text-muted-foreground">
            {copyMetaParts(mergedPreview).join(" · ")}
            {previewAssets.length > 0 ? ` · Includes ${previewAssets.join(", ")}` : ""}
          </span>
          {lockedCount > 0 && (
            <span className="ml-2 text-amber-700 dark:text-amber-400">
              · {lockedCount} saved-paper cop{lockedCount === 1 ? "y" : "ies"} kept untouched
            </span>
          )}
        </div>

        <div className="divide-y divide-border">
          {group.questions.map((copy) => {
            const isPrimary = copy.id === primary.id;
            const isProtected = effectiveProtected.has(copy.id);
            const assets = copyAssetParts(copy);
            return (
              <label
                key={copy.id}
                className={`flex cursor-pointer items-start justify-between gap-3 px-4 py-2 text-xs transition-colors ${
                  isPrimary ? "bg-primary/[0.04]" : "hover:bg-muted/30"
                }`}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <input
                    type="radio"
                    name={`primary-${group.key}`}
                    checked={isPrimary}
                    onChange={() =>
                      setPrimaryByGroup((prev) => ({ ...prev, [group.key]: copy.id }))
                    }
                    className="mt-0.5 size-3.5 accent-primary"
                  />
                  <div className="min-w-0">
                    <p className="text-foreground">
                      {copyMetaParts(copy).join(" · ")}
                      {assets.length > 0 ? ` · ${assets.join(", ")}` : ""}
                    </p>
                    {isManual && copy.id !== primary.id && copy.content.trim() !== primary.content.trim() && (
                      <p className="mt-1 line-clamp-2 text-muted-foreground">
                        <MathText>{copy.content}</MathText>
                      </p>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  {isPrimary ? (
                    <span className="font-semibold text-primary">Keep</span>
                  ) : isProtected ? (
                    <span className="font-medium text-amber-700 dark:text-amber-400">
                      Used in paper — kept safe
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Merge &amp; remove</span>
                  )}
                </div>
              </label>
            );
          })}
        </div>
      </div>
    );
  }

  function renderCompactGroupRow(group: DuplicateGroup, mergeScope: boolean) {
    const primaryId = getPrimaryId(group);
    const primary = group.questions.find((q) => q.id === primaryId) ?? group.questions[0]!;
    const others = group.questions.filter((q) => q.id !== primary.id);
    const patch = buildMergedQuestionPatch(primary, others, { mergeScope });
    const removableCount = others.filter((q) => !effectiveProtected.has(q.id)).length;
    const canAct = removableCount > 0 || Object.keys(patch).length > 0;
    const isExpanded = Boolean(expandedGroups[group.key]);
    const isRowBusy = busyKey === group.key || busyKey === "all" || busyKey === "selected";

    return (
      <div key={group.key} className="bg-card">
        <div className="flex items-center gap-3 px-4 py-2.5">
          <input
            type="checkbox"
            checked={Boolean(selectedGroups[group.key])}
            onChange={(e) =>
              setSelectedGroups((prev) => ({ ...prev, [group.key]: e.target.checked }))
            }
            aria-label="Select duplicate group for bulk merge"
            className="size-4 shrink-0 accent-primary"
          />

          <button
            type="button"
            onClick={() =>
              setExpandedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
            }
            aria-expanded={isExpanded}
            className="flex min-w-0 flex-1 items-start gap-2 text-left"
          >
            {isExpanded ? (
              <ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <div className="min-w-0 flex-1">
              <div className="line-clamp-1 text-sm font-medium text-foreground">
                <MathText>{primary.content}</MathText>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
                <span className="font-medium text-foreground">{group.questions.length} copies</span>
                {" · "}
                {group.differences.join(" · ")}
                {group.protectedIds.length > 0 ? " · Used in paper" : ""}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!canAct || Boolean(busyKey) || protectedIds === null || Boolean(checkError)}
            onClick={() => void executeMerge([{ group, mergeScope }], group.key)}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
          >
            {isRowBusy ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <GitMerge className="size-3.5" />
            )}
            {removableCount > 0 ? "Merge" : "Sync"}
          </button>
        </div>

        {isExpanded && renderExpandedBody(group, primary, others, mergeScope)}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={isManual ? "Merge selected questions" : "Find and merge duplicate questions"}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busyKey) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-foreground">
              {isManual ? "Merge selected questions" : "Find & merge duplicates"}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {isManual
                ? "Pick the copy to keep. Years, classes, courses, answers, solutions, and diagrams are folded into the surviving question."
                : `Scanned all ${questions.length} questions · Click any row to inspect or change the kept copy, or merge in bulk.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busyKey)}
            aria-label="Close duplicate merge dialog"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="size-4" />
          </button>
        </div>

        {checkError && (
          <div className="flex items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-5 py-2.5 text-xs text-destructive">
            <AlertTriangle className="size-4 shrink-0" />
            <span>{checkError}</span>
          </div>
        )}

        {protectedIds === null && !checkError && (
          <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-5 py-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            <span>Checking saved papers and current worksheet draft…</span>
          </div>
        )}

        {!isManual && scan && (
          <div className="border-b border-border px-5 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
              <div className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setTabTouched(true);
                    setActiveTab("exact");
                    setConfirmMergeAll(false);
                    setVisibleCount(GROUPS_PER_PAGE);
                  }}
                  className={`rounded-md px-3 py-1.5 font-medium tabular-nums transition-colors ${
                    activeTab === "exact"
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Exact duplicates ({scan.exactGroups.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTabTouched(true);
                    setActiveTab("cross-scope");
                    setConfirmMergeAll(false);
                    setVisibleCount(GROUPS_PER_PAGE);
                  }}
                  className={`rounded-md px-3 py-1.5 font-medium tabular-nums transition-colors ${
                    activeTab === "cross-scope"
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Same class &amp; subject ({scan.crossScopeGroups.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedInTab.length > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(busyKey) || protectedIds === null || Boolean(checkError)}
                    onClick={() =>
                      void executeMerge(
                        selectedInTab.map((group) => ({
                          group,
                          mergeScope: activeTab === "cross-scope",
                        })),
                        "selected",
                      )
                    }
                    className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-primary/40 bg-primary/10 px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 disabled:opacity-50 tabular-nums"
                  >
                    {busyKey === "selected" ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <GitMerge className="size-3.5" />
                    )}
                    Merge selected ({selectedInTab.length})
                  </button>
                )}

                {tabGroups.length > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(busyKey) || protectedIds === null || Boolean(checkError)}
                    onClick={() => {
                      if (activeTab === "exact") {
                        void executeMerge(
                          tabGroups.map((group) => ({ group, mergeScope: false })),
                          "all",
                        );
                      } else {
                        setConfirmMergeAll(true);
                      }
                    }}
                    className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 tabular-nums"
                  >
                    {busyKey === "all" ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <GitMerge className="size-3.5" />
                    )}
                    {activeTab === "exact"
                      ? `Merge all exact (${tabRemovableCount})`
                      : `Merge all ${scopeFilter !== "all" || filterText.trim() ? "matching" : ""} (${tabGroups.length})`}
                  </button>
                )}
              </div>
            </div>

            {confirmMergeAll && activeTab === "cross-scope" && tabGroups.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-xs">
                <p className="text-foreground tabular-nums">
                  Merge all <strong>{tabGroups.length}</strong> groups ({tabRemovableCount} extra cop
                  {tabRemovableCount === 1 ? "y" : "ies"} removed)? Courses, classes, years, answers,
                  solutions, and diagrams will be combined into each kept question, with instant Undo.
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmMergeAll(false)}
                    className="inline-flex h-7 items-center rounded-md border border-input bg-card px-2.5 text-xs font-medium hover:bg-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() =>
                      void executeMerge(
                        tabGroups.map((group) => ({ group, mergeScope: true })),
                        "all",
                      )
                    }
                    className="inline-flex h-7 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                  >
                    Confirm merge all
                  </button>
                </div>
              </div>
            )}

            {activeTab === "cross-scope" && scan.crossScopeGroups.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-border py-2 text-xs">
                <span className="mr-1 text-muted-foreground">Filter:</span>
                {(
                  [
                    ["all", `All (${scan.crossScopeGroups.length})`],
                    ["scope-only", `Course / Class only (${crossScopeCounts.scopeOnly})`],
                    ["chapter-marks", `Chapter / Marks differ (${crossScopeCounts.chapterMarks})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setScopeFilter(key);
                      setConfirmMergeAll(false);
                      setVisibleCount(GROUPS_PER_PAGE);
                    }}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
                      scopeFilter === key
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {tabGroups.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-2 text-xs">
                <div className="flex items-center gap-4">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={
                        tabGroups.length > 0 &&
                        tabGroups.every((g) => Boolean(selectedGroups[g.key]))
                      }
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSelectedGroups((prev) => {
                          const next = { ...prev };
                          for (const g of tabGroups) next[g.key] = checked;
                          return next;
                        });
                      }}
                      className="size-3.5 accent-primary"
                    />
                    <span className="tabular-nums">Select all ({tabGroups.length})</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      const nextExpanded = !allVisibleExpanded;
                      setExpandedGroups((prev) => {
                        const next = { ...prev };
                        for (const g of visibleGroups) next[g.key] = nextExpanded;
                        return next;
                      });
                    }}
                    className="text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {allVisibleExpanded ? "Collapse all" : "Expand all"}
                  </button>
                </div>

                {((activeTab === "exact" ? scan.exactGroups.length : scan.crossScopeGroups.length) > 5 ||
                  filterText) && (
                  <div className="relative w-56">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="search"
                      value={filterText}
                      onChange={(e) => {
                        setFilterText(e.target.value);
                        setConfirmMergeAll(false);
                        setVisibleCount(GROUPS_PER_PAGE);
                      }}
                      placeholder="Filter duplicate groups…"
                      className="h-7 w-full rounded-md border border-input bg-background pl-8 pr-2.5 text-xs outline-none focus:ring-2 focus:ring-ring/40"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-3">
          {isManual ? (
            manualGroup ? (
              <div className="overflow-hidden rounded-lg border border-border bg-card">
                {(() => {
                  const primaryId = getPrimaryId(manualGroup);
                  const primary =
                    manualGroup.questions.find((q) => q.id === primaryId) ??
                    manualGroup.questions[0]!;
                  const others = manualGroup.questions.filter((q) => q.id !== primary.id);
                  return renderExpandedBody(manualGroup, primary, others, true);
                })()}
              </div>
            ) : (
              <div className="py-12 text-center text-sm text-muted-foreground">
                Select at least 2 questions to merge.
              </div>
            )
          ) : !scan || (scan.exactGroups.length === 0 && scan.crossScopeGroups.length === 0) ? (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <CheckCircle2 className="mb-3 size-8 text-emerald-600 dark:text-emerald-400" />
              <p className="font-display text-base font-semibold text-foreground">
                No duplicate questions found
              </p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground tabular-nums">
                Checked all {questions.length} questions strictly within each exact Class &amp; Subject scope.
              </p>
            </div>
          ) : tabGroups.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              {filterText.trim() || scopeFilter !== "all"
                ? "No duplicate groups match your current filter."
                : activeTab === "exact"
                  ? "No exact duplicates left. Switch tabs to review copies differing in board, chapter, or marks within the same Class & Subject."
                  : "No same-text questions differ by board, chapter, or marks within the same Class & Subject."}
            </div>
          ) : (
            <>
              <div className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                {visibleGroups.map((group) =>
                  renderCompactGroupRow(group, activeTab === "cross-scope"),
                )}
              </div>
              {tabGroups.length > visibleCount && (
                <div className="pt-3 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + GROUPS_PER_PAGE)}
                    className="inline-flex h-8 items-center rounded-md border border-input bg-background px-4 text-xs font-medium text-foreground hover:bg-muted tabular-nums"
                  >
                    Show more ({tabGroups.length - visibleCount} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/25 px-5 py-3 text-xs">
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <ShieldCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>Every merge supports instant Undo and keeps saved-paper references safe.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={Boolean(busyKey)}
              className="inline-flex h-8 items-center rounded-md border border-input bg-card px-3.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
            >
              {isManual ? "Cancel" : "Done"}
            </button>
            {isManual && manualGroup && (
              <button
                type="button"
                disabled={Boolean(busyKey) || protectedIds === null || Boolean(checkError)}
                onClick={() =>
                  void executeMerge([{ group: manualGroup, mergeScope: true }], "manual", true)
                }
                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {busyKey === "manual" ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <GitMerge className="size-3.5" />
                )}
                Merge into 1 question
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
