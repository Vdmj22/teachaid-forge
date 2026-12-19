import { MathText } from "@/components/MathText";
import type { CompactAnswerKeyEntry } from "@/lib/answer-key-policy";

interface CompactAnswerKeyBlockProps {
  entries: ReadonlyArray<CompactAnswerKeyEntry>;
  title?: string;
}

/**
 * Clean, compact "Answer Key" block rendered on the final page of printouts & PDF exports.
 * Displays ONLY question number and final answer / correct option (no step-by-step solutions, no IDs).
 */
export function CompactAnswerKeyBlock({
  entries,
  title = "Answer Key",
}: CompactAnswerKeyBlockProps) {
  if (entries.length === 0) return null;

  const maxLen = Math.max(
    0,
    ...entries.map((e) => Math.max(e.answer.length, e.orAnswer?.length ?? 0)),
  );
  const gridCols =
    maxLen <= 18
      ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 print:grid-cols-4"
      : maxLen <= 42
        ? "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 print:grid-cols-3"
        : "grid-cols-1 sm:grid-cols-2 print:grid-cols-2";

  return (
    <section
      aria-label="Compact Answer Key"
      className="mt-8 break-before-page border-t-2 border-foreground/40 pt-5 print:mt-0 print:break-before-page print:border-t-0 print:pt-0"
    >
      <div className="mb-3 flex items-baseline justify-between border-b border-foreground/25 pb-1.5">
        <h3 className="font-display text-base font-bold uppercase tracking-wide">{title}</h3>
        <span className="text-xs text-muted-foreground tabular-nums">
          {entries.length} {entries.length === 1 ? "answer" : "answers"} · Final answers only
        </span>
      </div>
      <div className={`grid gap-x-4 gap-y-1.5 text-xs ${gridCols}`}>
        {entries.map((entry) => (
          <div
            key={entry.number}
            className="flex min-w-0 items-baseline gap-1.5 rounded border border-foreground/10 px-2 py-1 print:border-foreground/20"
          >
            <span className="shrink-0 font-bold tabular-nums">{entry.number}.</span>
            <span className="min-w-0 break-words">
              <MathText className="inline">{entry.answer}</MathText>
              {entry.orAnswer ? (
                <span className="ml-1 text-muted-foreground">
                  {" "}
                  / <strong>OR:</strong> <MathText className="inline">{entry.orAnswer}</MathText>
                </span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
