import { z } from "zod";

export const DocxInput = z.object({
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

