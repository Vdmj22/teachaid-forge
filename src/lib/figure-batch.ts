import { normalizeFigureSvg, svgToDataUrl } from "./figure-roundtrip";
import { formatQuestionCode, formatShortQuestionId, formatStaffQuestionId, needsFigureImage } from "./qbank";
import type { Question } from "./types";

export interface FigListExportEntry {
  q_code: string;
  subject: string;
  chapter: string;
  content: string;
  figure_description: string;
  svg: string;
}

export interface FigListExportResult {
  items: FigListExportEntry[];
  source: "selected" | "needs_figure";
}

/**
 * Builds the JSON payload for `Tools -> Export Fig List`.
 * If specific questions are checked (`selectedIds.size > 0`), exports only those;
 * otherwise exports all questions matching `needsFigureImage`.
 */
export function buildFigListExport(
  allQuestions: readonly Question[],
  selectedIds: ReadonlySet<string>,
): FigListExportResult {
  const useSelected = selectedIds.size > 0;
  const target = useSelected
    ? allQuestions.filter((q) => selectedIds.has(q.id))
    : allQuestions.filter(needsFigureImage);

  return {
    source: useSelected ? "selected" : "needs_figure",
    items: target.map((q) => ({
      q_code: formatQuestionCode(q),
      subject: q.subject || "",
      chapter: q.chapter || "",
      content: q.content || "",
      figure_description: q.figureDescription || "",
      svg: "",
    })),
  };
}

export type FigImportStatus = "ready" | "skipped_empty" | "invalid_code" | "invalid_svg";

export interface FigImportPreviewRow {
  index: number;
  rawCode: string;
  matchedQuestion: Question | null;
  contentSnippet: string;
  sanitizedSvg: string | null;
  previewDataUrl: string | null;
  status: FigImportStatus;
  statusLabel: "Ready" | "Skipped - Empty SVG" | "Invalid q_code" | "Invalid SVG";
}

export interface FigImportParseResult {
  rows: FigImportPreviewRow[];
  parseError: string | null;
  recoveredFromTruncatedJson?: boolean;
}

interface RawFigEntry {
  code: string;
  svg: string;
}

/**
 * Strips markdown ```json / ```svg / ```html fences — including responses that have
 * leading commentary or were truncated before the closing ``` fence.
 */
function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fullFenced = trimmed.match(/```(?:json|svg|html)?\s*\n?([\s\S]*?)\n?```/i);
  if (fullFenced) return fullFenced[1]!.trim();

  // Handle truncated AI responses that start with ```json (optionally preceded by prose) without a closing fence.
  const openFenceIdx = trimmed.search(/```(?:json|svg|html)?\s*(?:\n|$)/i);
  if (openFenceIdx !== -1) {
    return trimmed
      .slice(openFenceIdx)
      .replace(/^```(?:json|svg|html)?\s*\n?/i, "")
      .replace(/\n?```\s*$/, "")
      .trim();
  }
  return trimmed;
}

function unescapeJsonStringFragment(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw
      .replace(/\\"/g, '"')
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\\//g, "/")
      .replace(/\\\\/g, "\\");
  }
}

/**
 * Tolerant fallback extractor when `JSON.parse()` fails (e.g. a truncated AI response).
 * Recovers every complete `"q_code"` / `"id"` + `"svg"` pair (both JSON-escaped and raw quotes)
 * without letting an empty entry steal the next object's SVG.
 */
function extractCompletePairsFromMalformedJson(text: string): RawFigEntry[] {
  const entries: RawFigEntry[] = [];
  const noNextKey = `(?:(?!"(?:q_code|qCode|qid|id)"\\s*:)\\s|(?!"(?:q_code|qCode|qid|id)"\\s*:)[\\s\\S])*?`;

  // Matches complete JSON-escaped OR raw-quote SVG strings paired with their nearest preceding code key.
  const pairRegex = new RegExp(
    `"(?:q_code|qCode|qid|id)"\\s*:\\s*"([^"]+)"${noNextKey}"(?:svg|figure_svg|figureSvg)"\\s*:\\s*"((?:[^"\\\\]|\\\\[\\s\\S])*?<\\/svg>(?:[^"\\\\]|\\\\[\\s\\S])*?|<svg[\\s\\S]*?<\\/svg>|\\s*)"`,
    "gi",
  );

  for (const match of text.matchAll(pairRegex)) {
    const code = (match[1] ?? "").trim();
    const rawSvgVal = match[2] ?? "";
    const svg = rawSvgVal.includes("\\") ? unescapeJsonStringFragment(rawSvgVal) : rawSvgVal;
    if (code) entries.push({ code, svg });
  }

  return entries;
}

function parseRawEntries(rawText: string): {
  entries: RawFigEntry[];
  error: string | null;
  recoveredFromTruncatedJson?: boolean;
} {
  const cleaned = stripCodeFences(rawText);
  if (!cleaned) return { entries: [], error: null };

  // Mode 1: JSON array / object / wrapped { items: [...] }
  const firstBracket = cleaned.search(/[[{]/);
  const jsonCandidate = firstBracket > 0 && !cleaned.trimStart().startsWith("<svg")
    ? cleaned.slice(firstBracket)
    : cleaned;

  if (jsonCandidate.startsWith("[") || jsonCandidate.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(jsonCandidate);
      const list: unknown[] = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray((parsed as { items?: unknown }).items)
          ? ((parsed as { items: unknown[] }).items)
          : parsed && typeof parsed === "object"
            ? [parsed]
            : [];

      const entries: RawFigEntry[] = list.map((item) => {
        if (!item || typeof item !== "object") return { code: "", svg: "" };
        const rec = item as Record<string, unknown>;
        const code = String(rec["q_code"] ?? rec["qCode"] ?? rec["qid"] ?? rec["id"] ?? "").trim();
        const svg = String(rec["svg"] ?? rec["figure_svg"] ?? rec["figureSvg"] ?? "");
        return { code, svg };
      });
      return { entries, error: null };
    } catch {
      // Truncated or slightly malformed JSON: recover every complete "q_code" + "svg" pair!
      const recovered = extractCompletePairsFromMalformedJson(jsonCandidate);
      if (recovered.length > 0) {
        return { entries: recovered, error: null, recoveredFromTruncatedJson: true };
      }
      return {
        entries: [],
        error:
          'Could not parse JSON and no complete "q_code" + "<svg>...</svg>" pairs were found. Paste valid JSON or <svg data-qid="..."> blocks.',
      };
    }
  }

  // Mode 2: Raw <svg data-qid="EF-00142">...</svg> (or data-qcode / data-q-code) blocks
  const svgBlocks = [...cleaned.matchAll(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi)];
  if (svgBlocks.length > 0) {
    const entries: RawFigEntry[] = svgBlocks.map((m) => {
      const block = m[0];
      const openTag = block.match(/^<svg\b[^>]*>/i)?.[0] ?? "";
      const codeMatch = openTag.match(
        /\b(?:data-qid|data-qcode|data-q-code|data-question-id)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i,
      );
      const code = (codeMatch?.[1] ?? codeMatch?.[2] ?? codeMatch?.[3] ?? "").trim();
      return { code, svg: block };
    });
    return { entries, error: null };
  }

  // Final attempt: text with prose wrapping partial JSON pairs
  const recovered = extractCompletePairsFromMalformedJson(cleaned);
  if (recovered.length > 0) {
    return { entries: recovered, error: null, recoveredFromTruncatedJson: true };
  }

  return {
    entries: [],
    error: 'No valid JSON array or <svg data-qid="..."> blocks found.',
  };
}

function buildQuestionLookup(bank: readonly Question[]): Map<string, Question> {
  const map = new Map<string, Question>();
  const register = (key: string | undefined, q: Question, overwrite = false) => {
    const normalized = key?.trim().toLowerCase();
    if (!normalized) return;
    if (overwrite || !map.has(normalized)) map.set(normalized, q);
  };

  for (const q of bank) {
    // Primary exact keys take precedence
    register(q.qCode, q, true);
    register(q.id, q, true);
  }
  for (const q of bank) {
    // Prefix & formatted fallbacks (case-insensitive)
    register(formatShortQuestionId(q.id), q, false);
    register(q.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8), q, false);
    register(formatQuestionCode(q), q, false);
    register(formatStaffQuestionId(q), q, false);
  }
  return map;
}

function resolveQuestionByCode(rawCode: string, lookup: Map<string, Question>): Question | null {
  const trimmed = rawCode.trim();
  if (!trimmed) return null;

  const direct = lookup.get(trimmed.toLowerCase());
  if (direct) return direct;

  // Allow combined labels like "EF-14704 · 09EEB741" or "EF-14704 | 09EEB741"
  const parts = trimmed.split(/[·|/]/).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const hit = lookup.get(part.toLowerCase());
    if (hit) return hit;
  }

  return null;
}

function makeSnippet(content: string, maxLen = 110): string {
  const flat = content.replace(/\s+/g, " ").trim();
  return flat.length > maxLen ? `${flat.slice(0, maxLen - 1)}…` : flat;
}

/**
 * Validates and sanitizes an uploaded or pasted figure batch without throwing errors.
 * Matches each row by `q_code`, full `id`, or 8-character ID prefix (case-insensitive),
 * recovers complete pairs from truncated JSON responses, safely skips empty SVGs,
 * and sanitizes every SVG to remove scripts and `on*` event attributes.
 */
export function parseAndValidateFigImport(rawInput: string, bank: readonly Question[]): FigImportParseResult {
  const { entries, error, recoveredFromTruncatedJson } = parseRawEntries(rawInput);
  if (error) return { rows: [], parseError: error };
  if (!entries.length) return { rows: [], parseError: null };

  const lookup = buildQuestionLookup(bank);
  const rows: FigImportPreviewRow[] = entries.map((entry, index) => {
    const rawCode = entry.code.trim();
    const matched = resolveQuestionByCode(rawCode, lookup);

    if (!matched) {
      return {
        index,
        rawCode: rawCode || "(missing)",
        matchedQuestion: null,
        contentSnippet: "No matching question found in Question Bank",
        sanitizedSvg: null,
        previewDataUrl: null,
        status: "invalid_code",
        statusLabel: "Invalid q_code",
      };
    }

    const snippet = makeSnippet(matched.content);
    const displayCode = formatStaffQuestionId(matched);

    if (!entry.svg.trim()) {
      return {
        index,
        rawCode: displayCode,
        matchedQuestion: matched,
        contentSnippet: snippet,
        sanitizedSvg: null,
        previewDataUrl: null,
        status: "skipped_empty",
        statusLabel: "Skipped - Empty SVG",
      };
    }

    const sanitizedSvg = normalizeFigureSvg(entry.svg);
    if (!sanitizedSvg) {
      return {
        index,
        rawCode: displayCode,
        matchedQuestion: matched,
        contentSnippet: snippet,
        sanitizedSvg: null,
        previewDataUrl: null,
        status: "invalid_svg",
        statusLabel: "Invalid SVG",
      };
    }

    return {
      index,
      rawCode: displayCode,
      matchedQuestion: matched,
      contentSnippet: snippet,
      sanitizedSvg,
      previewDataUrl: svgToDataUrl(sanitizedSvg),
      status: "ready",
      statusLabel: "Ready",
    };
  });

  return {
    rows,
    parseError: null,
    ...(recoveredFromTruncatedJson ? { recoveredFromTruncatedJson: true } : {}),
  };
}

/** Deduplicates ready import rows by question id (last valid entry wins). */
export function collectReadyFigureUpdates(
  rows: readonly FigImportPreviewRow[],
): Array<{ id: string; figureSvg: string }> {
  const byId = new Map<string, string>();
  for (const row of rows) {
    if (row.status === "ready" && row.matchedQuestion && row.sanitizedSvg) {
      byId.set(row.matchedQuestion.id, row.sanitizedSvg);
    }
  }
  return Array.from(byId.entries()).map(([id, figureSvg]) => ({ id, figureSvg }));
}
