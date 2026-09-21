import type { Difficulty, Question, QuestionType } from "./types";
import { DIFFICULTIES } from "./types";

const TYPES: QuestionType[] = [
  "MCQ",
  "Assertion-Reasoning",
  "Short Answer",
  "Long Answer",
  "Case Study",
  "Fill in the Blanks",
  "True/False",
];

export type ImportedQuestion = Omit<Question, "id" | "createdAt">;

export function questionsToMarkdown(items: Question[]): string {
  const head = `# ExamForge Studio question export\n\n_${items.length} questions · exported ${new Date().toLocaleString()}_\n`;
  const body = items
    .map((q, i) => {
      const parts = [`### Q${i + 1}`, "", q.content.trim(), ""];
      if (q.options.length) {
        parts.push("**Options:**", ...q.options.map((o) => `- ${o}`), "");
      }
      if (q.figureDescription.trim()) {
        parts.push(`**Figure:** ${q.figureDescription.trim()}`, "");
      }
      if (q.solution?.trim()) {
        parts.push("**Solution:**", q.solution.trim(), "");
      }
      parts.push(
        `**Meta:** subject=${q.subject} | class=${q.classLevel} | board=${q.board} | year=${q.year} | chapter=${q.chapter} | marks=${q.marks} | difficulty=${q.difficulty} | type=${q.questionType}`,
      );
      return parts.join("\n");
    })
    .join("\n\n---\n\n");
  return `${head}\n${body}\n`;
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

export function markdownToQuestions(markdown: string): ImportedQuestion[] {
  const blocks = markdown
    .split(/^###\s+.*$/m)
    .slice(1)
    .map((b) => b.replace(/^\s*---\s*$/gm, "").trim())
    .filter(Boolean);

  return blocks.map((block) => {
    const lines = block.split("\n");
    const content: string[] = [];
    const options: string[] = [];
    const solution: string[] = [];
    let figure = "";
    let meta: Record<string, string> = {};
    let mode: "content" | "options" | "solution" = "content";

    for (const raw of lines) {
      const line = raw.trimEnd();
      if (/^\*\*Options:\*\*/i.test(line)) {
        mode = "options";
        continue;
      }
      if (/^\*\*Solution:\*\*/i.test(line)) {
        mode = "solution";
        const inline = line.replace(/^\*\*Solution:\*\*/i, "").trim();
        if (inline) solution.push(inline);
        continue;
      }
      if (/^\*\*Figure:\*\*/i.test(line)) {
        figure = line.replace(/^\*\*Figure:\*\*/i, "").trim();
        continue;
      }
      if (/^\*\*Meta:\*\*/i.test(line)) {
        meta = metaMap(line);
        mode = "content";
        continue;
      }
      if (mode === "options") {
        const opt = line.replace(/^\s*[-*]\s+/, "").trim();
        if (opt) options.push(opt);
        continue;
      }
      if (mode === "solution") {
        solution.push(line);
        continue;
      }
      content.push(line);
    }

    const difficulty = (DIFFICULTIES as string[]).includes(meta["difficulty"] ?? "")
      ? (meta["difficulty"] as Difficulty)
      : "Medium";
    const questionType = (TYPES as string[]).includes(meta["type"] ?? "")
      ? (meta["type"] as QuestionType)
      : "Short Answer";
    const marks = Number(meta["marks"]);

    return {
      content: content.join("\n").trim(),
      options,
      figureDescription: figure,
      subject: meta["subject"] || "Mathematics",
      classLevel: meta["class"] || "Class 10",
      board: meta["board"] || "CBSE",
      year: meta["year"] || "",
      chapter: meta["chapter"] || "",
      marks: Number.isFinite(marks) && marks > 0 ? marks : 1,
      difficulty,
      questionType,
      solution: solution.join("\n").trim() || undefined,
    } satisfies ImportedQuestion;
  }).filter((q) => q.content.length > 0);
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
