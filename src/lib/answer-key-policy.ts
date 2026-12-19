import { formatMcqOption, mcqAnswerIndex } from "./qbank";
import { SECTION_KEYS, type Question, type SectionKey } from "./types";

export type AnswerKeyPolicy = "allow_all" | "parents_only" | "staff_only";
export type AnswerKeyViewerRole = "admin" | "teacher" | "parent" | "student" | null;

export const DEFAULT_ANSWER_KEY_POLICY: AnswerKeyPolicy = "allow_all";

export const ANSWER_KEY_POLICY_OPTIONS: ReadonlyArray<{
  value: AnswerKeyPolicy;
  label: string;
  description: string;
}> = [
  {
    value: "allow_all",
    label: "Teachers, Parents & Students",
    description:
      "Staff, parents, and students can toggle 'Include Answer Key at end' (still OFF by default for student worksheets).",
  },
  {
    value: "parents_only",
    label: "Teachers & Parents only",
    description:
      "Teachers, admins, and parents (in Parent Review mode) can view or include Answer Keys; hidden in Student Practice mode.",
  },
  {
    value: "staff_only",
    label: "Teachers & Admins only",
    description:
      "Only teachers and school admins can view or include Answer Keys; completely hidden from parents and students.",
  },
];

export function normaliseAnswerKeyPolicy(value: unknown): AnswerKeyPolicy {
  if (value === "parents_only" || value === "staff_only" || value === "allow_all") {
    return value;
  }
  return DEFAULT_ANSWER_KEY_POLICY;
}

/**
 * Returns whether the given viewer role is permitted to toggle/include an Answer Key
 * under the school's `answer_key_policy`.
 */
export function canToggleAnswerKey(
  role: AnswerKeyViewerRole,
  policy: AnswerKeyPolicy = DEFAULT_ANSWER_KEY_POLICY,
): boolean {
  if (role === "admin" || role === "teacher" || role === null) return true;
  if (role === "parent") return policy === "allow_all" || policy === "parents_only";
  return policy === "allow_all";
}

/**
 * Returns the default state for "Include Answer Key at end":
 * - OFF by default for Student worksheets (or whenever disallowed by policy)
 * - ON by default for Teachers / Admins / guests
 */
export function defaultIncludeAnswerKeyAtEnd(
  role: AnswerKeyViewerRole,
  policy: AnswerKeyPolicy = DEFAULT_ANSWER_KEY_POLICY,
): boolean {
  if (!canToggleAnswerKey(role, policy)) return false;
  if (role === "student" || role === "parent") return false;
  return true;
}

/**
 * Linear-time brace-balanced extractor for the last `\boxed{...}` expression in a solution.
 * Handles nested braces such as `\boxed{\frac{\pi}{4}}` without regex backtracking.
 */
function extractLastBoxed(text: string): string | null {
  const token = "\\boxed{";
  const startIdx = text.lastIndexOf(token);
  if (startIdx < 0) return null;
  let depth = 0;
  const contentStart = startIdx + token.length;
  for (let i = contentStart; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      if (depth === 0) {
        const inner = text.slice(contentStart, i).trim();
        return inner.length > 0 && inner.length <= 140 ? inner : null;
      }
      depth -= 1;
    }
  }
  return null;
}

/**
 * Extracts ONLY the final answer / correct MCQ option from a question,
 * strictly stripping full step-by-step solutions.
 */
export function extractCompactAnswer(
  q: Pick<Question, "answer" | "options" | "solution">,
): string {
  const options = Array.isArray(q.options) ? q.options : [];
  const rawAnswer = (q.answer ?? "").trim();

  // 1. MCQ: resolve the exact labelled option (e.g. "(b) 45°")
  if (options.length > 0 && rawAnswer) {
    const idx = mcqAnswerIndex(rawAnswer, options);
    if (idx >= 0 && options[idx]) {
      return formatMcqOption(options[idx]!, idx);
    }
  }

  // 2. Explicit answer field: strip any accidentally appended Solution/Explanation block
  if (rawAnswer) {
    const withoutSolution = rawAnswer
      .split(/\n\s*(?:\*{0,2}(?:solution|explanation|working|steps?)\*{0,2}\s*[:-])/i)[0]!
      .replace(/^\s*(?:\*{0,2}(?:final\s+)?ans(?:wer)?\.?\*{0,2}\s*[:-]?\s*)/i, "")
      .trim();
    const firstLine = withoutSolution
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)[0];
    if (firstLine) {
      return firstLine.length > 140 ? `${firstLine.slice(0, 137).trimEnd()}…` : firstLine;
    }
  }

  // 3. Fallback: inspect solution ONLY for an explicit concise final-answer marker (never dump full solution)
  const rawSolution = (q.solution ?? "").trim();
  if (rawSolution) {
    const boxed = extractLastBoxed(rawSolution);
    if (boxed) {
      return boxed.startsWith("$") ? boxed : `$${boxed}$`;
    }
    const explicitAnsLine = rawSolution.match(
      /(?:^|\n)\s*(?:\*{0,2}(?:final\s+answer|correct\s+(?:option|answer)|answer|ans\.?)\*{0,2}\s*[:-]\s*)([^\n]+)/i,
    );
    if (explicitAnsLine?.[1]?.trim()) {
      const candidate = explicitAnsLine[1]!.replace(/\*+$/g, "").trim();
      if (options.length > 0) {
        const idx = mcqAnswerIndex(candidate, options);
        if (idx >= 0 && options[idx]) return formatMcqOption(options[idx]!, idx);
      }
      if (candidate.length > 0 && candidate.length <= 120) return candidate;
    }
  }

  return "—";
}

export interface CompactAnswerKeyEntry {
  number: number;
  section: SectionKey;
  answer: string;
  orAnswer?: string | undefined;
}

/**
 * Builds sequentially numbered Answer Key entries matching Paper Designer, Blueprint,
 * and Parent/Student worksheet numbering. Never includes question IDs or full solutions.
 */
export function buildCompactAnswerKeyEntries(
  sectionQuestions: Record<SectionKey, ReadonlyArray<Pick<Question, "id" | "answer" | "options" | "solution">>>,
  internalChoices?: Record<string, Pick<Question, "answer" | "options" | "solution">>,
): CompactAnswerKeyEntry[] {
  const entries: CompactAnswerKeyEntry[] = [];
  let number = 0;
  for (const section of SECTION_KEYS) {
    for (const q of sectionQuestions[section] ?? []) {
      number += 1;
      const orChoice = internalChoices?.[q.id];
      entries.push({
        number,
        section,
        answer: extractCompactAnswer(q),
        ...(orChoice ? { orAnswer: extractCompactAnswer(orChoice) } : {}),
      });
    }
  }
  return entries;
}
