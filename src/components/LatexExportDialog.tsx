import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, Code2, Copy, Download, X } from "lucide-react";
import { buildPaperLatex } from "@/lib/export-latex";
import { downloadTextFile } from "@/lib/markdown";
import type { PaperConfig, Question, SectionKey } from "@/lib/types";

interface LatexExportDialogProps {
  config: PaperConfig;
  sectionQuestions: Record<SectionKey, Question[]>;
  initialAnswerKey?: boolean;
  onClose: () => void;
}

export function LatexExportDialog({
  config,
  sectionQuestions,
  initialAnswerKey = false,
  onClose,
}: LatexExportDialogProps) {
  const [answerKey, setAnswerKey] = useState(initialAnswerKey);
  const [includeAnswerKeyAtEnd, setIncludeAnswerKeyAtEnd] = useState(
    Boolean(config.includeAnswerKeyAtEnd),
  );
  const [includeFigurePlaceholders, setIncludeFigurePlaceholders] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const { fileName, source } = useMemo(
    () =>
      buildPaperLatex({
        config,
        sectionQuestions,
        answerKey,
        includeAnswerKeyAtEnd,
        includeFigurePlaceholders,
      }),
    [config, sectionQuestions, answerKey, includeAnswerKeyAtEnd, includeFigurePlaceholders],
  );

  const lineCount = useMemo(() => source.split("\n").length, [source]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      toast.success("LaTeX source copied to clipboard.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy automatically. Use Download .tex instead.");
    }
  }

  function handleDownload() {
    downloadTextFile(fileName, source);
    toast.success(`Downloaded ${fileName}`);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="latex-export-title"
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Code2 className="size-4" />
            </span>
            <div>
              <h2 id="latex-export-title" className="font-display text-lg font-bold leading-tight">
                Export LaTeX Source (.tex)
              </h2>
              <p className="text-xs text-muted-foreground">
                Ready for Overleaf, TeX Live, or MiKTeX (pdflatex) · {fileName} · {lineCount} lines
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close LaTeX export"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/30 px-5 py-2.5">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5">
            <button
              type="button"
              onClick={() => setAnswerKey(false)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                !answerKey
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Question Paper
            </button>
            <button
              type="button"
              onClick={() => setAnswerKey(true)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                answerKey
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Answer Key
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {!answerKey && (
              <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <input
                  type="checkbox"
                  checked={includeAnswerKeyAtEnd}
                  onChange={(e) => setIncludeAnswerKeyAtEnd(e.target.checked)}
                  className="rounded border-input"
                />
                Include Answer Key at end
              </label>
            )}
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <input
                type="checkbox"
                checked={includeFigurePlaceholders}
                onChange={(e) => setIncludeFigurePlaceholders(e.target.checked)}
                className="rounded border-input"
              />
              Include figure placeholders
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted"
            >
              {copied ? <Check className="size-3.5 text-primary" /> : <Copy className="size-3.5" />}
              {copied ? "Copied" : "Copy LaTeX"}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <Download className="size-3.5" />
              Download .tex
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-muted/20 p-4">
          <pre className="select-all whitespace-pre-wrap break-words rounded-lg border border-border bg-background p-4 font-mono text-xs leading-relaxed text-foreground">
            {source}
          </pre>
        </div>
      </div>
    </div>
  );
}
