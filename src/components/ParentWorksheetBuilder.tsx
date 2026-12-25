import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Award,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Download,
  FilePlus,
  Info,
  KeyRound,
  Loader2,
  Lock,
  PlayCircle,
  Printer,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  UserCog,
  XCircle,
} from "lucide-react";
import { CompactAnswerKeyBlock } from "@/components/CompactAnswerKeyBlock";
import { MathText } from "@/components/MathText";
import { QuestionFigure } from "@/components/QuestionFigure";
import { supabase } from "@/integrations/supabase/client";
import {
  buildCompactAnswerKeyEntries,
  canToggleAnswerKey,
  DEFAULT_ANSWER_KEY_POLICY,
  extractCompactAnswer,
} from "@/lib/answer-key-policy";
import { toPngDataUrl } from "@/lib/diagram";
import { exportDocx } from "@/lib/export.functions";
import {
  resolveQuestionFigureUrl,
  resolveSolutionFigureUrl,
  sanitizeImageDataUrl,
} from "@/lib/figure-roundtrip";
import {
  bucketParentQuestions,
  buildParentWorksheetConfig,
  filterParentEligibleBank,
  generateFreshParentSeed,
  PARENT_DEFAULT_INSTITUTION,
  PARENT_DEFAULT_WATERMARK,
  parentAssignedClassList,
} from "@/lib/parent-portal";
import {
  buildFallbackAttemptKey,
  buildPracticeSummary,
  classifyInteractiveQuestion,
  createInitialPracticeAttempt,
  formatPracticeDuration,
  listPracticeAttempts,
  loadPracticeAttempt,
  savePracticeAttempt,
  type QuestionAttemptResponse,
  type SelfReviewMark,
  type StoredPracticeAttempt,
} from "@/lib/parent-practice";
import {
  autoSelect,
  filterChaptersForStrictSubject,
  formatMcqOption,
  mcqAnswerIndex,
  normalizeChapterForComparison,
  orderSectionA,
  questionChaptersInScope,
  scaleDistribution,
} from "@/lib/qbank";
import { refreshSchool, useSchool } from "@/lib/school";
import {
  clearWorksheet,
  ensureDiagramsLoaded,
  getQuestions,
  useQuestions,
  useQuestionsLoading,
} from "@/lib/store";
import {
  clearStudentWorksheet,
  createPendingStudentWorksheet,
  findPendingStudentWorksheet,
  isValidStudentPin,
  listStudentWorksheets,
  markStudentWorksheetDone,
  saveParentStudentProfile,
  STUDENT_LOCK_BANNER_TEXT,
  verifyStudentPin,
  type StudentWorksheetRecord,
} from "@/lib/student-worksheets";
import { chaptersFor, matchChapter, useCustomChapters } from "@/lib/syllabus";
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
  worksheetRecordId?: string | undefined;
}

/**
 * Practice Worksheet portal for Parents & linked Students.
 * - Enforces school Answer Key Visibility policy (`allow_all` / `parents_only` / `staff_only`).
 * - Supports Parent-linked Student profile name + optional 4-digit PIN.
 * - Locks next worksheet generation while any worksheet has `status = 'pending_review'`
 *   until the linked Parent or Teacher/Admin clicks "Mark Done" (or "Reset / Clear").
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
  const initialChildName = parentProfile?.childName || user?.email?.split("@")[0] || "Student";
  const signedBy = parentProfile?.signedBy || PARENT_DEFAULT_INSTITUTION;
  const excludeTeacherUsed = parentProfile?.excludeTeacherUsed ?? true;
  const logoDataUrl = school?.logoDataUrl ?? null;
  const answerKeyPolicy = school?.answerKeyPolicy ?? DEFAULT_ANSWER_KEY_POLICY;

  const [childName, setChildName] = useState(initialChildName);
  const [pinHash, setPinHash] = useState<string | null>(parentProfile?.studentPinHash ?? null);
  const [portalMode, setPortalMode] = useState<"student" | "parent">("student");
  const [pinPromptOpen, setPinPromptOpen] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");

  // Parent profile edit fields
  const [editChildName, setEditChildName] = useState(initialChildName);
  const [editPin, setEditPin] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // Student worksheet lock records (lightweight question_ids only)
  const [studentWorksheets, setStudentWorksheets] = useState<StudentWorksheetRecord[]>([]);
  const [loadingLocks, setLoadingLocks] = useState(false);
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  useEffect(() => {
    setChildName(initialChildName);
    setEditChildName(initialChildName);
  }, [initialChildName]);

  useEffect(() => {
    setPinHash(parentProfile?.studentPinHash ?? null);
  }, [parentProfile?.studentPinHash]);

  const loadStudentWorksheets = useCallback(async () => {
    if (!school?.id || !user?.id) return;
    setLoadingLocks(true);
    try {
      const list = await listStudentWorksheets({
        schoolId: school.id,
        parentUserId: user.id,
      });
      setStudentWorksheets(list);
    } catch {
      // Non-blocking: UI still works cleanly if query is temporarily unavailable
    } finally {
      setLoadingLocks(false);
    }
  }, [school?.id, user?.id]);

  useEffect(() => {
    void loadStudentWorksheets();
  }, [loadStudentWorksheets]);

  const pendingWorksheet = useMemo(
    () => findPendingStudentWorksheet(studentWorksheets),
    [studentWorksheets],
  );
  const completedWorksheets = useMemo(
    () => studentWorksheets.filter((w) => w.status === "done"),
    [studentWorksheets],
  );

  // Role-aware Answer Key visibility under schools.answer_key_policy
  const viewerRole: "parent" | "student" = portalMode === "parent" ? "parent" : "student";
  const allowAnswerKey = canToggleAnswerKey(viewerRole, answerKeyPolicy);
  // OFF by default for Student worksheets
  const [includeAnswerKeyAtEnd, setIncludeAnswerKeyAtEnd] = useState(false);

  // Enforce policy immediately if viewer role or school policy disallows answer keys
  const effectiveIncludeAnswerKeyAtEnd = allowAnswerKey && includeAnswerKeyAtEnd;

  const classBoardBank = useMemo(
    () => filterParentEligibleBank(allQuestions, { assignedClass, assignedBoard, subjects: [] }),
    [allQuestions, assignedClass, assignedBoard],
  );

  const subjectOptions = useMemo(() => {
    const assigned = perms.subjects.length ? subjectList(perms.subjects.join(", ")) : [];
    if (assigned.length) return assigned;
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
  const [view, setView] = useState<"practice" | "worksheet" | "key">("practice");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [attempt, setAttempt] = useState<StoredPracticeAttempt | null>(null);
  const [openSolutions, setOpenSolutions] = useState<Set<string>>(new Set());
  const [recentAttempts, setRecentAttempts] = useState<StoredPracticeAttempt[]>([]);

  const attemptScope = useMemo(
    () => ({ schoolId: school?.id, userId: user?.id }),
    [school?.id, user?.id],
  );

  const refreshRecentAttempts = useCallback(() => {
    setRecentAttempts(listPracticeAttempts(attemptScope));
  }, [attemptScope]);

  useEffect(() => {
    refreshRecentAttempts();
  }, [refreshRecentAttempts]);

  const attemptByKey = useMemo(
    () => new Map(recentAttempts.map((a) => [a.attemptKey, a])),
    [recentAttempts],
  );

  useEffect(() => {
    if (!allowAnswerKey && view === "key") {
      setView("practice");
    }
  }, [allowAnswerKey, view]);

  // Increment active practice timer while working interactively before submission
  const hasActiveAttempt = Boolean(attempt && !attempt.submitted);
  const activeAttemptKey = attempt?.attemptKey ?? "";
  useEffect(() => {
    if (!generated || !hasActiveAttempt || !activeAttemptKey || view !== "practice") return;
    const timer = window.setInterval(() => {
      setAttempt((prev) => {
        if (!prev || prev.submitted) return prev;
        const next: StoredPracticeAttempt = {
          ...prev,
          elapsedSeconds: prev.elapsedSeconds + 1,
        };
        if (next.elapsedSeconds % 10 === 0) {
          savePracticeAttempt(attemptScope, next);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [generated, hasActiveAttempt, activeAttemptKey, view, attemptScope]);

  const practiceSummary = useMemo(() => {
    if (!generated || !attempt) return null;
    return buildPracticeSummary(generated.sections, attempt);
  }, [generated, attempt]);

  function initOrLoadAttempt(params: {
    attemptKey: string;
    title: string;
    subject: string;
    classLevel: string;
    studentName: string;
    questionIds: string[];
  }) {
    const existing = loadPracticeAttempt(attemptScope, params.attemptKey);
    const next =
      existing ??
      createInitialPracticeAttempt({
        attemptKey: params.attemptKey,
        worksheetTitle: params.title,
        subject: params.subject,
        classLevel: params.classLevel,
        studentName: params.studentName,
        questionIds: params.questionIds,
      });
    if (!existing) {
      savePracticeAttempt(attemptScope, next);
      refreshRecentAttempts();
    }
    setAttempt(next);
    setOpenSolutions(new Set());
  }

  function updateAttemptResponse(questionId: string, patch: Partial<QuestionAttemptResponse>) {
    setAttempt((prev) => {
      if (!prev || prev.submitted) return prev;
      const cur = prev.responses[questionId] ?? {};
      const next: StoredPracticeAttempt = {
        ...prev,
        responses: {
          ...prev.responses,
          [questionId]: { ...cur, ...patch },
        },
      };
      savePracticeAttempt(attemptScope, next);
      return next;
    });
  }

  function updateReviewMark(questionId: string, mark: SelfReviewMark) {
    if (!allowAnswerKey) return;
    setAttempt((prev) => {
      if (!prev) return prev;
      const next: StoredPracticeAttempt = {
        ...prev,
        reviewMarks: {
          ...prev.reviewMarks,
          [questionId]: mark,
        },
      };
      savePracticeAttempt(attemptScope, next);
      refreshRecentAttempts();
      return next;
    });
  }

  function handleSubmitPractice() {
    if (!generated || !attempt) return;
    const finalized: StoredPracticeAttempt = {
      ...attempt,
      submitted: true,
      submittedAt: new Date().toISOString(),
    };
    savePracticeAttempt(attemptScope, finalized);
    setAttempt(finalized);
    refreshRecentAttempts();
    toast.success(
      allowAnswerKey
        ? "Practice submitted! Review your score and solutions below."
        : "Practice submitted! Ask your parent to switch to Parent Review to check answers.",
    );
  }

  function handleReopenPracticeForRetry() {
    if (!attempt) return;
    const reopened: StoredPracticeAttempt = {
      ...attempt,
      submitted: false,
      submittedAt: undefined,
    };
    savePracticeAttempt(attemptScope, reopened);
    setAttempt(reopened);
    refreshRecentAttempts();
    toast.info("Practice re-opened for editing.");
  }

  function handleResetPracticeResponses() {
    if (!generated || !attempt) return;
    const reset = createInitialPracticeAttempt({
      attemptKey: attempt.attemptKey,
      worksheetTitle: attempt.worksheetTitle,
      subject: attempt.subject,
      classLevel: attempt.classLevel,
      studentName: attempt.studentName,
      questionIds: attempt.questionIds,
    });
    savePracticeAttempt(attemptScope, reset);
    setAttempt(reset);
    setOpenSolutions(new Set());
    refreshRecentAttempts();
    toast.info("Cleared interactive responses.");
  }

  function handlePracticeWeakChapters(weakChapters: string[]) {
    if (pendingWorksheet) {
      toast.info("Mark the current pending worksheet as Done first to generate a weak-chapter drill.");
      return;
    }
    const matching = weakChapters.filter((ch) => (chapterStats.fresh.get(ch) ?? 0) > 0);
    setGenerated(null);
    setAttempt(null);
    setPortalMode("student");
    if (matching.length > 0) {
      setSelectedChapters(matching);
      toast.success(`Selected ${matching.length} weak chapter${matching.length === 1 ? "" : "s"} for practice.`);
    } else if (weakChapters.length > 0) {
      setIncludePracticed(true);
      setSelectedChapters(weakChapters);
      toast.success("Enabled practiced questions and selected weak chapters for review.");
    }
  }

  // Ensure parent sessions do not carry over local teacher Paper Designer drafts.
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

  const syllabusChapterObjects = useMemo(() => {
    if (!activeClass || !assignedBoard) return [];
    return chaptersFor(assignedBoard, activeClass, subject, customChapters);
  }, [assignedBoard, activeClass, subject, customChapters]);

  const syllabusChapters = useMemo(
    () => syllabusChapterObjects.map((c) => c.name),
    [syllabusChapterObjects],
  );

  const resolveCanonicalChapter = useMemo(() => {
    const normMap = new Map<string, string>();
    for (const name of syllabusChapters) {
      const exact = name.trim().toLowerCase();
      if (exact && !normMap.has(exact)) normMap.set(exact, name);
      const norm = normalizeChapterForComparison(name);
      if (norm && !normMap.has(norm)) normMap.set(norm, name);
    }
    return (rawChapter: string): string => {
      const clean = rawChapter.trim();
      if (!clean) return "";
      const byExact = normMap.get(clean.toLowerCase());
      if (byExact) return byExact;
      const byNorm = normMap.get(normalizeChapterForComparison(clean));
      if (byNorm) return byNorm;
      const matched = matchChapter(clean, null, syllabusChapterObjects);
      if (matched?.name) return matched.name;
      return clean;
    };
  }, [syllabusChapters, syllabusChapterObjects]);

  const chapterOptions = useMemo(() => {
    if (!activeClass || !assignedBoard) return [];
    const fromBankRaw = scopedBank.flatMap((q) =>
      questionChaptersInScope(q, { classLevel: activeClass, subject }).map(resolveCanonicalChapter),
    );
    const filteredBank = filterChaptersForStrictSubject(fromBankRaw.filter(Boolean), {
      board: assignedBoard,
      classLevels: [activeClass],
      subjects: [subject],
      custom: customChapters,
    });
    return [...new Set([...syllabusChapters, ...filteredBank])];
  }, [assignedBoard, activeClass, subject, customChapters, scopedBank, syllabusChapters, resolveCanonicalChapter]);

  const chapterStats = useMemo(() => {
    const fresh = new Map<string, number>();
    const total = new Map<string, number>();
    for (const q of scopedBank) {
      const chapters = Array.from(
        new Set(
          questionChaptersInScope(q, { classLevel: activeClass, subject })
            .map(resolveCanonicalChapter)
            .filter(Boolean),
        ),
      );
      for (const ch of chapters) {
        total.set(ch, (total.get(ch) ?? 0) + 1);
        if (!excludedSet.has(q.id)) {
          fresh.set(ch, (fresh.get(ch) ?? 0) + 1);
        }
      }
    }
    return { fresh, total };
  }, [scopedBank, excludedSet, activeClass, subject, resolveCanonicalChapter]);

  const totalFreshAvailable = useMemo(
    () => scopedBank.filter((q) => !excludedSet.has(q.id)).length,
    [scopedBank, excludedSet],
  );

  const practicedInScope = useMemo(
    () => scopedBank.filter((q) => ownUsedIds.has(q.id)).length,
    [scopedBank, ownUsedIds],
  );

  const excludedByTeacherCount = useMemo(
    () => (excludeTeacherUsed ? scopedBank.filter((q) => teacherUsedIds.has(q.id)).length : 0),
    [scopedBank, excludeTeacherUsed, teacherUsedIds],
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

  /** Rehydrates a lightweight `student_worksheets` record (`question_ids` only) so the student or parent can practice, review, print, or download it. */
  async function openWorksheetRecord(
    record: StudentWorksheetRecord,
    targetView: "practice" | "worksheet" = "practice",
  ) {
    if (!record.questionIds.length) {
      toast.error("No questions recorded for this worksheet.");
      return;
    }
    setBusy(true);
    try {
      await ensureDiagramsLoaded(record.questionIds);
      const byId = new Map(getQuestions().map((q) => [q.id, q]));
      const picked = record.questionIds
        .map((id) => byId.get(id))
        .filter((q): q is Question => Boolean(q));
      if (!picked.length) {
        toast.error("Questions for this worksheet are still loading or no longer in the bank.");
        return;
      }
      const sectionIds = bucketParentQuestions(picked);
      const sections: Record<SectionKey, Question[]> = {
        A: orderSectionA(sectionIds.A.map((id) => byId.get(id)!).filter(Boolean)),
        B: sectionIds.B.map((id) => byId.get(id)!).filter(Boolean),
        C: sectionIds.C.map((id) => byId.get(id)!).filter(Boolean),
        D: sectionIds.D.map((id) => byId.get(id)!).filter(Boolean),
        E: sectionIds.E.map((id) => byId.get(id)!).filter(Boolean),
      };
      const totalMarks = picked.reduce((s, q) => s + q.marks, 0);
      const config = buildParentWorksheetConfig({
        childName: record.studentName || childName,
        classLevel: record.classLevel || activeClass,
        board: record.board || assignedBoard,
        subject: record.subject || subject,
        chapters: [],
        totalMarks,
        signedBy,
        schoolName: PARENT_DEFAULT_INSTITUTION,
        includeAnswerKeyAtEnd: record.includeAnswerKey,
      });
      config.examTitle = record.title || config.examTitle;
      setIncludeAnswerKeyAtEnd(allowAnswerKey ? record.includeAnswerKey : false);
      setGenerated({
        config,
        sections,
        totalMarks,
        totalQuestions: picked.length,
        saved: true,
        worksheetRecordId: record.id,
      });
      initOrLoadAttempt({
        attemptKey: record.id,
        title: config.examTitle,
        subject: config.subject,
        classLevel: config.classLevel,
        studentName: record.studentName || childName,
        questionIds: SECTION_KEYS.flatMap((k) => sections[k].map((q) => q.id)),
      });
      setView(targetView);
    } finally {
      setBusy(false);
    }
  }

  async function requestParentMode() {
    if (portalMode === "parent") return;
    if (!pinHash) {
      setPortalMode("parent");
      return;
    }
    setPinInput("");
    setPinError("");
    setPinPromptOpen(true);
  }

  async function submitParentPin(e: React.FormEvent) {
    e.preventDefault();
    if (!school?.id || !user?.id) return;
    const ok = await verifyStudentPin(pinInput, `${school.id}:${user.id}`, pinHash);
    if (!ok) {
      setPinError("Incorrect 4-digit PIN.");
      return;
    }
    setPinPromptOpen(false);
    setPinInput("");
    setPinError("");
    setPortalMode("parent");
  }

  async function handleSaveStudentProfile(clearPin = false) {
    if (!school?.id || !user?.id) return;
    const cleanName = editChildName.trim();
    if (!cleanName) {
      toast.error("Please enter a Student / Child name.");
      return;
    }
    if (!clearPin && editPin.trim() && !isValidStudentPin(editPin.trim())) {
      toast.error("Student PIN must be exactly 4 digits (e.g. 1234).");
      return;
    }
    setSavingProfile(true);
    try {
      const res = await saveParentStudentProfile({
        userId: user.id,
        schoolId: school.id,
        childName: cleanName,
        newPin: !clearPin && editPin.trim() ? editPin.trim() : undefined,
        clearPin,
      });
      setChildName(res.childName);
      if (res.pinHash !== undefined) setPinHash(res.pinHash);
      setEditPin("");
      toast.success(
        clearPin
          ? "Student PIN removed."
          : editPin.trim()
            ? "Student profile and 4-digit PIN saved."
            : "Student profile name updated.",
      );
      void refreshSchool();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save student profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleParentMarkDone(record: StudentWorksheetRecord) {
    if (!school?.id || !user?.id) return;
    setReviewBusyId(record.id);
    try {
      await markStudentWorksheetDone({
        schoolId: school.id,
        worksheetId: record.id,
        parentUserId: record.parentUserId,
        reviewerUserId: user.id,
      });
      toast.success("Marked Done! Next worksheet is now unlocked.");
      if (generated?.worksheetRecordId === record.id) {
        setGenerated(null);
      }
      await loadStudentWorksheets();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark worksheet done.");
    } finally {
      setReviewBusyId(null);
    }
  }

  async function handleParentClear(record: StudentWorksheetRecord) {
    if (!school?.id) return;
    setReviewBusyId(record.id);
    try {
      await clearStudentWorksheet({ schoolId: school.id, worksheetId: record.id });
      toast.success("Worksheet cleared — next worksheet unlocked.");
      if (generated?.worksheetRecordId === record.id) {
        setGenerated(null);
      }
      await loadStudentWorksheets();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear worksheet.");
    } finally {
      setReviewBusyId(null);
    }
  }

  async function handleGenerate() {
    if (pendingWorksheet) {
      toast.error(STUDENT_LOCK_BANNER_TEXT);
      return;
    }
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
        includeAnswerKeyAtEnd: effectiveIncludeAnswerKeyAtEnd,
      });

      const orderedIds = SECTION_KEYS.flatMap((k) => sections[k].map((q) => q.id));

      // Save lightweight record (`question_ids` only) in `student_worksheets` with `status = 'pending_review'`
      let createdRecordId: string | undefined;
      if (school?.id && user?.id) {
        try {
          const created = await createPendingStudentWorksheet({
            schoolId: school.id,
            parentUserId: user.id,
            studentName: childName,
            title: config.examTitle,
            classLevel: activeClass,
            subject,
            board: assignedBoard,
            totalMarks,
            questionIds: orderedIds,
            includeAnswerKey: effectiveIncludeAnswerKeyAtEnd,
          });
          createdRecordId = created.id;
          setStudentWorksheets((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not record student worksheet status.");
        }
      }

      // Auto-save to saved_papers for practiced-question tracking (existing workflow)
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
        if (!error) {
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
        worksheetRecordId: createdRecordId,
      });
      initOrLoadAttempt({
        attemptKey: createdRecordId ?? buildFallbackAttemptKey(orderedIds),
        title: config.examTitle,
        subject: config.subject,
        classLevel: config.classLevel,
        studentName: childName,
        questionIds: orderedIds,
      });
      setView("practice");
      if (res.warnings.length) {
        toast.info(`Generated ${hydratedPicked.length} questions (${totalMarks} marks).`);
      } else {
        toast.success(`Practice Worksheet ready (${hydratedPicked.length} questions · ${totalMarks} marks).`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function downloadWord(answerKey: boolean) {
    if (!generated) return;
    if (answerKey && !allowAnswerKey) return;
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
              const diagramSvgDataUrl = resolvedFigure?.startsWith("data:image/svg+xml")
                ? (sanitizeImageDataUrl(resolvedFigure)?.dataUrl ?? resolvedFigure)
                : undefined;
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
                ...(diagramSvgDataUrl ? { diagramSvgDataUrl } : {}),
                answer: allowAnswerKey ? q.answer ?? "" : "",
                compactAnswer: allowAnswerKey ? extractCompactAnswer(q) : "",
                solution: allowAnswerKey ? q.solution ?? "" : "",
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
          includeAnswerKeyAtEnd: !answerKey && effectiveIncludeAnswerKeyAtEnd,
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

  const modeSwitcher = (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-2.5 shadow-paper">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">{childName}</span>
        <span>·</span>
        <span>{assignedClass}</span>
        {pinHash && (
          <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
            <ShieldCheck className="size-3" /> PIN set
          </span>
        )}
      </div>
      <div className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5 text-xs font-medium">
        <button
          type="button"
          onClick={() => setPortalMode("student")}
          className={`rounded-md px-3 py-1 transition-colors ${
            portalMode === "student"
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Student Practice
        </button>
        <button
          type="button"
          onClick={() => void requestParentMode()}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 transition-colors ${
            portalMode === "parent"
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <UserCog className="size-3.5" />
          Parent Review &amp; Profile
          {pendingWorksheet && (
            <span className="rounded bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-bold text-amber-800 dark:text-amber-300">
              1 pending
            </span>
          )}
        </button>
      </div>
    </div>
  );

  const pinDialog = pinPromptOpen ? (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={() => setPinPromptOpen(false)}
    >
      <form
        onSubmit={(e) => void submitParentPin(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xs space-y-3 rounded-xl border border-border bg-card p-5 shadow-xl"
      >
        <h2 className="font-display text-base font-bold">Enter 4-Digit Parent / Student PIN</h2>
        <p className="text-xs text-muted-foreground">
          Enter your 4-digit PIN to review pending worksheets, click Done, or update profile settings.
        </p>
        <input
          type="password"
          inputMode="numeric"
          pattern="\d{4}"
          maxLength={4}
          autoFocus
          value={pinInput}
          onChange={(e) => {
            setPinInput(e.target.value.replace(/\D/g, "").slice(0, 4));
            setPinError("");
          }}
          placeholder="••••"
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-center font-mono text-lg tracking-[0.5em]"
        />
        {pinError && <p className="text-xs font-medium text-destructive">{pinError}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setPinPromptOpen(false)}
            className="rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={pinInput.length !== 4}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          >
            Unlock
          </button>
        </div>
      </form>
    </div>
  ) : null;

  const lockBanner = pendingWorksheet ? (
    <div
      role="status"
      className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm shadow-paper"
    >
      <div className="flex items-start gap-2.5">
        <Lock className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
        <div>
          <p className="font-semibold text-foreground">{STUDENT_LOCK_BANNER_TEXT}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Active worksheet: <strong>{pendingWorksheet.title}</strong> ({pendingWorksheet.questionIds.length} questions ·{" "}
            {pendingWorksheet.totalMarks} marks)
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!generated && (
          <>
            <button
              type="button"
              disabled={busy || questionsLoading}
              onClick={() => void openWorksheetRecord(pendingWorksheet, "practice")}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
            >
              <PlayCircle className="size-3.5" />
              {attemptByKey.get(pendingWorksheet.id)?.submitted
                ? portalMode === "parent"
                  ? "Review Attempt"
                  : "View Submission"
                : "Practice Now"}
            </button>
            <button
              type="button"
              disabled={busy || questionsLoading}
              onClick={() => void openWorksheetRecord(pendingWorksheet, "worksheet")}
              className="rounded-md border border-input bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              View / Print
            </button>
          </>
        )}
        {portalMode === "parent" && (
          <>
            <button
              type="button"
              disabled={reviewBusyId === pendingWorksheet.id}
              onClick={() => void handleParentMarkDone(pendingWorksheet)}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="size-3.5" /> Mark Done
            </button>
            <button
              type="button"
              disabled={reviewBusyId === pendingWorksheet.id}
              onClick={() => void handleParentClear(pendingWorksheet)}
              className="inline-flex items-center gap-1 rounded-md border border-input bg-card px-2.5 py-1.5 text-xs font-medium text-destructive hover:bg-muted disabled:opacity-50"
            >
              <RotateCcw className="size-3.5" /> Reset / Clear
            </button>
          </>
        )}
      </div>
    </div>
  ) : null;

  // Parent Review & Profile screen (when not viewing a generated sheet)
  if (!generated && portalMode === "parent") {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        {pinDialog}
        {modeSwitcher}

        {/* Student Profile & Optional 4-digit PIN */}
        <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
          <h2 className="font-display text-lg font-bold">Student Profile &amp; Optional PIN</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Set your child&apos;s display name and an optional 4-digit PIN to protect Parent Review controls (Mark Done &amp; Answer Keys).
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-muted-foreground">Child / Student Name</span>
              <input
                type="text"
                value={editChildName}
                onChange={(e) => setEditChildName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-muted-foreground">
                4-Digit Student PIN {pinHash ? "(leave blank to keep current)" : "(optional)"}
              </span>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={editPin}
                onChange={(e) => setEditPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder={pinHash ? "•••• (set)" : "e.g. 1234"}
                className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm tracking-widest"
              />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingProfile}
              onClick={() => void handleSaveStudentProfile(false)}
              className="rounded-md bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
            >
              {savingProfile ? "Saving…" : "Save Profile"}
            </button>
            {pinHash && (
              <button
                type="button"
                disabled={savingProfile}
                onClick={() => void handleSaveStudentProfile(true)}
                className="rounded-md border border-input px-3 py-1.5 text-xs font-medium text-destructive hover:bg-muted disabled:opacity-50"
              >
                Remove PIN
              </button>
            )}
          </div>
        </div>

        {/* Pending Worksheets Review */}
        <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold">
              Pending Student Worksheets ({pendingWorksheet ? 1 : 0})
            </h2>
            {loadingLocks && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          </div>
          {!pendingWorksheet ? (
            <p className="mt-3 rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
              No worksheet pending review. {childName} is unlocked to generate a new practice worksheet.
            </p>
          ) : (
            <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    <Clock className="size-3" /> Pending Review
                  </span>
                  <h3 className="mt-1.5 font-semibold text-foreground">{pendingWorksheet.title}</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {pendingWorksheet.studentName} · {pendingWorksheet.classLevel} · {pendingWorksheet.subject} ·{" "}
                    {pendingWorksheet.questionIds.length} Qs · {pendingWorksheet.totalMarks} marks ·{" "}
                    {new Date(pendingWorksheet.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || questionsLoading}
                    onClick={() => void openWorksheetRecord(pendingWorksheet, "practice")}
                    className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/15"
                  >
                    <ClipboardCheck className="size-3.5" /> Review Attempt
                  </button>
                  <button
                    type="button"
                    disabled={busy || questionsLoading}
                    onClick={() => void openWorksheetRecord(pendingWorksheet, "worksheet")}
                    className="rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    View / Print
                  </button>
                  <button
                    type="button"
                    disabled={reviewBusyId === pendingWorksheet.id}
                    onClick={() => void handleParentMarkDone(pendingWorksheet)}
                    className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
                  >
                    <CheckCircle2 className="size-3.5" />
                    {reviewBusyId === pendingWorksheet.id ? "Saving…" : "Mark Done"}
                  </button>
                  <button
                    type="button"
                    disabled={reviewBusyId === pendingWorksheet.id}
                    onClick={() => void handleParentClear(pendingWorksheet)}
                    className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-medium text-destructive hover:bg-muted disabled:opacity-50"
                  >
                    <RotateCcw className="size-3.5" /> Reset / Clear
                  </button>
                </div>
              </div>
              {(() => {
                const pendingAttempt = attemptByKey.get(pendingWorksheet.id);
                if (!pendingAttempt) return null;
                const answered = Object.keys(pendingAttempt.responses).length;
                return (
                  <p className="mt-2 border-t border-amber-500/20 pt-2 text-xs text-muted-foreground tabular-nums">
                    Interactive status:{" "}
                    <strong className="text-foreground">
                      {pendingAttempt.submitted ? "Submitted by student" : "In progress"}
                    </strong>{" "}
                    · {answered}/{pendingAttempt.questionIds.length} answered ·{" "}
                    {formatPracticeDuration(pendingAttempt.elapsedSeconds)}
                  </p>
                );
              })()}
            </div>
          )}

          {completedWorksheets.length > 0 && (
            <div className="mt-5 border-t border-border pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Completed Worksheets (Latest {completedWorksheets.length} of 25)
              </h3>
              <ul className="mt-2 max-h-60 divide-y divide-border/70 overflow-auto text-xs">
                {completedWorksheets.map((w) => {
                  const pastAttempt = attemptByKey.get(w.id);
                  return (
                    <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <span className="font-medium text-foreground">{w.title}</span>
                        <span className="text-muted-foreground tabular-nums">
                          {" "}
                          · {w.questionIds.length} Qs · {w.totalMarks}M
                          {pastAttempt?.submitted ? ` · ${formatPracticeDuration(pastAttempt.elapsedSeconds)}` : ""}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={busy || questionsLoading}
                          onClick={() => void openWorksheetRecord(w, "practice")}
                          className="rounded border border-input px-2 py-0.5 text-[11px] font-medium hover:bg-muted"
                        >
                          Open
                        </button>
                        <span className="text-muted-foreground tabular-nums">
                          Done {w.completedAt ? new Date(w.completedAt).toLocaleDateString() : ""}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!generated) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        {pinDialog}
        {modeSwitcher}
        {lockBanner}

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
        ) : totalFreshAvailable === 0 ? (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 text-sm shadow-paper">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Info className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
                <div className="space-y-1">
                  <p className="font-semibold text-foreground">
                    All {scopedBank.length} questions in {activeClass} ({subject}) are currently filtered out
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {practicedInScope > 0 && !includePracticed
                      ? `${practicedInScope} question(s) have already been practiced.`
                      : null}
                    {excludedByTeacherCount > 0
                      ? ` ${excludedByTeacherCount} question(s) are reserved by teacher papers.`
                      : null}
                  </p>
                </div>
              </div>
              {practicedInScope > 0 && !includePracticed && (
                <button
                  type="button"
                  onClick={() => setIncludePracticed(true)}
                  className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  Include practiced ({practicedInScope})
                </button>
              )}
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

          {allowAnswerKey ? (
            <label className="mt-4 flex cursor-pointer items-center gap-2 border-t border-border/70 pt-3 text-sm">
              <input
                type="checkbox"
                checked={includeAnswerKeyAtEnd}
                onChange={(e) => setIncludeAnswerKeyAtEnd(e.target.checked)}
                className="size-4 rounded accent-primary"
              />
              <span>Include Answer Key at end</span>
              <span className="text-xs text-muted-foreground">(final answers only, on last page)</span>
            </label>
          ) : (
            <p className="mt-4 border-t border-border/70 pt-3 text-xs text-muted-foreground">
              {answerKeyPolicy === "parents_only"
                ? "Answer keys are restricted to Parent Review mode by your school admin."
                : "Answer keys are restricted to Teachers & Admins by your school policy."}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={
            Boolean(pendingWorksheet) ||
            busy ||
            questionsLoading ||
            selectedChapters.length === 0 ||
            targetMarks <= 0
          }
          onClick={() => void handleGenerate()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-base font-semibold text-primary-foreground shadow-paper transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pendingWorksheet ? (
            <Lock className="size-5" />
          ) : busy ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <Sparkles className="size-5" />
          )}
          {pendingWorksheet
            ? "Generate Next Worksheet (Locked — Pending Review)"
            : busy
              ? "Generating fresh worksheet…"
              : "Generate Practice Worksheet"}
        </button>
      </div>
    );
  }

  // Active Practice Worksheet view (printable & downloadable even while locked for review)
  let qCounter = 1;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {pinDialog}
      {modeSwitcher}
      {lockBanner}

      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 shadow-paper">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setView("practice")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
              view === "practice" ? "bg-primary text-primary-foreground" : "border border-input hover:bg-muted"
            }`}
          >
            <PlayCircle className="size-4" /> Interactive Practice
          </button>
          <button
            type="button"
            onClick={() => setView("worksheet")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              view === "worksheet" ? "bg-primary text-primary-foreground" : "border border-input hover:bg-muted"
            }`}
          >
            Printable Sheet
          </button>
          {allowAnswerKey && (
            <button
              type="button"
              onClick={() => setView("key")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
                view === "key" ? "bg-primary text-primary-foreground" : "border border-input hover:bg-muted"
              }`}
            >
              <KeyRound className="size-4" /> Full Solutions
            </button>
          )}
          {allowAnswerKey && view === "worksheet" && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-medium">
              <input
                type="checkbox"
                checked={includeAnswerKeyAtEnd}
                onChange={(e) => setIncludeAnswerKeyAtEnd(e.target.checked)}
                className="size-3.5 rounded accent-primary"
              />
              <span>Include Answer Key at end</span>
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (view === "practice") setView("worksheet");
              toast.dismiss();
              setTimeout(() => window.print(), 60);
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
            <Download className="size-4" /> {view === "key" ? "Word Solutions" : "Word (.docx)"}
          </button>
          <button
            type="button"
            disabled={Boolean(pendingWorksheet)}
            title={pendingWorksheet ? STUDENT_LOCK_BANNER_TEXT : "Generate Next Worksheet"}
            onClick={() => {
              setGenerated(null);
              setAttempt(null);
              setSelectedChapters([]);
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pendingWorksheet ? <Lock className="size-4" /> : <FilePlus className="size-4" />} Generate Next Worksheet
          </button>
        </div>
      </div>

      {view === "practice" && attempt && practiceSummary && (
        <div className="no-print space-y-4">
          {/* Interactive Progress & Timer HUD */}
          <div className="rounded-xl border border-border bg-card p-4 shadow-paper">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-foreground">{generated.config.examTitle}</h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {childName} · {generated.config.classLevel} ({generated.config.subject}) ·{" "}
                  <strong>{practiceSummary.answeredCount}</strong> / {practiceSummary.totalQuestions} answered · Time:{" "}
                  <strong className="font-mono">{formatPracticeDuration(attempt.elapsedSeconds)}</strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!attempt.submitted ? (
                  <>
                    <button
                      type="button"
                      onClick={handleResetPracticeResponses}
                      className="inline-flex items-center gap-1 rounded-md border border-input px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted"
                    >
                      <RotateCcw className="size-3.5" /> Reset
                    </button>
                    <button
                      type="button"
                      onClick={handleSubmitPractice}
                      className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-95"
                    >
                      <Send className="size-3.5" /> Submit Practice
                    </button>
                  </>
                ) : (
                  <>
                    {portalMode === "parent" &&
                      pendingWorksheet &&
                      pendingWorksheet.id === generated.worksheetRecordId && (
                        <button
                          type="button"
                          disabled={reviewBusyId === pendingWorksheet.id}
                          onClick={() => void handleParentMarkDone(pendingWorksheet)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="size-3.5" />
                          {reviewBusyId === pendingWorksheet.id ? "Saving…" : "Approve & Mark Done"}
                        </button>
                      )}
                    {(portalMode === "parent" || allowAnswerKey) && (
                      <button
                        type="button"
                        onClick={handleReopenPracticeForRetry}
                        className="inline-flex items-center gap-1 rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-muted"
                      >
                        <RotateCcw className="size-3.5" /> Retry / Edit Answers
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{
                  width: `${
                    practiceSummary.totalQuestions > 0
                      ? Math.round((practiceSummary.answeredCount / practiceSummary.totalQuestions) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {/* Post-Submission Feedback Card — strictly obeys answer_key_policy */}
          {attempt.submitted && !allowAnswerKey && (
            <div className="rounded-xl border border-primary/40 bg-primary/5 p-5 shadow-paper">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" />
                  <div>
                    <h3 className="font-display text-base font-bold text-foreground">
                      Submitted for Review!
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                      You completed {practiceSummary.answeredCount} of {practiceSummary.totalQuestions} questions in{" "}
                      {formatPracticeDuration(attempt.elapsedSeconds)}.{" "}
                      {answerKeyPolicy === "parents_only"
                        ? "Answer checking and step-by-step solutions are unlocked in Parent Review mode."
                        : "Your school keeps answer keys restricted to teachers and admins."}
                    </p>
                  </div>
                </div>
                {answerKeyPolicy === "parents_only" && (
                  <button
                    type="button"
                    onClick={() => void requestParentMode()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95"
                  >
                    <UserCog className="size-3.5" /> Unlock Parent Review to Grade
                  </button>
                )}
              </div>
            </div>
          )}

          {attempt.submitted && allowAnswerKey && (
            <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Award className="size-5" />
                  </span>
                  <div>
                    <h3 className="font-display text-base font-bold text-foreground">
                      Practice Feedback &amp; Chapter Mastery
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                      Graded Score:{" "}
                      <strong className="text-foreground">
                        {practiceSummary.earnedMarks} / {practiceSummary.gradedMaxMarks}
                      </strong>{" "}
                      ({practiceSummary.accuracyPct}%)
                      {practiceSummary.objectiveTotal > 0 && (
                        <>
                          {" "}
                          · Auto-graded Objective:{" "}
                          <strong className="text-foreground">
                            {practiceSummary.objectiveCorrect}/{practiceSummary.objectiveTotal}
                          </strong>
                        </>
                      )}
                      {practiceSummary.ungradedCount > 0 && (
                        <> · {practiceSummary.ungradedCount} open/subjective awaiting check below</>
                      )}
                    </p>
                  </div>
                </div>
                {practiceSummary.weakChapters.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handlePracticeWeakChapters(practiceSummary.weakChapters)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                  >
                    <Target className="size-3.5" /> Practice Weak Chapters ({practiceSummary.weakChapters.length})
                  </button>
                )}
              </div>

              {practiceSummary.chapterBreakdown.length > 0 && (
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {practiceSummary.chapterBreakdown.map((ch) => (
                    <div
                      key={ch.chapter}
                      className={`rounded-lg border p-2.5 text-xs ${
                        ch.isWeak
                          ? "border-amber-500/40 bg-amber-500/5"
                          : "border-border/80 bg-muted/20"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-foreground">{ch.chapter}</span>
                        <span
                          className={`shrink-0 tabular-nums font-semibold ${
                            ch.gradedCount === 0
                              ? "text-muted-foreground"
                              : ch.isWeak
                                ? "text-amber-700 dark:text-amber-300"
                                : "text-emerald-700 dark:text-emerald-400"
                          }`}
                        >
                          {ch.gradedCount > 0 ? `${ch.accuracyPct}% (${ch.earnedMarks}/${ch.gradedMaxMarks}M)` : "Needs check"}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                        <div
                          className={`h-full rounded-full ${
                            ch.isWeak ? "bg-amber-500" : "bg-emerald-600"
                          }`}
                          style={{ width: `${ch.gradedCount > 0 ? Math.min(100, ch.accuracyPct) : 0}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Interactive Question Cards by Section */}
          <div className="space-y-5">
            {SECTION_KEYS.map((k) => {
              const items = generated.sections[k];
              if (!items.length) return null;
              return (
                <section key={k} className="space-y-3">
                  <h3 className="font-display text-sm font-bold uppercase tracking-wide text-muted-foreground">
                    {SECTION_META[k].title} — {SECTION_META[k].hint}
                  </h3>
                  <div className="space-y-3">
                    {items.map((q) => {
                      const num = qCounter++;
                      const kind = classifyInteractiveQuestion(q);
                      const resp = attempt.responses[q.id] ?? {};
                      const grade = practiceSummary.byQuestionId[q.id];
                      const reviewMark = attempt.reviewMarks[q.id];
                      const showFeedback = attempt.submitted && allowAnswerKey;
                      const solOpen = showFeedback && openSolutions.has(q.id);
                      const solFigure = showFeedback ? resolveSolutionFigureUrl(q) : undefined;
                      const statusBorder = !showFeedback
                        ? "border-border"
                        : grade?.status === "correct"
                          ? "border-emerald-500/50"
                          : grade?.status === "incorrect"
                            ? "border-destructive/50"
                            : grade?.status === "partial"
                              ? "border-amber-500/50"
                              : "border-border";

                      return (
                        <article
                          key={q.id}
                          className={`rounded-xl border ${statusBorder} bg-card p-4 shadow-paper`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                              <span className="font-bold text-foreground">Q{num}.</span>
                              <span>{q.chapter}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              {showFeedback && grade && (
                                <span
                                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                                    grade.status === "correct"
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                      : grade.status === "incorrect"
                                        ? "bg-destructive/15 text-destructive"
                                        : grade.status === "partial"
                                          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                          : "bg-muted text-muted-foreground"
                                  }`}
                                >
                                  {grade.status === "correct" && <Check className="size-3" />}
                                  {grade.status === "incorrect" && <XCircle className="size-3" />}
                                  {grade.status === "correct"
                                    ? `Correct (${grade.earnedMarks}/${grade.maxMarks}M)`
                                    : grade.status === "incorrect"
                                      ? "Incorrect (0M)"
                                      : grade.status === "partial"
                                        ? `Partial (${grade.earnedMarks}/${grade.maxMarks}M)`
                                        : grade.status === "needs_review"
                                          ? "Needs Check"
                                          : "Unanswered"}
                                </span>
                              )}
                              <span className="rounded bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground">
                                {q.marks} {q.marks === 1 ? "mark" : "marks"}
                              </span>
                            </div>
                          </div>

                          <div className="mt-2 text-sm text-foreground">
                            <MathText>{q.content}</MathText>
                            {(q.figureSvg?.trim() || q.diagramDataUrl) && (
                              <QuestionFigure
                                figureSvg={q.figureSvg}
                                diagramDataUrl={q.diagramDataUrl}
                                alt={q.figureDescription || "Question diagram"}
                                className="mt-2 max-w-full object-contain"
                              />
                            )}
                          </div>

                          {/* Interactive Answer Inputs */}
                          <div className="mt-3">
                            {kind === "mcq" && (
                              <div className="grid gap-2 sm:grid-cols-2">
                                {q.options.map((opt, idx) => {
                                  const selectedOpt = resp.selectedOptionIndex === idx;
                                  const correctOptIdx = showFeedback
                                    ? mcqAnswerIndex(grade?.expectedDisplay || q.answer, q.options)
                                    : -1;
                                  const isRightOption = showFeedback && correctOptIdx === idx;
                                  const isWrongSelection = showFeedback && selectedOpt && correctOptIdx >= 0 && correctOptIdx !== idx;
                                  return (
                                    <button
                                      key={idx}
                                      type="button"
                                      disabled={attempt.submitted}
                                      aria-pressed={selectedOpt}
                                      onClick={() => updateAttemptResponse(q.id, { selectedOptionIndex: idx })}
                                      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                                        isRightOption
                                          ? "border-emerald-500 bg-emerald-500/10 font-medium text-foreground"
                                          : isWrongSelection
                                            ? "border-destructive bg-destructive/10 text-foreground"
                                            : selectedOpt
                                              ? "border-primary bg-primary/10 font-medium text-foreground"
                                              : "border-border bg-background hover:bg-muted/60"
                                      } disabled:cursor-default`}
                                    >
                                      <span
                                        className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${
                                          selectedOpt
                                            ? "border-primary bg-primary text-primary-foreground"
                                            : "border-muted-foreground/40 text-muted-foreground"
                                        }`}
                                      >
                                        {String.fromCharCode(97 + idx)}
                                      </span>
                                      <span className="min-w-0 flex-1">
                                        <MathText>{opt.replace(/^\s*(?:\([a-h]\)|[a-h][.)])\s*/i, "").trim()}</MathText>
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {kind === "true_false" && (
                              <div className="flex flex-wrap gap-2">
                                {(["True", "False"] as const).map((label) => {
                                  const selectedTf = (resp.textAnswer ?? "").trim().toLowerCase() === label.toLowerCase();
                                  return (
                                    <button
                                      key={label}
                                      type="button"
                                      disabled={attempt.submitted}
                                      aria-pressed={selectedTf}
                                      onClick={() => updateAttemptResponse(q.id, { textAnswer: label })}
                                      className={`rounded-lg border px-4 py-1.5 text-sm font-medium transition-colors ${
                                        selectedTf
                                          ? "border-primary bg-primary/10 text-primary"
                                          : "border-border bg-background hover:bg-muted/60"
                                      } disabled:cursor-default`}
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {kind === "short_objective" && (
                              <div className="space-y-1.5">
                                <input
                                  type="text"
                                  disabled={attempt.submitted}
                                  value={resp.textAnswer ?? ""}
                                  onChange={(e) =>
                                    updateAttemptResponse(q.id, {
                                      textAnswer: e.target.value,
                                      markedAttempted: Boolean(e.target.value.trim()),
                                    })
                                  }
                                  placeholder="Type your final answer (e.g. 3/2, 45°, x = 4)…"
                                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-75"
                                />
                              </div>
                            )}

                            {kind === "subjective" && (
                              <div className="space-y-2">
                                <textarea
                                  rows={2}
                                  disabled={attempt.submitted}
                                  value={resp.textAnswer ?? ""}
                                  onChange={(e) =>
                                    updateAttemptResponse(q.id, {
                                      textAnswer: e.target.value,
                                      ...(e.target.value.trim() ? { markedAttempted: true } : {}),
                                    })
                                  }
                                  placeholder="Optional: type final value or key steps (or solve in your notebook)…"
                                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-75"
                                />
                                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                                  <input
                                    type="checkbox"
                                    disabled={attempt.submitted}
                                    checked={Boolean(resp.markedAttempted)}
                                    onChange={(e) =>
                                      updateAttemptResponse(q.id, { markedAttempted: e.target.checked })
                                    }
                                    className="size-3.5 rounded accent-primary"
                                  />
                                  <span>Solved neatly in notebook</span>
                                </label>
                              </div>
                            )}
                          </div>

                          {/* Answer & Collapsible Step-by-Step Solution (ONLY when submitted AND allowAnswerKey) */}
                          {showFeedback && grade && (
                            <div className="mt-3 space-y-2 border-t border-border/70 pt-3 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="text-emerald-800 dark:text-emerald-300">
                                  <span className="font-semibold">Correct Answer: </span>
                                  <MathText className="inline font-semibold">{grade.expectedDisplay}</MathText>
                                </div>
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="mr-1 text-[11px] text-muted-foreground">Mark as:</span>
                                  {(["correct", "partial", "incorrect"] as const).map((mark) => (
                                    <button
                                      key={mark}
                                      type="button"
                                      onClick={() => updateReviewMark(q.id, mark)}
                                      className={`rounded border px-2 py-0.5 text-[11px] font-medium capitalize transition-colors ${
                                        (reviewMark ?? grade.status) === mark
                                          ? mark === "correct"
                                            ? "border-emerald-600 bg-emerald-600 text-white"
                                            : mark === "partial"
                                              ? "border-amber-500 bg-amber-500 text-white"
                                              : "border-destructive bg-destructive text-destructive-foreground"
                                          : "border-input bg-background text-muted-foreground hover:bg-muted"
                                      }`}
                                    >
                                      {mark === "incorrect" ? "Missed" : mark}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {(q.solution?.trim() || solFigure) && (
                                <div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenSolutions((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(q.id)) next.delete(q.id);
                                        else next.add(q.id);
                                        return next;
                                      })
                                    }
                                    className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                                  >
                                    {solOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                                    {solOpen ? "Hide step-by-step solution" : "Show step-by-step solution"}
                                  </button>
                                  {solOpen && (
                                    <div className="mt-2 space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-sm text-foreground">
                                      {q.solution?.trim() && <MathText>{q.solution}</MathText>}
                                      {solFigure && (
                                        <QuestionFigure
                                          figureSvg={q.solutionSvg}
                                          diagramDataUrl={solFigure}
                                          alt="Step-by-step solution diagram"
                                          className="mt-2 max-w-full object-contain"
                                        />
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {view !== "practice" && (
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
                                  className="mt-2 max-w-full object-contain"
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

          {view === "worksheet" && effectiveIncludeAnswerKeyAtEnd && (
            <CompactAnswerKeyBlock entries={buildCompactAnswerKeyEntries(generated.sections)} />
          )}
        </div>
      </div>
      )}
    </div>
  );
}
