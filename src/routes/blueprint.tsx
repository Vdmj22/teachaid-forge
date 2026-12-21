import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  Check,
  FileSpreadsheet,
  FileText,
  Lock,
  Printer,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { CompactAnswerKeyBlock } from "@/components/CompactAnswerKeyBlock";
import { MathText } from "@/components/MathText";
import { QuestionFigure } from "@/components/QuestionFigure";
import { SectionErrorBoundary } from "@/components/ErrorBoundary";
import { buildCompactAnswerKeyEntries } from "@/lib/answer-key-policy";
import {
  DIFFICULTY_PRESETS,
  SECTION_MARKS,
  SECTION_SHORT_LABEL,
  SET_LABELS,
  buildCbseStandard80Rows,
  buildDesignerPayloadFromSet,
  buildUnitTest40Rows,
  buildWorksheet20Rows,
  computeBlueprintAudit,
  computeMatrixAvailability,
  deleteBlueprintPreset,
  emptyCounts,
  findSwapCandidates,
  generateBlueprintSets,
  loadSavedBlueprintPresets,
  rowTotalMarks,
  rowTotalQuestions,
  saveBlueprintPreset,
  type BlueprintConfig,
  type BlueprintMode,
  type BlueprintPreset,
  type BlueprintRow,
  type DifficultyMixKey,
  type GeneratedBlueprintSet,
  type SetLabel,
} from "@/lib/blueprint";
import { useDeletedSyllabusUnlocked } from "@/lib/admin-settings";
import {
  cleanQuestionContent,
  filterChaptersForStrictSubject,
  formatMcqOption,
  formatQuestionTypeLabel,
  isDeletedSyllabusQuestion,
  matchesSubjectFilter,
  questionChaptersInScope,
  questionMatchesScope,
  timeForMarks,
} from "@/lib/qbank";
import { useSchool } from "@/lib/school";
import {
  ensureDiagramsLoaded,
  setActiveWorksheetPaperId,
  setPaperConfig,
  setWorksheetSections,
  useQuestions,
  useWorksheet,
} from "@/lib/store";
import { chaptersFor, useCustomChapters } from "@/lib/syllabus";
import {
  BOARDS,
  CLASS_LEVELS,
  DIFFICULTIES,
  SECTION_BANNER,
  SECTION_KEYS,
  SECTION_META,
  SUBJECTS,
  subjectList,
  type Question,
  type SectionKey,
} from "@/lib/types";
import { useUsedQuestionIds } from "@/lib/used-questions";

export const Route = createFileRoute("/blueprint")({
  head: () => ({
    meta: [
      { title: "Blueprint & Worksheet Generator · ExamForge Studio — Mathematics by Ved Sir" },
      {
        name: "description",
        content:
          "Build chapter-by-section CBSE/ICSE board exam blueprints and practice worksheets with live bank availability, multi-set generation, question lock/swap, and direct Paper Designer handoff.",
      },
    ],
  }),
  component: BlueprintPage,
});

const fieldClass =
  "h-9 rounded-md border border-input bg-background px-2.5 text-sm text-foreground outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-ring/30";

interface SwapDialogState {
  setLabel: SetLabel;
  section: SectionKey;
  index: number;
  question: Question;
  chapter: string;
}

function BlueprintPage() {
  const { role, perms, school } = useSchool();
  const navigate = useNavigate();
  const allQuestions = useQuestions();
  const worksheet = useWorksheet();
  const customChapters = useCustomChapters();

  const bank = useMemo(
    () =>
      perms.subjects.length
        ? allQuestions.filter((q) => matchesSubjectFilter(q.subject, perms.subjects))
        : allQuestions,
    [allQuestions, perms.subjects],
  );

  const subjectOptions = useMemo(() => {
    if (perms.subjects.length) return [...perms.subjects];
    const extra = bank.flatMap((q) => subjectList(q.subject));
    return Array.from(new Set([...SUBJECTS, ...extra]));
  }, [bank, perms.subjects]);

  const [mode, setMode] = useState<BlueprintMode>("board");
  const [board, setBoard] = useState<string>("CBSE");
  const [classLevel, setClassLevel] = useState<string>(() => worksheet.config.classLevel || "Class 10");
  const [subject, setSubject] = useState<string>(() => {
    const preferred = worksheet.config.subject || "Mathematics";
    if (perms.subjects.length && !perms.subjects.includes(preferred)) return perms.subjects[0]!;
    return preferred;
  });
  const [title, setTitle] = useState<string>("Board Examination — Sample Paper");
  const [timeAllowed, setTimeAllowed] = useState<string>("3 Hours");
  const [difficultyMix, setDifficultyMix] = useState<DifficultyMixKey>("balanced");
  const [setCount, setSetCount] = useState<1 | 2 | 3>(1);
  const [prioritizeUnused, setPrioritizeUnused] = useState<boolean>(true);
  const [autoInternalChoices, setAutoInternalChoices] = useState<boolean>(true);
  const [showAnswerLines, setShowAnswerLines] = useState<boolean>(true);
  const [answerLineCount, setAnswerLineCount] = useState<number>(0); // 0 = auto scaled by marks
  const [includeAnswerKeyAtEnd, setIncludeAnswerKeyAtEnd] = useState<boolean>(true);
  const deletedSyllabusUnlocked = useDeletedSyllabusUnlocked();
  const [includeDeletedSyllabus, setIncludeDeletedSyllabus] = useState<boolean>(false);
  const [seed, setSeed] = useState<number>(() => Math.floor(Math.random() * 100000) + 1);
  const allowDeletedNow = deletedSyllabusUnlocked && includeDeletedSyllabus;

  const { usedIds } = useUsedQuestionIds({ classLevel, subject });

  const deletedInScopeCount = useMemo(
    () =>
      bank.filter(
        (q) =>
          isDeletedSyllabusQuestion(q) &&
          questionMatchesScope(q, { board, classLevel, subject }),
      ).length,
    [bank, board, classLevel, subject],
  );

  const activeBank = useMemo(
    () => (allowDeletedNow ? bank : bank.filter((q) => !isDeletedSyllabusQuestion(q))),
    [bank, allowDeletedNow],
  );

  // Strictly isolated chapter list for the active (board, classLevel, subject).
  const availableChapters = useMemo(() => {
    const syl = chaptersFor(board, classLevel, subject, customChapters).map((c) => c.name);
    const sylLower = new Set(syl.map((n) => n.toLowerCase()));
    const bankChapters = new Set<string>();
    for (const q of activeBank) {
      if (!questionMatchesScope(q, { board, classLevel, subject })) continue;
      for (const ch of questionChaptersInScope(q, { classLevel, subject })) {
        if (!sylLower.has(ch.toLowerCase())) bankChapters.add(ch);
      }
    }
    const extra = filterChaptersForStrictSubject(Array.from(bankChapters).sort(), {
      board,
      classLevels: [classLevel],
      subjects: [subject],
      custom: customChapters,
    });
    return [...syl, ...extra];
  }, [activeBank, board, classLevel, subject, customChapters]);

  // Quick bank count per chapter so teachers can see which chapters have questions before adding.
  const bankChapterCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of activeBank) {
      if (!questionMatchesScope(q, { board, classLevel, subject })) continue;
      for (const ch of questionChaptersInScope(q, { classLevel, subject })) {
        counts.set(ch, (counts.get(ch) ?? 0) + 1);
      }
    }
    return counts;
  }, [activeBank, board, classLevel, subject]);

  const [rows, setRows] = useState<BlueprintRow[]>([]);
  const [generatedSets, setGeneratedSets] = useState<GeneratedBlueprintSet[]>([]);
  const [activeSetLabel, setActiveSetLabel] = useState<SetLabel>("Set A");
  const [lockedIdsBySet, setLockedIdsBySet] = useState<Record<SetLabel, Set<string>>>(() => ({
    "Set A": new Set(),
    "Set B": new Set(),
    "Set C": new Set(),
  }));
  const [swapState, setSwapState] = useState<SwapDialogState | null>(null);
  const [savedPresets, setSavedPresets] = useState<BlueprintPreset[]>(() => loadSavedBlueprintPresets());
  const [presetNameInput, setPresetNameInput] = useState("");
  const [savePresetOpen, setSavePresetOpen] = useState(false);

  // Sync rows when (classLevel, subject) changes so foreign chapters never persist in the matrix.
  useEffect(() => {
    const validSet = new Set(availableChapters.map((c) => c.toLowerCase()));
    setRows((prev) => {
      const kept = prev.filter((r) => validSet.has(r.chapter.toLowerCase()));
      if (kept.length > 0) return kept;
      // Default seed: chapters that have questions (up to 6), else first 4 syllabus chapters.
      const populated = availableChapters.filter((c) => (bankChapterCounts.get(c) ?? 0) > 0);
      const initialChapters = (populated.length ? populated : availableChapters).slice(
        0,
        mode === "worksheet" ? 2 : 6,
      );
      if (!initialChapters.length) return [];
      return mode === "worksheet"
        ? buildWorksheet20Rows(initialChapters)
        : buildCbseStandard80Rows(initialChapters);
    });
    setGeneratedSets([]);
    setLockedIdsBySet({ "Set A": new Set(), "Set B": new Set(), "Set C": new Set() });
  }, [classLevel, subject, board, availableChapters]); // eslint-disable-line react-hooks/exhaustive-deps

  const availability = useMemo(
    () =>
      computeMatrixAvailability(activeBank, {
        board,
        classLevel,
        subject,
        chapters: rows.map((r) => r.chapter),
        usedIds,
        includeDeletedSyllabus: allowDeletedNow,
      }),
    [activeBank, board, classLevel, subject, rows, usedIds, allowDeletedNow],
  );

  const activeSet = useMemo(
    () => generatedSets.find((s) => s.label === activeSetLabel) ?? generatedSets[0] ?? null,
    [generatedSets, activeSetLabel],
  );

  useEffect(() => {
    if (!activeSet) return;
    const ids = [
      ...SECTION_KEYS.flatMap((k) => activeSet.sections[k].map((q) => q.id)),
      ...Object.values(activeSet.internalChoices).map((q) => q.id),
    ];
    if (ids.length) void ensureDiagramsLoaded(ids);
  }, [activeSet]);

  const audit = useMemo(
    () => computeBlueprintAudit(rows, activeSet, usedIds),
    [rows, activeSet, usedIds],
  );

  const totalShortfallCells = useMemo(() => {
    let count = 0;
    for (const row of rows) {
      const cellRow = availability[row.chapter];
      for (const sec of SECTION_KEYS) {
        const wanted = row.counts[sec] || 0;
        if (wanted > 0 && wanted > (cellRow?.[sec].total ?? 0)) count++;
      }
    }
    return count;
  }, [rows, availability]);

  const blueprintConfig: BlueprintConfig = useMemo(
    () => ({
      mode,
      board,
      classLevel,
      subject,
      title,
      timeAllowed,
      difficultyMix,
      setCount,
      prioritizeUnused,
      autoInternalChoices,
      showAnswerLines,
      answerLineCount,
      includeAnswerKeyAtEnd,
      includeDeletedSyllabus: allowDeletedNow,
      rows,
      seed,
    }),
    [
      mode,
      board,
      classLevel,
      subject,
      title,
      timeAllowed,
      difficultyMix,
      setCount,
      prioritizeUnused,
      autoInternalChoices,
      showAnswerLines,
      answerLineCount,
      includeAnswerKeyAtEnd,
      allowDeletedNow,
      rows,
      seed,
    ],
  );

  function switchMode(nextMode: BlueprintMode) {
    setMode(nextMode);
    if (nextMode === "worksheet") {
      if (title === "Board Examination — Sample Paper" || !title.trim()) {
        setTitle("Chapter Practice Worksheet");
      }
      setTimeAllowed("45 Minutes");
      setAutoInternalChoices(false);
      setShowAnswerLines(true);
      const selectedChaps = rows.map((r) => r.chapter);
      if (selectedChaps.length) {
        setRows(buildWorksheet20Rows(selectedChaps.slice(0, Math.max(1, Math.min(3, selectedChaps.length)))));
      }
    } else {
      if (title === "Chapter Practice Worksheet" || !title.trim()) {
        setTitle("Board Examination — Sample Paper");
      }
      setTimeAllowed("3 Hours");
      setAutoInternalChoices(true);
      const populated = availableChapters.filter((c) => (bankChapterCounts.get(c) ?? 0) > 0);
      const targetChaps = rows.length >= 2 ? rows.map((r) => r.chapter) : (populated.length ? populated : availableChapters).slice(0, 6);
      if (targetChaps.length) {
        setRows(buildCbseStandard80Rows(targetChaps));
      }
    }
    setGeneratedSets([]);
  }

  function toggleChapterInMatrix(chapterName: string) {
    setRows((prev) => {
      const exists = prev.some((r) => r.chapter === chapterName);
      if (exists) return prev.filter((r) => r.chapter !== chapterName);
      return [...prev, { chapter: chapterName, counts: emptyCounts() }];
    });
  }

  function updateCell(chapter: string, sec: SectionKey, value: number) {
    const safe = Math.max(0, Math.min(50, Math.round(Number.isFinite(value) ? value : 0)));
    setRows((prev) =>
      prev.map((r) =>
        r.chapter === chapter ? { ...r, counts: { ...r.counts, [sec]: safe } } : r,
      ),
    );
  }

  function applyBuiltInPreset(kind: "cbse80" | "unit40" | "worksheet20" | "available") {
    const activeChapters =
      rows.length > 0
        ? rows.map((r) => r.chapter)
        : (availableChapters.filter((c) => (bankChapterCounts.get(c) ?? 0) > 0).length
            ? availableChapters.filter((c) => (bankChapterCounts.get(c) ?? 0) > 0)
            : availableChapters
          ).slice(0, kind === "worksheet20" ? 2 : 6);

    if (!activeChapters.length) {
      toast.error("Select at least one chapter first.");
      return;
    }

    if (kind === "cbse80") {
      setMode("board");
      setTitle(`${board === "All" ? "CBSE" : board} ${classLevel} ${subject} — Standard 80M Paper`);
      setTimeAllowed("3 Hours");
      setDifficultyMix("balanced");
      setAutoInternalChoices(true);
      setRows(buildCbseStandard80Rows(activeChapters));
      toast.success("Loaded CBSE Standard 80-mark blueprint.");
    } else if (kind === "unit40") {
      setMode("board");
      setTitle(`${classLevel} ${subject} — Unit Test (40 Marks)`);
      setTimeAllowed("90 Minutes");
      setDifficultyMix("balanced");
      setAutoInternalChoices(true);
      setRows(buildUnitTest40Rows(activeChapters));
      toast.success("Loaded 40-mark Unit Test blueprint.");
    } else if (kind === "worksheet20") {
      setMode("worksheet");
      setTitle(
        activeChapters.length === 1
          ? `${activeChapters[0]} — Practice Worksheet`
          : `${classLevel} ${subject} — 20M Practice Worksheet`,
      );
      setTimeAllowed("45 Minutes");
      setDifficultyMix("foundation");
      setAutoInternalChoices(false);
      setShowAnswerLines(true);
      setRows(buildWorksheet20Rows(activeChapters));
      toast.success("Loaded 20-mark Practice Worksheet preset.");
    } else {
      // Fit matrix to available unused questions per cell (capped reasonably per chapter)
      const freshAvail = computeMatrixAvailability(bank, {
        board,
        classLevel,
        subject,
        chapters: activeChapters,
        usedIds,
      });
      const fitted: BlueprintRow[] = activeChapters.map((ch) => {
        const cellRow = freshAvail[ch];
        const cap = (sec: SectionKey, maxPerChap: number) => {
          const poolCount = prioritizeUnused ? (cellRow?.[sec].unused ?? 0) : (cellRow?.[sec].total ?? 0);
          return Math.min(poolCount, maxPerChap);
        };
        return {
          chapter: ch,
          counts: {
            A: cap("A", 4),
            B: cap("B", 2),
            C: cap("C", 2),
            D: cap("D", 1),
            E: cap("E", 1),
          },
        };
      });
      setRows(fitted);
      toast.success("Fitted matrix counts to available bank supply.");
    }
    setGeneratedSets([]);
  }

  function handleSaveCustomPreset() {
    const clean = presetNameInput.trim();
    if (!clean) {
      toast.error("Enter a name for this blueprint preset.");
      return;
    }
    const next = saveBlueprintPreset({
      name: clean,
      mode,
      board,
      classLevel,
      subject,
      title,
      timeAllowed,
      difficultyMix,
      setCount,
      prioritizeUnused,
      autoInternalChoices,
      showAnswerLines,
      answerLineCount,
      rows,
    });
    setSavedPresets(next);
    setPresetNameInput("");
    setSavePresetOpen(false);
    toast.success(`Saved preset "${clean}".`);
  }

  function handleLoadCustomPreset(preset: BlueprintPreset) {
    setMode(preset.mode);
    setBoard(preset.board);
    setClassLevel(preset.classLevel);
    setSubject(preset.subject);
    setTitle(preset.title);
    setTimeAllowed(preset.timeAllowed);
    setDifficultyMix(preset.difficultyMix);
    setSetCount(preset.setCount);
    setPrioritizeUnused(preset.prioritizeUnused);
    setAutoInternalChoices(preset.autoInternalChoices);
    setShowAnswerLines(preset.showAnswerLines);
    setAnswerLineCount(preset.answerLineCount);
    setRows(preset.rows);
    setGeneratedSets([]);
    toast.success(`Loaded preset "${preset.name}".`);
  }

  function runGenerate(preserveLocks: boolean) {
    if (audit.grandQuestions === 0) {
      toast.error("Add at least 1 question count in the blueprint matrix before generating.");
      return;
    }

    const nextSeed = Math.floor(Math.random() * 900000) + 1;
    setSeed(nextSeed);

    const lockedBySet: Partial<Record<SetLabel, Record<SectionKey, Question[]>>> = {};
    if (preserveLocks && generatedSets.length > 0) {
      for (const s of generatedSets) {
        const lockedIds = lockedIdsBySet[s.label];
        if (!lockedIds || lockedIds.size === 0) continue;
        const map: Record<SectionKey, Question[]> = { A: [], B: [], C: [], D: [], E: [] };
        for (const sec of SECTION_KEYS) {
          map[sec] = s.sections[sec].filter((q) => lockedIds.has(q.id));
        }
        lockedBySet[s.label] = map;
      }
    } else {
      setLockedIdsBySet({ "Set A": new Set(), "Set B": new Set(), "Set C": new Set() });
    }

    const sets = generateBlueprintSets(
      activeBank,
      { ...blueprintConfig, seed: nextSeed },
      { usedIds, lockedBySet },
    );

    setGeneratedSets(sets);
    if (sets.length && !sets.some((s) => s.label === activeSetLabel)) {
      setActiveSetLabel(sets[0]!.label);
    }

    const totalPicked = sets[0]?.totalQuestions ?? 0;
    const totalShortfalls = sets.reduce((sum, s) => sum + s.shortfalls.length, 0);
    if (totalPicked === 0) {
      toast.error("No matching questions found in the bank for this blueprint scope.");
    } else if (totalShortfalls > 0) {
      toast.warning(
        `Generated ${sets.length} set${sets.length > 1 ? "s" : ""} (${totalPicked} Qs in Set A) with ${totalShortfalls} cell shortfall${totalShortfalls === 1 ? "" : "s"}.`,
      );
    } else {
      toast.success(
        preserveLocks
          ? `Regenerated unlocked questions across ${sets.length} set${sets.length > 1 ? "s" : ""}.`
          : `Generated ${sets.length} set${sets.length > 1 ? "s" : ""} (${totalPicked} Qs · ${sets[0]!.totalMarks} marks).`,
      );
    }
  }

  function toggleLock(setLabel: SetLabel, questionId: string) {
    setLockedIdsBySet((prev) => {
      const nextSet = new Set(prev[setLabel]);
      if (nextSet.has(questionId)) nextSet.delete(questionId);
      else nextSet.add(questionId);
      return { ...prev, [setLabel]: nextSet };
    });
  }

  function handleSwapQuestion(replacement: Question) {
    if (!swapState) return;
    const { setLabel, section, index, question } = swapState;
    setGeneratedSets((prev) =>
      prev.map((set) => {
        if (set.label !== setLabel) return set;
        const nextSec = [...set.sections[section]];
        nextSec[index] = replacement;
        const nextSections = { ...set.sections, [section]: nextSec };
        const nextChoices = { ...set.internalChoices };
        if (nextChoices[question.id]) {
          nextChoices[replacement.id] = nextChoices[question.id]!;
          delete nextChoices[question.id];
        }
        const totalQuestions = SECTION_KEYS.reduce((sum, s) => sum + nextSections[s].length, 0);
        const totalMarks = SECTION_KEYS.reduce(
          (sum, s) => sum + nextSections[s].reduce((m, q) => m + q.marks, 0),
          0,
        );
        return {
          ...set,
          sections: nextSections,
          internalChoices: nextChoices,
          totalQuestions,
          totalMarks,
        };
      }),
    );
    // Keep swap locked automatically so a subsequent "Regenerate Unlocked" respects the teacher's pick.
    setLockedIdsBySet((prev) => {
      const next = new Set(prev[setLabel]);
      next.delete(question.id);
      next.add(replacement.id);
      return { ...prev, [setLabel]: next };
    });
    setSwapState(null);
    toast.success("Question swapped and locked.");
  }

  function openInPaperDesigner(set: GeneratedBlueprintSet) {
    if (set.totalQuestions === 0) {
      toast.error("Generate at least one question before opening Paper Designer.");
      return;
    }
    const payload = buildDesignerPayloadFromSet(
      blueprintConfig,
      set,
      worksheet.config.school || school?.name || "ExamForge Studio",
    );
    setActiveWorksheetPaperId(null);
    setPaperConfig(payload.paperConfig);
    setWorksheetSections(payload.sectionIds);
    toast.success(`Loaded ${set.label} (${set.totalQuestions} Qs · ${set.totalMarks} marks) in Paper Designer.`);
    void navigate({ to: "/designer" });
  }

  const swapCandidates = useMemo(() => {
    if (!swapState || !activeSet) return [];
    const excludeIds = new Set<string>([
      ...SECTION_KEYS.flatMap((sec) => activeSet.sections[sec].map((q) => q.id)),
      ...Object.values(activeSet.internalChoices).map((q) => q.id),
    ]);
    return findSwapCandidates(activeBank, swapState.question, {
      board,
      classLevel,
      subject,
      chapter: swapState.chapter,
      excludeIds,
      usedIds,
      includeDeletedSyllabus: allowDeletedNow,
    });
  }, [swapState, activeSet, activeBank, board, classLevel, subject, usedIds, allowDeletedNow]);

  if (role === "parent") {
    return (
      <AppShell>
        <div className="mx-auto max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-paper">
          <h1 className="font-display text-xl font-bold">Staff Workspace</h1>
          <p className="my-3 text-sm text-muted-foreground">
            The Blueprint &amp; Worksheet matrix is for teachers and school admins. Use Practice Worksheet to generate custom practice papers.
          </p>
          <Link
            to="/designer"
            className="inline-flex rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            Open Practice Worksheet
          </Link>
        </div>
      </AppShell>
    );
  }

  let previewNumber = 0;

  return (
    <AppShell>
      {/* Top Header & Mode Switch */}
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight">Blueprint &amp; Worksheet Generator</h1>
          <p className="text-sm text-muted-foreground">
            Plan chapter-wise marks across Sections A–E, audit bank availability, generate multi-set papers, and hand off directly to Paper Designer.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Blueprint mode"
            className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5 text-xs font-medium"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "board"}
              onClick={() => switchMode("board")}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 transition-colors ${
                mode === "board"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <FileSpreadsheet className="size-3.5" /> Board Exam Paper (Sections A–E)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "worksheet"}
              onClick={() => switchMode("worksheet")}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 transition-colors ${
                mode === "worksheet"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <FileText className="size-3.5" /> Practice Worksheet
            </button>
          </div>
        </div>
      </div>

      {/* Configuration Bar & Presets */}
      <section className="no-print mb-5 rounded-xl border border-border bg-card p-4 shadow-paper">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Board / Exam
            <select value={board} onChange={(e) => setBoard(e.target.value)} className={fieldClass}>
              <option value="All">All Boards</option>
              {BOARDS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Class
            <select value={classLevel} onChange={(e) => setClassLevel(e.target.value)} className={fieldClass}>
              {CLASS_LEVELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Subject (Isolated Syllabus)
            <select value={subject} onChange={(e) => setSubject(e.target.value)} className={fieldClass}>
              {subjectOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-2">
            {mode === "worksheet" ? "Worksheet Title" : "Paper Title"}
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={mode === "worksheet" ? "e.g. Quadratic Equations Practice Sheet" : "e.g. Pre-Board Examination I"}
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Time Allowed
            <input
              type="text"
              value={timeAllowed}
              onChange={(e) => setTimeAllowed(e.target.value)}
              placeholder={timeForMarks(audit.grandMarks || 80)}
              className={fieldClass}
            />
          </label>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 border-t border-border/70 pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Difficulty Mix
            <select
              value={difficultyMix}
              onChange={(e) => setDifficultyMix(e.target.value as DifficultyMixKey)}
              className={fieldClass}
            >
              {(Object.keys(DIFFICULTY_PRESETS) as DifficultyMixKey[]).map((key) => (
                <option key={key} value={key}>
                  {DIFFICULTY_PRESETS[key].label}
                </option>
              ))}
            </select>
            <span className="text-[11px] font-normal text-muted-foreground">
              {DIFFICULTY_PRESETS[difficultyMix].hint}
            </span>
          </label>

          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Sets to Generate
            <select
              value={setCount}
              onChange={(e) => setSetCount(Number(e.target.value) as 1 | 2 | 3)}
              className={fieldClass}
            >
              <option value={1}>Set A (Single Paper)</option>
              <option value={2}>Set A &amp; B (2 Parallel Sets)</option>
              <option value={3}>Set A, B &amp; C (3 Parallel Sets)</option>
            </select>
          </label>

          <div className="flex flex-col justify-center gap-2 sm:col-span-2">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
              <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={prioritizeUnused}
                  onChange={(e) => setPrioritizeUnused(e.target.checked)}
                  className="size-3.5 rounded accent-primary"
                />
                <span>
                  Prioritize Unused ({classLevel} · {subject})
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={autoInternalChoices}
                  onChange={(e) => setAutoInternalChoices(e.target.checked)}
                  className="size-3.5 rounded accent-primary"
                />
                <span>Auto Internal Choices (OR)</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={includeAnswerKeyAtEnd}
                  onChange={(e) => setIncludeAnswerKeyAtEnd(e.target.checked)}
                  className="size-3.5 rounded accent-primary"
                />
                <span>Include Answer Key at end</span>
              </label>

              {mode === "worksheet" && (
                <div className="flex items-center gap-2">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={showAnswerLines}
                      onChange={(e) => setShowAnswerLines(e.target.checked)}
                      className="size-3.5 rounded accent-primary"
                    />
                    <span>Answer-space lines</span>
                  </label>
                  {showAnswerLines && (
                    <select
                      aria-label="Answer line count"
                      value={answerLineCount}
                      onChange={(e) => setAnswerLineCount(Number(e.target.value))}
                      className="h-7 rounded border border-input bg-background px-1.5 text-xs"
                    >
                      <option value={0}>Auto by marks</option>
                      <option value={2}>2 lines</option>
                      <option value={3}>3 lines</option>
                      <option value={4}>4 lines</option>
                      <option value={6}>6 lines</option>
                    </select>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Presets Bar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-muted-foreground">Presets:</span>
            <button
              type="button"
              onClick={() => applyBuiltInPreset("cbse80")}
              className="whitespace-nowrap rounded-md border border-input bg-background px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-muted"
            >
              CBSE Standard 80M
            </button>
            <button
              type="button"
              onClick={() => applyBuiltInPreset("unit40")}
              className="whitespace-nowrap rounded-md border border-input bg-background px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-muted"
            >
              40M Unit Test
            </button>
            <button
              type="button"
              onClick={() => applyBuiltInPreset("worksheet20")}
              className="whitespace-nowrap rounded-md border border-input bg-background px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-muted"
            >
              20M Practice Worksheet
            </button>
            <button
              type="button"
              onClick={() => applyBuiltInPreset("available")}
              className="whitespace-nowrap rounded-md border border-input bg-background px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-muted"
            >
              Fit Available Supply
            </button>

            {savedPresets.length > 0 && (
              <div className="ml-1 flex flex-wrap items-center gap-1">
                {savedPresets.slice(0, 6).map((preset) => (
                  <span
                    key={preset.id}
                    className="inline-flex items-center overflow-hidden rounded-md border border-primary/30 bg-primary/5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadCustomPreset(preset)}
                      className="px-2 py-1 font-medium text-primary hover:bg-primary/10"
                      title={`${preset.classLevel} · ${preset.subject} · ${preset.mode}`}
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSavedPresets(deleteBlueprintPreset(preset.id))}
                      aria-label={`Delete preset ${preset.name}`}
                      className="border-l border-primary/20 px-1.5 py-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {savePresetOpen ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSaveCustomPreset();
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value)}
                  placeholder="Preset name…"
                  autoFocus
                  className="h-8 w-44 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  className="h-8 whitespace-nowrap rounded-md bg-primary px-2.5 text-xs font-semibold text-primary-foreground"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setSavePresetOpen(false)}
                  className="h-8 rounded-md border border-input px-2 text-xs hover:bg-muted"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setSavePresetOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                <BookmarkPlus className="size-3.5 text-muted-foreground" /> Save Preset
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Main Blueprint Grid: Matrix + Live Audit */}
      <div className="no-print mb-6 grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Chapter × Section Matrix */}
        <section className="rounded-xl border border-border bg-card shadow-paper xl:col-span-8">
          <div className="border-b border-border px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold">Chapter × Section Blueprint Matrix</h2>
                <p className="text-xs text-muted-foreground">
                  Showing chapters isolated strictly to <span className="font-medium text-foreground">{classLevel} · {subject}</span> ({usedIds.size} question{usedIds.size === 1 ? "" : "s"} previously used in this scope).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {deletedSyllabusUnlocked && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1 font-medium hover:bg-muted">
                    <input
                      type="checkbox"
                      checked={includeDeletedSyllabus}
                      onChange={(e) => setIncludeDeletedSyllabus(e.target.checked)}
                    />
                    Include Deleted Syllabus ({deletedInScopeCount})
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const existing = new Set(rows.map((r) => r.chapter));
                    const additions = availableChapters
                      .filter((c) => !existing.has(c))
                      .map((chapter) => ({ chapter, counts: emptyCounts() }));
                    setRows((prev) => [...prev, ...additions]);
                  }}
                  className="whitespace-nowrap rounded-md border border-input px-2.5 py-1 font-medium hover:bg-muted"
                >
                  Add all chapters
                </button>
                <button
                  type="button"
                  onClick={() => setRows((prev) => prev.map((r) => ({ ...r, counts: emptyCounts() })))}
                  className="whitespace-nowrap rounded-md border border-input px-2.5 py-1 font-medium hover:bg-muted"
                >
                  Zero counts
                </button>
              </div>
            </div>

            {/* Chapter Selector Strip */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {availableChapters.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No syllabus or bank chapters found for {classLevel} · {subject}.
                </p>
              ) : (
                availableChapters.map((chap) => {
                  const active = rows.some((r) => r.chapter === chap);
                  const bankQty = bankChapterCounts.get(chap) ?? 0;
                  return (
                    <button
                      key={chap}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleChapterInMatrix(chap)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      <span>{chap}</span>
                      <span className="tabular-nums text-[10px] opacity-75">({bankQty})</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            {rows.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                Select one or more chapters above to build your blueprint matrix.
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <th className="min-w-[180px] px-3 py-2.5">Chapter</th>
                    {SECTION_KEYS.map((sec) => (
                      <th key={sec} className="w-24 px-2 py-2.5 text-center">
                        <div>{SECTION_SHORT_LABEL[sec].code}</div>
                        <div className="text-[10px] font-normal normal-case text-muted-foreground">
                          {SECTION_SHORT_LABEL[sec].label}
                        </div>
                      </th>
                    ))}
                    <th className="w-14 px-2 py-2.5 text-right">Qs</th>
                    <th className="w-16 px-2 py-2.5 text-right">Marks</th>
                    <th className="w-16 px-3 py-2.5 text-right">% Wt.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {rows.map((row) => {
                    const rowQs = rowTotalQuestions(row.counts);
                    const rowMarks = rowTotalMarks(row.counts);
                    const wt =
                      audit.grandMarks > 0 ? Math.round((rowMarks / audit.grandMarks) * 1000) / 10 : 0;
                    const cellRow = availability[row.chapter];

                    return (
                      <tr key={row.chapter} className="hover:bg-muted/20">
                        <td className="px-3 py-2 font-medium text-foreground">
                          <div className="flex items-center justify-between gap-2">
                            <span className="line-clamp-2">{row.chapter}</span>
                            <button
                              type="button"
                              onClick={() => toggleChapterInMatrix(row.chapter)}
                              aria-label={`Remove ${row.chapter}`}
                              className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
                            >
                              <X className="size-3.5" />
                            </button>
                          </div>
                        </td>
                        {SECTION_KEYS.map((sec) => {
                          const wanted = row.counts[sec] || 0;
                          const avail = cellRow?.[sec] ?? { total: 0, unused: 0, pool: [] };
                          const shortTotal = wanted > avail.total;
                          const shortUnused = !shortTotal && prioritizeUnused && wanted > avail.unused;
                          return (
                            <td key={sec} className="px-1.5 py-2 text-center align-top">
                              <input
                                type="number"
                                min={0}
                                max={50}
                                aria-label={`${row.chapter} Section ${sec} count`}
                                value={wanted}
                                onChange={(e) => updateCell(row.chapter, sec, Number(e.target.value))}
                                className={`h-8 w-16 rounded-md border px-2 text-center text-xs font-semibold tabular-nums outline-none focus:ring-2 focus:ring-ring/30 ${
                                  shortTotal
                                    ? "border-destructive bg-destructive/10 text-destructive"
                                    : shortUnused
                                      ? "border-amber-500/70 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                                      : "border-input bg-background text-foreground"
                                }`}
                              />
                              <div className="mt-1 tabular-nums text-[10px]">
                                {shortTotal ? (
                                  <span className="inline-flex items-center gap-0.5 font-semibold text-destructive">
                                    <AlertTriangle className="size-2.5 shrink-0" />
                                    Short {wanted - avail.total}
                                  </span>
                                ) : shortUnused ? (
                                  <span className="font-medium text-amber-700 dark:text-amber-300">
                                    {avail.unused} fresh / {avail.total}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">
                                    {prioritizeUnused ? `${avail.unused} fresh` : `${avail.total} avail`}
                                  </span>
                                )}
                              </div>
                            </td>
                          );
                        })}
                        <td className="px-2 py-2 text-right font-semibold tabular-nums text-foreground">
                          {rowQs}
                        </td>
                        <td className="px-2 py-2 text-right font-semibold tabular-nums text-foreground">
                          {rowMarks}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                          {wt.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border bg-muted/50 font-semibold text-foreground">
                    <td className="px-3 py-2.5">Section Totals</td>
                    {SECTION_KEYS.map((sec) => (
                      <td key={sec} className="px-2 py-2.5 text-center tabular-nums">
                        <div>{audit.columnQuestions[sec]} Qs</div>
                        <div className="text-[10px] font-normal text-muted-foreground">
                          {audit.columnMarks[sec]}M
                        </div>
                      </td>
                    ))}
                    <td className="px-2 py-2.5 text-right tabular-nums">{audit.grandQuestions}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-primary">{audit.grandMarks}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {audit.grandMarks > 0 ? "100%" : "0%"}
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3">
            <div className="text-xs text-muted-foreground">
              {totalShortfallCells > 0 ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-destructive">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  {totalShortfallCells} cell{totalShortfallCells === 1 ? "" : "s"} exceed current bank availability.
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                  <Check className="size-3.5 shrink-0" />
                  Bank supply covers all requested blueprint cells.
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {generatedSets.length > 0 && (
                <button
                  type="button"
                  onClick={() => runGenerate(true)}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <RotateCcw className="size-4" /> Regenerate Unlocked
                </button>
              )}
              <button
                type="button"
                onClick={() => runGenerate(false)}
                disabled={audit.grandQuestions === 0}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-paper transition-opacity hover:opacity-95 disabled:opacity-50"
              >
                <Sparkles className="size-4" />
                {mode === "worksheet"
                  ? `Generate Worksheet${setCount > 1 ? ` (${setCount} Sets)` : ""}`
                  : `Generate Blueprint${setCount > 1 ? ` (${setCount} Sets)` : ""}`}
              </button>
            </div>
          </div>
        </section>

        {/* Live Blueprint Summary & Weightage Audit Card */}
        <aside className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-paper xl:col-span-4">
          <div>
            <h2 className="font-display text-base font-bold">Blueprint Summary &amp; Audit</h2>
            <p className="text-xs text-muted-foreground">
              Live weightage, section balance, and unused question ratio.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-border bg-background/70 p-3">
              <div className="text-[11px] font-medium text-muted-foreground">Total Questions</div>
              <div className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
                {audit.grandQuestions}
              </div>
              <div className="text-[11px] text-muted-foreground tabular-nums">
                {activeSet ? `${activeSet.totalQuestions} picked in ${activeSet.label}` : `${setCount} set${setCount > 1 ? "s" : ""} planned`}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-background/70 p-3">
              <div className="text-[11px] font-medium text-muted-foreground">Total Marks</div>
              <div className="mt-0.5 text-xl font-bold tabular-nums text-primary">
                {audit.grandMarks}
              </div>
              <div className="text-[11px] text-muted-foreground tabular-nums">
                {timeAllowed || timeForMarks(audit.grandMarks)}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-background/70 p-3">
              <div className="text-[11px] font-medium text-muted-foreground">Chapters Covered</div>
              <div className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
                {audit.rows.filter((r) => r.totalQuestions > 0).length}
              </div>
              <div className="text-[11px] text-muted-foreground tabular-nums">
                of {rows.length} selected
              </div>
            </div>
            <div className="rounded-lg border border-border bg-background/70 p-3">
              <div className="text-[11px] font-medium text-muted-foreground">Fresh / Unused</div>
              <div className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
                {activeSet ? `${audit.unusedPct}%` : "—"}
              </div>
              <div className="text-[11px] text-muted-foreground tabular-nums">
                {activeSet ? `${audit.unusedCount}/${audit.generatedCount} fresh` : "Generate to audit"}
              </div>
            </div>
          </div>

          {/* Section Breakdown */}
          <div>
            <div className="mb-1.5 text-xs font-semibold text-foreground">Section Marks Breakdown</div>
            <div className="divide-y divide-border/60 rounded-lg border border-border text-xs">
              {SECTION_KEYS.map((sec) => (
                <div key={sec} className="flex items-center justify-between px-3 py-1.5">
                  <span className="font-medium text-foreground">
                    {SECTION_SHORT_LABEL[sec].code} · {SECTION_SHORT_LABEL[sec].label}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {audit.columnQuestions[sec]} Qs · <strong className="text-foreground">{audit.columnMarks[sec]}M</strong>
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Difficulty Breakdown once generated */}
          {activeSet && (
            <div>
              <div className="mb-1.5 text-xs font-semibold text-foreground">
                Difficulty Distribution ({activeSet.label})
              </div>
              <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
                {DIFFICULTIES.map((d) => (
                  <div key={d} className="rounded-md border border-border bg-background/70 px-2 py-1.5">
                    <div className="text-[10px] text-muted-foreground">{d}</div>
                    <div className="font-bold tabular-nums text-foreground">{audit.difficultyCounts[d]}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Chapter Weightage Table */}
          <div>
            <div className="mb-1.5 text-xs font-semibold text-foreground">Chapter Weightage</div>
            <div className="max-h-44 divide-y divide-border/60 overflow-auto rounded-lg border border-border text-xs">
              {audit.rows.filter((r) => r.totalQuestions > 0).length === 0 ? (
                <p className="p-3 text-muted-foreground">Enter question counts to view chapter weightage.</p>
              ) : (
                audit.rows
                  .filter((r) => r.totalQuestions > 0)
                  .map((r) => (
                    <div key={r.chapter} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <span className="truncate text-foreground">{r.chapter}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {r.totalMarks}M ({r.weightagePct.toFixed(1)}%)
                      </span>
                    </div>
                  ))
              )}
            </div>
          </div>

          {/* Active Set Shortfalls */}
          {activeSet && activeSet.shortfalls.length > 0 && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-destructive">
                <AlertTriangle className="size-3.5 shrink-0" />
                {activeSet.label} Shortfalls ({activeSet.shortfalls.length})
              </div>
              <ul className="space-y-1 text-destructive/90">
                {activeSet.shortfalls.map((sf, idx) => (
                  <li key={`${sf.chapter}-${sf.section}-${idx}`} className="tabular-nums">
                    {sf.chapter} · Sec {sf.section}: picked {sf.picked}/{sf.requested}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      {/* Generated Paper / Worksheet Preview with Lock, Swap & Paper Designer Handoff */}
      {activeSet && (
        <section className="space-y-4">
          <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-paper">
            <div className="flex flex-wrap items-center gap-2">
              {generatedSets.length > 1 ? (
                <div className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5 text-xs font-medium">
                  {generatedSets.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => setActiveSetLabel(s.label)}
                      className={`whitespace-nowrap rounded-md px-3 py-1.5 transition-colors ${
                        activeSet.label === s.label
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {s.label} · {s.totalQuestions} Qs ({s.totalMarks}M)
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-sm font-semibold text-foreground tabular-nums">
                  {activeSet.label} · {activeSet.totalQuestions} Questions · {activeSet.totalMarks} Marks
                </span>
              )}
              <span className="text-xs text-muted-foreground tabular-nums">
                {lockedIdsBySet[activeSet.label]?.size ?? 0} locked
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground hover:bg-muted">
                <input
                  type="checkbox"
                  checked={includeAnswerKeyAtEnd}
                  onChange={(e) => setIncludeAnswerKeyAtEnd(e.target.checked)}
                  className="size-3.5 rounded accent-primary"
                />
                <span>Include Answer Key at end</span>
              </label>
              <button
                type="button"
                onClick={() => runGenerate(true)}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground hover:bg-muted"
              >
                <RotateCcw className="size-4" /> Regenerate Unlocked
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground hover:bg-muted"
              >
                <Printer className="size-4" /> Print Preview
              </button>
              <button
                type="button"
                onClick={() => openInPaperDesigner(activeSet)}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-paper hover:opacity-95"
              >
                Open in Paper Designer <ArrowRight className="size-4" />
              </button>
            </div>
          </div>

          {/* Printable Student Preview Sheet — strictly NO internal q_code or UUID prefixes */}
          <SectionErrorBoundary name="blueprint_preview" title="Preview could not render" resetKey={activeSet.label}>
            <div className="print-sheet mx-auto max-w-[840px] rounded-xl border border-border bg-card p-6 text-card-foreground shadow-paper md:p-10 print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
              {mode === "worksheet" ? (
                <header className="border-b border-foreground/40 pb-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      {(worksheet.config.school || school?.name) && (
                        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          {worksheet.config.school || school?.name}
                        </p>
                      )}
                      <h2 className="font-display text-lg font-bold">
                        {title || "Practice Worksheet"}
                        {generatedSets.length > 1 ? ` (${activeSet.label})` : ""}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {[subject, classLevel, board !== "All" ? board : ""].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="text-right text-xs font-semibold tabular-nums">
                      <div>Marks: {activeSet.totalMarks}</div>
                      {timeAllowed.trim() && <div>Time: {timeAllowed}</div>}
                    </div>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-3 border-t border-foreground/20 pt-2 text-xs">
                    <div className="border-b border-dotted border-foreground/50 pb-0.5">Name:</div>
                    <div className="border-b border-dotted border-foreground/50 pb-0.5">Class / Sec:</div>
                    <div className="border-b border-dotted border-foreground/50 pb-0.5">Date:</div>
                  </div>
                </header>
              ) : (
                <header className="border-b-2 border-double border-foreground/60 pb-4 text-center">
                  {(worksheet.config.school || school?.name) && (
                    <h2 className="font-display text-lg font-bold uppercase">
                      {worksheet.config.school || school?.name}
                    </h2>
                  )}
                  <h3 className="font-display text-base font-bold">
                    {title || "Board Examination Paper"}
                    {generatedSets.length > 1 ? ` — ${activeSet.label}` : ""}
                  </h3>
                  <p className="mt-1 text-sm">
                    {subject} · {classLevel}
                    {board !== "All" ? ` · ${board}` : ""}
                  </p>
                  <div className="mt-2 flex justify-between text-sm font-semibold tabular-nums">
                    <span>Time Allowed: {timeAllowed || timeForMarks(activeSet.totalMarks)}</span>
                    <span>Maximum Marks: {activeSet.totalMarks}</span>
                  </div>
                </header>
              )}

              {SECTION_KEYS.filter((k) => activeSet.sections[k].length > 0).map((sec) => (
                <section key={sec} className="mt-6">
                  <h3 className="mb-3 text-center font-display text-sm font-bold uppercase tracking-wide">
                    {SECTION_META[sec].title} ({SECTION_BANNER[sec]})
                  </h3>
                  <ol className="space-y-4">
                    {activeSet.sections[sec].map((q, idx) => {
                      previewNumber += 1;
                      const isLocked = Boolean(lockedIdsBySet[activeSet.label]?.has(q.id));
                      const orChoice = activeSet.internalChoices[q.id];
                      const lines =
                        answerLineCount > 0 ? answerLineCount : Math.max(2, Math.min(8, q.marks * 2));

                      return (
                        <li key={`${sec}-${q.id}-${idx}`} className="print-question group rounded-lg border border-transparent p-1.5 transition-colors hover:border-border/70 hover:bg-muted/20 print:border-0 print:p-0">
                          <div className="flex gap-2">
                            <span className="shrink-0 font-semibold tabular-nums">{previewNumber}.</span>
                            <div className="min-w-0 flex-1">
                              <MathText>{cleanQuestionContent(q.content)}</MathText>
                              {q.options.length > 0 && (() => {
                                const formatted = q.options.map((o, i) => formatMcqOption(o, i));
                                const longest = Math.max(0, ...formatted.map((o) => o.length));
                                const gridCls =
                                  longest <= 22 ? "grid-cols-4" : longest <= 50 ? "grid-cols-2" : "grid-cols-1";
                                return (
                                  <div className={`mt-1 grid gap-x-6 gap-y-0.5 text-sm ${gridCls}`}>
                                    {formatted.map((opt, i) => (
                                      <div key={i} className="min-w-0">
                                        <MathText>{opt}</MathText>
                                      </div>
                                    ))}
                                  </div>
                                );
                              })()}
                              {q.figureSvg?.trim() || q.diagramDataUrl ? (
                                <QuestionFigure
                                  figureSvg={q.figureSvg}
                                  diagramDataUrl={q.diagramDataUrl}
                                  alt={q.figureDescription || "Question diagram"}
                                  className="mx-auto mt-2 max-w-full object-contain"
                                />
                              ) : null}

                              {orChoice && (
                                <div className="mt-2.5 border-t border-dashed border-foreground/30 pt-2">
                                  <div className="mb-1 text-center text-xs font-bold uppercase tracking-wider">
                                    OR
                                  </div>
                                  <MathText>{cleanQuestionContent(orChoice.content)}</MathText>
                                  {orChoice.figureSvg?.trim() || orChoice.diagramDataUrl ? (
                                    <QuestionFigure
                                      figureSvg={orChoice.figureSvg}
                                      diagramDataUrl={orChoice.diagramDataUrl}
                                      alt={orChoice.figureDescription || "Internal choice diagram"}
                                      className="mx-auto mt-2 max-w-full object-contain"
                                    />
                                  ) : null}
                                </div>
                              )}

                              {mode === "worksheet" && showAnswerLines && (
                                <div className="mt-2 space-y-5 pt-1" aria-label="Answer space">
                                  {Array.from({ length: lines }).map((_, lineIdx) => (
                                    <div key={lineIdx} className="border-b border-foreground/30" />
                                  ))}
                                </div>
                              )}

                              {/* Staff-only Lock / Swap Controls — strictly hidden on print */}
                              <div className="no-print mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                <span>
                                  {q.chapter} · {q.difficulty}
                                  {usedIds.has(q.id) ? " · Previously used" : " · Fresh"}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => toggleLock(activeSet.label, q.id)}
                                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-medium transition-colors ${
                                      isLocked
                                        ? "border-primary bg-primary/10 text-primary"
                                        : "border-input bg-background text-foreground hover:bg-muted"
                                    }`}
                                  >
                                    {isLocked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
                                    {isLocked ? "Locked" : "Lock"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSwapState({
                                        setLabel: activeSet.label,
                                        section: sec,
                                        index: idx,
                                        question: q,
                                        chapter: q.chapter,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-input bg-background px-2 py-0.5 font-medium text-foreground transition-colors hover:bg-muted"
                                  >
                                    <RefreshCw className="size-3" /> Swap
                                  </button>
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 font-semibold tabular-nums">[{q.marks}]</span>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              ))}
              {includeAnswerKeyAtEnd && (
                <CompactAnswerKeyBlock
                  entries={buildCompactAnswerKeyEntries(activeSet.sections, activeSet.internalChoices)}
                />
              )}
            </div>
          </SectionErrorBoundary>
        </section>
      )}

      {/* Swap Question Modal */}
      {swapState && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4"
          role="dialog"
          aria-label="Swap blueprint question"
          onClick={() => setSwapState(null)}
        >
          <div
            className="flex max-h-[82vh] w-full max-w-2xl flex-col rounded-xl border border-border bg-card shadow-paper"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-3.5">
              <div>
                <h2 className="font-display text-base font-bold">Swap Question</h2>
                <p className="text-xs text-muted-foreground">
                  Matching {classLevel} · {subject} · {swapState.chapter} · {swapState.question.marks} Mark
                  {swapState.question.marks === 1 ? "" : "s"} ({swapCandidates.length} available)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSwapState(null)}
                aria-label="Close"
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="flex-1 space-y-2.5 overflow-auto p-4">
              {swapCandidates.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  No other unused or distinct questions exist in the bank for this exact chapter and mark value.
                </p>
              ) : (
                swapCandidates.map((cand) => (
                  <div
                    key={cand.id}
                    className="rounded-lg border border-border bg-background p-3 transition-colors hover:border-primary/50"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {cand.difficulty} · {formatQuestionTypeLabel(cand)} · {usedIds.has(cand.id) ? "Previously used" : "Fresh"}
                        {cand.year ? ` · ${cand.year}` : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSwapQuestion(cand)}
                        className="rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground hover:opacity-95"
                      >
                        Use this question
                      </button>
                    </div>
                    <MathText className="text-sm">{cleanQuestionContent(cand.content)}</MathText>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
