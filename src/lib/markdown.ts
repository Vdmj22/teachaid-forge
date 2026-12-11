import {
  boardList,
  DIFFICULTIES,
  formatBoardList,
  formatSourceList,
  type Difficulty,
  type Question,
  type QuestionType,
} from "./types";
import { chaptersFor, classList, formatClassList, matchChapter, type Chapter } from "./syllabus";

export const QUESTION_TYPES: QuestionType[] = [
  "MCQ",
  "Assertion-Reasoning",
  "Short Answer",
  "Long Answer",
  "Case Study",
  "Fill in the Blanks",
  "True/False",
];

export type ImportedQuestion = Omit<Question, "id" | "createdAt">;

/** A parsed question plus validation notes, shown in the import preview before saving. */
export interface ParsedQuestion extends ImportedQuestion {
  number: string;
  chapterNumber: number | null;
  issues: string[];
}

// ---------------- export ----------------

function metaLine(q: Question) {
  const pairs: [string, string | number | undefined][] = [
    ["board", q.board],
    ["class", q.classLevel],
    ["subject", q.subject],
    ["syllabus", q.syllabus],
    ["chapter", q.chapter],
    ["topic", q.topic],
    ["subtopic", q.subtopic],
    ["marks", q.marks],
    ["difficulty", q.difficulty],
    ["type", q.questionType],
    ["year", q.year],
    ["source", q.source],
    ["tags", q.tags?.join(", ")],
  ];
  return `**Meta:** ${pairs
    .filter(([, v]) => v !== undefined && String(v).trim() !== "")
    .map(([k, v]) => `${k}=${String(v).replace(/\|/g, "/")}`)
    .join(" | ")}`;
}

/** Exports questions grouped by chapter, with full metadata so the file re-imports losslessly. */
export function questionsToMarkdown(items: Question[]): string {
  const head = `# ExamForge Studio question export\n\n_${items.length} questions · exported ${new Date().toLocaleString()}_\n`;
  const groups = new Map<string, Question[]>();
  for (const q of items) {
    const k = q.chapter || "Uncategorised";
    groups.set(k, [...(groups.get(k) ?? []), q]);
  }
  let n = 0;
  const body = [...groups.entries()]
    .map(([chapter, qs]) => {
      const blocks = qs.map((q) => {
        n += 1;
        const parts = [`### Q${n}`, "", q.content.trim(), ""];
        if (q.options.length) parts.push("**Options:**", ...q.options.map((o) => `- ${o}`), "");
        if (q.figureDescription.trim()) parts.push(`**Figure:** ${q.figureDescription.trim()}`, "");
        if (q.answer?.trim()) parts.push(`**Answer:** ${q.answer.trim()}`, "");
        if (q.solution?.trim()) parts.push("**Solution:**", q.solution.trim(), "");
        parts.push(metaLine(q));
        return parts.join("\n");
      });
      return `## ${chapter}\n\n${blocks.join("\n\n---\n\n")}`;
    })
    .join("\n\n");
  return `${head}\n${body}\n`;
}

// ---------------- import ----------------

export interface ImportContext {
  board: string;
  classLevel: string;
  subject: string;
  source?: string | undefined;
  customChapters?: Chapter[];
}

function metaMap(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  line
    .replace(/^\*\*Meta:\*\*/i, "")
    .split("|")
    .forEach((pair) => {
      const [k, ...rest] = pair.split("=");
      if (!k || rest.length === 0) return;
      out[k.trim().toLowerCase()] = rest.join("=").trim();
    });
  return out;
}

const QUESTION_START =
  /^\s*(?:\*\*)?(?:Q(?:uestion)?\.?\s*(\d+[a-z]?)|(\d+)[.)])(?:\*\*)?[.):]?\s+(.*)$/i;
const OPTION_LINE = /^\s*(?:[-*]\s+)?\(?([a-dA-D])[).]\s+(.+)$/;
const MARKS_RE = /[[(]\s*(\d+)\s*(?:marks?|m)?\s*[\])]\s*$/i;
const MARKS_WORD_RE = /[[(]\s*(\d+)\s*marks?\s*[\])]/i;
const DIFF_RE = /[[(]\s*(easy|medium|hard|hots)\s*[\])]/i;
const YEAR_RE = /[[(]\s*((?:CBSE|ICSE|ISC|JEE|NEET|Board|SQP|Comptt)?[^[\]()]*?\b(?:19|20)\d{2}\b[^[\]()]*)\s*[\])]/i;
const KV_RE = /^\s*(?:\*\*)?(board|class|grade|subject|syllabus|session|chapter|topic|subtopic|year|source|book|exam|difficulty|type|marks)(?:\*\*)?\s*[:=]\s*(?:\*\*)?\s*(.+?)\s*$/i;

function inferType(content: string, options: string[], marks: number): QuestionType {
  if (/assertion/i.test(content) && /reason/i.test(content)) return "Assertion-Reasoning";
  if (options.length >= 2) return "MCQ";
  if (/_{3,}|\bfill in the blank/i.test(content)) return "Fill in the Blanks";
  if (/\btrue or false\b|\(true\/false\)/i.test(content)) return "True/False";
  if (/case study|read the (following|passage)/i.test(content) || marks === 4) return "Case Study";
  if (marks >= 5) return "Long Answer";
  return "Short Answer";
}

function pickType(v: string | undefined): QuestionType | undefined {
  if (!v) return undefined;
  return QUESTION_TYPES.find((t) => t.toLowerCase() === v.trim().toLowerCase());
}
function pickDiff(v: string | undefined): Difficulty | undefined {
  if (!v) return undefined;
  return DIFFICULTIES.find((d) => d.toLowerCase() === v.trim().toLowerCase());
}

interface Draft {
  number: string;
  lines: string[];
  options: string[];
  answer: string[];
  solution: string[];
  figure: string;
  meta: Record<string, string>;
  ctx: Record<string, string>;
  mode: "content" | "options" | "answer" | "solution";
}

/**
 * Parses either the ExamForge export format (### Q blocks with **Meta:**) or a free-form paper
 * with metadata lines, chapter headings and numbered questions. Never invents missing marks or
 * chapters — those become validation issues instead.
 */
export function parseMarkdown(markdown: string, context: ImportContext): ParsedQuestion[] {
  const text = markdown.replace(/\r\n/g, "\n");
  const ctx: Record<string, string> = {};
  const drafts: Draft[] = [];
  let current: Draft | null = null;

  // YAML front matter
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  let body = text;
  if (fm) {
    fm[1]!.split("\n").forEach((l) => {
      const m = l.match(/^\s*([a-z]+)\s*:\s*(.+)$/i);
      if (m) ctx[m[1]!.toLowerCase()] = m[2]!.replace(/^["']|["']$/g, "").trim();
    });
    body = text.slice(fm[0].length);
  }

  const start = (number: string, first: string) => {
    current = {
      number,
      lines: first ? [first] : [],
      options: [],
      answer: [],
      solution: [],
      figure: "",
      meta: {},
      ctx: { ...ctx },
      mode: "content",
    };
    drafts.push(current);
  };

  for (const raw of body.split("\n")) {
    const line = raw.trimEnd();
    const cur = current as Draft | null;

    if (/^\s*---\s*$/.test(line)) continue;

    // Headings carry context: board/class/subject, chapter, topic, or an export-format question.
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const title = h[2]!.trim();
      const q = title.match(/^Q(?:uestion)?\.?\s*(\d+[a-z]?)\b\s*[.):]?\s*(.*)$/i);
      if (q) {
        start(q[1]!, q[2] ?? "");
        continue;
      }
      current = null;
      const kv = title.match(KV_RE);
      if (kv) {
        setCtx(ctx, kv[1]!, kv[2]!);
        continue;
      }
      const ch = title.match(/^(?:chapter|ch\.?|unit)\s*(\d+)\s*[:.\-–]?\s*(.*)$/i);
      if (ch) {
        ctx["chapternumber"] = ch[1]!;
        ctx["chapter"] = ch[2]!.trim();
        delete ctx["topic"];
        delete ctx["subtopic"];
        continue;
      }
      const topic = title.match(/^(sub)?topic\s*[:\-–]\s*(.+)$/i);
      if (topic) {
        ctx[topic[1] ? "subtopic" : "topic"] = topic[2]!.trim();
        continue;
      }
      // Paper title like "Class 12 Mathematics (CBSE) 2024"
      const cls = title.match(/\bclass\s*(\d{1,2}|[ivx]+)\b/i);
      if (cls) ctx["class"] = cls[0];
      const board = title.match(/\b(CBSE|ICSE|ISC|State Board|CUET|JEE|NEET)\b/i);
      if (board) ctx["board"] = board[1]!;
      if (h[1]!.length >= 2 && !cls && !board && !/export/i.test(title)) {
        // A plain level-2+ heading is treated as a chapter name.
        ctx["chapter"] = title;
        delete ctx["chapternumber"];
        delete ctx["topic"];
      }
      continue;
    }

    if (/^\*\*Meta:\*\*/i.test(line)) {
      if (cur) {
        cur.meta = metaMap(line);
        cur.mode = "content";
      }
      continue;
    }
    if (/^\*\*Options:\*\*/i.test(line)) {
      if (cur) cur.mode = "options";
      continue;
    }
    const ans = line.match(/^\s*(?:\*\*)?(?:answer|ans|correct answer)\.?\s*[:-]\s*(?:\*\*)?\s*(.*)$/i);
    if (ans && cur) {
      cur.mode = "answer";
      if (ans[1]) cur.answer.push(ans[1]);
      continue;
    }
    const sol = line.match(/^\s*(?:\*\*)?(?:solution|explanation)\s*(?::\s*(?:\*\*)?|\*\*|$)\s*(.*)$/i);
    if (sol && cur) {
      cur.mode = "solution";
      if (sol[1]) cur.solution.push(sol[1]);
      continue;
    }
    const fig = line.match(/^\s*\*\*Figure:\*\*\s*(.*)$/i);
    if (fig && cur) {
      cur.figure = fig[1]!.trim();
      continue;
    }

    // Context lines outside a question (e.g. "Class: 12").
    const kv = line.match(KV_RE);
    if (kv && (!cur || cur.mode === "content") && !/^\s*\d/.test(line)) {
      if (cur && cur.lines.join("").trim()) {
        cur.meta[kv[1]!.toLowerCase() === "grade" ? "class" : kv[1]!.toLowerCase()] = kv[2]!;
      } else setCtx(ctx, kv[1]!, kv[2]!);
      continue;
    }

    const qs = line.match(QUESTION_START);
    if (qs && (!cur || cur.mode !== "solution")) {
      start(qs[1] ?? qs[2]!, qs[3]!);
      continue;
    }

    if (!cur) continue;
    if (cur.mode === "answer") {
      if (line.trim()) cur.answer.push(line);
      continue;
    }
    if (cur.mode === "solution") {
      cur.solution.push(line);
      continue;
    }
    if (cur.mode === "options") {
      const opt = line.replace(/^\s*[-*]\s+/, "").trim();
      if (opt) cur.options.push(opt);
      continue;
    }
    const opt = line.match(OPTION_LINE);
    if (opt) {
      cur.options.push(`(${opt[1]!.toLowerCase()}) ${opt[2]!.trim()}`);
      continue;
    }
    cur.lines.push(line);
  }

  return drafts.map((d) => finalise(d, context)).filter((q) => q.content.length > 0);
}

function setCtx(ctx: Record<string, string>, key: string, value: string) {
  const k = key.toLowerCase();
  const map: Record<string, string> = { grade: "class", session: "syllabus", exam: "board", book: "source" };
  ctx[map[k] ?? k] = value.trim();
  if (k === "chapter") {
    const m = value.match(/^(?:chapter|ch\.?)?\s*(\d+)\s*[:.\-–]\s*(.+)$/i);
    if (m) {
      ctx["chapternumber"] = m[1]!;
      ctx["chapter"] = m[2]!.trim();
    } else delete ctx["chapternumber"];
  }
}

function finalise(d: Draft, context: ImportContext): ParsedQuestion {
  const m = { ...d.ctx, ...d.meta };
  const issues: string[] = [];
  let content = d.lines.join("\n").trim();

  let marks = Number(m["marks"]);
  const inline = content.match(MARKS_RE) ?? content.match(MARKS_WORD_RE);
  if (!(marks > 0) && inline) marks = Number(inline[1]);
  if (inline) content = content.replace(inline[0], "").trim();
  if (!(marks > 0)) {
    marks = 0;
    issues.push("Missing marks");
  }

  let difficulty = pickDiff(m["difficulty"]);
  const dm = content.match(DIFF_RE);
  if (dm) {
    difficulty ??= pickDiff(dm[1]);
    content = content.replace(dm[0], "").trim();
  }
  let year = m["year"] ?? "";
  let source = m["source"] ?? m["book"] ?? "";
  const ym = content.match(YEAR_RE);
  if (ym) {
    year ||= ym[1]!.match(/(?:19|20)\d{2}/)![0];
    source ||= ym[1]!.trim();
    content = content.replace(ym[0], "").trim();
  }
  const resolvedSource = formatSourceList([source || context.source]) || undefined;

  const board = formatBoardList(boardList(m["board"] ?? "")) || context.board;
  const classLevel = formatClassList(classList(m["class"] ?? "")) || context.classLevel;
  const subject =
    (m["subject"] && matchSubject(m["subject"])) || context.subject;
  const chapterName = m["chapter"] ?? "";
  const chapterNumber = m["chapternumber"] ? Number(m["chapternumber"]) : null;

  if (!board) issues.push("Missing board");
  if (!classLevel) issues.push("Missing class");
  if (!subject) issues.push("Missing subject");

  const list = chaptersFor(board || "All", classLevel, subject, context.customChapters);
  let chapter = chapterName;
  let chapterKey: string | undefined;
  if (!chapterName && !chapterNumber) issues.push("Missing chapter");
  else if (list.length === 0) issues.push("No syllabus configured for this class/subject");
  else {
    const hit = matchChapter(chapterName, chapterNumber, list);
    if (hit) {
      chapter = hit.name;
      chapterKey = hit.key;
    } else issues.push(`Unknown chapter “${chapterName || chapterNumber}”`);
  }

  const answer = d.answer.join("\n").trim() || undefined;
  const solution = d.solution.join("\n").trim() || undefined;
  const questionType = pickType(m["type"]) ?? inferType(content, d.options, marks);

  return {
    number: d.number,
    chapterNumber,
    issues,
    content,
    options: d.options,
    figureDescription: d.figure,
    subject,
    classLevel,
    board,
    year,
    chapter,
    chapterKey,
    topic: m["topic"] || undefined,
    subtopic: m["subtopic"] || undefined,
    source: resolvedSource,
    syllabus: m["syllabus"] || undefined,
    tags: m["tags"] ? m["tags"].split(",").map((t) => t.trim()).filter(Boolean) : undefined,
    marks,
    difficulty: difficulty ?? "Medium",
    questionType,
    answer,
    solution,
  };
}

const SUBJECT_ALIASES: Record<string, string> = {
  maths: "Mathematics",
  math: "Mathematics",
  mathematics: "Mathematics",
  "applied maths": "Applied Mathematics",
  "applied mathematics": "Applied Mathematics",
  "applied math": "Applied Mathematics",
  physics: "Physics",
  chemistry: "Chemistry",
  biology: "Biology",
  science: "Science",
  english: "English",
};
export function matchSubject(v: string) {
  const k = v.trim().toLowerCase().replace(/\s*\(.*\)$/, "");
  return SUBJECT_ALIASES[k] ?? v.trim();
}

/** Back-compat helper: parse with no outside context. */
export function markdownToQuestions(markdown: string): ImportedQuestion[] {
  return parseMarkdown(markdown, { board: "CBSE", classLevel: "", subject: "" }).map(
    ({ number: _n, chapterNumber: _c, issues: _i, ...q }) => q,
  );
}

export function downloadTextFile(name: string, text: string, mime = "text/markdown") {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
