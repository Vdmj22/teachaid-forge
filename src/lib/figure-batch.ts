import { normalizeFigureSvg, svgToDataUrl } from "./figure-roundtrip";
import { formatQuestionCode, formatShortQuestionId, formatStaffQuestionId, needsFigureImage } from "./qbank";
import type { Question } from "./types";

/** Hard input ceiling to keep browser parsing instant and prevent memory exhaustion. */
export const MAX_FIG_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_FIG_IMPORT_CHARS = 1_500_000;
/** Hard cap on parsed items per import batch so preview rendering stays smooth. */
export const MAX_FIG_IMPORT_ITEMS = 200;
/** Hard cap per individual <svg>...</svg> block (60 KB). */
export const MAX_FIG_SVG_BYTES = 60 * 1024;
/** Upper bound for scanning a single malformed JSON object slice (linear-time safety). */
const MAX_OBJECT_SLICE_CHARS = 96 * 1024;
const MAX_SVG_OPEN_TAG_CHARS = 1024;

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
  truncatedItemCount?: number;
}

interface RawFigEntry {
  code: string;
  svg: string;
  oversizedSvg?: boolean;
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length * 2;
}

/**
 * Linear-time markdown code fence stripper (zero backtracking regexes).
 * Handles leading prose and unclosed trailing fences on truncated AI responses.
 */
function stripCodeFencesLinear(raw: string): string {
  const trimmed = raw.trim();
  const openIdx = trimmed.indexOf("```");
  if (openIdx === -1) return trimmed;

  const afterTicks = openIdx + 3;
  const firstNewline = trimmed.indexOf("\n", afterTicks);
  let bodyStart = afterTicks;
  if (firstNewline !== -1 && firstNewline - afterTicks <= 24) {
    const langTag = trimmed.slice(afterTicks, firstNewline).trim();
    if (/^[a-z0-9_-]*$/i.test(langTag)) {
      bodyStart = firstNewline + 1;
    }
  }

  const closeIdx = trimmed.indexOf("```", bodyStart);
  const inner = closeIdx !== -1 ? trimmed.slice(bodyStart, closeIdx) : trimmed.slice(bodyStart);
  return inner.trim();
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
 * Extracts a JSON string value immediately following a key (e.g. `"q_code"`) in O(sliceLen)
 * without regex backtracking.
 */
function extractJsonStringValueAfterKey(
  slice: string,
  keys: readonly string[],
): { found: boolean; value: string; rawEnd: number } {
  const lower = slice.toLowerCase();
  let bestPos = -1;
  let bestKeyLen = 0;

  for (const key of keys) {
    const token = `"${key.toLowerCase()}"`;
    const pos = lower.indexOf(token);
    if (pos !== -1 && (bestPos === -1 || pos < bestPos)) {
      bestPos = pos;
      bestKeyLen = token.length;
    }
  }

  if (bestPos === -1) return { found: false, value: "", rawEnd: -1 };

  let cursor = bestPos + bestKeyLen;
  while (cursor < slice.length && /\s/.test(slice[cursor]!)) cursor++;
  if (slice[cursor] !== ":") return { found: false, value: "", rawEnd: -1 };
  cursor++;
  while (cursor < slice.length && /\s/.test(slice[cursor]!)) cursor++;
  if (slice[cursor] !== '"') return { found: false, value: "", rawEnd: -1 };

  const valueStart = cursor + 1;
  let i = valueStart;
  while (i < slice.length) {
    const ch = slice[i]!;
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === '"') {
      const raw = slice.slice(valueStart, i);
      return {
        found: true,
        value: raw.includes("\\") ? unescapeJsonStringFragment(raw) : raw,
        rawEnd: i + 1,
      };
    }
    i++;
  }

  return { found: false, value: "", rawEnd: -1 };
}

/**
 * Fallback extractor for a single bounded object slice whose JSON is slightly malformed
 * (e.g. unescaped quotes inside `"svg": "<svg viewBox="0 0 100 100">...</svg>"`).
 * Runs in strictly linear time over the bounded slice.
 */
function extractEntryFromObjectSlice(slice: string): RawFigEntry | null {
  try {
    const parsed: unknown = JSON.parse(slice);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const rec = parsed as Record<string, unknown>;
      const code = String(rec["q_code"] ?? rec["qCode"] ?? rec["qid"] ?? rec["id"] ?? "").trim();
      const svg = String(rec["svg"] ?? rec["figure_svg"] ?? rec["figureSvg"] ?? "");
      if (!code) return null;
      return { code, svg, oversizedSvg: svg.length > MAX_FIG_SVG_BYTES };
    }
  } catch {
    // Fall through to linear string extraction inside this bounded object slice.
  }

  const codeMatch = extractJsonStringValueAfterKey(slice, ["q_code", "qCode", "qid", "id"]);
  const code = codeMatch.value.trim();
  if (!codeMatch.found || !code) return null;

  const lower = slice.toLowerCase();
  let svgKeyPos = -1;
  let svgKeyLen = 0;
  for (const k of ['"svg"', '"figure_svg"', '"figuresvg"']) {
    const pos = lower.indexOf(k);
    if (pos !== -1 && (svgKeyPos === -1 || pos < svgKeyPos)) {
      svgKeyPos = pos;
      svgKeyLen = k.length;
    }
  }
  if (svgKeyPos === -1) return null;

  let cursor = svgKeyPos + svgKeyLen;
  while (cursor < slice.length && /\s/.test(slice[cursor]!)) cursor++;
  if (slice[cursor] !== ":") return null;
  cursor++;
  while (cursor < slice.length && /\s/.test(slice[cursor]!)) cursor++;
  if (slice[cursor] !== '"') return null;

  // Check for empty string `"svg": ""` or whitespace-only `"svg": "   "`
  let emptyCursor = cursor + 1;
  while (emptyCursor < slice.length && /\s/.test(slice[emptyCursor]!)) emptyCursor++;
  if (slice[emptyCursor] === '"') {
    return { code, svg: "" };
  }

  // Locate complete `<svg ...>...</svg>` inside this bounded object slice using linear indexOf
  const svgStart = lower.indexOf("<svg", cursor + 1);
  if (svgStart === -1) return null;
  const svgClose = lower.indexOf("</svg>", svgStart);
  if (svgClose === -1) return null;

  const rawSvg = slice.slice(svgStart, svgClose + 6);
  if (rawSvg.length > MAX_FIG_SVG_BYTES) {
    return { code, svg: "", oversizedSvg: true };
  }
  const svg = rawSvg.includes("\\") ? unescapeJsonStringFragment(rawSvg) : rawSvg;
  return { code, svg, oversizedSvg: svg.length > MAX_FIG_SVG_BYTES };
}

/**
 * Pure linear-time O(N) recovery scanner for truncated or malformed JSON arrays.
 * Walks `{ ... }` object boundaries once (bounded per object and capped at MAX_FIG_IMPORT_ITEMS),
 * never using backtracking regexes or lookaheads.
 */
function extractCompletePairsFromMalformedJsonLinear(text: string): {
  entries: RawFigEntry[];
  truncatedItemCount: number;
} {
  const entries: RawFigEntry[] = [];
  let truncatedItemCount = 0;
  const len = text.length;
  let pos = 0;

  while (pos < len) {
    const objStart = text.indexOf("{", pos);
    if (objStart === -1) break;

    let depth = 0;
    let inString = false;
    let escaped = false;
    let objEnd = -1;
    const scanLimit = Math.min(len, objStart + MAX_OBJECT_SLICE_CHARS);

    for (let i = objStart; i < scanLimit; i++) {
      const ch = text[i]!;
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) {
          objEnd = i;
          break;
        }
      }
    }

    if (objEnd === -1) {
      // Unclosed/truncated trailing object or malformed quote inside slice:
      // Try finding the next object start or end of bounded slice.
      const nextObj = text.indexOf("{", objStart + 1);
      const boundedEnd = nextObj !== -1 && nextObj < scanLimit ? nextObj : scanLimit;
      const candidate = extractEntryFromObjectSlice(text.slice(objStart, boundedEnd));
      if (candidate) {
        if (entries.length < MAX_FIG_IMPORT_ITEMS) entries.push(candidate);
        else truncatedItemCount++;
      }
      pos = boundedEnd > objStart ? boundedEnd : objStart + 1;
      continue;
    }

    const slice = text.slice(objStart, objEnd + 1);
    const entry = extractEntryFromObjectSlice(slice);
    if (entry) {
      if (entries.length < MAX_FIG_IMPORT_ITEMS) entries.push(entry);
      else truncatedItemCount++;
    }
    pos = objEnd + 1;
  }

  return { entries, truncatedItemCount };
}

/**
 * Extracts `data-qid` / `data-qcode` / `data-q-code` / `data-question-id` from a bounded `<svg ...>` tag.
 */
function extractCodeFromSvgOpenTag(openTag: string): string {
  const lower = openTag.toLowerCase();
  const attrs = ["data-qid", "data-qcode", "data-q-code", "data-question-id"];
  for (const attr of attrs) {
    const idx = lower.indexOf(attr);
    if (idx === -1) continue;
    let cursor = idx + attr.length;
    while (cursor < openTag.length && /\s/.test(openTag[cursor]!)) cursor++;
    if (openTag[cursor] !== "=") continue;
    cursor++;
    while (cursor < openTag.length && /\s/.test(openTag[cursor]!)) cursor++;
    const quote = openTag[cursor];
    if (quote === '"' || quote === "'") {
      const end = openTag.indexOf(quote, cursor + 1);
      if (end !== -1) return openTag.slice(cursor + 1, end).trim();
    } else {
      let end = cursor;
      while (end < openTag.length && !/[\s>]/.test(openTag[end]!)) end++;
      return openTag.slice(cursor, end).trim();
    }
  }
  return "";
}

/**
 * Pure linear-time O(N) scanner for pasted raw `<svg data-qid="...">...</svg>` blocks.
 * Enforces MAX_FIG_IMPORT_ITEMS (200) and MAX_FIG_SVG_BYTES (60 KB per block).
 */
function extractRawSvgBlocksLinear(text: string): {
  entries: RawFigEntry[];
  truncatedItemCount: number;
} {
  const entries: RawFigEntry[] = [];
  let truncatedItemCount = 0;
  const lower = text.toLowerCase();
  let cursor = 0;

  while (cursor < text.length) {
    const start = lower.indexOf("<svg", cursor);
    if (start === -1) break;

    const afterSvg = text[start + 4];
    if (afterSvg && !/[\s>/]/.test(afterSvg)) {
      cursor = start + 4;
      continue;
    }

    const openEnd = text.indexOf(">", start);
    if (openEnd === -1) break;

    const closeStart = lower.indexOf("</svg>", openEnd + 1);
    if (closeStart === -1) break;

    const blockEnd = closeStart + 6;
    const openTag = text.slice(start, Math.min(openEnd + 1, start + MAX_SVG_OPEN_TAG_CHARS));
    const code = extractCodeFromSvgOpenTag(openTag);
    const blockLen = blockEnd - start;

    if (entries.length < MAX_FIG_IMPORT_ITEMS) {
      if (blockLen > MAX_FIG_SVG_BYTES) {
        entries.push({ code, svg: "", oversizedSvg: true });
      } else {
        entries.push({ code, svg: text.slice(start, blockEnd) });
      }
    } else {
      truncatedItemCount++;
    }

    cursor = blockEnd;
  }

  return { entries, truncatedItemCount };
}

function parseRawEntries(rawText: string): {
  entries: RawFigEntry[];
  error: string | null;
  recoveredFromTruncatedJson?: boolean;
  truncatedItemCount?: number;
} {
  const cleaned = stripCodeFencesLinear(rawText);
  if (!cleaned) return { entries: [], error: null };

  // Mode 1: JSON array / object / wrapped { items: [...] }
  const trimmedStart = cleaned.trimStart();
  const firstArr = trimmedStart.indexOf("[");
  const firstObj = trimmedStart.indexOf("{");
  let firstJson = -1;
  if (firstArr !== -1 && firstObj !== -1) firstJson = Math.min(firstArr, firstObj);
  else firstJson = Math.max(firstArr, firstObj);

  const looksLikeRawSvgFirst = trimmedStart.slice(0, 8).toLowerCase().startsWith("<svg");
  const jsonCandidate =
    !looksLikeRawSvgFirst && firstJson >= 0 ? trimmedStart.slice(firstJson) : cleaned;

  if (jsonCandidate.startsWith("[") || jsonCandidate.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(jsonCandidate);
      const list: unknown[] = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray((parsed as { items?: unknown }).items)
          ? (parsed as { items: unknown[] }).items
          : parsed && typeof parsed === "object"
            ? [parsed]
            : [];

      const truncatedItemCount = Math.max(0, list.length - MAX_FIG_IMPORT_ITEMS);
      const capped = list.slice(0, MAX_FIG_IMPORT_ITEMS);

      const entries: RawFigEntry[] = capped.map((item) => {
        if (!item || typeof item !== "object") return { code: "", svg: "" };
        const rec = item as Record<string, unknown>;
        const code = String(rec["q_code"] ?? rec["qCode"] ?? rec["qid"] ?? rec["id"] ?? "").trim();
        const svg = String(rec["svg"] ?? rec["figure_svg"] ?? rec["figureSvg"] ?? "");
        const oversizedSvg = svg.length > MAX_FIG_SVG_BYTES || utf8ByteLength(svg) > MAX_FIG_SVG_BYTES;
        return { code, svg: oversizedSvg ? "" : svg, oversizedSvg };
      });
      return {
        entries,
        error: null,
        ...(truncatedItemCount > 0 ? { truncatedItemCount } : {}),
      };
    } catch {
      // Truncated or slightly malformed JSON: linear-time object-slice recovery!
      const recovered = extractCompletePairsFromMalformedJsonLinear(jsonCandidate);
      if (recovered.entries.length > 0) {
        return {
          entries: recovered.entries,
          error: null,
          recoveredFromTruncatedJson: true,
          ...(recovered.truncatedItemCount > 0 ? { truncatedItemCount: recovered.truncatedItemCount } : {}),
        };
      }
      return {
        entries: [],
        error:
          'Could not parse JSON and no complete "q_code" + "<svg>...</svg>" pairs were found. Paste valid JSON or <svg data-qid="..."> blocks.',
      };
    }
  }

  // Mode 2: Raw <svg data-qid="EF-00142">...</svg> (or data-qcode / data-q-code) blocks
  const svgBlocks = extractRawSvgBlocksLinear(cleaned);
  if (svgBlocks.entries.length > 0) {
    return {
      entries: svgBlocks.entries,
      error: null,
      ...(svgBlocks.truncatedItemCount > 0 ? { truncatedItemCount: svgBlocks.truncatedItemCount } : {}),
    };
  }

  // Final attempt: text with prose wrapping partial JSON pairs
  const recovered = extractCompletePairsFromMalformedJsonLinear(cleaned);
  if (recovered.entries.length > 0) {
    return {
      entries: recovered.entries,
      error: null,
      recoveredFromTruncatedJson: true,
      ...(recovered.truncatedItemCount > 0 ? { truncatedItemCount: recovered.truncatedItemCount } : {}),
    };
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
    register(q.qCode, q, true);
    register(q.id, q, true);
  }
  for (const q of bank) {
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
 * Enforces strict input size (2 MB / 1.5M chars), item count (200), and per-SVG size (60 KB)
 * limits with linear-time parsing so malformed or large inputs can never freeze the browser.
 */
export function parseAndValidateFigImport(rawInput: string, bank: readonly Question[]): FigImportParseResult {
  if (!rawInput.trim()) return { rows: [], parseError: null };

  if (rawInput.length > MAX_FIG_IMPORT_CHARS || utf8ByteLength(rawInput) > MAX_FIG_IMPORT_BYTES) {
    return {
      rows: [],
      parseError:
        "Input exceeds the 2 MB / 1,500,000-character safety limit. Split your figures into smaller batches (up to 200 items) and try again.",
    };
  }

  const { entries, error, recoveredFromTruncatedJson, truncatedItemCount } = parseRawEntries(rawInput);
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

    if (entry.oversizedSvg) {
      return {
        index,
        rawCode: displayCode,
        matchedQuestion: matched,
        contentSnippet: `${snippet} (SVG exceeds 60 KB limit)`,
        sanitizedSvg: null,
        previewDataUrl: null,
        status: "invalid_svg",
        statusLabel: "Invalid SVG",
      };
    }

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

    if (entry.svg.length > MAX_FIG_SVG_BYTES || utf8ByteLength(entry.svg) > MAX_FIG_SVG_BYTES) {
      return {
        index,
        rawCode: displayCode,
        matchedQuestion: matched,
        contentSnippet: `${snippet} (SVG exceeds 60 KB limit)`,
        sanitizedSvg: null,
        previewDataUrl: null,
        status: "invalid_svg",
        statusLabel: "Invalid SVG",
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
    ...(truncatedItemCount && truncatedItemCount > 0 ? { truncatedItemCount } : {}),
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
