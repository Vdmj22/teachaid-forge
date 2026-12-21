import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileDown,
  FileText,
  Gem,
  ImageIcon,
  Library,
  Loader2,
  Maximize,
  Pencil,
  Printer,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AppShell, Guard } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SectionErrorBoundary } from "@/components/ErrorBoundary";
import { MathText } from "@/components/MathText";
import { QuestionFigure } from "@/components/QuestionFigure";
import { QuestionLayoutToolbar } from "@/components/QuestionLayoutToolbar";
import { InkLayer, InkToolbar, type InkTool } from "@/components/SlideInk";
import { SlideStudioBar } from "@/components/SlideStudioBar";
import { SlideWatermarkLayer } from "@/components/SlideWatermark";
import { useDeletedSyllabusUnlocked } from "@/lib/admin-settings";
import { extractQuestions, generateQuestionDiagram } from "@/lib/ai.functions";
import { resolveQuestionFigureUrl, resolveSolutionFigureUrl, sanitizeImageDataUrl } from "@/lib/figure-roundtrip";
import { QUESTION_TYPES } from "@/lib/markdown";
import {
  dedupeUniqueQuestions,
  dupKey,
  formatMcqOption,
  formatQuestionTypeLabel,
  formatYearList,
  hasQuestionTag,
  isDeletedSyllabusQuestion,
  matchesBoardFilter,
  matchesQuestionTypeFilter,
  matchesSourceFilter,
  matchesSubjectFilter,
  matchesYear,
  mcqAnswerIndex,
  mergeYearLists,
  NO_SOURCE,
  NO_YEAR,
  ONE_MARK_NON_MCQ_FILTER,
  ONE_MARK_NON_MCQ_LABEL,
  UNIQUE_QUESTION_TAG,
  yearList,
} from "@/lib/qbank";
import { useSchool } from "@/lib/school";
import { questionLayout } from "@/lib/slide-layout";
import {
  DEFAULT_STUDIO_STYLE,
  normalizeStudioStyle,
  resolveSlideAppearance,
  type SlideStudioStyle,
} from "@/lib/slide-themes";
import {
  clearPendingSlideTransfer,
  readInitialSlidesState,
  SLIDES_STORAGE_KEY,
  splitSlideItem,
  splitSlideList,
  type Slide,
} from "@/lib/slide-transfer";
import {
  addQuestions,
  bulkPatchQuestions,
  ensureDiagramsLoaded,
  getQuestions,
  useFavorites,
  useQuestions,
  useWorksheet,
} from "@/lib/store";
import { supabase } from "@/integrations/supabase/client";
import { chaptersFor, classList, matchChapter, matchesClassFilter, useCustomChapters } from "@/lib/syllabus";
import {
  BOARDS,
  BOOK_SOURCES,
  CLASS_LEVELS,
  DIFFICULTIES,
  SECTION_KEYS,
  sourceList,
  subjectList,
  SUBJECTS,
  type Difficulty,
  type PaperConfig,
  type QuestionType,
  type SectionKey,
} from "@/lib/types";

export const Route = createFileRoute("/slides")({
  head: () => ({
    meta: [
      { title: "Slide Generator · ExamForge Studio — Mathematics by Ved Sir" },
      {
        name: "description",
        content:
          "Turn exam PDFs or bank questions into classroom presentation slides with live LaTeX maths, diagrams, and PowerPoint export.",
      },
      { property: "og:title", content: "Slide Generator · ExamForge Studio — Mathematics by Ved Sir" },
      {
        property: "og:description",
        content: "Turn exam PDFs and question bank items into classroom slides with auto diagrams.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <Guard need="canSlides">
      <SlidesPage />
    </Guard>
  ),
});

const KEY = SLIDES_STORAGE_KEY;
const STUDIO_STYLE_KEY = "examforge.slideStyle.v1";
const PAPERS_KEY = "examforge.papers.v1";

function splitSlides(list: Slide[]): Slide[] {
  return splitSlideList(list);
}

const fieldClass =
  "w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40";

function SlidesPage() {
  const runExtract = useServerFn(extractQuestions);
  const runDiagram = useServerFn(generateQuestionDiagram);
  const bank = useQuestions();
  const custom = useCustomChapters();
  const [slides, setSlides] = useState<Slide[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [current, setCurrent] = useState(0);
  const [files, setFiles] = useState<{ name: string; mimeType: string; dataUrl: string }[]>([]);
  const [board, setBoard] = useState("CBSE");
  const [year, setYear] = useState("");
  const [subject, setSubject] = useState("Mathematics");
  const [classLevel, setClassLevel] = useState("Class 10");
  const [loading, setLoading] = useState(false);
  const [drawing, setDrawing] = useState<string | null>(null);
  const [tool, setTool] = useState<InkTool>("none");
  const [presenting, setPresenting] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState(false);
  const [exportingPpt, setExportingPpt] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmMode, setConfirmMode] = useState<"selected" | "all" | null>(null);
  const [studioStyle, setStudioStyle] = useState<SlideStudioStyle>(DEFAULT_STUDIO_STYLE);
  const [studioHydrated, setStudioHydrated] = useState(false);

  function toggleSelect(id: string) {
    setSelected((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function deleteSlides(ids: string[]) {
    if (!ids.length) return;
    const set = new Set(ids);
    setSlides((prev) => {
      const next = prev.filter((x) => !set.has(x.id));
      setCurrent((c) => Math.max(0, Math.min(c, next.length - 1)));
      return next;
    });
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
    toast.success(`${ids.length} slide${ids.length === 1 ? "" : "s"} deleted`);
  }

  function patchSlide(id: string, patch: Partial<Slide>) {
    setSlides((p) => p.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }

  async function addFromBank(
    ids: string[],
    opts?: {
      replaceDeck?: boolean;
      meta?: { board?: string | undefined; subject?: string | undefined; classLevel?: string | undefined };
      sourceLabel?: string;
    },
  ) {
    if (!ids.length) return;
    await ensureDiagramsLoaded(ids);
    const latest = getQuestions();
    const byId = new Map(latest.map((q) => [q.id, q]));
    // Preserve caller order (important for worksheet sections A -> B -> C -> D -> E)
    const seen = new Set<string>();
    const chosen = ids.flatMap((id) => {
      if (seen.has(id)) return [];
      seen.add(id);
      const q = byId.get(id);
      return q ? [q] : [];
    });
    if (!chosen.length) {
      toast.error("Selected questions could not be found in the question bank.");
      return;
    }
    const made: Slide[] = splitSlides(
      chosen.map((q) => ({
        id: crypto.randomUUID(),
        board: q.board,
        subject: q.subject,
        classLevel: q.classLevel,
        year: q.year,
        ...(q.answer ? { answer: q.answer } : {}),
        ...(q.solution ? { solution: q.solution } : {}),
        content: q.content,
        options: q.options ?? [],
        figureDescription: q.figureDescription ?? "",
        chapter: q.chapter,
        marks: q.marks,
        difficulty: q.difficulty,
        questionType: q.questionType,
        figureSvg: q.figureSvg?.trim() || undefined,
        diagramDataUrl: resolveQuestionFigureUrl(q),
        diagramMimeType: q.figureSvg?.trim() ? "image/svg+xml" : q.diagramMimeType,
        ...(q.solutionSvg?.trim() ? { solutionSvg: q.solutionSvg.trim() } : {}),
        ...(resolveSolutionFigureUrl(q) ? { solutionFigureUrl: resolveSolutionFigureUrl(q) } : {}),
      })),
    );
    if (opts?.meta?.board) setBoard(opts.meta.board);
    if (opts?.meta?.subject) setSubject(opts.meta.subject);
    if (opts?.meta?.classLevel) setClassLevel(opts.meta.classLevel);
    if (opts?.replaceDeck) {
      setSlides(made);
      setCurrent(0);
    } else {
      const startIndex = slides.length;
      setSlides((p) => [...p, ...made]);
      setCurrent(startIndex);
    }
    setPicker(false);
    toast.success(
      `${made.length} smartboard slide${made.length === 1 ? "" : "s"} generated${opts?.sourceLabel ? ` from ${opts.sourceLabel}` : ""}`,
    );
  }

  async function exportPpt() {
    setExportingPpt(true);
    try {
      const { exportSlidesToPptx } = await import("@/lib/pptx-export");
      await exportSlidesToPptx(slides, `${subject} ${classLevel} slides`, studioStyle);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "PowerPoint export failed");
    } finally {
      setExportingPpt(false);
    }
  }

  async function copyDiagram(dataUrl: string) {
    try {
      const { toPngDataUrl } = await import("@/lib/diagram");
      const png = await toPngDataUrl(dataUrl, 1200, 900);
      const blob = await (await fetch(png)).blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast.success("Diagram copied — paste it anywhere");
    } catch {
      toast.error("Your browser blocked copying. Right-click the diagram and choose Copy image.");
    }
  }

  function applySlideImageFile(file: File, id: string, successMessage: string) {
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error("Image is larger than 4 MB.");
      return;
    }
    const r = new FileReader();
    r.onload = () => {
      const safe = sanitizeImageDataUrl(String(r.result));
      if (!safe) {
        toast.error("Unsupported or unsafe image file.");
        return;
      }
      patchSlide(id, { diagramDataUrl: safe.dataUrl, diagramMimeType: safe.mime });
      toast.success(successMessage);
    };
    r.readAsDataURL(file);
  }

  function onPasteImage(e: React.ClipboardEvent, id: string) {
    const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
    if (!file) return;
    e.preventDefault();
    applySlideImageFile(file, id, "Diagram pasted");
  }

  useEffect(() => {
    const { slides: initialSlides, meta } = readInitialSlidesState();
    if (initialSlides.length > 0) {
      setSlides(initialSlides);
      setCurrent(0);
    }
    if (meta) {
      if (meta.board) setBoard(meta.board);
      if (meta.subject) setSubject(meta.subject);
      if (meta.classLevel) setClassLevel(meta.classLevel);
      if (meta.year !== undefined) setYear(meta.year);
      setCurrent(0);
    }
    setHydrated(true);

    // Clear in-memory transfer buffer after mount settles so React StrictMode double-mount
    // still sees the transferred deck and immediately renders Slide 1.
    const clearTimer = window.setTimeout(() => {
      clearPendingSlideTransfer();
    }, 500);

    try {
      const rawStyle = localStorage.getItem(STUDIO_STYLE_KEY);
      if (rawStyle) setStudioStyle(normalizeStudioStyle(JSON.parse(rawStyle) as Partial<SlideStudioStyle>));
    } catch {
      /* ignore */
    }
    setStudioHydrated(true);
    return () => window.clearTimeout(clearTimer);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(slides));
    } catch {
      try {
        const compact = slides.map((s) => ({
          ...s,
          diagramDataUrl: undefined,
          diagramMimeType: undefined,
        }));
        localStorage.setItem(KEY, JSON.stringify(compact));
      } catch {
        toast.error("Slides are too large to save on this device.");
      }
    }
  }, [slides, hydrated]);

  useEffect(() => {
    if (!studioHydrated) return;
    try {
      localStorage.setItem(STUDIO_STYLE_KEY, JSON.stringify(studioStyle));
    } catch {
      toast.error("Slide background is too large to save on this device.");
    }
  }, [studioStyle, studioHydrated]);

  async function onFiles(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list).slice(0, Math.max(0, 10 - files.length));
    const valid = incoming.filter((f) => {
      if (f.size > 10 * 1024 * 1024) {
        toast.error(`${f.name} is larger than 10 MB.`);
        return false;
      }
      return true;
    });
    if (!valid.length) return;
    try {
      const read = await Promise.all(
        valid.map(
          (file) =>
            new Promise<{ name: string; mimeType: string; dataUrl: string }>((resolve, reject) => {
              const r = new FileReader();
              r.onload = () =>
                resolve({ name: file.name, mimeType: file.type || "application/pdf", dataUrl: String(r.result) });
              r.onerror = () => reject(new Error("Could not read file"));
              r.readAsDataURL(file);
            }),
        ),
      );
      setFiles((p) => [...p, ...read]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read file.");
    }
  }

  async function drawMissing(list: Slide[]) {
    for (const s of list.filter((x) => x.figureDescription && !x.diagramDataUrl)) {
      setDrawing(s.id);
      try {
        const res = await runDiagram({ data: { content: s.content, figureDescription: s.figureDescription } });
        setSlides((prev) =>
          prev.map((p) =>
            p.id === s.id ? { ...p, diagramDataUrl: res.dataUrl, diagramMimeType: res.mimeType } : p,
          ),
        );
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Diagram failed");
        break;
      }
    }
    setDrawing(null);
  }

  async function generate() {
    if (!files.length) {
      toast.error("Upload a PDF or image first.");
      return;
    }
    setLoading(true);
    try {
      const res = await runExtract({ data: { text: "", files, subject, classLevel, board, year } });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      const made: Slide[] = splitSlides(
        res.questions.map((q) => ({
          ...q,
          board: q.board || board,
          subject: q.subject || subject,
          classLevel: q.classLevel || classLevel,
          year: q.year ?? year,
          id: crypto.randomUUID(),
        })),
      );
      if (!made.length) {
        toast.error("No questions found in that file.");
        return;
      }
      setSlides(made);
      setCurrent(0);
      toast.success(`${made.length} slides created. Drawing diagrams…`);
      void drawMissing(made);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Slide generation failed.");
    } finally {
      setLoading(false);
    }
  }

  async function saveToBank() {
    const existingByKey = new Map<string, (typeof bank)[number]>();
    for (const q of bank) {
      if (!existingByKey.has(dupKey(q))) existingByKey.set(dupKey(q), q);
    }

    const currentYearById = new Map<string, string>();
    const yearUpdates = new Map<string, { id: string; patch: { year: string } }>();
    const batchByKey = new Map<string, Omit<(typeof bank)[number], "id" | "createdAt">>();
    const fresh: Omit<(typeof bank)[number], "id" | "createdAt">[] = [];

    for (const s of slides) {
      const sBoard = s.board || board;
      const sClass = s.classLevel || classLevel;
      const sSubject = s.subject || subject;
      const matched = matchChapter(s.chapter, null, chaptersFor(sBoard, sClass, sSubject, custom));
      const candidate: Omit<(typeof bank)[number], "id" | "createdAt"> = {
        content: s.content,
        options: s.options,
        figureDescription: s.figureDescription,
        chapter: matched?.name ?? s.chapter,
        chapterKey: matched?.key,
        marks: Math.max(1, s.marks || 1),
        difficulty: s.difficulty,
        questionType: s.questionType,
        subject: sSubject,
        classLevel: sClass,
        board: sBoard,
        year: formatYearList([s.year ?? year]),
        answer: s.answer,
        solution: s.solution,
        diagramDataUrl: s.diagramDataUrl,
        diagramMimeType: s.diagramMimeType,
      };

      const key = dupKey(candidate);
      const existing = existingByKey.get(key);
      if (existing) {
        const prevYear = currentYearById.get(existing.id) ?? existing.year;
        const merged = mergeYearLists(prevYear, candidate.year);
        if (merged !== formatYearList([prevYear])) {
          currentYearById.set(existing.id, merged);
          yearUpdates.set(existing.id, { id: existing.id, patch: { year: merged } });
        }
        continue;
      }

      const queued = batchByKey.get(key);
      if (queued) {
        const merged = mergeYearLists(queued.year, candidate.year);
        if (merged !== queued.year) queued.year = merged;
        continue;
      }

      batchByKey.set(key, candidate);
      fresh.push(candidate);
    }

    if (!fresh.length && !yearUpdates.size) {
      toast.info("All slides are already in your question bank.");
      return;
    }
    if (yearUpdates.size > 0) {
      await bulkPatchQuestions(Array.from(yearUpdates.values()));
    }
    if (fresh.length) {
      addQuestions(fresh);
    }
    const parts: string[] = [];
    if (fresh.length > 0) parts.push(`${fresh.length} question${fresh.length === 1 ? "" : "s"} saved to the bank`);
    if (yearUpdates.size > 0) parts.push(`added year to ${yearUpdates.size} existing question${yearUpdates.size === 1 ? "" : "s"}`);
    toast.success(parts.join(" · "));
  }

  const go = useCallback(
    (d: number) => setCurrent((c) => Math.max(0, Math.min(slides.length - 1, c + d))),
    [slides.length],
  );

  const exitPresent = useCallback(() => {
    setPresenting(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  useEffect(() => {
    setShowAnswer(false);
  }, [current]);

  useEffect(() => {
    if (!presenting) return;
    document.documentElement.requestFullscreen?.().catch(() => {});
    const onFs = () => {
      if (!document.fullscreenElement) setPresenting(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        (e.target.matches("input, textarea, select") || e.target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") {
        e.preventDefault();
        go(1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        go(-1);
      } else if (e.key === "a" || e.key === "A") {
        e.preventDefault();
        setShowAnswer((v) => !v);
      } else if (e.key === "p" || e.key === "P") {
        e.preventDefault();
        setTool((t) => (t === "pen" ? "none" : "pen"));
      } else if (e.key === "e" || e.key === "E") {
        e.preventDefault();
        setTool((t) => (t === "eraser" ? "none" : "eraser"));
      } else if (e.key === "Escape") {
        exitPresent();
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [presenting, go, exitPresent]);

  const slide = slides[current];
  const slideId = slide?.id;
  const activeSlideLayout = slide
    ? questionLayout(slide.questionLayout, Boolean(slide.diagramDataUrl || slide.figureDescription))
    : undefined;
  const activeAppearance = resolveSlideAppearance(activeSlideLayout?.theme, studioStyle);
  const inkChange = useCallback(
    (url: string | undefined) => {
      if (!slideId) return;
      setSlides((p) => p.map((x) => (x.id === slideId ? { ...x, inkDataUrl: url } : x)));
    },
    [slideId],
  );

  return (
    <AppShell>
      <div className="no-print mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Slide Generator</h1>
          <p className="text-sm text-muted-foreground">
            Upload a question paper PDF — every question becomes a slide, with diagrams drawn where needed.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setPicker(true)}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-md bg-accent px-3 py-2 text-sm font-semibold text-accent-foreground"
          >
            <Library className="size-4" /> Worksheets &amp; Question Bank
          </button>
          {slides.length > 0 && (
            <>
              <button
                onClick={() =>
                  setSelected(selected.size === slides.length ? new Set() : new Set(slides.map((s) => s.id)))
                }
                className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted"
              >
                {selected.size === slides.length ? "Clear selection" : "Select all"}
              </button>
              <button
                onClick={() => setConfirmMode("selected")}
                disabled={!selected.size}
                className="rounded-md border border-input px-3 py-2 text-sm text-destructive hover:bg-muted disabled:opacity-50"
              >
                Delete selected{selected.size ? ` (${selected.size})` : ""}
              </button>
              <button
                onClick={() => setConfirmMode("all")}
                className="rounded-md border border-input px-3 py-2 text-sm text-destructive hover:bg-muted"
              >
                Delete all
              </button>
              <button
                onClick={() => void exportPpt()}
                disabled={exportingPpt}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
              >
                {exportingPpt ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}{" "}
                PowerPoint (.pptx)
              </button>
              <button
                onClick={() => void drawMissing(slides)}
                disabled={!!drawing}
                className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted disabled:opacity-60"
              >
                {drawing ? <Loader2 className="size-4 animate-spin" /> : <ImageIcon className="size-4" />} Draw
                missing diagrams
              </button>
              <button onClick={() => void saveToBank()} className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted">
                Save to question bank
              </button>
              <button
                onClick={() => {
                  toast.dismiss();
                  window.print();
                }}
                className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted"
              >
                <Printer className="size-4" /> PDF
              </button>
              <button
                onClick={() => setPresenting(true)}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
              >
                <Maximize className="size-4" /> Present
              </button>
            </>
          )}
        </div>
      </div>

      <div className="no-print mb-6 grid gap-3 rounded-xl border border-border bg-card p-4 shadow-paper md:grid-cols-3 md:items-end">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-input p-4 text-sm hover:bg-muted">
          <Upload className="size-5 text-primary" />
          <span className="font-medium">Upload PDF, JPG or PNG</span>
          <input
            type="file"
            accept="application/pdf,image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void onFiles(e.target.files);
              e.target.value = "";
            }}
          />
          {files.length > 0 && (
            <span className="flex flex-wrap gap-1">
              {files.map((f, i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-0.5 text-xs">
                  {f.name}
                  <X
                    className="size-3"
                    onClick={(e) => {
                      e.preventDefault();
                      setFiles((p) => p.filter((_, j) => j !== i));
                    }}
                  />
                </span>
              ))}
            </span>
          )}
        </label>
        <label className="text-xs text-muted-foreground">
          Board / exam
          <select
            aria-label="Slides board / exam"
            className={fieldClass}
            value={board}
            onChange={(e) => setBoard(e.target.value)}
          >
            {BOARDS.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          Year
          <input
            aria-label="Slides source year"
            placeholder="Not specified"
            className={fieldClass}
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
        </label>
        <select className={fieldClass} value={subject} onChange={(e) => setSubject(e.target.value)}>
          {SUBJECTS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select className={fieldClass} value={classLevel} onChange={(e) => setClassLevel(e.target.value)}>
          {CLASS_LEVELS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button
          onClick={() => void generate()}
          disabled={loading || files.length === 0}
          title={files.length === 0 ? "Upload a PDF or image first" : undefined}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Generate slides
        </button>
      </div>

      {slides.length > 0 && slide && (
        <div className="no-print grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
          <aside className="max-h-[70vh] space-y-2.5 overflow-y-auto pr-1">
            {slides.map((s, i) => {
              const isCurrent = i === current;
              return (
                <div
                  key={s.id}
                  className="relative flex items-start gap-1.5 overflow-hidden rounded-xl border p-2 transition-all"
                  style={{
                    backgroundColor: `#${activeAppearance.bgHex}`,
                    color: `#${activeAppearance.fgHex}`,
                    borderColor: isCurrent
                      ? activeAppearance.outerBorderCss
                      : activeAppearance.isDark
                        ? "rgba(255,255,255,0.12)"
                        : "rgba(15,23,42,0.12)",
                    boxShadow:
                      isCurrent && activeAppearance.glowEnabled
                        ? activeAppearance.outerShadowCss
                        : undefined,
                  }}
                >
                  <img
                    src={activeAppearance.customBgDataUrl || activeAppearance.bgSvgDataUrl}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-80 select-none"
                  />
                  <div
                    className="relative z-10 flex min-w-0 flex-1 items-start gap-1.5 rounded-lg p-1.5"
                    style={
                      activeAppearance.glassEnabled
                        ? {
                            backgroundColor: activeAppearance.glassBgRgba,
                            backdropFilter: `blur(${Math.min(10, activeAppearance.glassBlur)}px)`,
                            WebkitBackdropFilter: `blur(${Math.min(10, activeAppearance.glassBlur)}px)`,
                            border: `1px solid ${activeAppearance.cardBorderCss}`,
                          }
                        : undefined
                    }
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select slide ${i + 1}`}
                      checked={selected.has(s.id)}
                      onChange={() => toggleSelect(s.id)}
                      className="mt-0.5 size-3.5 shrink-0 accent-[oklch(0.42_0.082_196)]"
                    />
                    <button onClick={() => setCurrent(i)} className="min-w-0 flex-1 text-left text-xs">
                      <span
                        className="mb-1 flex items-center justify-between font-semibold tabular-nums"
                        style={{ color: `#${activeAppearance.accentHex}` }}
                      >
                        <span>Q.{i + 1}</span>
                        <span className="inline-flex items-center gap-1">
                          {drawing === s.id && <Loader2 className="size-3 animate-spin" />}
                          {s.diagramDataUrl && <ImageIcon className="size-3" />}
                        </span>
                      </span>
                      <div className="line-clamp-3 leading-snug" style={{ color: `#${activeAppearance.fgHex}` }}>
                        <MathText>{s.content}</MathText>
                      </div>
                    </button>
                  </div>
                </div>
              );
            })}
          </aside>
          <div>
            <SlideStudioBar
              value={studioStyle}
              onChange={(next) => {
                setStudioStyle(next);
                setSlides((prev) =>
                  prev.map((s) =>
                    s.questionLayout?.theme
                      ? { ...s, questionLayout: { ...s.questionLayout, theme: undefined } }
                      : s,
                  ),
                );
              }}
            />
            <QuestionLayoutToolbar
              value={questionLayout(slide.questionLayout, Boolean(slide.diagramDataUrl || slide.figureDescription))}
              onChange={(patch) =>
                patchSlide(slide.id, {
                  questionLayout: questionLayout({
                    ...questionLayout(slide.questionLayout, Boolean(slide.diagramDataUrl || slide.figureDescription)),
                    ...patch,
                  }),
                })
              }
              onReset={() => patchSlide(slide.id, { questionLayout: undefined })}
              onApplyAll={() => {
                const layout = questionLayout(
                  slide.questionLayout,
                  Boolean(slide.diagramDataUrl || slide.figureDescription),
                );
                setSlides((prev) => prev.map((s) => ({ ...s, questionLayout: { ...layout } })));
                toast.success("Question layout applied to all slides");
              }}
            />
            <div className="mb-3">
              <InkToolbar tool={tool} setTool={setTool} />
            </div>
            <div
              tabIndex={0}
              onPaste={(e) => onPasteImage(e, slide.id)}
              className="mb-6 pb-2 outline-none"
              title="Click here and press Ctrl+V to paste a diagram"
            >
              <SectionErrorBoundary name="slides_stage" title="Slide could not render" resetKey={slide.id}>
                <div className="relative">
                  <SlideView slide={slide} index={current} total={slides.length} studio={studioStyle} />
                  <InkLayer slideKey={slide.id} value={slide.inkDataUrl} onChange={inkChange} tool={tool} />
                  {showAnswer && (
                    <SlideAnswerOverlay
                      slide={slide}
                      isDark={activeAppearance.isDark}
                      onClose={() => setShowAnswer(false)}
                    />
                  )}
                </div>
              </SectionErrorBoundary>
            </div>
            {editing && (
              <div
                className="mt-3 space-y-2 rounded-xl border border-border bg-card p-3"
                onPaste={(e) => onPasteImage(e, slide.id)}
              >
                <label className="block text-xs font-semibold text-muted-foreground">
                  Question text (use $...$ for maths)
                </label>
                <textarea
                  className={fieldClass + " min-h-24 font-mono"}
                  value={slide.content}
                  onChange={(e) => patchSlide(slide.id, { content: e.target.value })}
                />
                <label className="block text-xs font-semibold text-muted-foreground">
                  Options / sub-parts (one per line)
                </label>
                <textarea
                  className={fieldClass + " min-h-20 font-mono"}
                  value={slide.options.join("\n")}
                  onChange={(e) => {
                    const val = e.target.value;
                    patchSlide(slide.id, { options: val.trim() ? val.split("\n") : [] });
                  }}
                />
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-1.5">
                    <Upload className="size-4" /> Replace diagram
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) applySlideImageFile(f, slide.id, "Diagram updated");
                      }}
                    />
                  </label>
                  {(slide.figureSvg?.trim() || slide.diagramDataUrl) && (
                    <button
                      onClick={() =>
                        patchSlide(slide.id, {
                          figureSvg: undefined,
                          diagramDataUrl: undefined,
                          diagramMimeType: undefined,
                        })
                      }
                      className="rounded-md border border-input px-3 py-1.5"
                    >
                      Remove diagram
                    </button>
                  )}
                  <span className="text-xs text-muted-foreground">
                    Tip: copy any picture and press Ctrl+V here to paste it as the diagram.
                  </span>
                </div>
              </div>
            )}
            <div className="mt-4 flex items-center justify-between gap-2">
              <button onClick={() => go(-1)} className="rounded-md border border-input p-2">
                <ChevronLeft className="size-4" />
              </button>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setShowAnswer((v) => !v)}
                  className={`inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${
                    showAnswer
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-input hover:bg-muted"
                  }`}
                  title="Reveal or hide answer and solution (Press A while presenting)"
                >
                  {showAnswer ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  {showAnswer ? "Hide answer" : "Reveal answer"}
                </button>
                <button
                  onClick={() => setEditing((v) => !v)}
                  className={`inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${
                    editing ? "border-primary bg-primary text-primary-foreground" : "border-input"
                  }`}
                >
                  <Pencil className="size-4" /> {editing ? "Done editing" : "Edit text"}
                </button>
                {slide.diagramDataUrl && (
                  <button
                    onClick={() => {
                      if (slide.diagramDataUrl) void copyDiagram(slide.diagramDataUrl);
                    }}
                    className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm"
                  >
                    <Copy className="size-4" /> Copy diagram
                  </button>
                )}
                {slide.figureDescription && (
                  <button
                    disabled={!!drawing}
                    onClick={async () => {
                      setDrawing(slide.id);
                      try {
                        const res = await runDiagram({
                          data: { content: slide.content, figureDescription: slide.figureDescription },
                        });
                        setSlides((p) =>
                          p.map((x) =>
                            x.id === slide.id
                              ? { ...x, diagramDataUrl: res.dataUrl, diagramMimeType: res.mimeType }
                              : x,
                          ),
                        );
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Diagram failed");
                      } finally {
                        setDrawing(null);
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm"
                  >
                    <ImageIcon className="size-4" /> {slide.diagramDataUrl ? "Redraw" : "Draw"} diagram
                  </button>
                )}
                <button
                  onClick={() => {
                    const made = splitSlideItem(
                      slide,
                      Math.max(200, Math.floor(slide.content.length / 2) + 1),
                    );
                    if (made.length < 2) {
                      toast.info("This slide is already short enough.");
                      return;
                    }
                    setSlides((p) => p.flatMap((x) => (x.id === slide.id ? made : [x])));
                    toast.success(`Split into ${made.length} slides`);
                  }}
                  className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm"
                >
                  <Copy className="size-4" /> Split slide
                </button>
                <button
                  onClick={() => deleteSlides([slide.id])}
                  className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm text-destructive"
                >
                  <Trash2 className="size-4" /> Delete slide
                </button>
              </div>
              <button onClick={() => go(1)} className="rounded-md border border-input p-2">
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print: one slide per page */}
      <div className="hidden print:block">
        {slides.map((s, i) => (
          <div key={s.id} style={{ breakAfter: "page" }}>
            <SlideView slide={s} index={i} total={slides.length} studio={studioStyle} />
          </div>
        ))}
      </div>

      {picker && (
        <BankPicker
          bank={bank}
          hasExistingSlides={slides.length > 0}
          defaultBoard={board}
          defaultClass={classLevel}
          defaultSubject={subject}
          onClose={() => setPicker(false)}
          onAdd={(ids, opts) => void addFromBank(ids, opts)}
        />
      )}

      <ConfirmDialog
        open={confirmMode !== null}
        title={confirmMode === "all" ? `Delete all ${slides.length} slides?` : `Delete ${selected.size} selected slides?`}
        description="This action cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (confirmMode === "all") deleteSlides(slides.map((s) => s.id));
          else if (confirmMode === "selected") deleteSlides([...selected]);
          setConfirmMode(null);
        }}
        onCancel={() => setConfirmMode(null)}
      />

      {presenting && slide && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-neutral-950"
          onClick={() => {
            if (tool === "none") go(1);
          }}
          onTouchStart={(e) => ((e.currentTarget as HTMLElement).dataset["x"] = String(e.touches[0]?.clientX ?? 0))}
          onTouchEnd={(e) => {
            if (tool !== "none") return;
            const start = Number((e.currentTarget as HTMLElement).dataset["x"] ?? 0);
            const dx = (e.changedTouches[0]?.clientX ?? 0) - start;
            if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
          }}
        >
          <button
            onClick={(e) => {
              e.stopPropagation();
              exitPresent();
            }}
            aria-label="Exit presentation"
            className="absolute right-3 top-3 z-40 rounded-md border border-input bg-card/85 p-2 opacity-75 transition-opacity hover:opacity-100"
          >
            <X className="size-5" />
          </button>

          {/* Main 16:9 stage kept cleanly above the bottom annotation dock */}
          <div className="flex min-h-0 flex-1 items-center justify-center px-4 pt-3 pb-2">
            <div
              className="relative"
              style={{
                width: "min(calc(100vw - 2rem), calc((100vh - 108px) * 16 / 9))",
                height: "min(calc(100vh - 108px), calc((100vw - 2rem) * 9 / 16))",
              }}
            >
              <SlideView slide={slide} index={current} total={slides.length} studio={studioStyle} big />
              <InkLayer slideKey={slide.id} value={slide.inkDataUrl} onChange={inkChange} tool={tool} />
              {showAnswer && (
                <SlideAnswerOverlay
                  slide={slide}
                  isDark={activeAppearance.isDark}
                  big
                  onClose={() => setShowAnswer(false)}
                />
              )}
            </div>
          </div>

          {/* Dedicated bottom annotation dock — zero overlap with slide card or glowing border */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="z-40 flex shrink-0 flex-col items-center gap-1.5 border-t border-white/10 bg-neutral-950/95 px-4 pt-2 pb-3"
          >
            <div className="flex flex-wrap items-center justify-center gap-2">
              <InkToolbar tool={tool} setTool={setTool} />
              <button
                type="button"
                onClick={() => setShowAnswer((v) => !v)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-sm transition-colors ${
                  showAnswer
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-border bg-card text-foreground hover:bg-muted"
                }`}
              >
                {showAnswer ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                {showAnswer ? "Hide answer" : "Answer"}
              </button>
            </div>
            <div className="rounded-md border border-border/60 bg-card/90 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground shadow-sm">
              ←/→ Slide · A Answer · P Pen · E Eraser · Esc Exit
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

const MIN_FIT_SCALE = 0.42;

function SlideView({
  slide,
  index,
  total,
  studio,
  big,
}: {
  slide: Slide;
  index: number;
  total: number;
  studio: SlideStudioStyle;
  big?: boolean;
}) {
  const hasSlideFigure = Boolean(slide.figureSvg?.trim() || slide.diagramDataUrl);
  const layout = questionLayout(slide.questionLayout, Boolean(hasSlideFigure || slide.figureDescription));
  const appearance = resolveSlideAppearance(layout.theme, studio);
  const bgSrc = appearance.customBgDataUrl || appearance.bgSvgDataUrl;

  // Reserve ~22–24% open rough-work/annotation breathing room below the question card
  const safeMaxHeightPct = Math.max(40, 77 - layout.y);

  const boxRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState(1);
  const [brokenDiagramSrc, setBrokenDiagramSrc] = useState<string | null>(null);

  const optionsKey = slide.options.join("\n");

  // Reset scale whenever slide content or explicit typography settings change
  useLayoutEffect(() => {
    setFitScale(1);
  }, [slide.id, slide.content, optionsKey, layout.fontSize, layout.width, layout.y, layout.x, appearance.glassEnabled, big]);

  // Dynamically scale down body font & option spacing when tall Assertion–Reason / MCQ content
  // would otherwise clip option (d) at the bottom border of the glass card.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const inner = innerRef.current;
    if (!box || !inner) return;

    const checkFit = () => {
      const style = window.getComputedStyle(box);
      const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const innerAvailH = box.clientHeight - padY - 4;
      const innerAvailW = box.clientWidth - padX - 4;
      if (innerAvailH <= 16 || innerAvailW <= 16) return;

      const contentH = inner.scrollHeight;
      const contentW = inner.scrollWidth;
      const boxClippedV = box.scrollHeight > box.clientHeight + 1;
      const overH = boxClippedV || contentH > innerAvailH;
      const overW = contentW > innerAvailW + 2;

      if ((overH || overW) && fitScale > MIN_FIT_SCALE) {
        const hRatio = overH ? Math.min((innerAvailH - 2) / Math.max(contentH, 1), (box.clientHeight - 2) / Math.max(box.scrollHeight, 1)) : 1;
        const wRatio = overW ? (innerAvailW - 2) / Math.max(contentW, 1) : 1;
        const stepRatio = Math.max(0.55, Math.min(hRatio, wRatio));
        const target = Math.max(MIN_FIT_SCALE, Math.min(fitScale - 0.035, fitScale * Math.sqrt(stepRatio)));
        if (target < fitScale - 0.004) {
          setFitScale(Number(target.toFixed(3)));
        }
      }
    };

    checkFit();
    const rafId = window.requestAnimationFrame(checkFit);
    if (typeof ResizeObserver === "undefined") {
      return () => window.cancelAnimationFrame(rafId);
    }
    const observer = new ResizeObserver(checkFit);
    observer.observe(box);
    observer.observe(inner);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [fitScale, slide.id, slide.content, optionsKey, layout.fontSize, layout.width, layout.y, big]);

  const effectiveFontCqw = ((layout.fontSize * fitScale * 4) / 3) / 12.8;

  return (
    <div
      className={`relative isolate flex w-full flex-col overflow-hidden transition-shadow duration-200 ${
        appearance.isDark ? "slide-dark" : ""
      } ${
        big ? "h-full rounded-xl border p-[4%]" : "aspect-video rounded-2xl border p-[5%] text-xl"
      }`}
      style={{
        containerType: "inline-size",
        backgroundColor: `#${appearance.bgHex}`,
        color: `#${appearance.fgHex}`,
        borderColor: appearance.outerBorderCss,
        boxShadow: appearance.outerShadowCss,
      }}
    >
      <img
        src={bgSrc}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 z-0 h-full w-full object-cover select-none"
      />
      {appearance.scrimRgba && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1]"
          style={{ backgroundColor: appearance.scrimRgba }}
        />
      )}
      <SlideWatermarkLayer watermark={studio.watermark} fgHex={appearance.fgHex} />
      {appearance.glowEnabled && appearance.glowIntensity > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[1.2%] z-[3] rounded-xl border"
          style={{
            borderColor: appearance.outerBorderCss,
            boxShadow: `inset 0 0 ${Math.round(14 + (appearance.glowIntensity / 100) * 24)}px ${appearance.glassBorderRgba}`,
          }}
        />
      )}

      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <div
          className="mb-3 flex items-center justify-between gap-4 text-xs font-semibold tracking-wider uppercase"
          style={{ color: `#${appearance.mutedHex}` }}
        >
          {studio.showHeaderMeta ? (
            <div className="flex min-w-0 items-center gap-2 truncate">
              <span className="font-bold tabular-nums" style={{ color: `#${appearance.accentHex}` }}>
                Q.{index + 1}
              </span>
              {slide.partLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap font-bold" style={{ color: `#${appearance.accentHex}` }}>
                    {slide.partLabel}
                  </span>
                </>
              )}
              {slide.chapter?.trim() && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{slide.chapter.trim()}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap">
                {formatQuestionTypeLabel(slide)} · {slide.marks} mark{slide.marks === 1 ? "" : "s"}
              </span>
            </div>
          ) : (
            <span />
          )}
          <span className="shrink-0 tabular-nums" style={{ color: `#${appearance.accentHex}` }}>
            {index + 1} / {total}
          </span>
        </div>

        <div className="flex min-h-0 flex-1 gap-6 pb-[14%]">
          <div
            ref={boxRef}
            data-testid="slide-question"
            className={`absolute min-w-0 overflow-hidden leading-snug transition-colors duration-200 ${
              appearance.glassEnabled ? "rounded-2xl px-[2.4%] py-[1.6%]" : ""
            }`}
            style={{
              left: `${layout.x}%`,
              top: `${layout.y}%`,
              width: `${layout.width}%`,
              maxHeight: `${safeMaxHeightPct}%`,
              fontFamily: layout.font,
              fontSize: `${effectiveFontCqw}cqw`,
              textAlign: layout.align,
              color: `#${appearance.fgHex}`,
              ...(appearance.glassEnabled
                ? {
                    backgroundColor: appearance.glassBgRgba,
                    backdropFilter: `blur(${appearance.glassBlur}px)`,
                    WebkitBackdropFilter: `blur(${appearance.glassBlur}px)`,
                    border: `1px solid ${appearance.cardBorderCss}`,
                    boxShadow: appearance.cardShadowCss,
                  }
                : {}),
            }}
          >
            <div ref={innerRef} className="min-w-0 pb-[0.2em]">
              <div style={{ fontWeight: layout.bold ? 600 : 400 }}>
                <MathText breakSubQuestions>{slide.content}</MathText>
              </div>
              {slide.options.length > 0 && (
                <ol className="mt-[0.55em] space-y-[0.3em] text-[0.86em] leading-[1.3]">
                  {slide.options.map((o, i) => (
                    <li key={i}>
                      <MathText>{formatMcqOption(o, i)}</MathText>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
          {(slide.figureSvg?.trim() || (slide.diagramDataUrl && brokenDiagramSrc !== slide.diagramDataUrl)) ? (
            <div
              className={`slide-figure-stage ml-auto flex h-auto w-2/5 max-w-[380px] self-start items-center justify-center overflow-visible rounded-2xl p-3 transition-all ${
                appearance.isDark
                  ? "bg-white/95 shadow-lg"
                  : "border border-black/10 bg-white/92 shadow-sm"
              }`}
              style={
                appearance.glowEnabled
                  ? {
                      border: `1px solid ${appearance.glassBorderRgba}`,
                      boxShadow: appearance.cardShadowCss,
                    }
                  : undefined
              }
            >
              <QuestionFigure
                figureSvg={slide.figureSvg}
                diagramDataUrl={slide.diagramDataUrl}
                alt={slide.figureDescription || "Question diagram"}
                referrerPolicy="no-referrer"
                className="w-full object-contain"
                onBroken={() => setBrokenDiagramSrc(slide.diagramDataUrl ?? null)}
              />
            </div>
          ) : slide.figureDescription ? (
            <div
              className="ml-auto max-h-[75%] w-2/5 self-start rounded-2xl border border-dashed p-3 text-sm italic"
              style={{
                borderColor: appearance.glassEnabled ? appearance.cardBorderCss : `#${appearance.mutedHex}55`,
                backgroundColor: appearance.glassEnabled ? appearance.glassBgRgba : undefined,
                backdropFilter: appearance.glassEnabled ? `blur(${appearance.glassBlur}px)` : undefined,
                WebkitBackdropFilter: appearance.glassEnabled ? `blur(${appearance.glassBlur}px)` : undefined,
                color: `#${appearance.mutedHex}`,
              }}
            >
              Figure: {slide.figureDescription}
            </div>
          ) : null}
        </div>

        {studio.brandText.trim() && (
          <div
            className="mt-auto pt-2 text-[11px] font-semibold tracking-wide"
            style={{ color: `#${appearance.mutedHex}` }}
          >
            {studio.brandText.trim()}
          </div>
        )}
      </div>
    </div>
  );
}

function SlideAnswerOverlay({
  slide,
  big,
  isDark,
  onClose,
}: {
  slide: Slide;
  big?: boolean;
  isDark?: boolean;
  onClose: () => void;
}) {
  const hasAnswer = Boolean(slide.answer?.trim());
  const hasSolution = Boolean(slide.solution?.trim());
  const hasSolutionFigure = Boolean(slide.solutionSvg?.trim() || slide.solutionFigureUrl?.trim());
  const matchedIdx = hasAnswer && slide.options.length > 0 ? mcqAnswerIndex(slide.answer, slide.options) : -1;
  const displayAnswer =
    matchedIdx >= 0 ? formatMcqOption(slide.options[matchedIdx]!, matchedIdx) : slide.answer?.trim() ?? "";

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`absolute inset-x-4 z-40 max-h-[54%] overflow-y-auto rounded-lg border p-4 text-left shadow-lg backdrop-blur-md ${
        isDark
          ? "border-emerald-400/40 bg-slate-950/92 text-slate-100"
          : "border-emerald-600/35 bg-card/95 text-foreground"
      } ${big ? "bottom-20 text-base" : "bottom-3 text-sm"}`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span
          className={`text-[11px] font-semibold uppercase tracking-wider ${
            isDark ? "text-emerald-300" : "text-emerald-700 dark:text-emerald-400"
          }`}
        >
          Answer &amp; Solution
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Hide answer"
          className={`rounded p-1 ${
            isDark
              ? "text-slate-300 hover:bg-slate-800 hover:text-white"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <X className="size-3.5" />
        </button>
      </div>
      {!hasAnswer && !hasSolution && !hasSolutionFigure ? (
        <p className={`text-xs ${isDark ? "text-slate-300" : "text-muted-foreground"}`}>
          No answer or solution is saved for this slide yet. Solve it in Paper Designer or add it in the Question Bank.
        </p>
      ) : (
        <div className="space-y-2">
          {hasAnswer && (
            <div className="font-semibold">
              <span className={`mr-1.5 ${isDark ? "text-emerald-300" : "text-emerald-700 dark:text-emerald-400"}`}>
                Ans:
              </span>
              <MathText>{displayAnswer}</MathText>
            </div>
          )}
          {hasSolution && (
            <div
              className={`border-t pt-2 ${
                isDark ? "border-slate-700 text-slate-200" : "border-border/60 text-muted-foreground"
              }`}
            >
              <MathText>{slide.solution!}</MathText>
            </div>
          )}
          {hasSolutionFigure && (
            <details className="rounded-md border border-border/70 bg-background/60 p-2">
              <summary className="cursor-pointer text-xs font-semibold">
                Solution diagram (teacher reference)
              </summary>
              <div className="mt-2 flex justify-center rounded border border-border bg-white p-2">
                <QuestionFigure
                  figureSvg={slide.solutionSvg}
                  diagramDataUrl={slide.solutionFigureUrl}
                  alt={slide.figureDescription || "Solution diagram"}
                  className="max-w-full object-contain"
                />
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

interface PickerSavedWorksheet {
  id: string;
  title: string;
  createdAt: string;
  config: PaperConfig;
  sections: Record<SectionKey, string[]>;
  isDraft?: boolean;
}

function BankPicker({
  bank,
  hasExistingSlides,
  onClose,
  onAdd,
  defaultBoard,
  defaultClass,
  defaultSubject,
}: {
  bank: ReturnType<typeof useQuestions>;
  hasExistingSlides: boolean;
  onClose: () => void;
  onAdd: (
    ids: string[],
    opts?: {
      replaceDeck?: boolean;
      meta?: { board?: string | undefined; subject?: string | undefined; classLevel?: string | undefined };
      sourceLabel?: string;
    },
  ) => void;
  defaultBoard: string;
  defaultClass: string;
  defaultSubject: string;
}) {
  const favorites = useFavorites();
  const school = useSchool();
  const activeDraft = useWorksheet();

  const [sourceTab, setSourceTab] = useState<"worksheets" | "questions">("worksheets");
  const [savedPapers, setSavedPapers] = useState<PickerSavedWorksheet[]>([]);
  const [loadingPapers, setLoadingPapers] = useState(false);
  const [collapsedPaperIds, setCollapsedPaperIds] = useState<Set<string>>(new Set());
  const [replaceDeck, setReplaceDeck] = useState(hasExistingSlides);

  const byId = useMemo(() => new Map(bank.map((b) => [b.id, b])), [bank]);

  // Load saved worksheets from Supabase (for school accounts) or localStorage (for guests)
  useEffect(() => {
    let cancelled = false;
    async function loadPapers() {
      if (school.ready && school.school && school.role !== "parent") {
        setLoadingPapers(true);
        try {
          let query = supabase
            .from("saved_papers")
            .select("id, title, config, sections, created_at")
            .eq("school_id", school.school.id);
          if (school.role !== "admin" && school.user?.id) {
            query = query.eq("created_by", school.user.id);
          }
          const { data, error } = await query
            .order("created_at", { ascending: false })
            .limit(200);
          if (cancelled) return;
          if (!error && Array.isArray(data)) {
            const rows: PickerSavedWorksheet[] = (
              data as unknown as {
                id: string;
                title: string;
                config: PaperConfig;
                sections: Record<SectionKey, string[]>;
                created_at: string;
              }[]
            ).map((r) => ({
              id: r.id,
              title: r.title,
              createdAt: r.created_at,
              config: r.config,
              sections: r.sections,
            }));
            setSavedPapers(rows);
            return;
          }
        } finally {
          if (!cancelled) setLoadingPapers(false);
        }
      }
      try {
        const raw = localStorage.getItem(PAPERS_KEY);
        const parsed = raw ? (JSON.parse(raw) as PickerSavedWorksheet[]) : [];
        if (!cancelled) setSavedPapers(Array.isArray(parsed) ? parsed : []);
      } catch {
        if (!cancelled) setSavedPapers([]);
      }
    }
    void loadPapers();
    return () => {
      cancelled = true;
    };
  }, [school.ready, school.school, school.role, school.user?.id]);

  // Combine saved worksheets + current Paper Designer draft (if it contains questions)
  const worksheets = useMemo<PickerSavedWorksheet[]>(() => {
    const draftTotal = SECTION_KEYS.reduce((n, k) => n + (activeDraft.sections[k]?.length ?? 0), 0);
    const list = [...savedPapers];
    if (draftTotal > 0) {
      const existingIdx = activeDraft.activePaperId
        ? list.findIndex((p) => p.id === activeDraft.activePaperId)
        : -1;
      if (existingIdx >= 0) {
        list[existingIdx] = {
          ...list[existingIdx]!,
          title: activeDraft.config.examTitle?.trim() || list[existingIdx]!.title,
          config: activeDraft.config,
          sections: activeDraft.sections,
          isDraft: true,
        };
      } else {
        list.unshift({
          id: "__current_draft__",
          title: activeDraft.config.examTitle?.trim() || "Current Paper Designer Draft",
          createdAt: new Date().toISOString(),
          config: activeDraft.config,
          sections: activeDraft.sections,
          isDraft: true,
        });
      }
    }
    return list;
  }, [savedPapers, activeDraft]);

  const uniq = (xs: (string | undefined)[]) => Array.from(new Set(xs.filter(Boolean) as string[])).sort();
  const classes = useMemo(
    () =>
      uniq([
        ...bank.flatMap((b) => classList(b.classLevel)),
        ...worksheets.flatMap((w) => classList(w.config.classLevel)),
      ]),
    [bank, worksheets],
  );
  const subjects = useMemo(
    () =>
      uniq([
        ...bank.flatMap((b) => subjectList(b.subject)),
        ...worksheets.flatMap((w) => subjectList(w.config.subject)),
      ]),
    [bank, worksheets],
  );

  const deletedSyllabusUnlocked = useDeletedSyllabusUnlocked();
  const [board, setBoard] = useState("");
  const [q, setQ] = useState("");
  const [cls, setCls] = useState("");
  const [subject, setSubject] = useState("");
  const [chapter, setChapter] = useState("");
  const [topic, setTopic] = useState("");
  const [marks, setMarks] = useState("");
  const [qtype, setQtype] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [year, setYear] = useState("");
  const [source, setSource] = useState("");
  const [uniqueOnly, setUniqueOnly] = useState(true);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [uniqueTaggedOnly, setUniqueTaggedOnly] = useState(false);
  const [includeDeletedSyllabus, setIncludeDeletedSyllabus] = useState(false);
  const [limit, setLimit] = useState(50);
  const [pickedBank, setPickedBank] = useState<Set<string>>(new Set());
  const [pickedWorksheetQ, setPickedWorksheetQ] = useState<string[]>([]);
  const allowDeletedNow = deletedSyllabusUnlocked && includeDeletedSyllabus;

  const deferredQ = useDeferredValue(q);

  // Filtered worksheets with resolved question items underneath each worksheet
  const filteredWorksheets = useMemo(() => {
    const needle = deferredQ.trim().toLowerCase();
    return worksheets
      .map((paper) => {
        const items = SECTION_KEYS.flatMap((sec) =>
          (paper.sections[sec] ?? []).flatMap((id) => {
            const question = byId.get(id);
            return question ? [{ section: sec, question }] : [];
          }),
        );
        return { paper, items };
      })
      .filter(({ paper, items }) => {
        if (items.length === 0) return false;
        const paperClasses = [paper.config.classLevel, ...items.map((i) => i.question.classLevel)].join(", ");
        const paperSubjects = [paper.config.subject, ...items.map((i) => i.question.subject)].join(", ");
        if (cls && !matchesClassFilter(paperClasses, cls)) return false;
        if (subject && !matchesSubjectFilter(paperSubjects, subject)) return false;
        if (!needle) return true;
        return (
          paper.title.toLowerCase().includes(needle) ||
          (paper.config.subject ?? "").toLowerCase().includes(needle) ||
          (paper.config.classLevel ?? "").toLowerCase().includes(needle) ||
          items.some(
            (i) =>
              i.question.content.toLowerCase().includes(needle) ||
              (i.question.chapter ?? "").toLowerCase().includes(needle),
          )
        );
      });
  }, [worksheets, byId, cls, subject, deferredQ]);

  const allShownWorksheetQIds = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const w of filteredWorksheets) {
      for (const item of w.items) {
        if (!seen.has(item.question.id)) {
          seen.add(item.question.id);
          out.push(item.question.id);
        }
      }
    }
    return out;
  }, [filteredWorksheets]);

  const pickedWorksheetSet = useMemo(() => new Set(pickedWorksheetQ), [pickedWorksheetQ]);

  function toggleWorksheetQuestion(id: string) {
    setPickedWorksheetQ((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleWholeWorksheet(ids: string[]) {
    const allSelected = ids.length > 0 && ids.every((id) => pickedWorksheetSet.has(id));
    setPickedWorksheetQ((prev) => {
      if (allSelected) {
        const drop = new Set(ids);
        return prev.filter((id) => !drop.has(id));
      }
      const next = [...prev];
      const has = new Set(prev);
      for (const id of ids) {
        if (!has.has(id)) {
          has.add(id);
          next.push(id);
        }
      }
      return next;
    });
  }

  function toggleSelectAllWorksheets() {
    const allSelected =
      allShownWorksheetQIds.length > 0 && allShownWorksheetQIds.every((id) => pickedWorksheetSet.has(id));
    setPickedWorksheetQ(allSelected ? [] : allShownWorksheetQIds);
  }

  function toggleExpandPaper(paperId: string) {
    setCollapsedPaperIds((prev) => {
      const next = new Set(prev);
      if (next.has(paperId)) next.delete(paperId);
      else next.add(paperId);
      return next;
    });
  }

  // Individual Question Bank tab filtering
  const deletedInBankCount = useMemo(
    () =>
      bank.filter(
        (b) =>
          isDeletedSyllabusQuestion(b) &&
          (!board || matchesBoardFilter(b.board, board)) &&
          (!cls || matchesClassFilter(b.classLevel, cls)) &&
          (!subject || matchesSubjectFilter(b.subject, subject)),
      ).length,
    [bank, board, cls, subject],
  );
  const base = useMemo(
    () =>
      bank.filter(
        (b) =>
          (allowDeletedNow || !isDeletedSyllabusQuestion(b)) &&
          (!board || matchesBoardFilter(b.board, board)) &&
          (!cls || matchesClassFilter(b.classLevel, cls)) &&
          (!subject || matchesSubjectFilter(b.subject, subject)),
      ),
    [bank, board, cls, subject, allowDeletedNow],
  );
  const chapters = useMemo(() => uniq(base.map((b) => b.chapter)), [base]);
  const topics = useMemo(
    () => uniq(base.filter((b) => !chapter || b.chapter === chapter).map((b) => b.topic ?? "")),
    [base, chapter],
  );
  const years = useMemo(() => [...uniq(base.flatMap((b) => yearList(b.year))).reverse(), NO_YEAR], [base]);
  const sources = useMemo(
    () => [...Array.from(new Set([...BOOK_SOURCES, ...bank.flatMap((b) => sourceList(b.source))])), NO_SOURCE],
    [bank],
  );
  const uniqueTaggedCount = useMemo(
    () => bank.filter((b) => (allowDeletedNow || !isDeletedSyllabusQuestion(b)) && hasQuestionTag(b, UNIQUE_QUESTION_TAG)).length,
    [bank, allowDeletedNow],
  );
  const shown = useMemo(() => {
    const needle = deferredQ.trim().toLowerCase();
    const list = base.filter(
      (b) =>
        (!chapter || b.chapter === chapter) &&
        (!topic || b.topic === topic) &&
        (!marks || (marks === "5+" ? b.marks >= 5 : b.marks === Number(marks))) &&
        (!qtype || matchesQuestionTypeFilter(b, qtype)) &&
        (!difficulty || b.difficulty === difficulty) &&
        (!year || matchesYear(b.year, year)) &&
        (!source || matchesSourceFilter(b.source, source)) &&
        (!favoritesOnly || favorites.has(b.id)) &&
        (!uniqueTaggedOnly || hasQuestionTag(b, UNIQUE_QUESTION_TAG)) &&
        (!needle ||
          b.content.toLowerCase().includes(needle) ||
          (b.chapter ?? "").toLowerCase().includes(needle) ||
          (b.source ?? "").toLowerCase().includes(needle)),
    );
    return uniqueOnly ? dedupeUniqueQuestions(list) : list;
  }, [base, chapter, topic, marks, qtype, difficulty, year, source, deferredQ, favoritesOnly, uniqueTaggedOnly, uniqueOnly, favorites]);

  useEffect(() => setLimit(50), [shown]);
  const visible = useMemo(() => shown.slice(0, limit), [shown, limit]);

  const toggleBank = useCallback(
    (id: string) =>
      setPickedBank((p) => {
        const n = new Set(p);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    [],
  );

  const activeSelectedIds = sourceTab === "worksheets" ? pickedWorksheetQ : Array.from(pickedBank);

  function handleGenerateSlides() {
    if (!activeSelectedIds.length) return;
    const matchedPaper =
      sourceTab === "worksheets"
        ? filteredWorksheets.find((w) => w.items.some((i) => pickedWorksheetSet.has(i.question.id)))?.paper
        : undefined;
    onAdd(activeSelectedIds, {
      replaceDeck,
      meta: {
        board: matchedPaper?.config.board || board || defaultBoard,
        subject: matchedPaper?.config.subject || subject || defaultSubject,
        classLevel: matchedPaper?.config.classLevel || cls || defaultClass,
      },
      sourceLabel: sourceTab === "worksheets" ? "selected worksheet questions" : "the question bank",
    });
  }

  const sel = (label: string, value: string, set: (v: string) => void, opts: string[], all: string, w = "w-full") => (
    <select className={`${fieldClass} ${w}`} value={value} onChange={(e) => set(e.target.value)} aria-label={label}>
      <option value="">{all}</option>
      {opts.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );

  const allWorksheetsSelected =
    allShownWorksheetQIds.length > 0 && allShownWorksheetQIds.every((id) => pickedWorksheetSet.has(id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pick worksheets or questions for slides"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-xl border border-border bg-card shadow-paper"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="font-display text-lg font-bold">Worksheets &amp; Question Bank</h2>
            <p className="text-xs text-muted-foreground">
              Choose questions from saved worksheets or individual bank items to generate smartboard slides immediately.
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-muted">
            <X className="size-5" />
          </button>
        </div>

        {/* Source Switcher + Top Class & Subject Filters */}
        <div className="shrink-0 space-y-2.5 border-b border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5">
              <button
                type="button"
                onClick={() => setSourceTab("worksheets")}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  sourceTab === "worksheets"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <FileText className="size-3.5" />
                Generated Worksheets ({filteredWorksheets.length})
              </button>
              {(!school.school || school.perms.canBank) && (
                <button
                  type="button"
                  onClick={() => setSourceTab("questions")}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    sourceTab === "questions"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Library className="size-3.5" />
                  Individual Questions ({shown.length})
                </button>
              )}
            </div>
            <input
              className={`${fieldClass} min-w-48 flex-1`}
              placeholder={
                sourceTab === "worksheets" ? "Search worksheets or questions…" : "Search questions…"
              }
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
            {sel(
              "Class filter",
              cls,
              (v) => {
                setCls(v);
                setChapter("");
                setTopic("");
              },
              classes,
              "All classes",
            )}
            {sel(
              "Subject filter",
              subject,
              (v) => {
                setSubject(v);
                setChapter("");
                setTopic("");
              },
              subjects,
              "All subjects",
            )}
            {sourceTab === "questions" ? (
              sel(
                "Board / exam filter",
                board,
                (v) => {
                  setBoard(v);
                  setChapter("");
                  setTopic("");
                },
                uniq([...BOARDS, ...bank.map((b) => b.board)]),
                "All boards / exams",
              )
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-1.5 text-xs">
                <span className="text-muted-foreground">
                  {filteredWorksheets.length} worksheet{filteredWorksheets.length === 1 ? "" : "s"} ·{" "}
                  {allShownWorksheetQIds.length} Qs
                </span>
                <button
                  type="button"
                  disabled={!allShownWorksheetQIds.length}
                  onClick={toggleSelectAllWorksheets}
                  className="font-semibold text-primary hover:underline disabled:opacity-50"
                >
                  {allWorksheetsSelected ? "Clear all" : "Select all"}
                </button>
              </div>
            )}
          </div>

          {sourceTab === "questions" && (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7">
                {sel(
                  "Chapter filter",
                  chapter,
                  (v) => {
                    setChapter(v);
                    setTopic("");
                  },
                  chapters,
                  "All chapters",
                )}
                {sel("Topic filter", topic, setTopic, topics, "All topics")}
                {sel("Marks filter", marks, setMarks, ["1", "2", "3", "4", "5+"], "Any marks")}
                <select
                  className={`${fieldClass} w-full`}
                  value={qtype}
                  onChange={(e) => setQtype(e.target.value)}
                  aria-label="Question type filter"
                >
                  <option value="">Any type</option>
                  <option value={ONE_MARK_NON_MCQ_FILTER}>{ONE_MARK_NON_MCQ_LABEL}</option>
                  {QUESTION_TYPES.map((qt) => (
                    <option key={qt} value={qt}>
                      {qt}
                    </option>
                  ))}
                </select>
                {sel("Difficulty filter", difficulty, setDifficulty, DIFFICULTIES, "Any level")}
                {sel("Year filter", year, setYear, years, "Any year")}
                {sel("Book / Source filter", source, setSource, sources, "All sources")}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="text-muted-foreground">{shown.length} found</span>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={uniqueOnly} onChange={(e) => setUniqueOnly(e.target.checked)} />
                  Hide duplicates
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={favoritesOnly}
                    onChange={(e) => setFavoritesOnly(e.target.checked)}
                  />
                  <Star className="size-3.5 text-amber-500" /> Favorites ({favorites.size})
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={uniqueTaggedOnly}
                    onChange={(e) => setUniqueTaggedOnly(e.target.checked)}
                  />
                  <Gem className="size-3.5 text-primary" /> Unique tagged ({uniqueTaggedCount})
                </label>
                {deletedSyllabusUnlocked && (
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={includeDeletedSyllabus}
                      onChange={(e) => setIncludeDeletedSyllabus(e.target.checked)}
                    />
                    Include Deleted Syllabus ({deletedInBankCount})
                  </label>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setPickedBank(
                      pickedBank.size === shown.length && shown.length > 0
                        ? new Set()
                        : new Set(shown.map((s) => s.id)),
                    )
                  }
                  className="ml-auto rounded-md border border-input px-3 py-1 text-xs hover:bg-muted"
                >
                  {pickedBank.size === shown.length && shown.length > 0 ? "Clear selection" : "Select all"}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Body */}
        {sourceTab === "worksheets" ? (
          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            {loadingPapers ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Loading saved worksheets…
              </div>
            ) : filteredWorksheets.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                <p className="font-medium text-foreground">
                  {worksheets.length === 0
                    ? "No generated worksheets found yet."
                    : "No saved worksheets match the selected Class and Subject."}
                </p>
                <p className="mt-1 text-xs">
                  {worksheets.length === 0
                    ? "Build and save a worksheet in Paper Designer, or switch to Individual Questions above."
                    : "Try clearing the Class/Subject filters or switch to Individual Questions."}
                </p>
              </div>
            ) : (
              filteredWorksheets.map(({ paper, items }) => {
                const paperQIds = items.map((i) => i.question.id);
                const selectedInPaper = paperQIds.filter((id) => pickedWorksheetSet.has(id)).length;
                const allInPaperSelected = paperQIds.length > 0 && selectedInPaper === paperQIds.length;
                const isExpanded = !collapsedPaperIds.has(paper.id);
                return (
                  <div key={paper.id} className="overflow-hidden rounded-lg border border-border bg-background/60">
                    <div className="flex flex-wrap items-center gap-2 border-b border-border/70 bg-muted/40 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={allInPaperSelected}
                        onChange={() => toggleWholeWorksheet(paperQIds)}
                        aria-label={`Select all questions in ${paper.title}`}
                        className="size-4 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => toggleExpandPaper(paper.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <ChevronDown
                          className={`size-4 shrink-0 text-muted-foreground transition-transform ${
                            isExpanded ? "" : "-rotate-90"
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-semibold text-sm">{paper.title}</span>
                            {paper.isDraft && (
                              <span className="rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                Active draft
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {[paper.config.classLevel, paper.config.subject, paper.config.board]
                              .filter(Boolean)
                              .join(" · ")}{" "}
                            · {items.length} question{items.length === 1 ? "" : "s"}
                            {selectedInPaper > 0 ? ` · ${selectedInPaper} selected` : ""}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleWholeWorksheet(paperQIds)}
                        className="shrink-0 rounded-md border border-input bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted"
                      >
                        {allInPaperSelected ? "Unselect worksheet" : "Select all"}
                      </button>
                    </div>
                    {isExpanded && (
                      <div className="divide-y divide-border/60 p-2">
                        {items.map(({ section, question }, idx) => {
                          const checked = pickedWorksheetSet.has(question.id);
                          return (
                            <label
                              key={`${paper.id}-${section}-${question.id}-${idx}`}
                              className={`flex cursor-pointer items-start gap-2.5 rounded-md p-2 text-sm transition-colors ${
                                checked ? "bg-secondary/80" : "hover:bg-muted/40"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleWorksheetQuestion(question.id)}
                                className="mt-1 shrink-0"
                              />
                              <span className="mt-0.5 shrink-0 font-mono text-xs font-semibold text-muted-foreground">
                                Q{idx + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="line-clamp-2">
                                  <MathText>{question.content}</MathText>
                                </div>
                                <div className="mt-0.5 text-xs text-muted-foreground">
                                  Section {section} · {question.marks} mark{question.marks === 1 ? "" : "s"}
                                  {question.chapter ? ` · ${question.chapter}` : ""}
                                  {question.figureSvg?.trim() || question.diagramDataUrl || question.hasDiagram
                                    ? " · has diagram"
                                    : ""}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div
            className="flex-1 space-y-2 overflow-y-auto p-3"
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.scrollTop + el.clientHeight > el.scrollHeight - 300 && limit < shown.length)
                setLimit((l) => l + 50);
            }}
          >
            {shown.length === 0 && (
              <p className="p-6 text-center text-sm text-muted-foreground">No questions in your bank match.</p>
            )}
            {visible.map((b) => (
              <PickerRow key={b.id} b={b} checked={pickedBank.has(b.id)} onToggle={toggleBank} />
            ))}
            {limit < shown.length && (
              <button
                onClick={() => setLimit((l) => l + 50)}
                className="w-full rounded-md border border-input py-2 text-sm"
              >
                Show more ({shown.length - limit} left)
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-3">
          {hasExistingSlides ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={replaceDeck}
                onChange={(e) => setReplaceDeck(e.target.checked)}
              />
              Replace existing slides in deck
            </label>
          ) : (
            <span className="text-xs text-muted-foreground">
              Smartboard formatting &amp; case-study splitting apply automatically.
            </span>
          )}
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="rounded-md border border-input px-3 py-2 text-sm">
              Cancel
            </button>
            <button
              type="button"
              disabled={!activeSelectedIds.length}
              onClick={handleGenerateSlides}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              <Sparkles className="size-4" />
              Generate Slides{activeSelectedIds.length ? ` (${activeSelectedIds.length})` : ""}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const PickerRow = memo(function PickerRow({
  b,
  checked,
  onToggle,
}: {
  b: ReturnType<typeof useQuestions>[number];
  checked: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <label
      className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm [content-visibility:auto] [contain-intrinsic-size:auto_84px] ${
        checked ? "border-primary bg-secondary" : "border-border"
      }`}
    >
      <input type="checkbox" checked={checked} onChange={() => onToggle(b.id)} />
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2">
          <MathText>{b.content}</MathText>
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {b.classLevel} · {b.chapter || "No chapter"} · {formatQuestionTypeLabel(b)} · {b.marks} {b.marks === 1 ? "mark" : "marks"}
          {b.source ? ` · ${b.source}` : ""}
          {b.year ? ` · ${b.year}` : ""}
          {b.figureSvg?.trim() || b.diagramDataUrl || b.hasDiagram ? " · has diagram" : ""}
        </div>
      </div>
    </label>
  );
});
