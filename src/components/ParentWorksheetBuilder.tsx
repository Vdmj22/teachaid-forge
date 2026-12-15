import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BookOpenCheck, Download, FilePlus, Info, KeyRound, Loader2, Printer, Sparkles } from "lucide-react";
import { MathText } from "@/components/MathText";
import { QuestionFigure } from "@/components/QuestionFigure";
import { supabase } from "@/integrations/supabase/client";
import { toPngDataUrl } from "@/lib/diagram";
import { exportDocx } from "@/lib/export.functions";
import { resolveQuestionFigureUrl } from "@/lib/figure-roundtrip";
import {
  bucketParentQuestions,
  buildParentWorksheetConfig,
  filterParentEligibleBank,
  generateFreshParentSeed,
  PARENT_DEFAULT_INSTITUTION,
  PARENT_DEFAULT_WATERMARK,
  parentAssignedClassList,
} from "@/lib/parent-portal";
import { autoSelect, formatMcqOption, mcqAnswerIndex, orderSectionA, scaleDistribution } from "@/lib/qbank";
import { useSchool } from "@/lib/school";
import {
  clearWorksheet,
  ensureDiagramsLoaded,
  getQuestions,
  useQuestions,
  useQuestionsLoading,
} from "@/lib/store";
import { chaptersFor, useCustomChapters } from "@/lib/syllabus";
import { SECTION_KEYS, SECTION_META, subjectList, type PaperConfig, type Question, type SectionKey } from "@/lib/types";
import { notifySavedPapersChanged, useUsedQuestionIds } from "@/lib/used-questions";

const MARK_PRESETS = [20, 25, 30, 40, 50];
const MARK_VALUES = [1, 2, 3, 4, 5];

interface GeneratedWorksheet {
  config: PaperConfig;
  sections: Record<SectionKey, Question[]>;
  totalMarks: number;
  totalQuestions: number;
  saved: boolean;
}

/**
 * Simplified, view-once Practice Worksheet generator for Parents.
 * - Locked to admin-assigned class, board, child name, and branding.
 * - Never displays teacher/admin saved papers or manual bank browsing.
 * - Freshly randomized, immutable once generated, auto-saved, and cleared on refresh/login.
 */
export function ParentWorksheetBuilder() {
  const { school, user, perms, parentProfile } = useSchool();
  const allQuestions = useQuestions();
  const questionsLoading = useQuestionsLoading();
  const customChapters = useCustomChapters();
  const { usedIds: ownUsedIds } = useUsedQuestionIds();
  const runDocx = useServerFn(exportDocx);

  const assignedClass = parentProfile?.assignedClass ?? "";
  const assignedBoard = parentProfile?.assignedBoard ?? "";
  const childName = parentProfile?.childName || user?.email?.split("@")[0] || "Student";
  const signedBy = parentProfile?.signedBy || PARENT_DEFAULT_INSTITUTION;
  const excludeTeacherUsed = parentProfile?.excludeTeacherUsed ?? true;
  const logoDataUrl = school?.logoDataUrl ?? null;

  const classBoardBank = useMemo(
    () => filterParentEligibleBank(allQuestions, { assignedClass, assignedBoard, subjects: [] }),
    [allQuestions, assignedClass, assignedBoard],
  );

  const subjectOptions = useMemo(() => {
    if (perms.subjects.length) return perms.subjects;
    const fromBank = Array.from(new Set(classBoardBank.flatMap((q) => subjectList(q.subject)))).sort();
    return fromBank.length ? fromBank : ["Mathematics"];
  }, [perms.subjects, classBoardBank]);

  const assignedClasses = useMemo(() => parentAssignedClassList(assignedClass), [assignedClass]);
  const [selectedClass, setSelectedClass] = useState(assignedClass);
  const [subject, setSubject] = useState(subjectOptions[0] ?? "Mathematics");
  const [selectedChapters, setSelectedChapters] = useState<string[]>([]);
  const [includePracticed, setIncludePracticed] = useState(false);
  const [dist, setDist] = useState<Record<number, number>>(() => scaleDistribution(30));
  const [teacherUsedIds, setTeacherUsedIds] = useState<Set<string>>(new Set());
  const [generated, setGenerated] = useState<GeneratedWorksheet | null>(null);
  const [view, setView] = useState<"worksheet" | "key">("worksheet");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Ensure parent sessions always open on a clean screen (never restoring previous worksheets from localStorage).
  useEffect(() => {
    clearWorksheet();
  }, []);

  useEffect(() => {
    setSelectedClass(assignedClass);
  }, [assignedClass]);

  const activeClass =
    assignedClasses.length > 1 && selectedClass && assignedClasses.includes(selectedClass)
      ? selectedClass
      : assignedClass;

  useEffect(() => {
    if (!subjectOptions.includes(subject)) setSubject(subjectOptions[0] ?? "Mathematics");
  }, [subjectOptions, subject]);

  // Load unordered teacher/admin-used question IDs only when admin enabled teacher-exclusion for this parent.
  useEffect(() => {
    if (!school?.id || !excludeTeacherUsed) {
      setTeacherUsedIds(new Set());
      return;
    }
    let cancelled = false;
    void supabase
      .rpc("get_teacher_used_question_ids", { _school: school.id })
      .then(({ data }) => {
        if (!cancelled && Array.isArray(data)) setTeacherUsedIds(new Set(data));
      });
    return () => {
      cancelled = true;
    };
  }, [school?.id, excludeTeacherUsed]);

  const scopedBank = useMemo(
    () => filterParentEligibleBank(allQuestions, { assignedClass: activeClass, assignedBoard, subjects: [subject] }),
    [allQuestions, activeClass, assignedBoard, subject],
  );

  const excludedIds = useMemo(() => {
    const merged = new Set<string>();
    if (!includePracticed) {
      for (const id of ownUsedIds) merged.add(id);
    }
    if (excludeTeacherUsed) {
      for (const id of teacherUsedIds) merged.add(id);
    }
    return Array.from(merged);
  }, [ownUsedIds, teacherUsedIds, excludeTeacherUsed, includePracticed]);

  const excludedSet = useMemo(() => new Set(excludedIds), [excludedIds]);

  const chapterOptions = useMemo(() => {
    if (!activeClass || !assignedBoard) return [];
    const syl = chaptersFor(assignedBoard, activeClass, subject, customChapters).map((c) => c.name);
    const fromBank = scopedBank.map((q) => q.chapter).filter(Boolean);
    return [...new Set([...syl, ...fromBank])];
  }, [assignedBoard, activeClass, subject, customChapters, scopedBank]);

  const chapterStats = useMemo(() => {
    const fresh = new Map<string, number>();
    const total = new Map<string, number>();
    for (const q of scopedBank) {
      total.set(q.chapter, (total.get(q.chapter) ?? 0) + 1);
      if (!excludedSet.has(q.id)) {
        fresh.set(q.chapter, (fresh.get(q.chapter) ?? 0) + 1);
      }
    }
    return { fresh, total };
  }, [scopedBank, excludedSet]);

  const totalFreshAvailable = useMemo(
    () => scopedBank.filter((q) => !excludedSet.has(q.id)).length,
    [scopedBank, excludedSet],
  );

  const practicedInScope = useMemo(
    () => scopedBank.filter((q) => ownUsedIds.has(q.id)).length,
    [scopedBank, ownUsedIds],
  );

  const readyChaptersCount = useMemo(
    () => chapterOptions.filter((c) => (chapterStats.fresh.get(c) ?? 0) > 0).length,
    [chapterOptions, chapterStats],
  );

  const practicePct = scopedBank.length > 0 ? Math.round((practicedInScope / scopedBank.length) * 100) : 0;

  useEffect(() => {
    setSelectedChapters((prev) => {
      const next = prev.filter((c) => (chapterStats.fresh.get(c) ?? 0) > 0);
      return next.length === prev.length ? prev : next;
    });
  }, [chapterStats]);

  const targetMarks = MARK_VALUES.reduce((sum, m) => sum + m * (dist[m] ?? 0), 0);

  async function handleGenerate() {
    if (!assignedClass || !assignedBoard) {
      toast.error("Your class and board have not been assigned yet. Please contact your school admin.");
      return;
    }
    if (!selectedChapters.length) {
      toast.error("Please select at least one chapter.");
      return;
    }
    if (targetMarks <= 0) {
      toast.error("Please select at least 1 question.");
      return;
    }

    setBusy(true);
    try {
      const seed = generateFreshParentSeed();
      const res = autoSelect(scopedBank, {
        board: assignedBoard,
        classLevel: activeClass,
        subject,
        chapters: selectedChapters,
        topics: [],
        types: [],
        yearFrom: "",
        yearTo: "",
        distribution: dist,
        difficulty: null,
        excludeIds: excludedIds,
        seed,
      });

      if (!res.picked.length) {
        toast.error(
          includePracticed
            ? "No questions are available for the selected chapters yet."
            : "No fresh questions remain for the selected chapters. Try selecting more chapters or enable previously practiced questions.",
        );
        return;
      }

      // Lazily fetch diagrams for the generated questions before displaying or exporting.
      await ensureDiagramsLoaded(res.picked.map((q) => q.id));
      const latestById = new Map(getQuestions().map((q) => [q.id, q]));
      const hydratedPicked = res.picked.map((q) => latestById.get(q.id) ?? q);

      const sectionIds = bucketParentQuestions(hydratedPicked);
      const byId = new Map(hydratedPicked.map((q) => [q.id, q]));
      const sections: Record<SectionKey, Question[]> = {
        A: orderSectionA(sectionIds.A.map((id) => byId.get(id)!).filter(Boolean)),
        B: sectionIds.B.map((id) => byId.get(id)!).filter(Boolean),
        C: sectionIds.C.map((id) => byId.get(id)!).filter(Boolean),
        D: sectionIds.D.map((id) => byId.get(id)!).filter(Boolean),
        E: sectionIds.E.map((id) => byId.get(id)!).filter(Boolean),
      };

      const totalMarks = hydratedPicked.reduce((s, q) => s + q.marks, 0);
      const config = buildParentWorksheetConfig({
        childName,
        classLevel: activeClass,
        board: assignedBoard,
        subject,
        chapters: selectedChapters,
        totalMarks,
        signedBy,
        schoolName: PARENT_DEFAULT_INSTITUTION,
      });

      // Automatically save the generated worksheet (immutable by parent via RLS).
      let saved = false;
      if (school?.id && user?.id) {
        const { error } = await supabase.from("saved_papers").insert({
          school_id: school.id,
          created_by: user.id,
          title: `${childName} · ${config.examTitle}`,
          config: config as never,
          sections: {
            A: sections.A.map((q) => q.id),
            B: sections.B.map((q) => q.id),
            C: sections.C.map((q) => q.id),
            D: sections.D.map((q) => q.id),
            E: sections.E.map((q) => q.id),
          } as never,
        });
        if (error) {
          toast.error(`Worksheet generated, but could not auto-save: ${error.message}`);
        } else {
          saved = true;
          notifySavedPapersChanged();
        }
      }

      setGenerated({
        config,
        sections,
        totalMarks,
        totalQuestions: hydratedPicked.length,
        saved,
      });
      setView("worksheet");
      if (res.warnings.length) {
        toast.info(`Generated ${hydratedPicked.length} questions (${totalMarks} marks).`);
      } else {
        toast.success(`Practice Worksheet ready (${hydratedPicked.length} questions · ${totalMarks} marks) and saved.`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function downloadWord(answerKey: boolean) {
    if (!generated) return;
    setExporting(true);
    try {
      const allIds = SECTION_KEYS.flatMap((k) => generated.sections[k].map((q) => q.id));
      await ensureDiagramsLoaded(allIds);
      const latestById = new Map(getQuestions().map((q) => [q.id, q]));

      let num = 1;
      const sections = await Promise.all(
        SECTION_KEYS.map(async (k) => {
          const items = await Promise.all(
            generated.sections[k].map(async (orig) => {
              const q = latestById.get(orig.id) ?? orig;
              const resolvedFigure = resolveQuestionFigureUrl(q);
              const diagramDataUrl = resolvedFigure ? await toPngDataUrl(resolvedFigure) : undefined;
              const formattedOpts = q.options.map((o, i) => formatMcqOption(o, i));
              const longestOpt = Math.max(0, ...formattedOpts.map((o) => o.length));
              const perRow = longestOpt <= 22 ? 4 : longestOpt <= 50 ? 2 : 1;
              const optLines: string[] = [];
              for (let i = 0; i < formattedOpts.length; i += perRow) {
                optLines.push(formattedOpts.slice(i, i + perRow).join("\t\t"));
              }
              return {
                number: num++,
                content: [q.content, ...optLines].join("\n"),
                marks: q.marks,
                ...(diagramDataUrl ? { diagramDataUrl } : {}),
                answer: q.answer ?? "",
                solution: q.solution ?? "",
              };
            }),
          );
          return {
            heading: `${SECTION_META[k].title} (${SECTION_META[k].hint})`,
            questions: items,
          };
        }),
      );
      const nonEmptySections = sections.filter((s) => s.questions.length > 0);

      const { base64, fileName } = await runDocx({
        data: {
          title: generated.config.examTitle,
          school: generated.config.school,
          subject: generated.config.subject,
          classLevel: generated.config.classLevel,
          time: generated.config.time,
          maxMarks: generated.config.maxMarks,
          answerKey,
          showSections: true,
          showMarks: true,
          showTime: true,
          fontFamily: "times",
          fontSize: "standard",
          pageMargin: "standard",
          template: "clean",
          academicYear: "",
          qpCode: "",
          showRollNo: false,
          showPageNumbers: true,
          footerText: generated.config.footerText ?? "",
          instructions: generated.config.instructions,
          sections: nonEmptySections,
        },
      });
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export Word document.");
    } finally {
      setExporting(false);
    }
  }

  if (!assignedClass || !assignedBoard) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-border bg-card p-6 text-center shadow-paper">
        <h1 className="font-display text-xl font-bold">Practice Worksheet Portal</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your child&apos;s class and board have not been assigned yet. Please contact your school admin at{" "}
          <strong>{PARENT_DEFAULT_INSTITUTION}</strong> to assign your grade.
        </p>
      </div>
    );
  }

  if (!generated) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
          <div className="flex flex-wrap items-center gap-3">
            {logoDataUrl ? (
              <img
                src={logoDataUrl}
                alt={PARENT_DEFAULT_INSTITUTION}
                className="h-12 max-w-36 rounded-md border border-border bg-white object-contain p-1"
              />
            ) : (
              <span className="flex size-11 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <BookOpenCheck className="size-5" />
              </span>
            )}
            <div>
              <h1 className="font-display text-2xl font-bold">Create Practice Worksheet</h1>
              <p className="text-xs text-muted-foreground">
                {PARENT_DEFAULT_INSTITUTION} · {PARENT_DEFAULT_WATERMARK}
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
              <span>
                Student: <strong className="font-semibold text-foreground">{childName}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-semibold text-foreground">{assignedClass}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>{assignedBoard}</span>
              {subjectOptions.length === 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{subject}</span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {assignedClasses.length > 1 && (
                <select
                  aria-label="Class"
                  value={activeClass}
                  onChange={(e) => {
                    setSelectedClass(e.target.value);
                    setSelectedChapters([]);
                  }}
                  className="rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium text-foreground"
                >
                  <option value={assignedClass}>All assigned ({assignedClasses.join(", ")})</option>
                  {assignedClasses.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
              {subjectOptions.length > 1 && (
                <select
                  aria-label="Subject"
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setSelectedChapters([]);
                  }}
                  className="rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium text-foreground"
                >
                  {subjectOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {!questionsLoading && scopedBank.length > 0 && (
            <div className="mt-4 rounded-lg border border-border/80 bg-muted/25 p-3.5">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground">Practice progress</span>
                <span className="tabular-nums text-muted-foreground">
                  <strong className="font-semibold text-foreground">{practicedInScope}</strong> of{" "}
                  {scopedBank.length} practiced ({practicePct}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-300"
                  style={{ width: `${Math.min(100, practicePct)}%` }}
                />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/60 pt-2.5 text-xs">
                <div>
                  <div className="text-[11px] text-muted-foreground">
                    {includePracticed ? "Available now" : "Fresh remaining"}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {totalFreshAvailable}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-muted-foreground">Practiced</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {practicedInScope}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-muted-foreground">Chapters ready</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {readyChaptersCount} / {chapterOptions.length}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {questionsLoading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card p-8 text-sm text-muted-foreground shadow-paper">
            <Loader2 className="size-4 animate-spin text-primary" />
            Loading assigned questions for {activeClass} ({assignedBoard})…
          </div>
        ) : scopedBank.length === 0 ? (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 text-sm shadow-paper">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
              <div className="space-y-1">
                <p className="font-semibold text-foreground">
                  No assigned questions found for {activeClass} ({assignedBoard} · {subject})
                </p>
                <p className="text-xs text-muted-foreground">
                  {allQuestions.length === 0
                    ? "Your school admin may need to add questions for this grade or apply the latest database permission update so parent accounts can read assigned questions."
                    : `Found ${allQuestions.length} school question(s), but none match Class "${activeClass}", Board "${assignedBoard}", and Subject "${subject}". Ask your school admin to check your assigned class, board, or subjects.`}
                </p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold">
              1. Choose chapters / topics ({selectedChapters.length} selected)
            </h2>
            <span className="flex gap-3 text-xs">
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={() =>
                  setSelectedChapters(chapterOptions.filter((c) => (chapterStats.fresh.get(c) ?? 0) > 0))
                }
              >
                Select available
              </button>
              <button
                type="button"
                className="text-muted-foreground hover:underline"
                onClick={() => setSelectedChapters([])}
              >
                Clear
              </button>
            </span>
          </div>

          {ownUsedIds.size > 0 && (
            <label className="mb-2.5 flex cursor-pointer items-center gap-2 rounded-md border border-border/70 bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={includePracticed}
                onChange={(e) => setIncludePracticed(e.target.checked)}
              />
              <span>
                Include previously practiced questions ({ownUsedIds.size} already practiced)
              </span>
            </label>
          )}

          <div className="max-h-60 space-y-1.5 overflow-auto pr-2">
            {chapterOptions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No chapters available yet for {activeClass} ({assignedBoard}).
              </p>
            ) : (
              chapterOptions.map((c) => {
                const count = chapterStats.fresh.get(c) ?? 0;
                const total = chapterStats.total.get(c) ?? 0;
                const exhausted = count === 0;
                const checked = !exhausted && selectedChapters.includes(c);
                const statusLabel = exhausted
                  ? total === 0
                    ? "No questions yet"
                    : !includePracticed
                      ? "All practiced"
                      : "0 available"
                  : `${count} ${includePracticed ? "available" : "fresh"}${total > count ? ` / ${total}` : ""}`;

                return (
                  <label
                    key={c}
                    className={`flex items-center gap-2.5 rounded-md border px-3 py-2 text-sm transition-colors ${
                      exhausted
                        ? "cursor-not-allowed border-border/60 bg-muted/30 opacity-60"
                        : checked
                          ? "cursor-pointer border-primary bg-primary/5"
                          : "cursor-pointer border-border hover:bg-muted/40"
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={exhausted}
                      checked={checked}
                      onChange={(e) =>
                        setSelectedChapters(
                          e.target.checked ? [...selectedChapters, c] : selectedChapters.filter((x) => x !== c),
                        )
                      }
                    />
                    <span className="flex-1">{c}</span>
                    <span
                      className={`text-xs tabular-nums ${
                        exhausted && total > 0 && !includePracticed
                          ? "font-medium text-amber-700 dark:text-amber-400"
                          : "text-muted-foreground"
                      }`}
                    >
                      {statusLabel}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
          <h2 className="mb-3 font-display text-base font-bold">2. Worksheet length ({targetMarks} marks)</h2>
          <div className="mb-3 flex flex-wrap gap-2">
            {MARK_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDist(scaleDistribution(m))}
                className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${
                  targetMarks === m
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border hover:bg-muted"
                }`}
              >
                {m} Marks
              </button>
            ))}
          </div>
          <div className="grid grid-cols-5 gap-2 text-xs">
            {MARK_VALUES.map((m) => (
              <label key={m} className="space-y-1">
                <span className="text-muted-foreground">{m}-mark</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={dist[m] ?? 0}
                  onChange={(e) => setDist({ ...dist, [m]: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                />
              </label>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={busy || questionsLoading || selectedChapters.length === 0 || targetMarks <= 0}
          onClick={() => void handleGenerate()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-base font-semibold text-primary-foreground shadow-paper transition-opacity hover:opacity-95 disabled:opacity-50"
        >
          {busy ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="size-5" />}
          {busy ? "Generating fresh worksheet…" : "Generate Practice Worksheet"}
        </button>
      </div>
    );
  }

  // View-once, read-only generated Practice Worksheet + Answer Key
  let qCounter = 1;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 shadow-paper">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setView("worksheet")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              view === "worksheet" ? "bg-primary text-primary-foreground" : "border border-input hover:bg-muted"
            }`}
          >
            Practice Worksheet
          </button>
          <button
            type="button"
            onClick={() => setView("key")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
              view === "key" ? "bg-primary text-primary-foreground" : "border border-input hover:bg-muted"
            }`}
          >
            <KeyRound className="size-4" /> Answer Key
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              toast.dismiss();
              window.print();
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
          >
            <Printer className="size-4" /> Print / PDF
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void downloadWord(view === "key")}
            className="inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            <Download className="size-4" /> {view === "key" ? "Word Answer Key" : "Word (.docx)"}
          </button>
          <button
            type="button"
            onClick={() => {
              setGenerated(null);
              setSelectedChapters([]);
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            <FilePlus className="size-4" /> Next Worksheet
          </button>
        </div>
      </div>

      <p className="no-print rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
        This Practice Worksheet is <strong>view-once &amp; read-only</strong>
        {generated.saved ? " and has been automatically saved" : ""}. Print or download it now — refreshing or logging in
        again opens a clean screen for your next worksheet.
      </p>

      <div className="print-sheet relative overflow-hidden rounded-xl border border-border bg-white p-8 text-slate-900 shadow-paper">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center opacity-[0.07] print:fixed"
        >
          <span className="-rotate-30 select-none whitespace-nowrap text-3xl font-bold tracking-wider text-slate-900 sm:text-4xl">
            {PARENT_DEFAULT_WATERMARK}
          </span>
        </div>

        <div className="relative z-10">
          <header className="border-b-2 border-slate-800 pb-4 text-center">
            <div className="flex flex-col items-center justify-center gap-2 sm:flex-row">
              {logoDataUrl && (
                <img src={logoDataUrl} alt={PARENT_DEFAULT_INSTITUTION} className="h-12 max-w-36 object-contain" />
              )}
              <div>
                <h1 className="font-display text-xl font-bold uppercase tracking-wide text-slate-900">
                  {generated.config.school}
                </h1>
                <p className="text-sm font-semibold text-slate-700">
                  {view === "key" ? `Answer Key — ${generated.config.examTitle}` : generated.config.examTitle}
                </p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-300 pt-2 text-xs font-medium text-slate-800">
              <span>
                <strong>Student:</strong> {childName}
              </span>
              <span>
                <strong>Class:</strong> {generated.config.classLevel} ({generated.config.board})
              </span>
              <span>
                <strong>Subject:</strong> {generated.config.subject}
              </span>
              <span>
                <strong>Time:</strong> {generated.config.time}
              </span>
              <span>
                <strong>Max. Marks:</strong> {generated.config.maxMarks}
              </span>
            </div>
          </header>

          {view === "worksheet" ? (
            <div className="mt-5 space-y-6">
              {SECTION_KEYS.map((k) => {
                const items = generated.sections[k];
                if (!items.length) return null;
                return (
                  <section key={k} className="space-y-3">
                    <h2 className="border-b border-slate-300 pb-1 text-center text-sm font-bold uppercase tracking-wide text-slate-800">
                      {SECTION_META[k].title} — {SECTION_META[k].hint}
                    </h2>
                    <ol className="space-y-4">
                      {items.map((q) => {
                        const n = qCounter++;
                        return (
                          <li key={q.id} className="print-question flex gap-2 text-sm">
                            <span className="w-7 shrink-0 font-bold">{n}.</span>
                            <div className="min-w-0 flex-1">
                              <MathText>{q.content}</MathText>
                              {q.options.length > 0 && (
                                <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                                  {q.options.map((opt, idx) => (
                                    <MathText key={idx}>{formatMcqOption(opt, idx)}</MathText>
                                  ))}
                                </div>
                              )}
                              {(q.figureSvg?.trim() || q.diagramDataUrl) && (
                                <QuestionFigure
                                  figureSvg={q.figureSvg}
                                  diagramDataUrl={q.diagramDataUrl}
                                  alt={q.figureDescription || "Diagram"}
                                  className="mt-2 max-h-48 object-contain"
                                />
                              )}
                            </div>
                            <span className="shrink-0 font-semibold text-slate-700">[{q.marks}]</span>
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {SECTION_KEYS.flatMap((k) => generated.sections[k]).map((q, idx) => {
                const ansIdx = mcqAnswerIndex(q.answer, q.options);
                const answerDisplay =
                  ansIdx >= 0 ? formatMcqOption(q.options[ansIdx]!, ansIdx) : q.answer?.trim() || "";
                return (
                  <div key={q.id} className="print-question rounded-md border border-slate-200 p-3 text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-bold">Q{idx + 1}.</span>
                      <span className="text-xs font-semibold text-slate-600">
                        [{q.marks} {q.marks === 1 ? "mark" : "marks"}]
                      </span>
                    </div>
                    {answerDisplay && (
                      <div className="mt-1 font-semibold text-emerald-800">
                        Answer: <MathText className="inline">{answerDisplay}</MathText>
                      </div>
                    )}
                    {q.solution?.trim() ? (
                      <div className="mt-1 text-slate-700">
                        <MathText>{q.solution}</MathText>
                      </div>
                    ) : !answerDisplay ? (
                      <p className="mt-1 text-xs italic text-slate-500">Solution not attached for this question.</p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-slate-300 pt-3 text-xs text-slate-700">
            <span>
              <strong>Student:</strong> {childName}
            </span>
            <span>{PARENT_DEFAULT_WATERMARK}</span>
            <span>
              <strong>Signed by:</strong> {signedBy}
            </span>
          </footer>
        </div>
      </div>
    </div>
  );
}
