import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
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
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { MathText } from "@/components/MathText";
import { extractQuestions, generateQuestionDiagram } from "@/lib/ai.functions";
import { addQuestions, useQuestions } from "@/lib/store";
import { CLASS_LEVELS, SUBJECTS, type Difficulty, type QuestionType } from "@/lib/types";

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
  component: SlidesPage,
});

interface Slide {
  id: string;
  content: string;
  options: string[];
  figureDescription: string;
  chapter: string;
  marks: number;
  difficulty: Difficulty;
  questionType: QuestionType;
  diagramDataUrl?: string | undefined;
  diagramMimeType?: string | undefined;
}

const KEY = "examforge.slides.v1";
const fieldClass =
  "w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40";

function SlidesPage() {
  const runExtract = useServerFn(extractQuestions);
  const runDiagram = useServerFn(generateQuestionDiagram);
  const bank = useQuestions();
  const [slides, setSlides] = useState<Slide[]>([]);
  const [current, setCurrent] = useState(0);
  const [files, setFiles] = useState<{ name: string; mimeType: string; dataUrl: string }[]>([]);
  const [subject, setSubject] = useState("Mathematics");
  const [classLevel, setClassLevel] = useState("Class 10");
  const [loading, setLoading] = useState(false);
  const [drawing, setDrawing] = useState<string | null>(null);
  const [presenting, setPresenting] = useState(false);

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
      const res = await runExtract({ data: { text: "", files, subject, classLevel, board: "CBSE", year: "2025" } });
      if (res.error) { toast.error(res.error); return; }
      const made: Slide[] = res.questions.map((q) => ({ ...q, id: crypto.randomUUID() }));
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
        subject,
        classLevel,
        board: "CBSE",
        year: "2025",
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

  useEffect(() => {
    if (!presenting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") go(1);
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "Escape") setPresenting(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presenting, go]);

  const slide = slides[current];

  return (
    <AppShell>
      <div className="no-print mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Slide Generator</h1>
          <p className="text-sm text-muted-foreground">
            Upload a question paper PDF — every question becomes a slide, with diagrams drawn where needed.
          </p>
        </div>
        {slides.length > 0 && (
          <div className="flex flex-wrap gap-2">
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
          </div>
        )}
      </div>

      <div className="no-print mb-6 grid gap-3 rounded-xl border border-border bg-card p-4 shadow-paper md:grid-cols-[1fr_180px_160px_auto] md:items-end">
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
        <select className={fieldClass} value={subject} onChange={(e) => setSubject(e.target.value)}>
          {SUBJECTS.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className={fieldClass} value={classLevel} onChange={(e) => setClassLevel(e.target.value)}>
          {CLASS_LEVELS.map((s) => <option key={s}>{s}</option>)}
        </select>
        <button onClick={() => void generate()} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
          {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Generate slides
        </button>
      </div>

      {slides.length > 0 && slide && (
        <div className="no-print grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
          <aside className="max-h-[70vh] space-y-2 overflow-y-auto pr-1">
            {slides.map((s, i) => (
              <button key={s.id} onClick={() => setCurrent(i)} className={`block w-full rounded-lg border p-2 text-left text-xs ${i === current ? "border-primary ring-2 ring-primary/30" : "border-border"} bg-card`}>
                <span className="mb-1 flex justify-between font-semibold text-muted-foreground">
                  {i + 1}
                  {drawing === s.id && <Loader2 className="size-3 animate-spin" />}
                  {s.diagramDataUrl && <ImageIcon className="size-3" />}
                </span>
                <div className="line-clamp-3"><MathText>{s.content}</MathText></div>
              </button>
            ))}
          </aside>
          <div>
            <SlideView slide={slide} index={current} total={slides.length} />
            <div className="mt-3 flex items-center justify-between">
              <button onClick={() => go(-1)} className="rounded-md border border-input p-2"><ChevronLeft className="size-4" /></button>
              <div className="flex gap-2">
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

      {presenting && slide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-background p-6"
          onClick={() => go(1)}
          onTouchStart={(e) => ((e.currentTarget as HTMLElement).dataset["x"] = String(e.touches[0]?.clientX ?? 0))}
          onTouchEnd={(e) => {
            const start = Number((e.currentTarget as HTMLElement).dataset["x"] ?? 0);
            const dx = (e.changedTouches[0]?.clientX ?? 0) - start;
            if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
          }}
        >
          <button onClick={(e) => { e.stopPropagation(); setPresenting(false); }} className="absolute right-4 top-4 rounded-md border border-input p-2"><X className="size-5" /></button>
          <div className="w-full max-w-6xl"><SlideView slide={slide} index={current} total={slides.length} big /></div>
        </div>
      )}
    </AppShell>
  );
}

function SlideView({ slide, index, total, big }: { slide: Slide; index: number; total: number; big?: boolean }) {
  return (
    <div className={`relative flex aspect-video w-full flex-col overflow-hidden rounded-xl border border-border bg-card p-[5%] shadow-paper ${big ? "text-3xl" : "text-xl"}`}>
      <div className="mb-3 flex justify-between text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <span>{slide.questionType} · {slide.marks} mark{slide.marks === 1 ? "" : "s"}</span>
        <span>{index + 1} / {total}</span>
      </div>
      <div className="flex min-h-0 flex-1 gap-6">
        <div className="min-w-0 flex-1 overflow-auto">
          <div className="font-display font-semibold leading-snug"><MathText>{slide.content}</MathText></div>
          {slide.options.length > 0 && (
            <ol className="mt-4 space-y-2">
              {slide.options.map((o, i) => (
                <li key={i}><MathText>{o}</MathText></li>
              ))}
            </ol>
          )}
        </div>
        {slide.diagramDataUrl ? (
          <img src={slide.diagramDataUrl} alt="Diagram" className="max-h-full w-2/5 self-center rounded-md bg-white object-contain p-2" />
        ) : slide.figureDescription ? (
          <div className="w-2/5 self-center rounded-md border border-dashed border-input p-3 text-sm italic text-muted-foreground">Figure: {slide.figureDescription}</div>
        ) : null}
      </div>
    </div>
  );
}
