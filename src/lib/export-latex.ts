import { buildCompactAnswerKeyEntries } from "./answer-key-policy";
import { formatMcqOption } from "./qbank";
import { SECTION_BANNER, SECTION_KEYS, SECTION_META, type PaperConfig, type Question, type SectionKey } from "./types";

export interface LatexPaperInput {
  config: PaperConfig;
  sectionQuestions: Record<SectionKey, Question[]>;
  answerKey?: boolean;
  includeAnswerKeyAtEnd?: boolean;
  includeFigurePlaceholders?: boolean;
}

export interface LatexPaperOutput {
  fileName: string;
  source: string;
}

const UNICODE_MATH_MAP: Record<string, string> = {
  "×": "\\times ",
  "÷": "\\div ",
  "±": "\\pm ",
  "∓": "\\mp ",
  "≤": "\\le ",
  "≥": "\\ge ",
  "≠": "\\ne ",
  "≈": "\\approx ",
  "≡": "\\equiv ",
  "∞": "\\infty ",
  "π": "\\pi ",
  "θ": "\\theta ",
  "α": "\\alpha ",
  "β": "\\beta ",
  "γ": "\\gamma ",
  "δ": "\\delta ",
  "Δ": "\\Delta ",
  "λ": "\\lambda ",
  "μ": "\\mu ",
  "σ": "\\sigma ",
  "Σ": "\\Sigma ",
  "ω": "\\omega ",
  "Ω": "\\Omega ",
  "φ": "\\phi ",
  "°": "^\\circ ",
  "∠": "\\angle ",
  "△": "\\triangle ",
  "⊥": "\\perp ",
  "∥": "\\parallel ",
  "√": "\\sqrt{}",
  "∈": "\\in ",
  "∉": "\\notin ",
  "⊂": "\\subset ",
  "⊆": "\\subseteq ",
  "∪": "\\cup ",
  "∩": "\\cap ",
  "→": "\\to ",
  "⇒": "\\Rightarrow ",
  "⇔": "\\Leftrightarrow ",
  "∴": "\\therefore ",
  "∵": "\\because ",
  "²": "^2",
  "³": "^3",
  "¹": "^1",
  "⁰": "^0",
  "−": "-",
};

const UNICODE_TEXT_MAP: Record<string, string> = {
  "–": "--",
  "—": "---",
  "‘": "`",
  "’": "'",
  "“": "``",
  "”": "''",
  "…": "\\ldots{}",
  " ": "~",
  "½": "$\\tfrac{1}{2}$",
  "¼": "$\\tfrac{1}{4}$",
  "¾": "$\\tfrac{3}{4}$",
  "°": "$^\\circ$",
  "×": "$\\times$",
  "÷": "$\\div$",
  "±": "$\\pm$",
  "≤": "$\\le$",
  "≥": "$\\ge$",
  "≠": "$\\ne$",
  "≈": "$\\approx$",
  "∞": "$\\infty$",
  "π": "$\\pi$",
  "θ": "$\\theta$",
  "α": "$\\alpha$",
  "β": "$\\beta$",
  "γ": "$\\gamma$",
  "Δ": "$\\Delta$",
  "∠": "$\\angle$",
  "△": "$\\triangle$",
  "⊥": "$\\perp$",
  "∥": "$\\parallel$",
  "→": "$\\to$",
  "⇒": "$\\Rightarrow$",
  "∴": "$\\therefore$",
  "∵": "$\\because$",
  "²": "$^2$",
  "³": "$^3$",
  "−": "$-$",
};

/** Escapes plain text for LaTeX prose while converting common Unicode symbols safely. */
export function escapeLatexProse(raw: string): string {
  let out = "";
  for (const ch of raw) {
    switch (ch) {
      case "\\":
        out += "\\textbackslash{}";
        break;
      case "{":
        out += "\\{";
        break;
      case "}":
        out += "\\}";
        break;
      case "&":
        out += "\\&";
        break;
      case "%":
        out += "\\%";
        break;
      case "#":
        out += "\\#";
        break;
      case "_":
        out += "\\_";
        break;
      case "$":
        out += "\\$";
        break;
      case "~":
        out += "\\textasciitilde{}";
        break;
      case "^":
        out += "\\textasciicircum{}";
        break;
      default:
        out += UNICODE_TEXT_MAP[ch] ?? ch;
    }
  }
  return out;
}

function normalizeMathContent(mathBody: string): string {
  let out = "";
  for (const ch of mathBody) {
    out += UNICODE_MATH_MAP[ch] ?? ch;
  }
  return out;
}

function formatProseWithMarkdown(prose: string): string {
  // Handle simple **bold** and *italic* spans inside prose segments before escaping.
  const tokenRe = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  let result = "";
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(prose)) !== null) {
    if (match.index > last) {
      result += escapeLatexProse(prose.slice(last, match.index));
    }
    const token = match[0]!;
    if (token.startsWith("**")) {
      result += `\\textbf{${escapeLatexProse(token.slice(2, -2))}}`;
    } else {
      result += `\\textit{${escapeLatexProse(token.slice(1, -1))}}`;
    }
    last = match.index + token.length;
  }
  if (last < prose.length) {
    result += escapeLatexProse(prose.slice(last));
  }
  return result;
}

/**
 * Converts mixed question/solution text (containing $...$, $$...$$, \(...\), \[...\] math
 * and plain prose) into clean, pdflatex-safe LaTeX source code.
 */
export function formatLatexText(input: string): string {
  const cleaned = input
    .replace(/\r\n?/g, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .trim();
  if (!cleaned) return "";

  const mathRe = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$\\])+\$)/g;
  let out = "";
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = mathRe.exec(cleaned)) !== null) {
    if (match.index > last) {
      out += formatProseWithMarkdown(cleaned.slice(last, match.index));
    }
    const seg = match[0]!;
    if (seg.startsWith("$$")) {
      out += `\\[\n${normalizeMathContent(seg.slice(2, -2).trim())}\n\\]`;
    } else if (seg.startsWith("\\[")) {
      out += `\\[\n${normalizeMathContent(seg.slice(2, -2).trim())}\n\\]`;
    } else if (seg.startsWith("\\(")) {
      out += `$${normalizeMathContent(seg.slice(2, -2))}$`;
    } else {
      out += `$${normalizeMathContent(seg.slice(1, -1))}$`;
    }
    last = match.index + seg.length;
  }

  if (last < cleaned.length) {
    out += formatProseWithMarkdown(cleaned.slice(last));
  }

  // Convert explicit single line breaks to LaTeX line breaks while keeping paragraph breaks clean.
  return out
    .split(/\n{2,}/)
    .map((para) =>
      para
        .split("\n")
        .map((line) => line.trimEnd())
        .filter((line) => line.length > 0)
        .join(" \\\\\n"),
    )
    .join("\n\n");
}

function renderMcqOptions(options: string[]): string {
  const formatted = options.map((opt, idx) => formatMcqOption(opt, idx));
  if (!formatted.length) return "";

  const longest = Math.max(0, ...formatted.map((o) => o.length));
  const cols = longest <= 20 ? 4 : longest <= 46 ? 2 : 1;

  if (cols === 1) {
    const items = formatted.map((o) => `  \\item[] ${formatLatexText(o)}`).join("\n");
    return `\\begin{itemize}[leftmargin=1.4em, itemsep=2pt, topsep=4pt, parsep=0pt]\n${items}\n\\end{itemize}`;
  }

  const colSpec = Array.from({ length: cols }, () => "X").join(" ");
  const rows: string[] = [];
  for (let i = 0; i < formatted.length; i += cols) {
    const cells = Array.from({ length: cols }, (_, c) => {
      const val = formatted[i + c];
      return val ? formatLatexText(val) : "";
    });
    rows.push(`  ${cells.join(" & ")} \\\\`);
  }
  return [
    "\\par\\vspace{4pt}\\noindent",
    `\\begin{tabularx}{\\linewidth}{@{} ${colSpec} @{}}`,
    ...rows,
    "\\end{tabularx}",
  ].join("\n");
}

function fontPreamble(fontFamily: PaperConfig["fontFamily"]): string[] {
  if (fontFamily === "sans") {
    return [
      "\\usepackage[scaled=0.95]{helvet}",
      "\\renewcommand{\\familydefault}{\\sfdefault}",
    ];
  }
  if (fontFamily === "cambria") {
    return ["\\usepackage{mathpazo}"];
  }
  return ["\\usepackage{newtxtext,newtxmath}"];
}

function documentFontSize(fontSize: PaperConfig["fontSize"]): string {
  if (fontSize === "compact") return "10pt";
  if (fontSize === "large") return "12pt";
  return "11pt";
}

function pageMarginValue(margin: PaperConfig["pageMargin"]): string {
  if (margin === "compact") return "0.6in";
  if (margin === "wide") return "1.05in";
  return "0.8in";
}

function safeFileSlug(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "exam-paper";
}

/**
 * Generates clean, self-contained, pdflatex/Overleaf-ready LaTeX source code
 * for either the Question Paper or the Answer Key & Marking Scheme.
 */
export function buildPaperLatex({
  config,
  sectionQuestions,
  answerKey = false,
  includeAnswerKeyAtEnd,
  includeFigurePlaceholders = true,
}: LatexPaperInput): LatexPaperOutput {
  const appendCompactKey = !answerKey && (includeAnswerKeyAtEnd ?? Boolean(config.includeAnswerKeyAtEnd));
  const showSections = config.showSections ?? true;
  const showMarks = config.showMarks ?? true;
  const showTime = config.showTime ?? true;
  const showYearTag = config.showYearTag ?? false;
  const showRollNo = config.showRollNo ?? true;
  const showPageNumbers = config.showPageNumbers ?? true;
  const template = config.template ?? "cbse";
  const margin = pageMarginValue(config.pageMargin);
  const ptSize = documentFontSize(config.fontSize);

  const activeSections = SECTION_KEYS.filter((k) => sectionQuestions[k].length > 0);
  const titleText = config.examTitle.trim() || "Examination Paper";
  const schoolText = config.school.trim();
  const watermarkText = config.watermark.trim();
  const footerText = config.footerText?.trim() ?? "";

  const lines: string[] = [
    "% Generated by ExamForge Studio — Mathematics by Ved Sir",
    "% Compile with pdflatex (Overleaf / TeX Live / MiKTeX)",
    `\\documentclass[a4paper,${ptSize}]{article}`,
    "",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage[utf8]{inputenc}",
    `\\usepackage[margin=${margin}]{geometry}`,
    "\\usepackage{amsmath,amssymb}",
    "\\usepackage{enumitem}",
    "\\usepackage{tabularx}",
    "\\usepackage{graphicx}",
    "\\usepackage{xcolor}",
    "\\usepackage{fancyhdr}",
    ...fontPreamble(config.fontFamily),
  ];

  if (watermarkText) {
    lines.push(
      "\\usepackage{draftwatermark}",
      `\\SetWatermarkText{${escapeLatexProse(watermarkText)}}`,
      "\\SetWatermarkScale{0.65}",
      "\\SetWatermarkColor[gray]{0.9}",
    );
  }

  lines.push(
    "",
    "\\setlength{\\parindent}{0pt}",
    "\\setlength{\\parskip}{4pt}",
    "\\pagestyle{fancy}",
    "\\fancyhf{}",
    "\\renewcommand{\\headrulewidth}{0pt}",
  );

  if (footerText || showPageNumbers) {
    lines.push("\\renewcommand{\\footrulewidth}{0.4pt}");
    if (footerText) {
      lines.push(`\\lfoot{\\footnotesize ${escapeLatexProse(footerText)}}`);
    }
    if (showPageNumbers) {
      lines.push("\\rfoot{\\footnotesize Page \\thepage}");
    }
  } else {
    lines.push("\\renewcommand{\\footrulewidth}{0pt}");
  }

  lines.push(
    "",
    "\\newcommand{\\qmarks}[1]{\\hfill\\textbf{[#1]}}",
    "",
    "\\begin{document}",
    "",
  );

  // Top bar: Roll No. & Q.P. Code (CBSE template)
  if (!answerKey && template === "cbse" && (showRollNo || config.qpCode?.trim())) {
    const left = showRollNo
      ? "\\textbf{Roll No.:} \\rule{3.2cm}{0.4pt}"
      : "";
    const right = config.qpCode?.trim()
      ? `\\textbf{Q.P. Code: ${escapeLatexProse(config.qpCode.trim())}}`
      : "";
    lines.push(
      `\\noindent ${left}${left && right ? " \\hfill " : ""}${right}`,
      "\\vspace{6pt}",
      "",
    );
  }

  // Title block
  lines.push("\\begin{center}");
  if (schoolText) {
    lines.push(`  {\\Large\\bfseries ${escapeLatexProse(schoolText)}} \\\\[4pt]`);
  }
  const headingSuffix = answerKey ? " — Answer Key \\& Marking Scheme" : "";
  lines.push(`  {\\large\\bfseries ${escapeLatexProse(titleText)}${headingSuffix}}`);
  if (config.academicYear?.trim()) {
    lines.push(`  \\\\[2pt] {\\small Session: ${escapeLatexProse(config.academicYear.trim())}}`);
  }
  const subParts = [config.classLevel.trim(), config.subject.trim(), config.board?.trim()].filter(
    (part): part is string => Boolean(part),
  );
  if (subParts.length) {
    lines.push(`  \\\\[3pt] {\\normalsize\\bfseries ${subParts.map(escapeLatexProse).join(" \\textperiodcentered\\ ")}}`);
  }
  lines.push("\\end{center}", "");

  // Time & Marks bar
  const leftMeta = showTime && config.time.trim() ? `\\textbf{Time Allowed:} ${escapeLatexProse(config.time.trim())}` : "";
  const rightMeta = showMarks && config.maxMarks.trim() ? `\\textbf{Maximum Marks:} ${escapeLatexProse(config.maxMarks.trim())}` : "";
  if (leftMeta || rightMeta) {
    lines.push(
      `\\noindent ${leftMeta}${leftMeta && rightMeta ? " \\hfill " : ""}${rightMeta}`,
      "\\vspace{3pt}",
    );
  }
  lines.push("\\noindent\\rule{\\linewidth}{0.8pt}", "\\vspace{6pt}", "");

  // General instructions (question paper only)
  if (!answerKey && config.instructions.trim()) {
    const instrLines = config.instructions
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (instrLines.length) {
      lines.push(
        "\\textbf{General Instructions:}",
        "\\begin{itemize}[leftmargin=1.4em, itemsep=2pt, topsep=3pt]",
        ...instrLines.map((l) => `  \\item ${formatLatexText(l.replace(/^\d+[.)]\s*/, ""))}`),
        "\\end{itemize}",
        "\\noindent\\rule{\\linewidth}{0.4pt}",
        "\\vspace{6pt}",
        "",
      );
    }
  }

  // Sections & Questions
  let questionNumber = 0;
  for (const key of activeSections) {
    const qs = sectionQuestions[key];
    if (showSections) {
      const meta = SECTION_META[key];
      lines.push(
        "\\begin{center}",
        `  \\textbf{\\large ${escapeLatexProse(meta.title.toUpperCase())}}`,
        ...(showMarks ? [`  \\\\[2pt] {\\footnotesize\\itshape ${escapeLatexProse(SECTION_BANNER[key])}}`] : []),
        "\\end{center}",
        "\\vspace{2pt}",
      );
    }

    lines.push(
      `\\begin{enumerate}[label=\\textbf{\\arabic*.}, leftmargin=2.2em, itemsep=8pt, start=${questionNumber + 1}]`,
    );

    for (const q of qs) {
      questionNumber += 1;
      const body = formatLatexText(q.content);
      const yearBadge = showYearTag && q.year.trim() ? ` \\textit{[${escapeLatexProse(q.year.trim())}]}` : "";
      const marksTag = showMarks ? ` \\qmarks{${q.marks}}` : "";
      lines.push(`  \\item ${body}${yearBadge}${marksTag}`);

      if (q.options.length > 0) {
        lines.push(renderMcqOptions(q.options));
      }

      const hasFigure = Boolean(q.figureSvg?.trim() || q.diagramDataUrl || q.hasDiagram || q.figureDescription.trim());
      if (includeFigurePlaceholders && hasFigure) {
        const figName = `figure-q${questionNumber}.png`;
        const figNote = q.figureDescription.trim() || "Attach question diagram here";
        lines.push(
          `  % Figure for Q${questionNumber}: ${figNote.replace(/\r?\n/g, " ")}`,
          "  \\begin{center}",
          `    % \\includegraphics[width=0.45\\linewidth]{${figName}}`,
          `    \\fbox{\\parbox{0.68\\linewidth}{\\centering\\footnotesize\\color{gray}\\textbf{[Figure Q${questionNumber}]} ${escapeLatexProse(figNote)}}}`,
          "  \\end{center}",
        );
      }

      if (answerKey) {
        const ans = q.answer?.trim();
        const sol = q.solution?.trim();
        lines.push("  \\par\\vspace{4pt}");
        if (ans) {
          lines.push(`  \\textbf{Answer:} ${formatLatexText(ans)}`);
        }
        if (sol) {
          lines.push(
            ans ? "  \\\\[3pt]" : "",
            `  \\textbf{Solution:} ${formatLatexText(sol)}`,
          );
        }
        if (!ans && !sol) {
          lines.push("  \\textit{\\color{gray}Solution not added yet.}");
        }
      }
    }

    lines.push("\\end{enumerate}", "");
  }

  // Compact final-page "Answer Key" block (Q# + final answer only — strips step-by-step solutions)
  if (appendCompactKey) {
    const entries = buildCompactAnswerKeyEntries(sectionQuestions);
    if (entries.length > 0) {
      const longest = Math.max(0, ...entries.map((e) => e.answer.length));
      const cols = longest <= 18 ? 4 : longest <= 38 ? 3 : 2;
      const colSpec = Array.from({ length: cols }, () => "X").join(" | ");
      const rows: string[] = [];
      for (let i = 0; i < entries.length; i += cols) {
        const cells = Array.from({ length: cols }, (_, c) => {
          const item = entries[i + c];
          return item ? `\\textbf{${item.number}.} ${formatLatexText(item.answer)}` : "";
        });
        rows.push(`  ${cells.join(" & ")} \\\\ \\hline`);
      }
      lines.push(
        "\\newpage",
        "\\begin{center}",
        "  {\\large\\bfseries ANSWER KEY}",
        "\\end{center}",
        "\\vspace{6pt}",
        "\\noindent",
        `\\begin{tabularx}{\\linewidth}{| ${colSpec} |}`,
        "  \\hline",
        ...rows,
        "\\end{tabularx}",
        "",
      );
    }
  }

  lines.push("\\end{document}", "");

  const suffix = answerKey ? "-answer-key" : "";
  return {
    fileName: `${safeFileSlug(titleText)}${suffix}.tex`,
    source: lines.filter((line) => line !== undefined).join("\n"),
  };
}
