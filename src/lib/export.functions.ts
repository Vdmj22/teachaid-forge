import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { mixedToPlain } from "./latex-unicode";

const DocxInput = z.object({
  title: z.string(),
  school: z.string(),
  subject: z.string().optional().default(""),
  classLevel: z.string().optional().default(""),
  time: z.string().optional().default(""),
  maxMarks: z.string().optional().default(""),
  answerKey: z.boolean().optional().default(false),
  showSections: z.boolean().optional().default(true),
  showMarks: z.boolean().optional().default(true),
  showTime: z.boolean().optional().default(true),
  fontFamily: z.enum(["cambria", "times", "sans"]).optional().default("times"),
  fontSize: z.enum(["compact", "standard", "large"]).optional().default("standard"),
  pageMargin: z.enum(["compact", "standard", "wide"]).optional().default("standard"),
  template: z.enum(["cbse", "clean"]).optional().default("cbse"),
  academicYear: z.string().optional().default(""),
  qpCode: z.string().optional().default(""),
  showRollNo: z.boolean().optional().default(true),
  showPageNumbers: z.boolean().optional().default(true),
  footerText: z.string().optional().default(""),
  instructions: z.string(),
  sections: z.array(
    z.object({
      heading: z.string(),
      questions: z.array(
        z.object({
          number: z.number(),
          content: z.string(),
          marks: z.number(),
          diagramDataUrl: z.string().optional(),
          answer: z.string().optional().default(""),
          solution: z.string().optional().default(""),
        }),
      ),
    }),
  ),
});

export const exportDocx = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => DocxInput.parse(input))
  .handler(async ({ data }) => {
    const d = await import("docx");
    const { Document, Packer, Paragraph, TextRun, AlignmentType, ImageRun, TabStopType, Footer, PageNumber, Table, TableRow, TableCell, WidthType, BorderStyle, VerticalAlign } = d;
    const font = { cambria: "Cambria", times: "Times New Roman", sans: "Arial" }[data.fontFamily];
    const size = { compact: 22, standard: 24, large: 26 }[data.fontSize]; // half-points (12pt standard, like board papers)
    const marginTw = Math.round({ compact: 10, standard: 12.7, wide: 20 }[data.pageMargin] * 56.7);
    const width = 11906 - marginTw * 2;
    const NO_COL = 620;
    const MARK_COL = 700;
    const BODY_COL = width - NO_COL - MARK_COL;
    const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
    const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
    const cellNoBorders = { top: none, bottom: none, left: none, right: none };
    const optTabs = [0, 2400, 4800, 7200].map((p) => ({ type: TabStopType.LEFT, position: Math.min(p, BODY_COL - 600) }));

    const center = (text: string, sz: number, bold = true) =>
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 40 }, children: [new TextRun({ text, bold, size: sz })] });
    const cell = (children: InstanceType<typeof Paragraph>[], w: number, extra: Record<string, unknown> = {}) =>
      new TableCell({ children, width: { size: w, type: WidthType.DXA }, borders: cellNoBorders, ...extra });

    const top: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [];
    if (data.school) top.push(center(data.school.toUpperCase(), 32));
    top.push(center(`${data.title.toUpperCase()}${data.academicYear ? ` (${data.academicYear})` : ""}${data.answerKey ? " — MARKING SCHEME" : ""}`, 30));
    if (data.classLevel) top.push(center(`CLASS – ${data.classLevel.replace(/^class\s*/i, "").toUpperCase()}`, 28));
    if (data.subject) top.push(center(`SUBJECT – ${data.subject.toUpperCase()}${data.qpCode ? `  ${data.qpCode}` : ""}`, 28));

    // Board-style metadata box: left = questions / marks / time, right = roll no / date.
    const totalQ = data.sections.reduce((n, s) => n + s.questions.length, 0);
    const half = Math.round(width / 2);
    const metaRows: [string, string][] = [
      [`No. of Questions: ${totalQ}`, data.showRollNo && !data.answerKey ? "Roll No: ____________" : ""],
      [data.showMarks && data.maxMarks ? `Max. Marks: ${data.maxMarks}` : "", "Date: ____________"],
      [data.showTime && data.time ? `Time: ${data.time}` : "", ""],
    ];
    top.push(
      new Table({
        width: { size: width, type: WidthType.DXA },
        columnWidths: [half, width - half],
        borders: noBorders,
        rows: metaRows
          .filter(([a, b]) => a || b)
          .map(([a, b]) =>
            new TableRow({
              children: [
                cell([new Paragraph({ children: [new TextRun({ text: a, bold: true })] })], half),
                cell([new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: b, bold: true })] })], width - half),
              ],
            }),
          ),
      }),
      new Paragraph({
        spacing: { after: 80 },
        border: { bottom: { style: BorderStyle.DOUBLE, size: 6, color: "000000", space: 1 } },
        children: [],
      }),
    );

    if (!data.answerKey && data.instructions.trim()) {
      top.push(new Paragraph({ spacing: { before: 60 }, children: [new TextRun({ text: "General Instructions :", bold: true })] }));
      data.instructions
        .split("\n")
        .filter((l) => l.trim())
        .forEach((line) =>
          top.push(new Paragraph({ indent: { left: 360 }, spacing: { after: 20 }, children: [new TextRun({ text: mixedToPlain(line) })] })),
        );
    }

    // All questions live in one borderless 3-column grid so marks stay locked to the right edge.
    const rows: InstanceType<typeof TableRow>[] = [];
    for (const section of data.sections) {
      if (data.showSections)
        rows.push(
          new TableRow({
            children: [
              cell(
                [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200, after: 120 }, children: [new TextRun({ text: section.heading, bold: true })] })],
                width,
                { columnSpan: 3 },
              ),
            ],
          }),
        );
      for (const q of section.questions) {
        const lines = mixedToPlain(q.content).split("\n");
        const body: InstanceType<typeof Paragraph>[] = [new Paragraph({ spacing: { after: 20 }, alignment: AlignmentType.JUSTIFIED, children: [new TextRun({ text: lines[0] ?? "" })] })];
        lines.slice(1).forEach((line) => {
          const cells = line.split("\t\t");
          const isOpt = cells.length > 1 || /^\([a-dA-D]\)/.test(line.trim());
          body.push(
            new Paragraph({
              spacing: { after: 0 },
              tabStops: isOpt ? (cells.length >= 4 ? optTabs : [optTabs[0]!, { type: TabStopType.LEFT, position: Math.round(BODY_COL / 2) }]) : [],
              children: [new TextRun({ text: isOpt ? cells.join("\t") : line })],
            }),
          );
        });
        if (q.diagramDataUrl) {
          const match = q.diagramDataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/);
          if (match?.[2]) {
            const binary = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
            body.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new ImageRun({ data: binary, transformation: { width: 300, height: 200 }, type: match[1] === "png" ? "png" : "jpg" })],
              }),
            );
          }
        }
        if (data.answerKey) {
          const sol = (q.solution || q.answer || "").trim();
          if (sol) {
            mixedToPlain(sol)
              .split("\n")
              .filter((l) => l.trim())
              .forEach((l, i) =>
                body.push(
                  new Paragraph({
                    spacing: { before: i === 0 ? 60 : 0, after: 0 },
                    indent: { left: 240 },
                    children: [...(i === 0 ? [new TextRun({ text: "Ans. ", bold: true })] : []), new TextRun({ text: l })],
                  }),
                ),
              );
          } else {
            body.push(new Paragraph({ indent: { left: 240 }, children: [new TextRun({ text: "Ans. —", italics: true })] }));
          }
        }
        rows.push(
          new TableRow({
            cantSplit: false,
            children: [
              cell([new Paragraph({ spacing: { before: 80 }, children: [new TextRun({ text: `${q.number}.`, bold: true })] })], NO_COL),
              cell(body.map((b, i) => (i === 0 ? new Paragraph({ spacing: { before: 80, after: 20 }, alignment: AlignmentType.JUSTIFIED, children: [new TextRun({ text: lines[0] ?? "" })] }) : b)), BODY_COL),
              cell(
                [new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { before: 80 }, children: [new TextRun({ text: data.showMarks ? `(${q.marks})` : "", bold: true })] })],
                MARK_COL,
                { verticalAlign: VerticalAlign.TOP },
              ),
            ],
          }),
        );
      }
    }
    const grid = new Table({ width: { size: width, type: WidthType.DXA }, columnWidths: [NO_COL, BODY_COL, MARK_COL], borders: noBorders, rows });

    const end = [
      new Paragraph({ text: "" }),
      center(data.footerText || "-------------------X-------------------", 22, false),
    ];

    const footers = data.showPageNumbers
      ? {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], size: 18 })],
              }),
            ],
          }),
        }
      : undefined;

    const doc = new Document({
      styles: { default: { document: { run: { font, size } } } },
      sections: [
        {
          properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: marginTw, bottom: marginTw, left: marginTw, right: marginTw } } },
          ...(footers ? { footers } : {}),
          children: [...top, ...(rows.length ? [grid] : []), ...end],
        },
      ],
    });
    const buffer = await Packer.toBase64String(doc);
    const base = data.title.replace(/[^\w\s-]/g, "").trim() || "exam-paper";
    return { fileName: `${base}${data.answerKey ? " - Answer Key" : ""}.docx`, base64: buffer };
  });
