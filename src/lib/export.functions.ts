import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { mixedToPlain } from "./latex-unicode";

const DocxInput = z.object({
  title: z.string(),
  school: z.string(),
  meta: z.array(z.string()),
  showSections: z.boolean().optional().default(true),
  showMarks: z.boolean().optional().default(true),
  fontFamily: z.enum(["cambria", "times", "sans"]).optional().default("cambria"),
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
        }),
      ),
    }),
  ),
});

export const exportDocx = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => DocxInput.parse(input))
  .handler(async ({ data }) => {
    const { Document, Packer, Paragraph, TextRun, AlignmentType, ImageRun, TabStopType, Footer, Header, PageNumber } = await import("docx");
    const font = { cambria: "Cambria", times: "Times New Roman", sans: "Arial" }[data.fontFamily];
    const size = { compact: 18, standard: 21, large: 24 }[data.fontSize]; // half-points
    const RIGHT = 9600; // twips, right margin tab for marks
    const optTabs = [480, 2700, 4900, 7100].map((position) => ({ type: TabStopType.LEFT, position }));

    const children: InstanceType<typeof Paragraph>[] = [];

    if (data.school)
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: data.school, bold: true, size: 32 })],
        }),
      );
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: data.title, bold: true, size: 28 })],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({
            text: [...data.meta, ...(data.academicYear ? [`Session ${data.academicYear}`] : [])].join("   |   "),
            size: 22,
          }),
        ],
      }),
      new Paragraph({ text: "" }),
      new Paragraph({ children: [new TextRun({ text: "General Instructions", bold: true })] }),
    );

    data.instructions
      .split("\n")
      .filter(Boolean)
      .forEach((line) => children.push(new Paragraph({ text: mixedToPlain(line), spacing: { after: 0 } })));

    for (const section of data.sections) {
      if (data.showSections)
        children.push(
          new Paragraph({ text: "" }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: section.heading, bold: true, size: 26 })],
          }),
        );
      for (const q of section.questions) {
        const lines = mixedToPlain(q.content).split("\n");
        children.push(
          new Paragraph({
            spacing: { before: 100, after: 20 },
            indent: { left: 480, hanging: 480 },
            tabStops: [{ type: TabStopType.LEFT, position: 480 }, { type: TabStopType.RIGHT, position: RIGHT }],
            children: [
              new TextRun({ text: `${q.number}.\t`, bold: true }),
              new TextRun({ text: lines[0] ?? "" }),
              ...(data.showMarks ? [new TextRun({ text: `\t[${q.marks}]`, bold: true })] : []),
            ],
          }),
        );
        lines.slice(1).forEach((line) => {
          const cells = line.split("\t\t");
          const isOpt = cells.length > 1 || /^\([A-D]\)/.test(line.trim());
          const per = cells.length;
          const positions = per >= 4 ? optTabs : per === 2 ? [optTabs[0]!, { type: TabStopType.LEFT, position: 4900 }] : [optTabs[0]!];
          children.push(
            new Paragraph({
              spacing: { after: 0 },
              indent: { left: isOpt ? 0 : 480 },
              tabStops: isOpt ? positions : [],
              children: [new TextRun({ text: isOpt ? "\t" + cells.join("\t") : line })],
            }),
          );
        });
        if (q.diagramDataUrl) {
          const match = q.diagramDataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/);
          if (match?.[2]) {
            const binary = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
            children.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new ImageRun({
                    data: binary,
                    transformation: { width: 360, height: 240 },
                    type: match[1] === "png" ? "png" : "jpg",
                  }),
                ],
              }),
            );
          }
        }
      }
    }

    children.push(
      new Paragraph({ text: "" }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: data.footerText || "End of question paper", italics: true, size: 18 })],
      }),
    );

    const cbse = data.template === "cbse";
    const headerLine = [
      data.qpCode ? `Q.P. Code: ${data.qpCode}` : "",
      data.showRollNo ? "Roll No. ☐☐☐☐☐☐☐☐" : "",
    ];
    const headers = cbse && (headerLine[0] || headerLine[1])
      ? {
          default: new Header({
            children: [
              new Paragraph({
                tabStops: [{ type: TabStopType.RIGHT, position: RIGHT }],
                children: [new TextRun({ text: `${headerLine[0]}\t${headerLine[1]}`, size: 18 })],
              }),
            ],
          }),
        }
      : undefined;
    const footers = data.showPageNumbers
      ? {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], size: 18 }),
                ],
              }),
            ],
          }),
        }
      : undefined;

    const doc = new Document({
      styles: { default: { document: { run: { font, size } } } },
      sections: [
        {
          properties: { page: { size: { width: 11906, height: 16838 }, margin: (() => { const t = Math.round({ compact: 10, standard: 16, wide: 22 }[data.pageMargin] * 56.7); return { top: t, bottom: t, left: t, right: t }; })() } },
          ...(headers ? { headers } : {}),
          ...(footers ? { footers } : {}),
          children,
        },
      ],
    });
    const buffer = await Packer.toBase64String(doc);
    return { fileName: `${data.title.replace(/[^\w\s-]/g, "").trim() || "exam-paper"}.docx`, base64: buffer };
  });
