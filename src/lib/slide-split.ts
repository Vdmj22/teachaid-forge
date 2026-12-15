/**
 * Smart slide-splitting rules for dense case-study, comprehension, and
 * multi-part questions so Slide A presents clean scannable bullet points +
 * highlighted key terms (with zero dangling transition fragments) and Slide B
 * presents every sub-question and OR choice on its own line with ample solving space.
 */
import { splitForSlides } from "./qbank";

export interface SplitSlidePart {
  content: string;
  role: "single" | "context" | "questions" | "continued";
  partLabel?: string | undefined;
  keepOptions: boolean;
  keepDiagram: boolean;
}

const SUBQUESTION_SPLIT_RE =
  /(?:^|\n)\s*(?=(?:\((?:[a-h]|i{1,3}|iv|v|vi{0,3}|ix|x)\)|[a-h]\)|(?:Q\.?\s*)?[1-6]\.)\s+)/gi;

const CASE_STUDY_CUE_RE =
  /\b(?:case[\s-]?study|read the following|based on the above|on the basis of the above|comprehension|passage|worked example)\b/i;

const OR_LINE_RE = /(?:^|\n)\s*(?:\*{0,2})OR(?:\*{0,2})\s*(?:\n|$)/;

/** Trailing transition phrases that should never dangle at the end of Slide A. */
const TRAILING_TRANSITION_PATTERNS: readonly RegExp[] = [
  /(?:^|[\n.,;:\s])(?:and\s+)?(?:based\s+on|on\s+the\s+basis\s+of|using|from|with\s+reference\s+to|in\s+light\s+of)\s+(?:the\s+)?(?:above|given|following|preceding)(?:\s+(?:information|passage|data|case(?:\s+study)?|text|figure|scenario|situation|paragraph|facts?))?(?:[\s,;:–—-]*(?:and\s+)?(?:answer|solve|attempt|find)\s+(?:any\s+\d+\s+of\s+)?(?:the\s+)?following(?:\s+(?:questions?|sub-?questions?|problems?))?)?\s*[,;:–—.-]*$/i,
  /(?:^|[\n.,;:\s])(?:and\s+)?(?:answer|solve|attempt)\s+(?:any\s+\d+\s+of\s+)?(?:the\s+)?following(?:\s+(?:questions?|sub-?questions?|problems?))?\s*[,;:–—.-]*$/i,
  /(?:^|[\n.,;:\s])read\s+the\s+(?:following|above)\s+(?:passage|case(?:\s+study)?|information|text|paragraph)\s+(?:carefully\s+)?(?:and\s+(?:answer|solve)\s+(?:the\s+)?(?:following\s+)?(?:questions?)?)?\s*[,;:–—.-]*$/i,
];

/** Protects math spans ($...$, $$...$$, \(...\), \[...\]) while applying a text transform. */
function transformOutsideMath(text: string, fn: (plain: string) => string): string {
  const parts = text.split(/(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]*?\$)/g);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : fn(part)))
    .join("");
}

/**
 * Strips dangling transition fragments (e.g. ", answer the following:",
 * "Based on the above information, answer the following:", trailing commas/colons)
 * from the end of a passage or bullet so Slide A ends cleanly on a fact.
 */
export function stripDanglingTransitions(input: string): string {
  let text = input.trim();
  if (!text) return "";

  let changed = true;
  let guard = 0;
  while (changed && guard < 6) {
    changed = false;
    guard += 1;
    for (const pattern of TRAILING_TRANSITION_PATTERNS) {
      const next = text.replace(pattern, "").trim();
      if (next !== text) {
        text = next;
        changed = true;
      }
    }
    // Remove dangling trailing punctuation like commas, colons, semicolons, dashes
    const cleanedPunct = text.replace(/[,;:–—-]+$/g, "").trim();
    if (cleanedPunct !== text) {
      text = cleanedPunct;
      changed = true;
    }
  }

  return text;
}

/**
 * Ensures every sub-question marker — (i), (ii), (iii), (iv), (a), (b), (c),
 * or OR — starts on its own separate line with clear vertical spacing, even
 * when the source text ran them inline in a single paragraph.
 * Math spans ($...$, $$...$$, \(...\), \[...\]) are preserved untouched.
 */
export function formatSubQuestionsOnNewLines(input: string): string {
  if (!input) return "";

  const transformed = transformOutsideMath(input, (plain) => {
    let s = plain;

    // Break before inline sub-question markers (i), (ii), (iii), (iv), (a), (b), (c), etc.
    s = s.replace(
      /([^\n])\s+(?=\((?:i{1,3}|iv|v|vi{0,3}|ix|x|[a-h])\)\s+)/g,
      "$1\n\n",
    );

    // Also break if a colon immediately precedes a sub-question marker with optional space
    s = s.replace(
      /([:.?])\s*(?=\((?:i{1,3}|iv|v|vi{0,3}|ix|x|[a-h])\)\s+)/g,
      "$1\n\n",
    );

    // Ensure standalone or inline uppercase OR starts on its own line with vertical spacing
    s = s.replace(
      /([^\n])\s+(?:\*{0,2})OR(?:\*{0,2})\s+(?=(?:\((?:i{1,3}|iv|v|vi{0,3}|ix|x|[a-h])\)|[a-h]\)|[A-Z0-9$]))/g,
      "$1\n\n**OR**\n\n",
    );
    s = s.replace(OR_LINE_RE, "\n\n**OR**\n\n");

    // Ensure lines starting with sub-question markers have a blank line before them for crisp spacing
    s = s.replace(
      /([^\n])\n(?=\s*(?:\((?:i{1,3}|iv|v|vi{0,3}|ix|x|[a-h])\)|[a-h]\))\s+)/g,
      "$1\n\n",
    );

    return s;
  });

  return transformed
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Splits a passage into readable sentences while avoiding splits inside math or abbreviations. */
function splitSentences(text: string): string[] {
  const mathTokens: string[] = [];
  const masked = text.replace(/(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]*?\$)/g, (m) => {
    const idx = mathTokens.push(m) - 1;
    return `@@MATH${idx}@@`;
  });

  const rawLines = masked
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const out: string[] = [];
  for (const line of rawLines) {
    if (/^(?:[-•*]|\d+\.)\s+/.test(line)) {
      out.push(line.replace(/^(?:[-•*])\s+/, "").trim());
      continue;
    }
    const sentences = line
      .split(/(?<=[.!?])\s+(?=[A-Z@0-9])/)
      .map((s) => s.trim())
      .filter(Boolean);
    out.push(...sentences);
  }

  return out.map((s) => s.replace(/@@MATH(\d+)@@/g, (_, idx) => mathTokens[Number(idx)] ?? ""));
}

/** Highlights key academic labels, measurements, and defined terms in a bullet line. */
function highlightKeyTerms(sentence: string): string {
  if (sentence.includes("**")) return sentence;

  return transformOutsideMath(sentence, (plain) => {
    let next = plain.replace(
      /^([A-Z][A-Za-z0-9\s-]{2,28}:)/,
      "**$1**",
    );
    next = next.replace(
      /\b(\d+(?:\.\d+)?\s*(?:cm|mm|m|km|kg|g|mg|ml|L|s|min|hr|hrs|hours?|days?|years?|°|%|m\/s|km\/h|m\/s²|N|J|W|V|A|Ω|Hz)\b|₹\s?\d[\d,]*(?:\.\d+)?)/g,
      "**$1**",
    );
    return next;
  });
}

/**
 * Formats a dense case-study passage or worked example into concise scannable
 * bullet points with highlighted key terms and zero dangling transition fragments.
 */
export function formatPassageBullets(passage: string): string {
  const withoutLead = passage
    .replace(
      /^\s*(?:\*{0,2})?(?:case[\s-]?study(?:\s*\d+)?|passage)(?:\*{0,2})?\s*[:\-–—]?\s*/i,
      "",
    )
    .replace(
      /^\s*read\s+the\s+following\s+(?:passage|case(?:\s+study)?|information|text|paragraph)[\s\S]{0,60}?(?:questions?|following)\s*[:\-–—.]?\s*/i,
      "",
    )
    .trim();

  const clean = stripDanglingTransitions(withoutLead);
  if (!clean) return "";

  const sentences = splitSentences(clean)
    .map((s) => stripDanglingTransitions(s))
    .filter(Boolean);

  if (sentences.length === 0) return "";

  if (sentences.length === 1 && sentences[0]!.length < 130) {
    return `- ${highlightKeyTerms(sentences[0]!)}`;
  }

  // Merge only very short fragments (< 35 chars) with neighbors so distinct facts stay as clean bullets
  const bullets: string[] = [];
  for (const s of sentences) {
    const trimmed = stripDanglingTransitions(s);
    if (!trimmed) continue;
    const prev = bullets[bullets.length - 1];
    if (prev && prev.length < 35 && prev.length + trimmed.length < 120) {
      bullets[bullets.length - 1] = `${prev} ${trimmed}`;
    } else {
      bullets.push(trimmed);
    }
  }

  return bullets
    .map((b) => stripDanglingTransitions(b))
    .filter(Boolean)
    .map((b) => `- ${highlightKeyTerms(b)}`)
    .join("\n");
}

function normaliseSubQuestionBlock(raw: string): string {
  return formatSubQuestionsOnNewLines(raw);
}

/**
 * Splits a question for smartboard slides.
 * - Dense case-study / comprehension / multi-part questions split into:
 *   Slide A: Passage / worked example as concise bullet points + highlighted key terms
 *            (with all trailing transition fragments cleanly stripped).
 *   Slide B (and B2 if very long): "Based on the above information, answer the following:"
 *            with every sub-question (i), (ii), (a), (b), and OR on its own line.
 * - Shorter / standard questions stay on a single slide with sub-questions formatted
 *   cleanly onto separate lines.
 */
export function splitQuestionForSlides(
  content: string,
  opts?: {
    questionType?: string | undefined;
    options?: readonly string[] | undefined;
    maxChars?: number | undefined;
  },
): SplitSlidePart[] {
  const rawText = content.trim();
  if (!rawText) {
    return [{ content: "", role: "single", keepOptions: true, keepDiagram: true }];
  }

  // Always normalize inline sub-question markers onto separate lines first
  const text = formatSubQuestionsOnNewLines(rawText);

  const maxChars = opts?.maxChars ?? 520;
  const isCaseStudyType = opts?.questionType === "Case Study";
  const hasCaseCue = CASE_STUDY_CUE_RE.test(text);
  const hasOrChoice = OR_LINE_RE.test(text);

  const pieces = text
    .split(new RegExp(SUBQUESTION_SPLIT_RE.source, "gi"))
    .map((p) => p.trim())
    .filter(Boolean);

  let passage = "";
  let subQuestions: string[] = [];

  if (pieces.length >= 2) {
    const firstIsSub = /^(?:\((?:[a-h]|i{1,3}|iv|v|vi{0,3}|ix|x)\)|[a-h]\)|(?:Q\.?\s*)?[1-6]\.)\s+/i.test(pieces[0]!);
    if (!firstIsSub) {
      passage = pieces[0]!;
      subQuestions = pieces.slice(1);
    } else {
      subQuestions = pieces;
    }
  }

  const shouldSplitCaseStudy =
    subQuestions.length >= 2 &&
    passage.length >= 70 &&
    (isCaseStudyType || hasCaseCue || hasOrChoice || text.length > 320);

  if (shouldSplitCaseStudy) {
    const bulletPassage = formatPassageBullets(passage);
    const slides: SplitSlidePart[] = [];

    if (bulletPassage) {
      slides.push({
        content: bulletPassage,
        role: "context",
        partLabel: "Case Study · Key Points",
        keepOptions: false,
        keepDiagram: true,
      });
    }

    const groups: string[] = [];
    let cur = "";
    const subBudget = Math.max(360, maxChars - 80);
    for (const sq of subQuestions) {
      const cleanedSq = normaliseSubQuestionBlock(sq);
      if (cur && cur.length + cleanedSq.length > subBudget) {
        groups.push(cur);
        cur = cleanedSq;
      } else {
        cur = cur ? `${cur}\n\n${cleanedSq}` : cleanedSq;
      }
    }
    if (cur) groups.push(cur);

    groups.forEach((group, idx) => {
      const promptHeader =
        idx === 0
          ? "**Based on the above information, answer the following:**"
          : "**Based on the above information, answer the following (contd.):**";
      slides.push({
        content: `${promptHeader}\n\n${group}`,
        role: "questions",
        partLabel: groups.length > 1 ? `Questions (${idx + 1}/${groups.length})` : "Questions · Solve Live",
        keepOptions: idx === groups.length - 1,
        keepDiagram: false,
      });
    });

    if (slides.length >= 2) return slides;
  }

  if (isCaseStudyType && text.length > 320 && (opts?.options?.length ?? 0) > 0) {
    const bulletPassage = formatPassageBullets(text);
    if (bulletPassage) {
      return [
        {
          content: bulletPassage,
          role: "context",
          partLabel: "Case Study · Key Points",
          keepOptions: false,
          keepDiagram: true,
        },
        {
          content: "**Based on the above information, choose the correct option:**",
          role: "questions",
          partLabel: "Questions · Solve Live",
          keepOptions: true,
          keepDiagram: false,
        },
      ];
    }
  }

  const legacyParts = splitForSlides(text, maxChars);
  if (legacyParts.length <= 1) {
    return [{ content: text, role: "single", keepOptions: true, keepDiagram: true }];
  }
  return legacyParts.map((part, idx) => ({
    content: formatSubQuestionsOnNewLines(part),
    role: idx === 0 ? "single" : "continued",
    partLabel: idx === 0 ? `Part 1 of ${legacyParts.length}` : `Part ${idx + 1} of ${legacyParts.length}`,
    keepOptions: idx === legacyParts.length - 1,
    keepDiagram: idx === 0,
  }));
}
