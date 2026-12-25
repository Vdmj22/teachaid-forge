import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState, useRef } from "react";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Code2,
  Copy,
  Download,
  FileDown,
  FilePlus,
  FolderOpen,
  Gem,
  Library,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Presentation,
  Printer,
  RefreshCw,
  Save,
  Sparkles,
  Star,
  Unlock,
  Wand2,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SectionErrorBoundary } from "@/components/ErrorBoundary";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MathText } from "@/components/MathText";
import { QuestionFigure } from "@/components/QuestionFigure";
import { SlideWatermarkLayer } from "@/components/SlideWatermark";
import { resolveQuestionFigureUrl, resolveSolutionFigureUrl, sanitizeImageDataUrl } from "@/lib/figure-roundtrip";
import { defaultWatermarkStyleForPosition, type SlideWatermarkPosition } from "@/lib/slide-themes";

const AutoSelectDialog = lazy(() =>
  import("@/components/AutoSelectDialog").then((m) => ({ default: m.AutoSelectDialog })),
);
const BankBrowserDialog = lazy(() =>
  import("@/components/BankBrowserDialog").then((m) => ({ default: m.BankBrowserDialog })),
);
const LatexExportDialog = lazy(() =>
  import("@/components/LatexExportDialog").then((m) => ({ default: m.LatexExportDialog })),
);
const ParentWorksheetBuilder = lazy(() =>
  import("@/components/ParentWorksheetBuilder").then((m) => ({ default: m.ParentWorksheetBuilder })),
);
import { exportDocx } from "@/lib/export.functions";
import { generateQuestionDiagram } from "@/lib/ai.functions";
import { CompactAnswerKeyBlock } from "@/components/CompactAnswerKeyBlock";
import { buildCompactAnswerKeyEntries, extractCompactAnswer } from "@/lib/answer-key-policy";
import {
  advanceDraftEpoch,
  isDraftWriteCurrent,
  resolveSaveOperationTarget,
  type DraftEpochState,
} from "@/lib/paper-save-target";
import { nextCopyTitle, resolveWorksheetEditPolicy } from "@/lib/paper-versioning";
import {
  buildInstructionsFromSections,
  cleanQuestionContent,
  dominantClass,
  formatMcqOption,
  formatQuestionTypeLabel,
  formatStaffQuestionId,
  hasQuestionTag,
  isPlaceholderQuestion,
  matchesPaperFilters,
  mcqAnswerIndex,
  needsFigureImage,
  normalizeQuestionType,
  orderSectionA,
  paperBoards,
  resolvePaperSubject,
  toggleQuestionTag,
  UNIQUE_QUESTION_TAG,
  worksheetSummary,
} from "@/lib/qbank";
import { classList } from "@/lib/syllabus";
import { saveTransferredSlides, slidesFromWorksheetQuestions } from "@/lib/slide-transfer";
import { deriveSolvePatch, runBatchSolveQueue, type BatchSolveProgress } from "@/lib/batch-solve";
import { solveQuestionFree } from "@/lib/solve.functions";
import { downloadTextFile, QUESTION_TYPES } from "@/lib/markdown";
import {
  clearWorksheet,
  ensureDiagramsLoaded,
  getQuestions,
  moveInSection,
  moveToSection,
  removeFromWorksheet,
  replaceInWorksheet,
  setActiveWorksheetPaperId,
  setPaperConfig,
  setWorksheetSections,
  toggleFavorite,
  updateQuestion,
  useFavorites,
  useQuestions,
  useWorksheet,
} from "@/lib/store";
import {
  BOARDS,
  CLASS_LEVELS,
  DIFFICULTIES,
  SECTION_BANNER,
  SECTION_KEYS,
  SECTION_META,
  SUBJECTS,
  subjectList,
  type Difficulty,
  type PaperConfig,
  type Question,
  type QuestionType,
  type SectionKey,
} from "@/lib/types";
import { useSchool } from "@/lib/school";
import { notifySavedPapersChanged } from "@/lib/used-questions";
import { supabase } from "@/integrations/supabase/client";
import { scanPaperDuplicates } from "@/lib/similarity-scan";

interface SavedPaper {
  id: string;
  title: string;
  createdAt: string;
  config: PaperConfig;
  sections: Record<SectionKey, string[]>;
  createdBy?: string | undefined;
  authorEmail?: string | undefined;
}

const PAPERS_KEY = "examforge.papers.v1";

export const Route = createFileRoute("/designer")({
  validateSearch: (search: Record<string, unknown>): { paper?: string } =>
    typeof search["paper"] === "string" ? { paper: search["paper"] } : {},
  head: () => ({
    meta: [
      { title: "Paper Designer · ExamForge Studio — Mathematics by Ved Sir" },
      {
        name: "description",
        content:
          "Assemble CBSE/ICSE exam papers in Sections A to E, generate parent practice worksheets, and export print-ready PDF or Word files.",
      },
      { property: "og:title", content: "Paper Designer · ExamForge Studio — Mathematics by Ved Sir" },
      {
        property: "og:description",
        content: "Build Section A–E exam papers and export print-ready PDF or Word files.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DesignerPage,
});

const fieldClass =
  "w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40";

function DesignerPage() {
  const navigate = useNavigate();
  const { paper: requestedPaper } = Route.useSearch();
  const loadedRequestedPaper = useRef<string | null>(null);
  const { perms } = useSchool();
  const questions = useQuestions();
  const worksheet = useWorksheet();
  const favorites = useFavorites();
  const runDocx = useServerFn(exportDocx);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const w = window.innerWidth;
    if (w < 900) setZoom(Math.max(0.4, Math.round(((w - 48) / 794) * 20) / 20));
  }, []);
  const [tab, setTab] = useState<"build" | "preview" | "sheet" | "key">("build");
  const [exporting, setExporting] = useState(false);
  const [convertingSlides, setConvertingSlides] = useState(false);
  const runDiagram = useServerFn(generateQuestionDiagram);
  const runSolve = useServerFn(solveQuestionFree);
  const [solving, setSolving] = useState<Set<string>>(new Set());
  const [solveBatchProgress, setSolveBatchProgress] = useState<BatchSolveProgress | null>(null);
  const solveBatchAbortRef = useRef(false);
  const [drawing, setDrawing] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [browse, setBrowse] = useState<{ section?: SectionKey | undefined } | null>(null);
  const [swapState, setSwapState] = useState<{ section: SectionKey; questionId: string } | null>(null);
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const school = useSchool();
  const [savedPapers, setSavedPapers] = useState<SavedPaper[]>([]);
  const [papersOpen, setPapersOpen] = useState(false);
  const [savingPaper, setSavingPaper] = useState(false);
  const [creatorLabels, setCreatorLabels] = useState<Record<string, string>>({});
  const [pendingDeletePaper, setPendingDeletePaper] = useState<SavedPaper | null>(null);
  const [latexModal, setLatexModal] = useState<{ answerKey: boolean } | null>(null);
  const [targetMarks, setTargetMarks] = useState<number>(() => {
    const parsed = Number(worksheet.config.maxMarks);
    return parsed > 0 ? parsed : 80;
  });
  const schoolId = school.school?.id ?? null;
  const canTagQuestions = school.role === "admin" || school.role === "teacher" || !school.school;

  const loadedCreatorSchoolRef = useRef<string | null>(null);
  useEffect(() => {
    if (!papersOpen || !schoolId || school.role === "parent") return;
    if (loadedCreatorSchoolRef.current === schoolId) return;
    loadedCreatorSchoolRef.current = schoolId;
    void supabase
      .from("school_members")
      .select("user_id, display_name, email")
      .eq("school_id", schoolId)
      .then(({ data }) => {
        setCreatorLabels(
          Object.fromEntries((data ?? []).map((m) => [m.user_id, m.display_name || m.email || "School member"])),
        );
      });
  }, [papersOpen, schoolId, school.role]);

  useEffect(() => {
    if (!school.ready || school.role === "parent") return;
    if (school.school) {
      void supabase
        .from("saved_papers")
        .select("id, title, config, sections, created_by, created_at")
        .eq("school_id", school.school.id)
        .order("created_at", { ascending: false })
        .limit(250)
        .then(async ({ data, error }) => {
          if (error) {
            toast.error(`Could not load saved papers: ${error.message}`);
            return;
          }
          let rows = mapRows(data);
          if (requestedPaper && !rows.some((r) => r.id === requestedPaper)) {
            const { data: singleRow } = await supabase
              .from("saved_papers")
              .select("id, title, config, sections, created_by, created_at")
              .eq("school_id", school.school!.id)
              .eq("id", requestedPaper)
              .maybeSingle();
            if (singleRow) {
              rows = [...mapRows([singleRow]), ...rows];
            }
          }
          setSavedPapers(rows);
        });
      return;
    }
    try {
      const raw = localStorage.getItem(PAPERS_KEY);
      setSavedPapers(raw ? (JSON.parse(raw) as SavedPaper[]) : []);
    } catch {
      setSavedPapers([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [school.school?.id, school.ready]);

  const [activePaperId, setActivePaperId] = useState<string | null>(() => worksheet.activePaperId ?? null);
  const activePaperIdRef = useRef<string | null>(worksheet.activePaperId ?? null);
  const suppressAutoSaveRef = useRef(false);
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  const draftEpochRef = useRef<DraftEpochState>({ epoch: 0 });
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [autoState, setAutoState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const isTeacher = school.role === "teacher";
  // Track whether this worksheet has already been saved once or reopened (starts true if an existing saved ID is already loaded)
  const [isPostSavePhase, setIsPostSavePhase] = useState<boolean>(() => Boolean(worksheet.activePaperId));
  const [usedPostSaveMutation, setUsedPostSaveMutation] = useState(false);

  const postSaveEditUsed = Boolean(worksheet.config.postSaveEditUsed);
  const editPolicy = resolveWorksheetEditPolicy({
    role: school.role,
    isPostSavePhase,
    postSaveEditUsed,
  });
  const isTeacherLocked = editPolicy.isLocked;
  const isTeacherFinalSession = editPolicy.mode === "teacher_final_session";

  function clearPendingAutoSaveTimer() {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  }

  function invalidateQueuedSaves() {
    clearPendingAutoSaveTimer();
    advanceDraftEpoch(draftEpochRef.current);
  }

  function setActivePaper(id: string | null) {
    activePaperIdRef.current = id;
    setActivePaperId(id);
    setActiveWorksheetPaperId(id);
  }

  // Hydrate activePaperId from persisted worksheet draft so page refresh never creates a duplicate file
  useEffect(() => {
    if (worksheet.activePaperId && !activePaperIdRef.current) {
      activePaperIdRef.current = worksheet.activePaperId;
      setActivePaperId(worksheet.activePaperId);
      setIsPostSavePhase(true);
    }
  }, [worksheet.activePaperId]);

  useEffect(() => {
    const reset = () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      advanceDraftEpoch(draftEpochRef.current);
      setActivePaper(null);
      setIsPostSavePhase(false);
      setUsedPostSaveMutation(false);
      setAutoState("idle");
    };
    window.addEventListener("examforge:new-paper", reset);
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      window.removeEventListener("examforge:new-paper", reset);
    };
  }, []);

  function newPaper() {
    invalidateQueuedSaves();
    suppressAutoSaveRef.current = true;
    setActivePaper(null);
    setIsPostSavePhase(false);
    setUsedPostSaveMutation(false);
    setAutoState("idle");
    clearWorksheet();
    setPaperConfig({
      examTitle: "New Paper",
      time: "",
      maxMarks: "",
      isGenerated: false,
      postSaveEditUsed: false,
      hasUsedSingleEdit: false,
    });
    setTab("build");
    toast.success("Started a new blank paper. Your previous paper is saved.");
  }

  function mapRows(data: unknown): SavedPaper[] {
    return (
      (data ?? []) as {
        id: string;
        title: string;
        config: PaperConfig;
        sections: Record<SectionKey, string[]>;
        created_by: string;
        created_at: string;
      }[]
    ).map((r) => ({
      id: r.id,
      title: r.title,
      createdAt: r.created_at,
      config: r.config,
      sections: r.sections,
      createdBy: r.created_by,
    }));
  }

  function writePaper(
    silent: boolean,
    opts?: {
      saveAsCopy?: boolean;
      configOverride?: Partial<PaperConfig>;
      sectionsOverride?: Record<SectionKey, string[]>;
    },
  ): Promise<void> {
    const capturedEpoch = draftEpochRef.current.epoch;
    const capturedSections = opts?.sectionsOverride ?? worksheet.sections;
    const capturedBaseConfig: PaperConfig = { ...worksheet.config, ...opts?.configOverride };
    const capturedSaveAsCopy = Boolean(opts?.saveAsCopy);
    const capturedSchool = school.school;
    const capturedUser = school.user;
    const capturedRole = school.role;

    const run = async () => {
      if (capturedRole === "parent") return;
      if (!isDraftWriteCurrent(draftEpochRef.current, capturedEpoch)) return;

      const saveAsCopy = capturedSaveAsCopy;
      const effectiveSections = capturedSections;
      const baseConfig = capturedBaseConfig;
      const rawTitle = baseConfig.examTitle || "Untitled paper";
      const title = saveAsCopy
        ? nextCopyTitle(
            rawTitle,
            savedPapers.map((p) => p.title),
          )
        : rawTitle;
      const liveSectionsObj: Record<SectionKey, Question[]> = {
        A: [],
        B: [],
        C: [],
        D: [],
        E: [],
      };
      for (const key of SECTION_KEYS) {
        liveSectionsObj[key] = (effectiveSections[key] ?? [])
          .map((id) => byId.get(id))
          .filter((q): q is Question => Boolean(q));
      }
      const orderedQuestions = SECTION_KEYS.flatMap((key) => liveSectionsObj[key]);
      const summary = worksheetSummary(
        orderedQuestions,
        baseConfig.subject,
        Number(baseConfig.maxMarks) || 0,
      );
      const saveInstructionsMode: "board" | "worksheet" =
        baseConfig.paperMode === "worksheet" || baseConfig.template === "clean"
          ? "worksheet"
          : "board";
      const syncedInstructions =
        baseConfig.instructionsLocked || !orderedQuestions.length
          ? baseConfig.instructions
          : buildInstructionsFromSections(liveSectionsObj, { mode: saveInstructionsMode });
      const nextConfig: PaperConfig = {
        ...baseConfig,
        examTitle: title,
        classLevel: baseConfig.classLevel?.trim() || dominantClass(orderedQuestions) || "",
        subject: resolvePaperSubject(
          orderedQuestions,
          baseConfig.subject,
          Boolean(baseConfig.allowMultiScope),
        ),
        maxMarks: String(summary.maxMarks),
        instructions: syncedInstructions,
        allowMultiScope: Boolean(baseConfig.allowMultiScope),
        instructionsLocked: Boolean(baseConfig.instructionsLocked),
        postSaveEditUsed: Boolean(baseConfig.postSaveEditUsed),
      };

      if (saveAsCopy) {
        suppressAutoSaveRef.current = true;
        setPaperConfig({ examTitle: title });
      }

      // Guest localStorage persistence (per AGENTS.md) — identity resolved strictly via active ID
      if (!capturedSchool || !capturedUser) {
        const target = resolveSaveOperationTarget({
          activePaperId: activePaperIdRef.current,
          saveAsCopy,
          createId: () => crypto.randomUUID(),
        });
        const entry: SavedPaper = {
          id: target.id,
          title,
          createdAt: new Date().toISOString(),
          config: nextConfig,
          sections: effectiveSections,
        };
        setSavedPapers((prev) => {
          const next = [entry, ...prev.filter((p) => p.id !== target.id)];
          try {
            localStorage.setItem(PAPERS_KEY, JSON.stringify(next));
          } catch {
            toast.error("Browser storage is full. Could not save paper locally.");
          }
          return next;
        });
        if (isDraftWriteCurrent(draftEpochRef.current, capturedEpoch)) {
          setActivePaper(target.id);
        }
        notifySavedPapersChanged();
        if (!silent) {
          toast.success(saveAsCopy ? `Saved copy as "${title}".` : `"${title}" saved on this device.`);
        }
        return;
      }

      const target = resolveSaveOperationTarget({
        activePaperId: activePaperIdRef.current,
        saveAsCopy,
        createId: () => crypto.randomUUID(),
      });

      const payload = {
        title,
        kind: "paper",
        config: nextConfig,
        sections: effectiveSections,
      };
      let savedEntry: SavedPaper | undefined;
      if (!target.isNew) {
        const { data, error } = await supabase
          .from("saved_papers")
          .update(payload as never)
          .eq("id", target.id)
          .select("id, title, config, sections, created_by, created_at")
          .single();
        if (error) throw error;
        savedEntry = mapRows([data])[0];
      } else {
        const { data, error } = await supabase
          .from("saved_papers")
          .insert({ ...payload, school_id: capturedSchool.id, created_by: capturedUser.id } as never)
          .select("id, title, config, sections, created_by, created_at")
          .single();
        if (error) throw error;
        savedEntry = mapRows([data])[0];
      }
      if (savedEntry) {
        if (isDraftWriteCurrent(draftEpochRef.current, capturedEpoch)) {
          setActivePaper(savedEntry.id);
        }
        setSavedPapers((prev) => [savedEntry, ...prev.filter((p) => p.id !== savedEntry.id)]);
      }
      notifySavedPapersChanged();
      if (!silent) {
        toast.success(saveAsCopy ? `Saved copy as "${title}".` : `"${title}" saved to your account.`);
      }
    };

    const next = writeChainRef.current.then(run, run);
    writeChainRef.current = next.catch(() => undefined);
    return next;
  }

  async function savePaper() {
    setSavingPaper(true);
    try {
      const shouldFinalizeTeacherPostSave =
        isTeacher && isPostSavePhase && usedPostSaveMutation && !postSaveEditUsed;
      if (shouldFinalizeTeacherPostSave) {
        setPaperConfig({ postSaveEditUsed: true });
      }
      await writePaper(
        false,
        shouldFinalizeTeacherPostSave ? { configOverride: { postSaveEditUsed: true } } : undefined,
      );
      if (isTeacher) {
        setIsPostSavePhase(true);
        if (shouldFinalizeTeacherPostSave) {
          setUsedPostSaveMutation(false);
          toast.info("Final post-save edit saved. Worksheet is now locked for Teacher (Admin access only).");
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the paper.");
    } finally {
      setSavingPaper(false);
    }
  }

  async function saveAsCopy() {
    clearPendingAutoSaveTimer();
    setSavingPaper(true);
    try {
      await writePaper(false, { saveAsCopy: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save a copy.");
    } finally {
      setSavingPaper(false);
    }
  }

  async function handleConvertToSlides() {
    const ordered = SECTION_KEYS.flatMap((k) => sectionQuestions[k]);
    if (!ordered.length) {
      toast.error("Add some questions to the worksheet first.");
      return;
    }
    setConvertingSlides(true);
    try {
      await ensureDiagramsLoaded(ordered.map((q) => q.id));
      const latestMap = new Map(getQuestions().map((q) => [q.id, q]));
      const hydrated = ordered.map((q) => latestMap.get(q.id) ?? q);
      const { slides, meta } = slidesFromWorksheetQuestions(hydrated, paperConfig);
      saveTransferredSlides(slides, meta);
      toast.success(
        `Converted ${hydrated.length} question${hydrated.length === 1 ? "" : "s"} into ${slides.length} slide${slides.length === 1 ? "" : "s"}.`,
      );
      void navigate({ to: "/slides" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not convert worksheet to slides.");
    } finally {
      setConvertingSlides(false);
    }
  }

  /**
   * Handles question edit/swap/delete completion according to role policy:
   * - Admin: unlimited editing, never locks.
   * - Teacher (initial draft): normal editing, never locks prematurely.
   * - Teacher (post-save final session): marks postSaveEditUsed = true and persists in-place.
   */
  function handleQuestionModification(
    actionLabel: string,
    opts?: {
      sectionsOverride?: Record<SectionKey, string[]>;
      lockImmediatelyForTeacher?: boolean;
    },
  ) {
    if (!isTeacher || !isPostSavePhase) {
      toast.success(`${actionLabel}.`);
      return;
    }
    if (opts?.lockImmediatelyForTeacher) {
      setPaperConfig({ isGenerated: true, postSaveEditUsed: true });
      setUsedPostSaveMutation(false);
      void writePaper(true, {
        configOverride: { isGenerated: true, postSaveEditUsed: true },
        ...(opts.sectionsOverride ? { sectionsOverride: opts.sectionsOverride } : {}),
      });
      toast.success(`${actionLabel}. Worksheet is now locked for Teacher (Admin access only).`);
    } else {
      setUsedPostSaveMutation(true);
      // Persist postSaveEditUsed = true on the saved record so closing & reopening after modifying locks it
      void writePaper(true, {
        configOverride: { isGenerated: true, postSaveEditUsed: true },
        ...(opts?.sectionsOverride ? { sectionsOverride: opts.sectionsOverride } : {}),
      });
    }
  }

  // Auto-save for signed-in school users, 1.5s after the last change.
  const autoKey = useMemo(() => JSON.stringify([worksheet.config, worksheet.sections]), [worksheet.config, worksheet.sections]);
  const firstAuto = useRef(true);
  useEffect(() => {
    if (firstAuto.current) {
      firstAuto.current = false;
      return;
    }
    if (suppressAutoSaveRef.current) {
      suppressAutoSaveRef.current = false;
      return;
    }
    if (!school.school || !school.user || school.role === "parent") return;
    const hasQs = SECTION_KEYS.some((k) => worksheet.sections[k].length > 0);
    if (!hasQs && !activePaperIdRef.current) return;
    clearPendingAutoSaveTimer();
    const scheduledEpoch = draftEpochRef.current.epoch;
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      if (!isDraftWriteCurrent(draftEpochRef.current, scheduledEpoch)) return;
      setAutoState("saving");
      writePaper(
        true,
        isTeacher && isPostSavePhase && usedPostSaveMutation
          ? { configOverride: { postSaveEditUsed: true } }
          : undefined,
      ).then(
        () => {
          if (isDraftWriteCurrent(draftEpochRef.current, scheduledEpoch)) setAutoState("saved");
        },
        () => {
          if (isDraftWriteCurrent(draftEpochRef.current, scheduledEpoch)) setAutoState("error");
        },
      );
    }, 1500);
    return () => clearPendingAutoSaveTimer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey, schoolId]);

  function loadPaper(p: SavedPaper) {
    // Invalidate any queued writes from previous draft BEFORE switching active ID and sections
    invalidateQueuedSaves();
    suppressAutoSaveRef.current = true;
    setActivePaper(p.id);
    setIsPostSavePhase(true);
    setUsedPostSaveMutation(false);
    setPaperConfig({
      ...p.config,
      board: paperBoards(
        p.config,
        SECTION_KEYS.flatMap((key) => p.sections[key] ?? []).flatMap((id) => {
          const q = byId.get(id);
          return q ? [q] : [];
        }),
      ).join(", "),
      showYearTag: p.config.showYearTag ?? false,
      showSections: p.config.showSections ?? true,
      showMarks: p.config.showMarks ?? true,
      showTime: p.config.showTime ?? true,
      allowMultiScope: Boolean(p.config.allowMultiScope),
      instructionsLocked: Boolean(p.config.instructionsLocked),
      isGenerated: p.config.isGenerated ?? true,
      postSaveEditUsed: Boolean(p.config.postSaveEditUsed),
    });
    setWorksheetSections(p.sections);
    setPapersOpen(false);
    setTab("build");
    setAutoState("saved");
    toast.success(`Loaded "${p.title}" (editing in-place).`);
  }

  useEffect(() => {
    if (!requestedPaper || loadedRequestedPaper.current === requestedPaper) return;
    const paper = savedPapers.find((saved) => saved.id === requestedPaper);
    if (!paper) return;
    loadedRequestedPaper.current = requestedPaper;
    loadPaper(paper);
    // The saved-paper list arrives after school membership is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedPaper, savedPapers]);

  async function confirmDeletePaper(p: SavedPaper) {
    if (school.school) {
      const { error } = await supabase.from("saved_papers").delete().eq("id", p.id);
      if (error) {
        toast.error(`Could not delete: ${error.message}`);
        return;
      }
    } else {
      const list = savedPapers.filter((x) => x.id !== p.id);
      localStorage.setItem(PAPERS_KEY, JSON.stringify(list));
    }
    if (activePaperIdRef.current === p.id) {
      invalidateQueuedSaves();
      setActivePaper(null);
    }
    setSavedPapers((list) => list.filter((x) => x.id !== p.id));
    notifySavedPapersChanged();
    toast.success("Paper deleted.");
  }

  const canDeletePaper = (_p: SavedPaper) => !school.school || school.role === "admin";
  const myPaperCount = savedPapers.filter((p) => p.createdBy === school.user?.id).length;

  const byId = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const sectionQuestions = useMemo(() => {
    const out = {} as Record<SectionKey, Question[]>;
    SECTION_KEYS.forEach((key) => {
      out[key] = worksheet.sections[key]
        .map((id) => byId.get(id))
        .filter((q): q is Question => Boolean(q));
    });
    out.A = orderSectionA(out.A);
    return out;
  }, [worksheet.sections, byId]);

  const { totalMarks, totalQuestions, estimatedMinutes, missingFigures, missingSolutions } = useMemo(() => {
    const all = SECTION_KEYS.flatMap((k) => sectionQuestions[k]);
    const marksSum = all.reduce((s, q) => s + q.marks, 0);
    return {
      totalMarks: marksSum,
      totalQuestions: all.length,
      estimatedMinutes: Math.round(marksSum * 1.8),
      missingFigures: all.filter(needsFigureImage).length,
      missingSolutions: all.filter((q) => !q.solution?.trim()),
    };
  }, [sectionQuestions]);

  const paperDuplicates = useMemo(() => {
    try {
      const allQs = SECTION_KEYS.flatMap((k) => sectionQuestions?.[k] ?? []);
      return scanPaperDuplicates(allQs);
    } catch (e) {
      console.error("paperDuplicates computation error:", e);
      return new Map<string, { prevNum: number; similarityPct: number; isExact: boolean }>();
    }
  }, [sectionQuestions]);

  const orderedPaperQuestions = useMemo(
    () => SECTION_KEYS.flatMap((key) => sectionQuestions[key]),
    [sectionQuestions],
  );
  const paperSummary = useMemo(
    () =>
      worksheetSummary(
        orderedPaperQuestions,
        worksheet.config.subject,
        Number(worksheet.config.maxMarks) || 0,
      ),
    [orderedPaperQuestions, worksheet.config.subject, worksheet.config.maxMarks],
  );
  const effectiveInstructionsMode: "board" | "worksheet" =
    worksheet.config.paperMode === "worksheet" || worksheet.config.template === "clean"
      ? "worksheet"
      : "board";
  const liveInstructions = useMemo(
    () =>
      buildInstructionsFromSections(sectionQuestions, {
        mode: effectiveInstructionsMode,
      }),
    [sectionQuestions, effectiveInstructionsMode],
  );
  const subjectQuickOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...SUBJECTS,
          ...questions.flatMap((q) => subjectList(q.subject)),
          ...(worksheet.config.subject.trim() ? [worksheet.config.subject.trim()] : []),
        ]),
      ),
    [questions, worksheet.config.subject],
  );
  // Load diagrams and only fill Class when empty; never overwrite teacher's explicit Class selection.
  const questionSetKey = useMemo(
    () => SECTION_KEYS.flatMap((k) => sectionQuestions[k].map((q) => q.id)).join(","),
    [sectionQuestions],
  );
  useEffect(() => {
    const ids = SECTION_KEYS.flatMap((k) => sectionQuestions[k].map((q) => q.id));
    if (ids.length) void ensureDiagramsLoaded(ids);
    if (!worksheet.config.classLevel?.trim()) {
      const cls = dominantClass(SECTION_KEYS.flatMap((k) => sectionQuestions[k]));
      if (cls) setPaperConfig({ classLevel: cls });
    }
  }, [questionSetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-sync General Instructions with live sections, question counts, marks, and paper mode
  // unless the teacher has manually edited and locked custom instructions.
  useEffect(() => {
    if (totalQuestions === 0) return;
    if (worksheet.config.instructionsLocked) return;
    if (worksheet.config.instructions !== liveInstructions) {
      setPaperConfig({ instructions: liveInstructions });
    }
  }, [
    totalQuestions,
    liveInstructions,
    worksheet.config.instructions,
    worksheet.config.instructionsLocked,
  ]);
  async function solveOne(q: Question) {
    setSolving((s) => new Set(s).add(q.id));
    try {
      const solution = await runSolve({
        data: {
          content: q.content,
          options: q.options,
          subject: q.subject || worksheet.config.subject,
          classLevel: q.classLevel || worksheet.config.classLevel,
          marks: q.marks,
        },
      });
      updateQuestion(q.id, deriveSolvePatch(q, solution));
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not solve this question.");
      return false;
    } finally {
      setSolving((s) => {
        const n = new Set(s);
        n.delete(q.id);
        return n;
      });
    }
  }

  async function solveAllMissing() {
    if (!missingSolutions.length || solveBatchProgress) return;
    solveBatchAbortRef.current = false;
    const queue = [...missingSolutions];
    setSolveBatchProgress({ done: 0, total: queue.length, solved: 0, failed: 0 });
    try {
      const res = await runBatchSolveQueue(
        queue,
        async (q) => {
          setSolving((s) => new Set(s).add(q.id));
          try {
            const solution = await runSolve({
              data: {
                content: q.content,
                options: q.options,
                subject: q.subject || worksheet.config.subject,
                classLevel: q.classLevel || worksheet.config.classLevel,
                marks: q.marks,
              },
            });
            updateQuestion(q.id, deriveSolvePatch(q, solution));
          } finally {
            setSolving((s) => {
              const n = new Set(s);
              n.delete(q.id);
              return n;
            });
          }
        },
        {
          isAborted: () => solveBatchAbortRef.current,
          onProgress: (p) => setSolveBatchProgress(p),
        },
      );
      if (res.status === "rate_limited") {
        toast.warning(
          `Solved ${res.solved} of ${res.total}; paused due to Gemini rate/daily limit (${res.remaining} remaining).`,
        );
      } else if (res.status === "stopped") {
        toast.info(
          `Batch solve stopped after ${res.solved} solution${res.solved === 1 ? "" : "s"} (${res.remaining} remaining).`,
        );
      } else if (res.status === "key_error") {
        toast.error(res.errorMessage || "Gemini key is not configured or invalid.");
      } else if (res.solved > 0) {
        toast.success(
          `${res.solved} solution${res.solved === 1 ? "" : "s"} added.${res.failed > 0 ? ` ${res.failed} could not be solved.` : ""}`,
        );
      } else if (res.errorMessage) {
        toast.error(res.errorMessage);
      }
    } finally {
      solveBatchAbortRef.current = false;
      setSolveBatchProgress(null);
    }
  }

  function printAs(key: boolean) {
    if (totalQuestions === 0) { toast.error("Add some questions to the paper first."); return; }
    const target = key ? "key" : tab === "sheet" ? "sheet" : "preview";
    toast.dismiss();
    setTab(target);
    setTimeout(() => {
      toast.dismiss();
      window.print();
    }, 300);
  }

  const paperConfig = useMemo(
    () => ({
      ...worksheet.config,
      subject: resolvePaperSubject(
        orderedPaperQuestions,
        worksheet.config.subject,
        Boolean(worksheet.config.allowMultiScope),
      ),
      maxMarks: String(paperSummary.maxMarks),
      instructions:
        totalQuestions > 0 && !worksheet.config.instructionsLocked
          ? liveInstructions
          : worksheet.config.instructions,
    }),
    [
      worksheet.config,
      orderedPaperQuestions,
      paperSummary.maxMarks,
      totalQuestions,
      liveInstructions,
    ],
  );

  function buildExportPayload(answerKey = false) {
    let number = 0;
    return {
      title: worksheet.config.examTitle || "Exam Paper",
      school: worksheet.config.school,
      subject: paperConfig.subject,
      classLevel: paperConfig.classLevel,
      time: paperConfig.time,
      maxMarks: paperConfig.maxMarks,
      showTime: paperConfig.showTime,
      answerKey,
      includeAnswerKeyAtEnd: !answerKey && (paperConfig.includeAnswerKeyAtEnd ?? true),
      meta: [
        paperConfig.subject,
        paperConfig.classLevel,
        ...(paperConfig.showTime ? [`Time: ${paperConfig.time}`] : []),
        ...(paperConfig.showMarks ? [`Max Marks: ${paperConfig.maxMarks}`] : []),
      ],
      showSections: paperConfig.showSections,
      showMarks: paperConfig.showMarks,
      fontFamily: paperConfig.fontFamily ?? "cambria",
      fontSize: paperConfig.fontSize ?? "standard",
      pageMargin: paperConfig.pageMargin ?? "standard",
      template: paperConfig.template ?? "cbse",
      academicYear: paperConfig.academicYear ?? "",
      qpCode: paperConfig.qpCode ?? "",
      showRollNo: paperConfig.showRollNo ?? true,
      showPageNumbers: paperConfig.showPageNumbers ?? true,
      footerText: paperConfig.footerText ?? "",
      instructions: paperConfig.instructions,
      sections: SECTION_KEYS.filter((k) => sectionQuestions[k].length > 0).map((k) => ({
        heading: `${SECTION_META[k].title.toUpperCase()}${paperConfig.showMarks ? ` (${SECTION_BANNER[k]})` : ""}`,
        questions: sectionQuestions[k].map((q) => {
          number += 1;
          const options = q.options.map(formatMcqOption);
          const longest = Math.max(0, ...options.map((o) => o.length));
          const per = longest <= 22 ? 4 : longest <= 50 ? 2 : 1;
          const optLines: string[] = [];
          for (let i = 0; i < options.length; i += per) optLines.push(options.slice(i, i + per).join("\t\t"));
          const withYear =
            worksheet.config.showYearTag && q.year ? [q.content, ...optLines, `[${q.year}]`] : [q.content, ...optLines];
          const resolvedFigure = resolveQuestionFigureUrl(q);
          const diagramSvgDataUrl = resolvedFigure?.startsWith("data:image/svg+xml")
            ? (sanitizeImageDataUrl(resolvedFigure)?.dataUrl ?? resolvedFigure)
            : undefined;
          const resolvedSolutionFigure = answerKey ? resolveSolutionFigureUrl(q) : undefined;
          const solutionDiagramSvgDataUrl = resolvedSolutionFigure?.startsWith("data:image/svg+xml")
            ? (sanitizeImageDataUrl(resolvedSolutionFigure)?.dataUrl ?? resolvedSolutionFigure)
            : undefined;
          return {
            number,
            content: withYear.join("\n"),
            marks: q.marks,
            diagramDataUrl: resolvedFigure,
            ...(diagramSvgDataUrl ? { diagramSvgDataUrl } : {}),
            ...(resolvedSolutionFigure ? { solutionDiagramDataUrl: resolvedSolutionFigure } : {}),
            ...(solutionDiagramSvgDataUrl ? { solutionDiagramSvgDataUrl } : {}),
            answer: q.answer ?? "",
            compactAnswer: extractCompactAnswer(q),
            solution: q.solution ?? "",
          };
        }),
      })),
    };
  }

  function handleMarkdown() {
    if (totalQuestions === 0) {
      toast.error("Add some questions to the paper first.");
      return;
    }
    const payload = buildExportPayload();
    const lines = [
      `# ${payload.title}`,
      payload.school ? `**${payload.school}**` : "",
      "",
      payload.meta.join(" · "),
      "",
      ...(payload.instructions ? ["## General Instructions", payload.instructions] : []),
      "",
    ];
    payload.sections.forEach((section) => {
      if (paperConfig.showSections) lines.push(`## ${section.heading}`, "");
      section.questions.forEach((q) => {
        lines.push(`**${q.number}.** ${q.content}${paperConfig.showMarks ? `  \n_[${q.marks} mark${q.marks === 1 ? "" : "s"}]_` : ""}`, "");
      });
    });
    downloadTextFile(`${payload.title.replace(/[^\w-]+/g, "-")}.md`, lines.join("\n"));
    toast.success("Markdown file downloaded.");
  }

  async function drawAllDiagrams() {
    const need = SECTION_KEYS.flatMap((k) => sectionQuestions[k]).filter(needsFigureImage);
    if (!need.length) {
      toast.info("Every figure in this paper already has a diagram.");
      return;
    }
    setDrawing(true);
    let done = 0;
    for (const q of need) {
      try {
        const res = await runDiagram({ data: { content: q.content, figureDescription: q.figureDescription } });
        updateQuestion(q.id, { diagramDataUrl: res.dataUrl, diagramMimeType: res.mimeType });
        done++;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Diagram failed");
        break;
      }
    }
    setDrawing(false);
    if (done) toast.success(`${done} diagram${done === 1 ? "" : "s"} drawn`);
  }

  async function handleDocx(answerKey = false) {
    if (totalQuestions === 0) {
      toast.error("Add some questions to the paper first.");
      return;
    }
    setExporting(true);
    try {
      const allIds = SECTION_KEYS.flatMap((k) => sectionQuestions[k].map((q) => q.id));
      await ensureDiagramsLoaded(allIds);
      const latestById = new Map(getQuestions().map((q) => [q.id, q]));
      const { toPngDataUrl } = await import("@/lib/diagram");
      if (answerKey && missingSolutions.length) {
        toast.warning(`${missingSolutions.length} question(s) have no solution yet — use "Solve all missing" first.`);
      }
      const payload = buildExportPayload(answerKey);
      let flatIdx = 0;
      const flatQs = SECTION_KEYS.flatMap((k) => sectionQuestions[k]);
      for (const section of payload.sections) {
        for (const q of section.questions) {
          const orig = flatQs[flatIdx++];
          const latestQuestion = orig ? (latestById.get(orig.id) ?? orig) : undefined;
          const latestDiagram = latestQuestion ? resolveQuestionFigureUrl(latestQuestion) : q.diagramDataUrl;
          if (latestDiagram) {
            if (latestDiagram.startsWith("data:image/svg+xml")) {
              q.diagramSvgDataUrl = sanitizeImageDataUrl(latestDiagram)?.dataUrl ?? latestDiagram;
            }
            q.diagramDataUrl = await toPngDataUrl(latestDiagram);
          }
          if (answerKey) {
            const latestSolDiagram = latestQuestion
              ? resolveSolutionFigureUrl(latestQuestion)
              : q.solutionDiagramDataUrl;
            if (latestSolDiagram) {
              if (latestSolDiagram.startsWith("data:image/svg+xml")) {
                q.solutionDiagramSvgDataUrl = sanitizeImageDataUrl(latestSolDiagram)?.dataUrl ?? latestSolDiagram;
              }
              q.solutionDiagramDataUrl = await toPngDataUrl(latestSolDiagram);
            }
          }
        }
      }
      const { fileName, base64 } = await runDocx({ data: payload });
      const link = document.createElement("a");
      link.href = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${base64}`;
      link.download = fileName;
      link.click();
      toast.success(answerKey ? "Answer key downloaded." : "Question paper downloaded.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  }

  if (school.role === "parent") {
    return (
      <AppShell>
        <SectionErrorBoundary name="parent_worksheet_builder" title="Practice worksheet builder failed to load">
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading worksheet builder…</p>}>
            <ParentWorksheetBuilder />
          </Suspense>
        </SectionErrorBoundary>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="no-print mb-5 flex flex-col gap-3 border-b border-border pb-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="font-display text-2xl font-bold">Paper Designer</h1>
            {school.user && autoState !== "idle" && (
              <span className={`text-xs ${autoState === "error" ? "text-destructive" : "text-muted-foreground"}`}>
                {autoState === "saving" ? "Saving…" : autoState === "saved" ? "Saved" : "Save failed"}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
            {totalQuestions} questions · {totalMarks} marks · ~{estimatedMinutes} min
            {school.school && school.role !== "admin" ? ` · ${myPaperCount} saved` : ""}
          </p>
        </div>

        <div className="inline-flex w-fit items-center gap-1 rounded-lg border border-border bg-muted p-1" role="tablist" aria-label="Paper view">
          {(["build", "preview", "sheet", "key"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                tab === t
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t === "build" ? "Build" : t === "preview" ? "Preview" : t === "sheet" ? "A4 sheet" : "Answer key"}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {totalQuestions > 0 && perms.canSlides && (
            <button
              type="button"
              onClick={() => void handleConvertToSlides()}
              disabled={convertingSlides}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-accent px-3.5 text-sm font-semibold text-accent-foreground shadow-paper hover:opacity-90 disabled:opacity-60"
            >
              {convertingSlides ? <Loader2 className="size-4 animate-spin" /> : <Presentation className="size-4" />}
              Convert to Slides
            </button>
          )}
          <button
            type="button"
            onClick={() => setPapersOpen(true)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-3 text-sm font-medium hover:bg-muted tabular-nums"
          >
            <FolderOpen className="size-4" />
            Saved{savedPapers.length > 0 ? ` (${savedPapers.length})` : ""}
          </button>
          <button
            type="button"
            onClick={() => void savePaper()}
            disabled={savingPaper}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-60"
          >
            {savingPaper ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save
          </button>
          <button
            type="button"
            onClick={() => void saveAsCopy()}
            disabled={savingPaper || totalQuestions === 0}
            title="Save a separate versioned copy (e.g. v2)"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-input bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            <Copy className="size-4" /> Save as Copy
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={exporting}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-3.5 text-sm font-semibold text-primary-foreground shadow-paper hover:opacity-90 disabled:opacity-60"
              >
                {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                Export
                <ChevronDown className="size-3.5 opacity-80" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Question Paper</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => printAs(false)}>
                <Printer className="size-4" /> Print / Save as PDF
              </DropdownMenuItem>
              <DropdownMenuItem disabled={exporting} onSelect={() => void handleDocx(false)}>
                <FileDown className="size-4" /> Word (.docx)
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  if (totalQuestions === 0) {
                    toast.error("Add some questions to the paper first.");
                    return;
                  }
                  setLatexModal({ answerKey: false });
                }}
              >
                <Code2 className="size-4" /> LaTeX source (.tex)
              </DropdownMenuItem>
              {(!school.school || school.role === "admin") && (
                <DropdownMenuItem onSelect={handleMarkdown}>
                  <Download className="size-4" /> Markdown (.md)
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Answer Key &amp; Marking Scheme</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => printAs(true)}>
                <Printer className="size-4" /> Answer key PDF
              </DropdownMenuItem>
              <DropdownMenuItem disabled={exporting} onSelect={() => void handleDocx(true)}>
                <FileDown className="size-4" /> Answer key Word (.docx)
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  if (totalQuestions === 0) {
                    toast.error("Add some questions to the paper first.");
                    return;
                  }
                  setLatexModal({ answerKey: true });
                }}
              >
                <Code2 className="size-4" /> Answer key LaTeX (.tex)
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={savingPaper || totalQuestions === 0} onSelect={() => void saveAsCopy()}>
                <Copy className="size-4" /> Save as copy (new version)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={newPaper}>
                <FilePlus className="size-4" /> Start new blank paper
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {totalQuestions > 0 && editPolicy.badgeLabel && (
        <div
          data-testid="worksheet-edit-lock-bar"
          className={`no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-sm shadow-paper ${
            isTeacherLocked
              ? "border-amber-500/40 bg-amber-500/10 text-foreground"
              : "border-border bg-card text-foreground"
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {isTeacherLocked ? (
              <Lock className="size-4 shrink-0 text-amber-700 dark:text-amber-300" />
            ) : (
              <Unlock className="size-4 shrink-0 text-primary" />
            )}
            <span>{editPolicy.badgeLabel}</span>
          </div>
          {editPolicy.helperText && (
            <span className="text-xs text-muted-foreground">{editPolicy.helperText}</span>
          )}
        </div>
      )}

      {(missingFigures > 0 || (missingSolutions.length > 0 && totalQuestions > 0)) && (
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm shadow-paper">
          <span className="text-muted-foreground tabular-nums">
            Paper readiness:{" "}
            {[
              missingFigures > 0 ? `${missingFigures} missing figure${missingFigures === 1 ? "" : "s"}` : "",
              missingSolutions.length > 0 ? `${missingSolutions.length} missing solution${missingSolutions.length === 1 ? "" : "s"}` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {missingFigures > 0 && (
              <button
                type="button"
                onClick={() => void drawAllDiagrams()}
                disabled={drawing}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-muted disabled:opacity-60"
              >
                {drawing ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5 text-primary" />}
                AI-draw figures ({missingFigures})
              </button>
            )}
            {missingSolutions.length > 0 && totalQuestions > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void solveAllMissing()}
                  disabled={solving.size > 0 || Boolean(solveBatchProgress)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-muted disabled:opacity-60"
                >
                  {solving.size > 0 || solveBatchProgress ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="size-3.5 text-primary" />
                  )}
                  {solveBatchProgress
                    ? `Solving ${solveBatchProgress.done}/${solveBatchProgress.total}…`
                    : `Solve missing (${missingSolutions.length})`}
                </button>
                {solveBatchProgress && (
                  <button
                    type="button"
                    onClick={() => {
                      solveBatchAbortRef.current = true;
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 text-xs font-medium text-destructive hover:bg-destructive/20"
                  >
                    <X className="size-3.5" /> Stop
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {tab === "build" && (
        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="no-print space-y-3 rounded-xl border border-border bg-card p-4 shadow-paper lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto">
            <h2 className="font-display text-base font-bold">Paper configuration</h2>
            <Field
              label="School / institution"
              value={worksheet.config.school}
              onChange={(v) => setPaperConfig({ school: v })}
            />
            <Field
              label="Exam title"
              value={worksheet.config.examTitle}
              onChange={(v) => setPaperConfig({ examTitle: v })}
            />
            <label className="block text-xs font-medium text-muted-foreground">Board / exam
              <select aria-label="Paper board / exam" value={worksheet.config.board ?? ""} onChange={(e) => setPaperConfig({ board: e.target.value })} className={`${fieldClass} mt-1`}>
                <option value="">Not specified</option>
                {[...new Set([...BOARDS, ...(worksheet.config.board ? [worksheet.config.board] : [])])].map((b) => <option key={b}>{b}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-muted-foreground">
              Subject
              <input
                list="designer-subject-options"
                value={worksheet.config.subject}
                onChange={(e) => setPaperConfig({ subject: e.target.value })}
                placeholder="e.g. Applied Mathematics"
                className={`${fieldClass} mt-1`}
              />
              <datalist id="designer-subject-options">
                {subjectQuickOptions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            <label className="block text-xs font-medium text-muted-foreground">
              Class
              <input
                list="designer-class-options"
                value={worksheet.config.classLevel}
                onChange={(e) => setPaperConfig({ classLevel: e.target.value })}
                placeholder="e.g. Class 12"
                className={`${fieldClass} mt-1`}
              />
              <datalist id="designer-class-options">
                {CLASS_LEVELS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={Boolean(worksheet.config.allowMultiScope)}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  if (enabled) {
                    const combinedSubjects = Array.from(
                      new Set(orderedPaperQuestions.flatMap((q) => subjectList(q.subject))),
                    ).join(", ");
                    const combinedClasses = Array.from(
                      new Set(orderedPaperQuestions.flatMap((q) => classList(q.classLevel))),
                    ).join(", ");
                    setPaperConfig({
                      allowMultiScope: true,
                      ...(combinedSubjects ? { subject: combinedSubjects } : {}),
                      ...(combinedClasses ? { classLevel: combinedClasses } : {}),
                    });
                  } else {
                    const firstSubject = subjectList(worksheet.config.subject)[0];
                    const firstClass = classList(worksheet.config.classLevel)[0];
                    setPaperConfig({
                      allowMultiScope: false,
                      ...(firstSubject && worksheet.config.subject.includes(",")
                        ? { subject: firstSubject }
                        : {}),
                      ...(firstClass && worksheet.config.classLevel.includes(",")
                        ? { classLevel: firstClass }
                        : {}),
                    });
                  }
                }}
              />
              Allow multiple subjects / classes
            </label>
            <Field
              label="Time allowed"
              value={worksheet.config.time}
              onChange={(v) => setPaperConfig({ time: v })}
            />
            <Field
              label="Maximum marks"
              value={paperConfig.maxMarks}
              onChange={(v) => setPaperConfig({ maxMarks: v })}
              readOnly={totalQuestions > 0}
            />
            {totalQuestions > 0 && <p className="-mt-2 text-xs text-muted-foreground">Maximum marks are calculated from the questions in this paper.</p>}
            <div className="space-y-2 rounded-lg border border-border/70 bg-background/60 p-2.5">
              <Field
                label="Watermark text (optional)"
                value={worksheet.config.watermark}
                onChange={(v) => setPaperConfig({ watermark: v })}
              />
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted">
                  <span>{worksheet.config.watermarkLogoDataUrl ? "Change watermark logo" : "Upload logo (PNG/SVG/JPG)"}</span>
                  <input
                    type="file"
                    accept="image/png,image/svg+xml,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      if (!file.type.startsWith("image/") || file.size > 3 * 1024 * 1024) {
                        toast.error("Please pick an image under 3 MB.");
                        return;
                      }
                      const r = new FileReader();
                      r.onload = () => {
                        const safe = sanitizeImageDataUrl(String(r.result));
                        if (!safe) {
                          toast.error("Unsupported logo image.");
                          return;
                        }
                        setPaperConfig({ watermarkLogoDataUrl: safe.dataUrl });
                        toast.success("Worksheet watermark logo added.");
                      };
                      r.readAsDataURL(file);
                    }}
                  />
                </label>
                {worksheet.config.watermarkLogoDataUrl && (
                  <>
                    <img
                      src={worksheet.config.watermarkLogoDataUrl}
                      alt="Worksheet watermark logo"
                      referrerPolicy="no-referrer"
                      className="h-6 max-w-14 rounded border border-border bg-white object-contain p-0.5"
                    />
                    <button
                      type="button"
                      onClick={() => setPaperConfig({ watermarkLogoDataUrl: undefined })}
                      className="rounded border border-input px-2 py-0.5 text-[11px] text-destructive hover:bg-muted"
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
              {(worksheet.config.watermark.trim() || worksheet.config.watermarkLogoDataUrl) && (
                <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] text-muted-foreground">
                  <label className="col-span-2 block">
                    Position
                    <select
                      className={`${fieldClass} mt-1 text-xs`}
                      value={worksheet.config.watermarkPosition ?? "center_diagonal"}
                      onChange={(e) => {
                        const pos = e.target.value as SlideWatermarkPosition;
                        const def = defaultWatermarkStyleForPosition(pos);
                        setPaperConfig({
                          watermarkPosition: pos,
                          watermarkOpacity: def.opacity,
                          watermarkRotation: def.rotation,
                        });
                      }}
                    >
                      <option value="center_diagonal">Center Diagonal</option>
                      <option value="bottom_right">Bottom-Right Corner</option>
                      <option value="top_right">Top-Right Corner</option>
                      <option value="tiled">Tiled Pattern</option>
                    </select>
                  </label>
                  <label className="block">
                    <div className="flex justify-between">
                      <span>Opacity</span>
                      <span className="font-mono tabular-nums">{worksheet.config.watermarkOpacity ?? 12}%</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={50}
                      value={worksheet.config.watermarkOpacity ?? 12}
                      onChange={(e) => setPaperConfig({ watermarkOpacity: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label className="block">
                    <div className="flex justify-between">
                      <span>Rotation</span>
                      <span className="font-mono tabular-nums">{worksheet.config.watermarkRotation ?? -30}°</span>
                    </div>
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      step={5}
                      value={worksheet.config.watermarkRotation ?? -30}
                      onChange={(e) => setPaperConfig({ watermarkRotation: Number(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                </div>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={worksheet.config.showYearTag}
                onChange={(e) => setPaperConfig({ showYearTag: e.target.checked })}
              />
              Show year tag on questions
            </label>
            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-xs font-semibold text-muted-foreground">Worksheet display</p>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={worksheet.config.showSections} onChange={(e) => setPaperConfig({ showSections: e.target.checked })} />
                Show section headings
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={worksheet.config.showMarks} onChange={(e) => setPaperConfig({ showMarks: e.target.checked })} />
                Show marks
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={worksheet.config.showTime} onChange={(e) => setPaperConfig({ showTime: e.target.checked })} />
                Show time allowed
              </label>
              <label className="block text-xs font-medium text-muted-foreground">
                Font
                <select className={fieldClass + " mt-1"} value={worksheet.config.fontFamily ?? "cambria"} onChange={(e) => setPaperConfig({ fontFamily: e.target.value as "cambria" })}>
                  <option value="cambria">Cambria (board exam style)</option>
                  <option value="times">Times New Roman</option>
                  <option value="sans">Clean sans-serif</option>
                </select>
              </label>
              <label className="block text-xs font-medium text-muted-foreground">
                Text size
                <select className={fieldClass + " mt-1"} value={worksheet.config.fontSize ?? "standard"} onChange={(e) => setPaperConfig({ fontSize: e.target.value as "standard" })}>
                  <option value="compact">Compact (saves paper)</option>
                  <option value="standard">Standard</option>
                  <option value="large">Large</option>
                </select>
              </label>
              <label className="block text-xs font-medium text-muted-foreground">
                Paper template
                <select className={fieldClass + " mt-1"} value={worksheet.config.template ?? "cbse"} onChange={(e) => setPaperConfig({ template: e.target.value as "cbse" })}>
                  <option value="cbse">CBSE board style</option>
                  <option value="clean">Clean worksheet</option>
                </select>
              </label>
              <Field label="Academic year / session" value={worksheet.config.academicYear ?? ""} onChange={(v) => setPaperConfig({ academicYear: v })} />
              <Field label="Q.P. code / set" value={worksheet.config.qpCode ?? ""} onChange={(v) => setPaperConfig({ qpCode: v })} />
              <Field label="Footer text" value={worksheet.config.footerText ?? ""} onChange={(v) => setPaperConfig({ footerText: v })} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={worksheet.config.showRollNo ?? true} onChange={(e) => setPaperConfig({ showRollNo: e.target.checked })} />
                Show Roll No. boxes
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={worksheet.config.showPageNumbers ?? true} onChange={(e) => setPaperConfig({ showPageNumbers: e.target.checked })} />
                Show page numbers
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={worksheet.config.includeAnswerKeyAtEnd ?? true}
                  onChange={(e) => setPaperConfig({ includeAnswerKeyAtEnd: e.target.checked })}
                />
                Include Answer Key at end
              </label>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-muted-foreground">
                  General instructions{" "}
                  <span className="font-normal">
                    ({worksheet.config.instructionsLocked ? "custom locked" : "auto-synced"})
                  </span>
                </label>
                {worksheet.config.instructionsLocked ? (
                  <button
                    type="button"
                    className="text-xs text-primary underline"
                    onClick={() => {
                      setPaperConfig({
                        instructions: liveInstructions,
                        instructionsLocked: false,
                      });
                      toast.success("Instructions synced with paper sections and marks.");
                    }}
                  >
                    Auto-sync from paper
                  </button>
                ) : (
                  <button
                    type="button"
                    className="text-xs text-muted-foreground underline hover:text-foreground"
                    onClick={() => {
                      setPaperConfig({ instructionsLocked: true });
                      toast.success("Custom instructions locked.");
                    }}
                  >
                    Lock custom
                  </button>
                )}
              </div>
              <textarea
                rows={7}
                value={paperConfig.instructions}
                onChange={(e) =>
                  setPaperConfig({
                    instructions: e.target.value,
                    instructionsLocked: true,
                  })
                }
                className={fieldClass}
              />
            </div>
            <button
              type="button"
              disabled={isTeacherLocked}
              onClick={() => {
                clearWorksheet();
                setActivePaper(null);
                setIsPostSavePhase(false);
                setUsedPostSaveMutation(false);
                setPaperConfig({
                  isGenerated: false,
                  postSaveEditUsed: false,
                  hasUsedSingleEdit: false,
                  allowMultiScope: false,
                  instructionsLocked: false,
                });
                toast.success("Paper cleared.");
              }}
              className="w-full rounded-md border border-input px-3 py-2 text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              Clear all sections
            </button>
          </aside>

          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-card p-4 shadow-paper">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Marks target
                  </span>
                  <div className="inline-flex items-center gap-1">
                    {[20, 30, 40, 50, 80].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setTargetMarks(preset)}
                        className={`rounded-md border px-2 py-0.5 text-xs font-medium tabular-nums transition-colors ${
                          targetMarks === preset
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={5}
                      max={300}
                      aria-label="Custom marks target"
                      value={targetMarks}
                      onChange={(e) => setTargetMarks(Math.max(1, Number(e.target.value) || 1))}
                      className="w-16 rounded-md border border-input bg-background px-2 py-0.5 text-xs font-medium tabular-nums"
                    />
                  </div>
                </div>
                {perms.canBank && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isTeacherLocked}
                      onClick={() => setBrowse({})}
                      className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-paper hover:opacity-90 disabled:opacity-50"
                    >
                      <Library className="size-3.5" /> Add from Bank
                    </button>
                    <button
                      type="button"
                      onClick={() => setAutoOpen(true)}
                      className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md bg-accent px-3 text-xs font-semibold text-accent-foreground hover:opacity-90"
                    >
                      <Wand2 className="size-3.5" /> Auto-Select
                    </button>
                  </div>
                )}
              </div>

              {(() => {
                const diff = targetMarks - totalMarks;
                const pct = targetMarks > 0 ? Math.min(100, Math.round((totalMarks / targetMarks) * 100)) : 0;
                const barCls =
                  diff < 0 ? "bg-destructive" : diff === 0 && totalMarks > 0 ? "bg-success" : "bg-primary";
                const statusLabel =
                  diff < 0
                    ? `${Math.abs(diff)} marks over target`
                    : diff === 0 && totalMarks > 0
                      ? "Target reached"
                      : `${diff} marks remaining`;
                const statusCls =
                  diff < 0
                    ? "text-destructive font-semibold"
                    : diff === 0 && totalMarks > 0
                      ? "text-success font-semibold"
                      : "text-muted-foreground";
                return (
                  <div className="mt-3 space-y-2">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${barCls}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                      <span>
                        <strong className="text-foreground">{totalMarks}</strong>
                        <span className="text-muted-foreground"> / {targetMarks} marks · </span>
                        <span className={statusCls}>{statusLabel}</span>
                      </span>
                      <span className="text-muted-foreground">
                        {SECTION_KEYS.map((k) => `${k}: ${sectionQuestions[k].reduce((s, q) => s + q.marks, 0)}`).join(" · ")}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>
            {totalQuestions === 0 && (
              <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center">
                <h2 className="font-display text-lg font-bold">No questions added yet</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {perms.canBank
                    ? "Use “Add from Question Bank” or “Auto-Select Questions” above — questions land in the right section automatically."
                    : (
                      <>
                        Open the{" "}
                        <Link to="/" className="text-primary underline">
                          question bank
                        </Link>{" "}
                        and use “Add to worksheet”. Questions land in the right section automatically.
                      </>
                    )}
                </p>
              </div>
            )}
            {SECTION_KEYS.map((key) => (
              <section key={key} className="rounded-xl border border-border bg-card shadow-paper">
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                  <div>
                    <h2 className="font-display text-base font-bold">{SECTION_META[key].title}</h2>
                    <p className="text-xs text-muted-foreground">{SECTION_META[key].hint}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {perms.canBank && (
                      <button
                        type="button"
                        disabled={isTeacherLocked}
                        onClick={() => setBrowse({ section: key })}
                        className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
                      >
                        <Plus className="size-3" /> Add to this section
                      </button>
                    )}
                    <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                      {sectionQuestions[key].length} Q ·{" "}
                      {sectionQuestions[key].reduce((s, q) => s + q.marks, 0)} marks
                    </span>
                  </div>
                </header>
                <ul className="divide-y divide-border">
                  {sectionQuestions[key].map((q) => {
                    const realIdx = worksheet.sections[key].indexOf(q.id);
                    const isFav = favorites.has(q.id);
                    const isUnique = hasQuestionTag(q, UNIQUE_QUESTION_TAG);
                    const metaLine = [q.chapter, q.source, q.year].filter(Boolean).join(" · ");
                    return (
                    <li key={q.id} className="flex gap-3 p-4">
                      <div className="flex flex-col gap-1">
                        <button
                          type="button"
                          disabled={isTeacherLocked}
                          onClick={() => {
                            if (realIdx >= 0) {
                              moveInSection(key, realIdx, -1);
                              if (isTeacherFinalSession) {
                                handleQuestionModification("Question moved", { lockImmediatelyForTeacher: false });
                              }
                            }
                          }}
                          className="rounded border border-input p-1 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                          aria-label="Move up"
                        >
                          <ArrowUp className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isTeacherLocked}
                          onClick={() => {
                            if (realIdx >= 0) {
                              moveInSection(key, realIdx, 1);
                              if (isTeacherFinalSession) {
                                handleQuestionModification("Question moved", { lockImmediatelyForTeacher: false });
                              }
                            }
                          }}
                          className="rounded border border-input p-1 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                          aria-label="Move down"
                        >
                          <ArrowDown className="size-3.5" />
                        </button>
                      </div>
                      <div className="min-w-0 flex-1">
                        <MathText className="text-sm">{cleanQuestionContent(q.content)}</MathText>
                        {q.options.map((o, i) => (
                          <MathText key={i} className="text-sm">
                            {formatMcqOption(o, i)}
                          </MathText>
                        ))}
                        {(q.figureSvg?.trim() || q.diagramDataUrl) && (
                          <QuestionFigure
                            figureSvg={q.figureSvg}
                            diagramDataUrl={q.diagramDataUrl}
                            alt={q.figureDescription || "Question diagram"}
                            className="mt-2 max-w-full rounded border border-border bg-white object-contain"
                          />
                        )}
                        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                          <span
                            title="Staff-only Question ID (hidden from printouts, exports, and slides)"
                            className="rounded border border-border bg-muted/80 px-1.5 py-0.5 font-mono text-[11px] font-medium tracking-tight text-muted-foreground"
                          >
                            {formatStaffQuestionId(q)}
                          </span>
                          {canTagQuestions && (
                            <>
                              <button
                                type="button"
                                aria-pressed={isFav}
                                aria-label={isFav ? "Remove from favorites" : "Tag as favorite"}
                                onClick={() => {
                                  const nowFav = toggleFavorite(q.id);
                                  toast.success(nowFav ? "Added to Favorites." : "Removed from Favorites.");
                                }}
                                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 font-medium transition-colors ${
                                  isFav
                                    ? "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                                    : "border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                                }`}
                              >
                                <Star className={`size-3.5 ${isFav ? "fill-amber-500 text-amber-500" : ""}`} />
                                Favorite
                              </button>
                              <button
                                type="button"
                                aria-pressed={isUnique}
                                aria-label={isUnique ? "Remove Unique question tag" : "Tag as Unique question"}
                                onClick={() => {
                                  const { tags: nextTags, added } = toggleQuestionTag(q.tags, UNIQUE_QUESTION_TAG);
                                  updateQuestion(q.id, { tags: nextTags });
                                  toast.success(added ? "Tagged as Unique question." : "Removed Unique tag.");
                                }}
                                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 font-medium transition-colors ${
                                  isUnique
                                    ? "border-primary/50 bg-primary/10 text-primary"
                                    : "border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                                }`}
                              >
                                <Gem className="size-3.5" />
                                Unique
                              </button>
                              <select
                                aria-label="Question difficulty"
                                value={q.difficulty}
                                onChange={(e) => {
                                  const nextDiff = e.target.value as Difficulty;
                                  updateQuestion(q.id, { difficulty: nextDiff });
                                  toast.success(`Difficulty set to ${nextDiff}.`);
                                }}
                                className={`rounded-md border px-2 py-0.5 text-xs font-medium outline-none focus:ring-2 focus:ring-ring/40 ${
                                  q.difficulty === "HOTS"
                                    ? "border-violet-500/50 bg-violet-500/10 text-violet-700 dark:text-violet-300"
                                    : "border-input bg-background text-foreground"
                                }`}
                              >
                                {DIFFICULTIES.map((d) => (
                                  <option key={d} value={d}>
                                    {d}
                                  </option>
                                ))}
                              </select>
                            </>
                          )}
                          {metaLine && (
                            <span className="truncate text-muted-foreground">{metaLine}</span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded border border-border bg-card px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                            {formatQuestionTypeLabel(q)}
                          </span>
                          <span className="text-xs font-medium text-muted-foreground tabular-nums">
                            {q.marks} m
                          </span>
                        </div>
                        <select
                          value={key}
                          disabled={isTeacherLocked}
                          onChange={(e) => {
                            moveToSection(q.id, e.target.value as SectionKey);
                            if (isTeacherFinalSession) {
                              handleQuestionModification("Question moved to section", { lockImmediatelyForTeacher: false });
                            }
                          }}
                          className="rounded border border-input bg-card px-1.5 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {SECTION_KEYS.map((s) => (
                            <option key={s} value={s}>
                              Section {s}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isTeacherLocked}
                            onClick={() => setEditingQuestion(q)}
                            title={
                              isTeacherLocked
                                ? "Locked for Teacher · Admin access only"
                                : isTeacherFinalSession
                                  ? "Edit this question (uses final post-save edit session)"
                                  : "Edit this question"
                            }
                            className="inline-flex items-center gap-1 rounded border border-input px-2 py-1 text-xs font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-45"
                            aria-label="Edit question"
                          >
                            <Pencil className="size-3" /> Edit
                          </button>
                          {perms.canBank && (
                            <button
                              type="button"
                              disabled={isTeacherLocked}
                              onClick={() => setSwapState({ section: key, questionId: q.id })}
                              title={
                                isTeacherLocked
                                  ? "Locked for Teacher · Admin access only"
                                  : isTeacherFinalSession
                                    ? "Swap with another bank question (uses final post-save edit session)"
                                    : "Swap with another bank question"
                              }
                              className="inline-flex items-center gap-1 rounded border border-input px-2 py-1 text-xs font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-45"
                              aria-label="Swap question"
                            >
                              <RefreshCw className="size-3" /> Swap
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isTeacherLocked}
                            onClick={() => {
                              const nextSections = { ...worksheet.sections };
                              SECTION_KEYS.forEach((s) => {
                                nextSections[s] = nextSections[s].filter((qid) => qid !== q.id);
                              });
                              removeFromWorksheet(q.id);
                              handleQuestionModification("Question removed", {
                                sectionsOverride: nextSections,
                                lockImmediatelyForTeacher: isTeacherFinalSession,
                              });
                            }}
                            title={
                              isTeacherLocked
                                ? "Locked for Teacher · Admin access only"
                                : isTeacherFinalSession
                                  ? "Remove question (uses final post-save edit session)"
                                  : "Remove question"
                            }
                            className="rounded border border-input p-1 text-muted-foreground hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40"
                            aria-label="Remove question"
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    </li>
                    );
                  })}
                  {sectionQuestions[key].length === 0 && (
                    <li className="px-4 py-6 text-center text-xs text-muted-foreground">
                      Empty section
                    </li>
                  )}
                </ul>
              </section>
            ))}
            {totalQuestions > 0 && (
              <div className="sticky bottom-2 z-10 flex flex-wrap gap-x-4 rounded-lg border border-primary/40 bg-card px-4 py-2 text-sm shadow-paper">
                <strong>Total: {totalQuestions} questions · {totalMarks} marks</strong>
                {SECTION_KEYS.map((k) => (
                  <span key={k} className="text-muted-foreground">
                    {k}: {sectionQuestions[k].reduce((s, q) => s + q.marks, 0)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "sheet" && (
        <SheetToolbar config={paperConfig} set={setPaperConfig} zoom={zoom} setZoom={setZoom} />
      )}
      {tab !== "build" && (
        <SectionErrorBoundary
          name="designer_paper_sheet"
          title="Preview could not render"
          resetKey={`${tab}:${questionSetKey}`}
        >
          <PaperSheet
            a4={tab === "sheet"}
            zoom={zoom}
            answerKey={tab === "key"}
            onSolve={(q) => void solveOne(q)}
            solving={solving}
            config={paperConfig}
            sectionQuestions={sectionQuestions}
            paperDuplicates={paperDuplicates}
          />
        </SectionErrorBoundary>
      )}
      {autoOpen && (
        <Suspense fallback={null}>
          <AutoSelectDialog
            defaults={{ board: worksheet.config.board || "All", classLevel: worksheet.config.classLevel, subject: worksheet.config.subject }}
            onClose={() => setAutoOpen(false)}
          />
        </Suspense>
      )}
      {(browse || swapState) && (
        <Suspense fallback={null}>
          <BankBrowserDialog
            section={swapState?.section ?? browse?.section}
            swapTarget={
              swapState
                ? {
                    section: swapState.section,
                    questionId: swapState.questionId,
                    willLockOnSave: isTeacherFinalSession,
                    onSwapped: (newQuestionId) => {
                      const nextSections = { ...worksheet.sections };
                      const list = [...nextSections[swapState.section]];
                      const idx = list.indexOf(swapState.questionId);
                      if (idx >= 0) {
                        list[idx] = newQuestionId;
                        nextSections[swapState.section] = list;
                      }
                      const ok = replaceInWorksheet(swapState.section, swapState.questionId, newQuestionId);
                      if (ok) {
                        handleQuestionModification("Question swapped", {
                          sectionsOverride: nextSections,
                          lockImmediatelyForTeacher: isTeacherFinalSession,
                        });
                      }
                    },
                  }
                : undefined
            }
            onClose={() => {
              setBrowse(null);
              setSwapState(null);
            }}
          />
        </Suspense>
      )}
      {editingQuestion && (
        <EditWorksheetQuestionDialog
          question={editingQuestion}
          willLockOnSave={isTeacherFinalSession}
          onClose={() => setEditingQuestion(null)}
          onSave={(patch) => {
            updateQuestion(editingQuestion.id, patch);
            setEditingQuestion(null);
            handleQuestionModification("Question updated", {
              lockImmediatelyForTeacher: isTeacherFinalSession,
            });
          }}
        />
      )}
      {papersOpen && (
        <SavedPapersDialog
          papers={savedPapers}
          questions={questions}
          creatorLabels={creatorLabels}
          canDelete={canDeletePaper}
          onLoad={loadPaper}
          onDelete={(p) => setPendingDeletePaper(p)}
          onClose={() => setPapersOpen(false)}
        />
      )}
      {latexModal && (
        <Suspense fallback={null}>
          <LatexExportDialog
            config={paperConfig}
            sectionQuestions={sectionQuestions}
            initialAnswerKey={latexModal.answerKey}
            onClose={() => setLatexModal(null)}
          />
        </Suspense>
      )}
      <ConfirmDialog
        open={pendingDeletePaper !== null}
        title="Delete saved paper?"
        description={
          pendingDeletePaper
            ? `Delete "${pendingDeletePaper.title}"? This cannot be undone.`
            : undefined
        }
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          const target = pendingDeletePaper;
          setPendingDeletePaper(null);
          if (target) void confirmDeletePaper(target);
        }}
        onCancel={() => setPendingDeletePaper(null)}
      />
    </AppShell>
  );
}

function PaperSheet({
  config,
  sectionQuestions,
  answerKey,
  a4 = false,
  zoom = 1,
  onSolve,
  solving,
  paperDuplicates,
}: {
  onSolve?: (q: Question) => void;
  solving?: Set<string>;
  config: ReturnType<typeof useWorksheet>["config"];
  sectionQuestions: Record<SectionKey, Question[]>;
  answerKey: boolean;
  a4?: boolean;
  zoom?: number;
  paperDuplicates: Map<string, { prevNum: number; similarityPct: number; isExact: boolean }>;
}) {
  const marginMm = MARGIN_MM[config.pageMargin ?? "standard"];
  let number = 0;
  const fontFamily = { cambria: "Cambria, 'Cambria Math', Georgia, serif", times: "'Times New Roman', Times, serif", sans: "Arial, Helvetica, sans-serif" }[config.fontFamily ?? "cambria"];
  const fontPx = { compact: 12, standard: 14, large: 16 }[config.fontSize ?? "standard"];
  return (
    <div className={a4 ? "sheet-desk print-desk overflow-auto rounded-xl bg-muted p-2 md:p-6" : ""}>
    <div
      style={
        a4
          ? { containerType: "inline-size", fontFamily, fontSize: fontPx, lineHeight: 1.35, width: "210mm", minHeight: "297mm", padding: `${marginMm}mm`, zoom, backgroundImage: "repeating-linear-gradient(to bottom, transparent 0, transparent calc(297mm - 1px), hsl(0 70% 50% / 0.35) calc(297mm - 1px), hsl(0 70% 50% / 0.35) 297mm)" }
          : { containerType: "inline-size", fontFamily, fontSize: fontPx, lineHeight: 1.35 }
      }
      className={a4 ? "print-sheet relative isolate mx-auto overflow-hidden bg-card text-card-foreground shadow-paper" : "print-sheet relative isolate mx-auto max-w-[820px] overflow-hidden rounded-xl border border-border bg-card p-10 shadow-paper"}
    >
      <style>{`@media print { @page { size: A4; margin: ${marginMm}mm; } }`}</style>
      {(config.watermark?.trim() || config.watermarkLogoDataUrl) && (
        <SlideWatermarkLayer
          fgHex="0F172A"
          watermark={{
            enabled: true,
            type:
              config.watermark?.trim() && config.watermarkLogoDataUrl
                ? "both"
                : config.watermarkLogoDataUrl
                  ? "logo"
                  : "text",
            text: config.watermark || "",
            logoDataUrl: config.watermarkLogoDataUrl,
            position: config.watermarkPosition ?? "center_diagonal",
            opacity: config.watermarkOpacity ?? 12,
            scale: config.watermarkScale ?? 100,
            rotation: config.watermarkRotation ?? -30,
          }}
        />
      )}
      {config.paperMode === "worksheet" ? (
        <header className="border-b border-foreground/40 pb-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="min-w-0">
              {config.school && (
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {config.school}
                </p>
              )}
              <h2 className="font-display text-lg font-bold">
                {config.examTitle}
                {config.setLabel ? ` (${config.setLabel})` : ""}
                {answerKey ? " — Answer Key" : ""}
              </h2>
              <p className="text-xs text-muted-foreground">
                {[config.subject, config.classLevel, config.academicYear ? `Session ${config.academicYear}` : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            {(config.showTime || config.showMarks) && (
              <div className="shrink-0 text-right text-xs font-semibold tabular-nums">
                {config.showMarks && <div>Marks: {config.maxMarks}</div>}
                {config.showTime && <div>Time: {config.time}</div>}
              </div>
            )}
          </div>
          {!answerKey && (
            <div className="mt-2.5 grid grid-cols-3 gap-3 border-t border-foreground/20 pt-2 text-xs">
              <div className="border-b border-dotted border-foreground/50 pb-0.5">Name:</div>
              <div className="border-b border-dotted border-foreground/50 pb-0.5">Class / Sec:</div>
              <div className="border-b border-dotted border-foreground/50 pb-0.5">Date:</div>
            </div>
          )}
        </header>
      ) : (
        <>
          {(config.template ?? "cbse") === "cbse" && (
            <div className="mb-2 flex items-start justify-between text-xs">
              <span className="flex items-center gap-3">
                {config.qpCode ? <span>Q.P. Code: {config.qpCode}</span> : null}
                {config.setLabel ? <span className="font-semibold">{config.setLabel}</span> : null}
              </span>
              {(config.showRollNo ?? true) && (
                <span className="flex items-center gap-1">
                  Roll No.
                  {Array.from({ length: 8 }).map((_, i) => (
                    <span key={i} className="inline-block size-5 border border-foreground/60" />
                  ))}
                </span>
              )}
            </div>
          )}
          <header className={`pb-4 text-center ${(config.template ?? "cbse") === "cbse" ? "border-b-2 border-double border-foreground/60" : "border-b border-foreground/20"}`}>
            {config.school && (
              <h1 className="font-display text-xl font-bold uppercase">{config.school}</h1>
            )}
            <h2 className="font-display text-lg font-bold">
              {config.examTitle}
              {config.setLabel && (config.template ?? "cbse") !== "cbse" ? ` — ${config.setLabel}` : ""}
              {answerKey ? " — Marking Scheme" : ""}
            </h2>
            <p className="mt-1 text-sm">
              {config.subject} · {config.classLevel}
              {config.academicYear ? ` · Session ${config.academicYear}` : ""}
            </p>
            {(config.showTime || config.showMarks) && (
              <div className="mt-2 flex justify-between text-sm font-semibold">
                {config.showTime && <span>Time Allowed: {config.time}</span>}
                {config.showMarks && <span>Maximum Marks: {config.maxMarks}</span>}
              </div>
            )}
          </header>
        </>
      )}

      {!answerKey && config.instructions && (
        <section className="mt-4 text-sm">
          <h3 className="font-display font-bold">General Instructions</h3>
          <div className="mt-1 whitespace-pre-line text-[13px]">{config.instructions}</div>
        </section>
      )}

      {SECTION_KEYS.filter((k) => sectionQuestions[k].length > 0).map((key) => (
        <section key={key} className={config.showSections ? "mt-6" : "mt-2"}>
          {config.showSections && (
            <h3 className="mb-3 text-center font-display text-base font-bold uppercase">
              {config.showMarks
                ? `${SECTION_META[key].title} (${SECTION_BANNER[key]})`
                : SECTION_META[key].title}
            </h3>
          )}
          <ol className="space-y-1.5">
            {sectionQuestions[key].map((q) => {
              number += 1;
              return (
                <li key={q.id} className="print-question flex gap-2">
                  <span className="font-semibold">{number}.</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isPlaceholderQuestion(q.content) ? (
                        <div className="my-1 rounded border border-warning/50 bg-warning/15 px-2.5 py-1 text-xs font-medium text-warning-foreground">
                          ⚠️ Incomplete subpart / placeholder: <MathText>{cleanQuestionContent(q.content)}</MathText>
                        </div>
                      ) : (
                        <MathText>{cleanQuestionContent(q.content)}</MathText>
                      )}
                      {paperDuplicates.has(q.id) && (() => {
                        const dup = paperDuplicates.get(q.id)!;
                        return (
                          <span className="no-print inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                            ⚠️ {dup.isExact ? `Duplicate of Q${dup.prevNum}` : `Similar to Q${dup.prevNum}`} ({dup.similarityPct}%)
                          </span>
                        );
                      })()}
                    </div>
                    {config.showYearTag && q.year ? (
                      <span className="ml-1 align-middle text-xs text-muted-foreground">[{q.year}]</span>
                    ) : null}
                    {q.options.length > 0 && (() => {
                      const formattedOpts = q.options.map((o, i) => formatMcqOption(o, i));
                      const longestOpt = Math.max(0, ...formattedOpts.map((o) => o.length));
                      const gridCls =
                        longestOpt <= 22 ? "grid-cols-4" : longestOpt <= 50 ? "grid-cols-2" : "grid-cols-1";
                      return (
                        <div className={`mt-0.5 grid gap-x-6 gap-y-0 ${gridCls}`}>
                          {formattedOpts.map((opt, i) => (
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
                        className="mx-auto mt-1 max-w-full object-contain"
                      />
                    ) : q.figureDescription && !q.solutionSvg?.trim() && !q.solutionFigureUrl?.trim() ? (
                      <p className="mt-1 text-xs italic">[Figure: {q.figureDescription}]</p>
                    ) : null}
                    {!answerKey && config.showAnswerLines && (() => {
                      const lineCount =
                        config.answerLineCount && config.answerLineCount > 0
                          ? config.answerLineCount
                          : Math.max(2, Math.min(8, q.marks * 2));
                      return (
                        <div className="mt-2 space-y-5 pt-1" aria-label="Answer space">
                          {Array.from({ length: lineCount }).map((_, idx) => (
                            <div key={idx} className="border-b border-foreground/30" />
                          ))}
                        </div>
                      );
                    })()}
                    {answerKey && (() => {
                      const ansIdx = mcqAnswerIndex(q.answer, q.options);
                      const answerDisplay =
                        ansIdx >= 0 ? formatMcqOption(q.options[ansIdx]!, ansIdx) : q.answer?.trim() || "";
                      const hasSolutionFigure = Boolean(q.solutionSvg?.trim() || q.solutionFigureUrl?.trim());
                      return (
                        <div className="mt-2 rounded border border-foreground/15 bg-muted/60 p-2 text-[13px]">
                          {answerDisplay && (
                            <div className="mb-1 font-semibold text-primary">
                              Answer: <MathText className="inline">{answerDisplay}</MathText>
                            </div>
                          )}
                          {q.solution?.trim() ? (
                            <MathText>{q.solution}</MathText>
                          ) : !hasSolutionFigure ? (
                            <span className="flex items-center gap-2 italic text-muted-foreground">
                              {answerDisplay ? "No step-by-step solution yet." : "No solution yet."}
                              {onSolve && (
                                <button
                                  onClick={() => onSolve(q)}
                                  disabled={solving?.has(q.id)}
                                  className="no-print inline-flex items-center gap-1 rounded border border-input bg-card px-2 py-0.5 text-xs not-italic text-foreground hover:bg-muted disabled:opacity-60"
                                >
                                  {solving?.has(q.id) ? (
                                    <Loader2 className="size-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="size-3" />
                                  )}{" "}
                                  AI Solve
                                </button>
                              )}
                            </span>
                          ) : null}
                          {hasSolutionFigure && (
                            <QuestionFigure
                              figureSvg={q.solutionSvg}
                              diagramDataUrl={q.solutionFigureUrl}
                              alt={q.figureDescription || "Solution diagram"}
                              className="mx-auto mt-2 max-w-full rounded border border-border bg-white object-contain"
                            />
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  {config.showMarks && <span className="shrink-0 font-semibold">[{q.marks}]</span>}
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      <footer className="mt-8 border-t border-foreground/20 pt-3 text-center text-xs text-muted-foreground">
        <Download className="mx-auto mb-1 hidden size-3" />
        {config.footerText || `End of ${answerKey ? "marking scheme" : "question paper"}`}
      </footer>
      {!answerKey && (config.includeAnswerKeyAtEnd ?? true) && (
        <CompactAnswerKeyBlock entries={buildCompactAnswerKeyEntries(sectionQuestions)} />
      )}
      {(config.showPageNumbers ?? true) && (
        <style>{`@page { @bottom-center { content: "Page " counter(page) " of " counter(pages); font-size: 9pt; } }`}</style>
      )}
    </div>
    </div>
  );
}

const MARGIN_MM = { compact: 10, standard: 16, wide: 22 } as const;

function SheetToolbar({
  config,
  set,
  zoom,
  setZoom,
}: {
  config: ReturnType<typeof useWorksheet>["config"];
  set: (patch: Partial<ReturnType<typeof useWorksheet>["config"]>) => void;
  zoom: number;
  setZoom: (z: number) => void;
}) {
  const sel = "rounded-md border border-input bg-background px-2 py-1.5 text-sm";
  return (
    <div className="no-print mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3 text-sm">
      <span className="font-semibold">A4 sheet (210 × 297 mm)</span>
      <label className="flex items-center gap-1">Font
        <select className={sel} value={config.fontFamily ?? "cambria"} onChange={(e) => set({ fontFamily: e.target.value as "cambria" })}>
          <option value="cambria">Cambria</option><option value="times">Times New Roman</option><option value="sans">Sans-serif</option>
        </select>
      </label>
      <label className="flex items-center gap-1">Size
        <select className={sel} value={config.fontSize ?? "standard"} onChange={(e) => set({ fontSize: e.target.value as "standard" })}>
          <option value="compact">Compact</option><option value="standard">Standard</option><option value="large">Large</option>
        </select>
      </label>
      <label className="flex items-center gap-1">Margins
        <select className={sel} value={config.pageMargin ?? "standard"} onChange={(e) => set({ pageMargin: e.target.value as "standard" })}>
          <option value="compact">Narrow (10 mm)</option><option value="standard">Standard (16 mm)</option><option value="wide">Wide (22 mm)</option>
        </select>
      </label>
      <label className="flex items-center gap-1">Zoom
        <select className={sel} value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
          {![0.6, 0.75, 1, 1.25].includes(zoom) && <option value={zoom}>Fit ({Math.round(zoom * 100)}%)</option>}<option value={0.6}>60%</option><option value={0.75}>75%</option><option value={1}>100%</option><option value={1.25}>125%</option>
        </select>
      </label>
      <label className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap">
        <input
          type="checkbox"
          checked={Boolean(config.showAnswerLines)}
          onChange={(e) => set({ showAnswerLines: e.target.checked })}
          className="size-3.5 rounded accent-primary"
        />
        <span>Answer lines</span>
      </label>
      <label className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap">
        <input
          type="checkbox"
          checked={config.includeAnswerKeyAtEnd ?? true}
          onChange={(e) => set({ includeAnswerKeyAtEnd: e.target.checked })}
          className="size-3.5 rounded accent-primary"
        />
        <span>Include Answer Key at end</span>
      </label>
      <span className="text-xs text-muted-foreground">Red lines mark where each A4 page ends.</span>
    </div>
  );
}

function SavedPapersDialog({
  papers,
  questions,
  creatorLabels,
  canDelete,
  onLoad,
  onDelete,
  onClose,
}: {
  papers: SavedPaper[];
  questions: Question[];
  creatorLabels: Record<string, string>;
  canDelete: (p: SavedPaper) => boolean;
  onLoad: (p: SavedPaper) => void;
  onDelete: (p: SavedPaper) => void;
  onClose: () => void;
}) {
  const [filters, setFilters] = useState({ search: "", board: "", classLevel: "", subject: "", creator: "" });
  const deferredSearch = useDeferredValue(filters.search);
  const byId = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const library = useMemo(() => papers.map((p) => ({ paper: p, boards: paperBoards(p.config, SECTION_KEYS.flatMap((key) => p.sections[key] ?? []).flatMap((id) => { const q = byId.get(id); return q ? [q] : []; })) })), [papers, byId]);
  const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort();
  const shown = useMemo(
    () => library.filter(({ paper, boards }) => matchesPaperFilters(paper, boards, { ...filters, search: deferredSearch })),
    [library, filters, deferredSearch],
  );
  const creators = useMemo(() => unique(papers.flatMap((p) => (p.createdBy ? [p.createdBy] : []))), [papers]);
  const select = (key: "board" | "classLevel" | "subject" | "creator", label: string, options: string[]) => (
    <select aria-label={`Saved papers ${label}`} className={fieldClass} value={filters[key]} onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}>
      <option value="">All {label.toLowerCase()}</option>
      {options.map((value) => <option key={value} value={value}>{key === "creator" ? creatorLabels[value] || papers.find((p) => p.createdBy === value)?.authorEmail || `Former member ${creators.indexOf(value) + 1}` : value}</option>)}
    </select>
  );
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-3"
      role="dialog"
      aria-label="Saved papers"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-border bg-card shadow-paper">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <div>
            <h2 className="font-display text-lg font-bold">Saved papers</h2>
            <p className="text-xs text-muted-foreground">
              {shown.length} of {papers.length} papers
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="size-4" />
          </Button>
        </div>
        <div className="grid max-h-[45vh] shrink-0 grid-cols-1 gap-2 overflow-y-auto border-b border-border p-4 sm:grid-cols-2">
          <input aria-label="Search saved papers" placeholder="Search papers…" className={`${fieldClass} sm:col-span-2`} value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
          {select("board", "Boards / exams", unique(library.flatMap((p) => p.boards)))}
          {select("classLevel", "Classes", unique(papers.map((p) => p.config.classLevel)))}
          {select("subject", "Subjects", unique(papers.flatMap((p) => p.config.subject.split(",").map((s) => s.trim()))))}
          {creators.length > 1 && select("creator", "Creators", creators)}
          <Button variant="outline" size="sm" onClick={() => setFilters({ search: "", board: "", classLevel: "", subject: "", creator: "" })}>Reset filters</Button>
        </div>
        <div className="flex-1 overflow-auto p-4">
          {shown.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {papers.length ? "No saved papers match these filters." : "No saved papers yet."}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {shown.map(({ paper: p, boards }) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 py-2 text-sm [content-visibility:auto] [contain-intrinsic-size:auto_72px]">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {[...boards, p.config.classLevel, p.config.subject].filter(Boolean).join(" · ")}<br />
                      {new Date(p.createdAt).toLocaleString()}
                      {p.createdBy && creatorLabels[p.createdBy] ? ` · ${creatorLabels[p.createdBy]}` : ""}
                      {p.authorEmail ? ` · ${p.authorEmail}` : ""}
                    </p>
                  </div>
                  <Button
                    onClick={() => onLoad(p)}
                    className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                  >
                    Load
                  </Button>
                  {canDelete(p) && (
                    <Button variant="outline"
                      onClick={() => onDelete(p)}
                      className="rounded-md border border-input px-3 py-1.5 text-xs text-destructive hover:bg-muted"
                    >
                      Delete
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function EditWorksheetQuestionDialog({
  question,
  willLockOnSave = false,
  onSave,
  onClose,
}: {
  question: Question;
  willLockOnSave?: boolean;
  onSave: (patch: Partial<Question>) => void;
  onClose: () => void;
}) {
  const [content, setContent] = useState(question.content);
  const [optionsText, setOptionsText] = useState(question.options.join("\n"));
  const [marks, setMarks] = useState(String(question.marks));
  const [questionType, setQuestionType] = useState<QuestionType>(() =>
    normalizeQuestionType(question.questionType, question.marks, question.options),
  );
  const [answer, setAnswer] = useState(question.answer ?? "");
  const [solution, setSolution] = useState(question.solution ?? "");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = content.trim();
    if (!cleaned) {
      toast.error("Question text cannot be empty.");
      return;
    }
    const nextOptions = optionsText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    onSave({
      content: cleaned,
      options: nextOptions,
      marks: Math.max(1, Number(marks) || question.marks),
      questionType,
      answer: answer.trim() || undefined,
      solution: solution.trim() || undefined,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Edit worksheet question"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl border border-border bg-card shadow-paper"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <div>
            <h2 className="font-display text-lg font-bold">Edit question</h2>
            <p className="text-xs text-muted-foreground">
              {willLockOnSave
                ? "Saving this edit uses your final Teacher post-save edit session and locks this worksheet for Teachers."
                : "Update the question text, options, marks, or solution."}
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="size-4" />
          </Button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-5 text-sm">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Question text (supports $...$ LaTeX)
            </label>
            <textarea
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className={`${fieldClass} font-mono`}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              MCQ options (one per line, optional)
            </label>
            <textarea
              rows={3}
              value={optionsText}
              onChange={(e) => setOptionsText(e.target.value)}
              className={`${fieldClass} font-mono`}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Marks</label>
              <input
                type="number"
                min={1}
                max={20}
                value={marks}
                onChange={(e) => setMarks(e.target.value)}
                className={fieldClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Question type</label>
              <select
                aria-label="Question type"
                value={questionType}
                onChange={(e) => setQuestionType(e.target.value as QuestionType)}
                className={fieldClass}
              >
                {QUESTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Answer key</label>
              <input
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="e.g. (b) or 42"
                className={fieldClass}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Step-by-step solution (optional)
            </label>
            <textarea
              rows={3}
              value={solution}
              onChange={(e) => setSolution(e.target.value)}
              className={`${fieldClass} font-mono`}
            />
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">{willLockOnSave ? "Save final edit & lock" : "Save changes"}</Button>
        </div>
      </form>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  readOnly = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  readOnly?: boolean;
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-muted-foreground">{label}</label>
      <input value={value} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} ${readOnly ? "cursor-default bg-muted" : ""}`} />
    </div>
  );
}
