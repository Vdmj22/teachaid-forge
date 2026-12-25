import { extractCompactAnswer } from "./answer-key-policy";
import type { Question } from "./types";

/** Returns questions that do not yet have a non-empty step-by-step solution. */
export function questionsMissingSolution<T extends Pick<Question, "solution">>(items: readonly T[]): T[] {
  return items.filter((q) => !q.solution?.trim());
}

/** Detects rate-limit, HTTP 429, or daily Gemini quota exhaustion errors. */
export function isRateLimitOrQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /429|RESOURCE_EXHAUSTED|rate\s*limit|daily\s*limit|quota/i.test(msg);
}

/** Detects missing or invalid school Gemini key configuration errors. */
export function isGeminiKeySetupError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /key is not set up|API key is invalid|API key rejected/i.test(msg);
}

/**
 * Builds the `updateQuestion` patch from a freshly solved response, preserving any existing
 * `answer` while backfilling `answer` via `extractCompactAnswer` when previously empty.
 */
export function deriveSolvePatch(
  q: Pick<Question, "answer" | "options">,
  solution: string,
): { solution: string; answer?: string } {
  const cleanSolution = solution.trim();
  if (q.answer?.trim()) {
    return { solution: cleanSolution };
  }
  const compact = extractCompactAnswer({
    answer: "",
    options: q.options,
    solution: cleanSolution,
  });
  if (compact && compact !== "—") {
    return { solution: cleanSolution, answer: compact };
  }
  return { solution: cleanSolution };
}

export type BatchSolveStatus = "completed" | "stopped" | "rate_limited" | "key_error" | "error";

export interface BatchSolveProgress {
  done: number;
  total: number;
  solved: number;
  failed: number;
}

export interface BatchSolveResult {
  status: BatchSolveStatus;
  solved: number;
  failed: number;
  total: number;
  remaining: number;
  errorMessage?: string | undefined;
}

/**
 * Sequentially executes AI solves across a target queue, retaining every saved item
 * immediately while pausing cleanly on quota/rate-limit errors or manual stop.
 */
export async function runBatchSolveQueue<T>(
  items: readonly T[],
  solveItem: (item: T) => Promise<void>,
  opts?: {
    isAborted?: () => boolean;
    onProgress?: (progress: BatchSolveProgress) => void;
  },
): Promise<BatchSolveResult> {
  const total = items.length;
  let solved = 0;
  let failed = 0;
  let consecutiveFailures = 0;
  let lastError: string | undefined;

  if (total === 0) {
    return { status: "completed", solved: 0, failed: 0, total: 0, remaining: 0 };
  }

  for (let i = 0; i < items.length; i++) {
    if (opts?.isAborted?.()) {
      return {
        status: "stopped",
        solved,
        failed,
        total,
        remaining: total - (solved + failed),
      };
    }

    opts?.onProgress?.({ done: i, total, solved, failed });

    try {
      await solveItem(items[i]!);
      solved += 1;
      consecutiveFailures = 0;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err ?? "Solve request failed.");
      if (isGeminiKeySetupError(err)) {
        return {
          status: "key_error",
          solved,
          failed: failed + 1,
          total,
          remaining: total - solved,
          errorMessage: lastError,
        };
      }
      if (isRateLimitOrQuotaError(err)) {
        return {
          status: "rate_limited",
          solved,
          failed: failed + 1,
          total,
          remaining: total - solved,
          errorMessage: lastError,
        };
      }
      failed += 1;
      consecutiveFailures += 1;
      if (consecutiveFailures >= 3) {
        return {
          status: "error",
          solved,
          failed,
          total,
          remaining: total - (solved + failed),
          errorMessage: lastError,
        };
      }
    }

    opts?.onProgress?.({ done: i + 1, total, solved, failed });
  }

  return {
    status: "completed",
    solved,
    failed,
    total,
    remaining: Math.max(0, total - solved),
    ...(lastError ? { errorMessage: lastError } : {}),
  };
}
