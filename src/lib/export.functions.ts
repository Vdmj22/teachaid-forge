import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const DocxInput = z.object({
  title: z.string(),
  school: z.string(),
  meta: z.array(z.string()),
  showSections: z.boolean().optional().default(true),
  showMarks: z.boolean().optional().default(true),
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
    const { Document, Packer, Paragraph, TextRun, AlignmentType, ImageRun } = await import("docx");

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
        children: [new TextRun({ text: data.meta.join("   |   "), size: 22 })],
      }),
      new Paragraph({ text: "" }),
      new Paragraph({ children: [new TextRun({ text: "General Instructions", bold: true })] }),
    );

    data.instructions
      .split("\n")
      .filter(Boolean)
      .forEach((line) => children.push(new Paragraph({ text: line })));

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
        const lines = q.content.split("\n");
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: `${q.number}. `, bold: true }),
              new TextRun({ text: lines[0] ?? "" }),
              ...(data.showMarks ? [new TextRun({ text: `\t[${q.marks}]`, bold: true })] : []),
            ],
          }),
        );
        lines.slice(1).forEach((line) => children.push(new Paragraph({ text: line })));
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

    const doc = new Document({ sections: [{ children }] });
    const buffer = await Packer.toBase64String(doc);
    return { fileName: `${data.title.replace(/[^\w\s-]/g, "").trim() || "exam-paper"}.docx`, base64: buffer };
  });
