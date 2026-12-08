import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  ImageIcon,
  Loader2,
  Maximize,
  Printer,
  Sparkles,
  Trash2,
  Upload,
  X,
  Library,
  Pencil,
  Copy,
  FileDown,
} from "lucide-react";
import { AppShell, Guard } from "@/components/AppShell";
import { MathText } from "@/components/MathText";
import { InkLayer, InkToolbar, type InkTool } from "@/components/SlideInk";
import { QuestionLayoutToolbar } from "@/components/QuestionLayoutToolbar";
import { questionLayout, type QuestionLayout } from "@/lib/slide-layout";
import { extractQuestions, generateQuestionDiagram } from "@/lib/ai.functions";
import { addQuestions, useQuestions } from "@/lib/store";
import { BOARDS, CLASS_LEVELS, SUBJECTS, type Difficulty, type QuestionType } from "@/lib/types";
import { formatMcqOption, splitForSlides } from "@/lib/qbank";

export const Route = createFileRoute("/slides")({
  head: () => ({
    meta: [
      { title: "Slide Generator · ExamForge Studio" },
      {
        name: "description",
        content: "Upload a question paper PDF and turn every question into a presentation slide with maths and diagrams.",
      },
      { property: "og:title", content: "Slide Generator · ExamForge Studio" },
      { property: "og:description", content: "Turn exam PDFs into one-question-per-slide presentations with auto diagrams." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <Guard need="canSlides"><SlidesPage /></Guard>,
});

interface Slide {
  id: string;
  board?: string;
  subject?: string;
  classLevel?: string;
  year?: string;
  answer?: string;
  solution?: string;
  content: string;
  options: string[];
  figureDescription: string;
  chapter: string;
  marks: number;
  difficulty: Difficulty;
  questionType: QuestionType;
  diagramDataUrl?: string | undefined;
  diagramMimeType?: string | undefined;
  inkDataUrl?: string | undefined;
  questionLayout?: Partial<QuestionLayout> | undefined;
}

const KEY = "examforge.slides.v1";

/** Breaks one slide into consecutive slides; options and figure stay on the last/first parts. */
function splitOne(s: Slide, parts: string[]): Slide[] {
  return parts.map((content, i) => ({
    ...s,
    id: i === 0 ? s.id : crypto.randomUUID(),
    content,
    options: i === parts.length - 1 ? s.options : [],
    inkDataUrl: i === 0 ? s.inkDataUrl : undefined,
  }));
}

function splitSlides(list: Slide[]): Slide[] {
  return list.flatMap((s) => {
    const parts = splitForSlides(s.content);
    return parts.length > 1 ? splitOne(s, parts) : [s];
  });
}
const fieldClass =
  "w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40";

function SlidesPage() {
  const runExtract = useServerFn(extractQuestions);
  const runDiagram = useServerFn(generateQuestionDiagram);
  const bank = useQuestions();
  const [slides, setSlides] = useState<Slide[]>([]);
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
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState(false);
  const [exportingPpt, setExportingPpt] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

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
    setSlides((p) => p.filter((x) => !set.has(x.id)));
    setSelected(new Set());
    setCurrent((c) => Math.max(0, Math.min(c, slides.length - ids.length - 1)));
    toast.success(`${ids.length} slide${ids.length === 1 ? "" : "s"} deleted`);
  }

  function deleteSelected() {
    if (!selected.size) return;
    if (!window.confirm(`Delete ${selected.size} selected slide${selected.size === 1 ? "" : "s"}?`)) return;
    deleteSlides([...selected]);
  }

  function deleteAll() {
    if (!slides.length) return;
    if (!window.confirm(`Delete all ${slides.length} slides? This cannot be undone.`)) return;
    deleteSlides(slides.map((s) => s.id));
    setCurrent(0);
  }

  function patchSlide(id: string, patch: Partial<Slide>) {
    setSlides((p) => p.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }

  function addFromBank(ids: string[]) {
    const chosen = bank.filter((q) => ids.includes(q.id));
    const made: Slide[] = splitSlides(chosen.map((q) => ({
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
      diagramDataUrl: q.diagramDataUrl,
      diagramMimeType: q.diagramMimeType,
    })));
    setSlides((p) => [...p, ...made]);
    setPicker(false);
    toast.success(`${made.length} slides added from the question bank`);
  }

  async function exportPpt() {
    setExportingPpt(true);
    try {
      const { exportSlidesToPptx } = await import("@/lib/pptx-export");
      await exportSlidesToPptx(slides, `${subject} ${classLevel} slides`);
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

  function onPasteImage(e: React.ClipboardEvent, id: string) {
    const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
    if (!file) return;
    e.preventDefault();
    const r = new FileReader();
    r.onload = () => {
      patchSlide(id, { diagramDataUrl: String(r.result), diagramMimeType: file.type });
      toast.success("Diagram pasted");
    };
    r.readAsDataURL(file);
  }

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setSlides(JSON.parse(raw) as Slide[]);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(slides));
    } catch {
      toast.error("Slides are too large to save on this device.");
    }
  }, [slides]);

  async function onFiles(list: FileList | null) {
    if (!list) return;
    const read = await Promise.all(
      Array.from(list).map(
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
  }

  async function drawOne(slide: Slide): Promise<Slide> {
    const res = await runDiagram({ data: { content: slide.content, figureDescription: slide.figureDescription } });
    return { ...slide, diagramDataUrl: res.dataUrl, diagramMimeType: res.mimeType };
  }

  async function drawMissing(list: Slide[]) {
    for (const s of list.filter((x) => x.figureDescription && !x.diagramDataUrl)) {
      setDrawing(s.id);
      try {
        const done = await drawOne(s);
        setSlides((prev) => prev.map((p) => (p.id === s.id ? done : p)));
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Diagram failed");
        break;
      }
    }
    setDrawing(null);
  }

  async function generate() {
    if (!files.length) { toast.error("Upload a PDF or image first."); return; }
    setLoading(true);
    try {
      const res = await runExtract({ data: { text: "", files, subject, classLevel, board, year } });
      if (res.error) { toast.error(res.error); return; }
      const made: Slide[] = splitSlides(res.questions.map((q) => ({ ...q, board: q.board || board, subject: q.subject || subject, classLevel: q.classLevel || classLevel, year: q.year ?? year, id: crypto.randomUUID() })));
      if (!made.length) { toast.error("No questions found in that file."); return; }
      setSlides(made);
      setCurrent(0);
      toast.success(`${made.length} slides created. Drawing diagrams…`);
      void drawMissing(made);
    } finally {
      setLoading(false);
    }
  }

  function saveToBank() {
    const existing = new Set(bank.map((q) => q.content.trim()));
    const fresh = slides.filter((s) => !existing.has(s.content.trim()));
    addQuestions(
      fresh.map((s) => ({
        content: s.content,
        options: s.options,
        figureDescription: s.figureDescription,
        chapter: s.chapter,
        marks: s.marks,
        difficulty: s.difficulty,
        questionType: s.questionType,
        subject: s.subject || subject,
        classLevel: s.classLevel || classLevel,
        board: s.board || board,
        year: s.year ?? year,
        answer: s.answer,
        solution: s.solution,
        diagramDataUrl: s.diagramDataUrl,
        diagramMimeType: s.diagramMimeType,
      })) as never,
    );
    toast.success(`${fresh.length} questions saved to the bank`);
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
    if (!presenting) return;
    document.documentElement.requestFullscreen?.().catch(() => {});
    const onFs = () => { if (!document.fullscreenElement) setPresenting(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && (e.target.matches("input, textarea, select") || e.target.isContentEditable)) return;
      if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") go(1);
      if (e.key === "ArrowLeft" || e.key === "PageUp") go(-1);
      if (e.key === "Escape") exitPresent();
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
          <button onClick={() => setPicker(true)} className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-accent-foreground">
            <Library className="size-4" /> Add from question bank
          </button>
        {slides.length > 0 && (
          <>
            <button
              onClick={() => setSelected(selected.size === slides.length ? new Set() : new Set(slides.map((s) => s.id)))}
              className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted"
            >
              {selected.size === slides.length ? "Clear selection" : "Select all"}
            </button>
            <button
              onClick={deleteSelected}
              disabled={!selected.size}
              className="rounded-md border border-input px-3 py-2 text-sm text-destructive hover:bg-muted disabled:opacity-50"
            >
              Delete selected{selected.size ? ` (${selected.size})` : ""}
            </button>
            <button
              onClick={deleteAll}
              className="rounded-md border border-input px-3 py-2 text-sm text-destructive hover:bg-muted"
            >
              Delete all
            </button>
            <button onClick={() => void exportPpt()} disabled={exportingPpt} className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
              {exportingPpt ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />} PowerPoint (.pptx)
            </button>
            <button onClick={() => void drawMissing(slides)} disabled={!!drawing} className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted disabled:opacity-60">
              {drawing ? <Loader2 className="size-4 animate-spin" /> : <ImageIcon className="size-4" />} Draw missing diagrams
            </button>
            <button onClick={saveToBank} className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted">Save to question bank</button>
            <button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted">
              <Printer className="size-4" /> PDF
            </button>
            <button onClick={() => setPresenting(true)} className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">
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
          <input type="file" accept="application/pdf,image/*" multiple className="hidden" onChange={(e) => void onFiles(e.target.files)} />
          {files.length > 0 && (
            <span className="flex flex-wrap gap-1">
              {files.map((f, i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-0.5 text-xs">
                  {f.name}
                  <X className="size-3" onClick={(e) => { e.preventDefault(); setFiles((p) => p.filter((_, j) => j !== i)); }} />
                </span>
              ))}
            </span>
          )}
        </label>
        <label className="text-xs text-muted-foreground">Board / exam<select aria-label="Slides board / exam" className={fieldClass} value={board} onChange={(e) => setBoard(e.target.value)}>{BOARDS.map((b) => <option key={b}>{b}</option>)}</select></label>
        <label className="text-xs text-muted-foreground">Year<input aria-label="Slides source year" placeholder="Not specified" className={fieldClass} value={year} onChange={(e) => setYear(e.target.value)} /></label>
        <select className={fieldClass} value={subject} onChange={(e) => setSubject(e.target.value)}>
          {SUBJECTS.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className={fieldClass} value={classLevel} onChange={(e) => setClassLevel(e.target.value)}>
          {CLASS_LEVELS.map((s) => <option key={s}>{s}</option>)}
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
          <aside className="max-h-[70vh] space-y-2 overflow-y-auto pr-1">
            {slides.map((s, i) => (
              <div
                key={s.id}
                className={`flex items-start gap-1 rounded-lg border p-1.5 ${i === current ? "border-primary ring-2 ring-primary/30" : "border-border"} bg-card`}
              >
                <input
                  type="checkbox"
                  aria-label={`Select slide ${i + 1}`}
                  checked={selected.has(s.id)}
                  onChange={() => toggleSelect(s.id)}
                  className="mt-1.5 size-3.5 shrink-0"
                />
                <button onClick={() => setCurrent(i)} className="min-w-0 flex-1 text-left text-xs">
                  <span className="mb-1 flex justify-between font-semibold text-muted-foreground">
                    {i + 1}
                    {drawing === s.id && <Loader2 className="size-3 animate-spin" />}
                    {s.diagramDataUrl && <ImageIcon className="size-3" />}
                  </span>
                  <div className="line-clamp-3"><MathText>{s.content}</MathText></div>
                </button>
              </div>
            ))}
          </aside>
          <div>
            <QuestionLayoutToolbar
              value={questionLayout(slide.questionLayout, Boolean(slide.diagramDataUrl || slide.figureDescription))}
              onChange={(patch) => patchSlide(slide.id, { questionLayout: questionLayout({ ...questionLayout(slide.questionLayout, Boolean(slide.diagramDataUrl || slide.figureDescription)), ...patch }) })}
              onReset={() => patchSlide(slide.id, { questionLayout: undefined })}
              onApplyAll={() => {
                const layout = questionLayout(slide.questionLayout, Boolean(slide.diagramDataUrl || slide.figureDescription));
                setSlides((prev) => prev.map((s) => ({ ...s, questionLayout: { ...layout } })));
                toast.success("Question layout applied to all slides");
              }}
            />
            <div className="mb-2"><InkToolbar tool={tool} setTool={setTool} /></div>
            <div tabIndex={0} onPaste={(e) => onPasteImage(e, slide.id)} className="relative outline-none" title="Click here and press Ctrl+V to paste a diagram">
              <SlideView slide={slide} index={current} total={slides.length} />
              <InkLayer value={slide.inkDataUrl} onChange={inkChange} tool={tool} />
            </div>
            {editing && (
              <div className="mt-3 space-y-2 rounded-xl border border-border bg-card p-3" onPaste={(e) => onPasteImage(e, slide.id)}>
                <label className="block text-xs font-semibold text-muted-foreground">Question text (use $...$ for maths)</label>
                <textarea className={fieldClass + " min-h-24 font-mono"} value={slide.content} onChange={(e) => patchSlide(slide.id, { content: e.target.value })} />
                <label className="block text-xs font-semibold text-muted-foreground">Options / sub-parts (one per line)</label>
                <textarea className={fieldClass + " min-h-20 font-mono"} value={slide.options.join("\n")} onChange={(e) => patchSlide(slide.id, { options: e.target.value.split("\n") })} />
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-1.5">
                    <Upload className="size-4" /> Replace diagram
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                      const f = e.target.files?.[0]; if (!f) return;
                      const r = new FileReader(); r.onload = () => patchSlide(slide.id, { diagramDataUrl: String(r.result), diagramMimeType: f.type }); r.readAsDataURL(f);
                    }} />
                  </label>
                  {slide.diagramDataUrl && (
                    <button onClick={() => patchSlide(slide.id, { diagramDataUrl: undefined, diagramMimeType: undefined })} className="rounded-md border border-input px-3 py-1.5">Remove diagram</button>
                  )}
                  <span className="text-xs text-muted-foreground">Tip: copy any picture and press Ctrl+V here to paste it as the diagram.</span>
                </div>
              </div>
            )}
            <div className="mt-3 flex items-center justify-between">
              <button onClick={() => go(-1)} className="rounded-md border border-input p-2"><ChevronLeft className="size-4" /></button>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setEditing((v) => !v)} className={`inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${editing ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>
                  <Pencil className="size-4" /> {editing ? "Done editing" : "Edit text"}
                </button>
                {slide.diagramDataUrl && (
                    <button onClick={() => { if (slide.diagramDataUrl) void copyDiagram(slide.diagramDataUrl); }} className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm">
                    <Copy className="size-4" /> Copy diagram
                  </button>
                )}
                {slide.figureDescription && (
                  <button
                    disabled={!!drawing}
                    onClick={async () => {
                      setDrawing(slide.id);
                      try {
                        const done = await drawOne(slide);
                        setSlides((p) => p.map((x) => (x.id === slide.id ? done : x)));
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
                    const parts = splitForSlides(slide.content, Math.max(200, Math.floor(slide.content.length / 2) + 1));
                    if (parts.length < 2) { toast.info("This slide is already short enough."); return; }
                    const made = splitOne(slide, parts);
                    setSlides((p) => p.flatMap((x) => (x.id === slide.id ? made : [x])));
                    toast.success(`Split into ${made.length} slides`);
                  }}
                  className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm"
                >
                  <Copy className="size-4" /> Split slide
                </button>
                <button
                  onClick={() => { setSlides((p) => p.filter((x) => x.id !== slide.id)); setCurrent((c) => Math.max(0, c - 1)); }}
                  className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm text-destructive"
                >
                  <Trash2 className="size-4" /> Delete slide
                </button>
              </div>
              <button onClick={() => go(1)} className="rounded-md border border-input p-2"><ChevronRight className="size-4" /></button>
            </div>
          </div>
        </div>
      )}

      {/* Print: one slide per page */}
      <div className="hidden print:block">
        {slides.map((s, i) => (
          <div key={s.id} style={{ breakAfter: "page" }}>
            <SlideView slide={s} index={i} total={slides.length} />
          </div>
        ))}
      </div>

      {picker && <BankPicker bank={bank} defaultBoard={board} defaultClass={classLevel} defaultSubject={subject} onClose={() => setPicker(false)} onAdd={addFromBank} />}

      {presenting && slide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-card"
          onClick={() => { if (tool === "none") go(1); }}
          onTouchStart={(e) => ((e.currentTarget as HTMLElement).dataset["x"] = String(e.touches[0]?.clientX ?? 0))}
          onTouchEnd={(e) => {
            if (tool !== "none") return;
            const start = Number((e.currentTarget as HTMLElement).dataset["x"] ?? 0);
            const dx = (e.changedTouches[0]?.clientX ?? 0) - start;
            if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
          }}
        >
          <div className="relative" style={{ width: "min(100vw, calc(100vh * 16 / 9))", height: "min(100vh, calc(100vw * 9 / 16))" }}>
            <SlideView slide={slide} index={current} total={slides.length} big />
            <InkLayer value={slide.inkDataUrl} onChange={inkChange} tool={tool} />
          </div>
          <button onClick={(e) => { e.stopPropagation(); exitPresent(); }} aria-label="Exit presentation" className="absolute right-3 top-3 z-10 rounded-md border border-input bg-card/80 p-2 opacity-40 hover:opacity-100"><X className="size-5" /></button>
          <div className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 opacity-50 transition-opacity hover:opacity-100">
            <InkToolbar tool={tool} setTool={setTool} />
          </div>
        </div>
      )}
    </AppShell>
  );
}

function SlideView({ slide, index, total, big }: { slide: Slide; index: number; total: number; big?: boolean }) {
  const layout = questionLayout(slide.questionLayout, Boolean(slide.diagramDataUrl || slide.figureDescription));
  return (
    <div
      className={`relative flex w-full flex-col overflow-hidden bg-card ${big ? "h-full p-[4%]" : "aspect-video rounded-xl border border-border p-[5%] shadow-paper text-xl"}`}
      style={{ containerType: "inline-size" }}
    >
      <div className="mb-3 flex justify-between text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <span>{slide.questionType} · {slide.marks} mark{slide.marks === 1 ? "" : "s"}</span>
        <span>{index + 1} / {total}</span>
      </div>
      <div className="flex min-h-0 flex-1 gap-6">
        <div data-testid="slide-question" className="absolute min-w-0 overflow-hidden leading-snug" style={{ left: `${layout.x}%`, top: `${layout.y}%`, width: `${layout.width}%`, maxHeight: `${96 - layout.y}%`, fontFamily: layout.font, fontSize: `${layout.fontSize * 4 / 3 / 12.8}cqw`, textAlign: layout.align }}>
          <div style={{ fontWeight: layout.bold ? 600 : 400 }}><MathText>{slide.content}</MathText></div>
          {slide.options.length > 0 && (
            <ol className="mt-4 space-y-2 text-[0.846em]">
              {slide.options.map((o, i) => (
                <li key={i}><MathText>{formatMcqOption(o, i)}</MathText></li>
              ))}
            </ol>
          )}
        </div>
        {slide.diagramDataUrl ? (
          <img src={slide.diagramDataUrl} alt="Diagram" className="ml-auto max-h-full w-2/5 self-center rounded-md bg-card object-contain p-2" />
        ) : slide.figureDescription ? (
          <div className="ml-auto w-2/5 self-center rounded-md border border-dashed border-input p-3 text-sm italic text-muted-foreground">Figure: {slide.figureDescription}</div>
        ) : null}
      </div>
    </div>
  );
}

function BankPicker({ bank, onClose, onAdd, defaultBoard, defaultClass, defaultSubject }: { bank: ReturnType<typeof useQuestions>; onClose: () => void; onAdd: (ids: string[]) => void; defaultBoard: string; defaultClass: string; defaultSubject: string }) {
  const uniq = (xs: (string | undefined)[]) => Array.from(new Set(xs.filter(Boolean) as string[])).sort();
  const classes = useMemo(() => uniq(bank.map((b) => b.classLevel)), [bank]);
  const subjects = useMemo(() => uniq(bank.map((b) => b.subject)), [bank]);
  const [board, setBoard] = useState(defaultBoard);
  const [q, setQ] = useState("");
  const [cls, setCls] = useState(() => (bank.some((b) => b.classLevel === defaultClass) ? defaultClass : ""));
  const [subject, setSubject] = useState(() => (bank.some((b) => b.subject === defaultSubject) ? defaultSubject : ""));
  const [chapter, setChapter] = useState("");
  const [topic, setTopic] = useState("");
  const [marks, setMarks] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [year, setYear] = useState("");
  const [limit, setLimit] = useState(50);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const base = useMemo(() => bank.filter((b) => (!board || b.board === board) && (!cls || b.classLevel === cls) && (!subject || b.subject === subject)), [bank, board, cls, subject]);
  const chapters = useMemo(() => uniq(base.map((b) => b.chapter)), [base]);
  const topics = useMemo(() => uniq(base.filter((b) => !chapter || b.chapter === chapter).map((b) => b.topic ?? "")), [base, chapter]);
  const years = useMemo(() => uniq(base.flatMap((b) => String(b.year ?? "").split(/[,\s]+/))).reverse(), [base]);
  const shown = useMemo(() => {
    const needle = q.toLowerCase();
    return base.filter(
      (b) =>
        (!chapter || b.chapter === chapter) &&
        (!topic || b.topic === topic) &&
        (!marks || String(b.marks) === marks) &&
        (!difficulty || b.difficulty === difficulty) &&
        (!year || String(b.year ?? "").includes(year)) &&
        (!needle || b.content.toLowerCase().includes(needle)),
    );
  }, [base, chapter, topic, marks, difficulty, year, q]);
  useEffect(() => setLimit(50), [shown]);
  const visible = shown.slice(0, limit);
  const toggle = (id: string) =>
    setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const sel = (label: string, value: string, set: (v: string) => void, opts: string[], all: string, w = "w-36") => (
    <select className={fieldClass + " " + w} value={value} onChange={(e) => set(e.target.value)} aria-label={label}>
      <option value="">{all}</option>
      {opts.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-2 sm:p-4" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-xl border border-border bg-card shadow-paper" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-border p-4">
          <h2 className="font-display text-lg font-bold">Pick questions for slides</h2>
          <button onClick={onClose} aria-label="Close"><X className="size-5" /></button>
        </div>
        <div className="grid max-h-[45vh] shrink-0 grid-cols-2 gap-2 overflow-y-auto border-b border-border p-3 sm:grid-cols-3">
          <input className={fieldClass + " col-span-2 min-w-0 sm:col-span-3"} placeholder="Search questions…" value={q} onChange={(e) => setQ(e.target.value)} />
          {sel("Board / exam filter", board, (v) => { setBoard(v); setChapter(""); setTopic(""); }, uniq([...BOARDS, ...bank.map((b) => b.board)]), "All boards / exams")}
          {sel("Class filter", cls, (v) => { setCls(v); setChapter(""); setTopic(""); }, classes, "All classes", "w-32")}
          {sel("Subject filter", subject, (v) => { setSubject(v); setChapter(""); setTopic(""); }, subjects, "All subjects")}
          {sel("Chapter filter", chapter, (v) => { setChapter(v); setTopic(""); }, chapters, "All chapters", "w-44")}
          {sel("Topic filter", topic, setTopic, topics, "All topics", "w-44")}
          {sel("Marks filter", marks, setMarks, ["1", "2", "3", "4", "5"], "Any marks", "w-28")}
          {sel("Difficulty filter", difficulty, setDifficulty, ["Easy", "Medium", "Hard"], "Any level", "w-28")}
          {sel("Year filter", year, setYear, years, "Any year", "w-28")}
          <span className="self-center text-xs text-muted-foreground">{shown.length} found</span>
          <button onClick={() => setPicked(new Set(shown.map((s) => s.id)))} className="rounded-md border border-input px-3 py-2 text-sm">Select all found</button>
        </div>
        <div
          className="flex-1 space-y-2 overflow-y-auto p-3"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.scrollTop + el.clientHeight > el.scrollHeight - 300 && limit < shown.length) setLimit((l) => l + 50);
          }}
        >
          {shown.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No questions in your bank match.</p>}
          {visible.map((b) => (
            <PickerRow key={b.id} b={b} checked={picked.has(b.id)} onToggle={toggle} />
          ))}
          {limit < shown.length && (
            <button onClick={() => setLimit((l) => l + 50)} className="w-full rounded-md border border-input py-2 text-sm">Show more ({shown.length - limit} left)</button>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-border p-3">
          <button onClick={onClose} className="rounded-md border border-input px-3 py-2 text-sm">Cancel</button>
          <button disabled={!picked.size} onClick={() => onAdd(Array.from(picked))} className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
            Add {picked.size} as slides
          </button>
        </div>
      </div>
    </div>
  );
}

const PickerRow = memo(function PickerRow({ b, checked, onToggle }: { b: ReturnType<typeof useQuestions>[number]; checked: boolean; onToggle: (id: string) => void }) {
  return (
    <label className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${checked ? "border-primary bg-secondary" : "border-border"}`}>
      <input type="checkbox" checked={checked} onChange={() => onToggle(b.id)} />
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2"><MathText>{b.content}</MathText></div>
        <div className="mt-1 text-xs text-muted-foreground">
          {b.classLevel} · {b.chapter || "No chapter"} · {b.marks} {b.marks === 1 ? "mark" : "marks"}{b.year ? ` · ${b.year}` : ""}{b.diagramDataUrl ? " · has diagram" : ""}
        </div>
      </div>
    </label>
  );
});
