import { z } from "zod";

export const DocxInput = z.object({
  title: z.string().max(300),
  school: z.string().max(300),
  subject: z.string().max(200).optional().default(""),
  classLevel: z.string().max(100).optional().default(""),
  time: z.string().max(100).optional().default(""),
  maxMarks: z.string().max(50).optional().default(""),
  answerKey: z.boolean().optional().default(false),
  includeAnswerKeyAtEnd: z.boolean().optional().default(false),
  showSections: z.boolean().optional().default(true),
  showMarks: z.boolean().optional().default(true),
  showTime: z.boolean().optional().default(true),
  fontFamily: z.enum(["cambria", "times", "sans"]).optional().default("times"),
  fontSize: z.enum(["compact", "standard", "large"]).optional().default("standard"),
  pageMargin: z.enum(["compact", "standard", "wide"]).optional().default("standard"),
  template: z.enum(["cbse", "clean"]).optional().default("cbse"),
  academicYear: z.string().max(100).optional().default(""),
  qpCode: z.string().max(100).optional().default(""),
  showRollNo: z.boolean().optional().default(true),
  showPageNumbers: z.boolean().optional().default(true),
  footerText: z.string().max(300).optional().default(""),
  instructions: z.string().max(10_000),
  sections: z
    .array(
      z.object({
        heading: z.string().max(400),
        questions: z
          .array(
            z.object({
              number: z.number().int().min(0).max(10_000),
              content: z.string().max(25_000),
              marks: z.number().min(0).max(1_000),
              diagramDataUrl: z.string().max(6_000_000).optional(),
              diagramSvgDataUrl: z.string().max(2_000_000).optional(),
              solutionDiagramDataUrl: z.string().max(6_000_000).optional(),
              solutionDiagramSvgDataUrl: z.string().max(2_000_000).optional(),
              answer: z.string().max(5_000).optional().default(""),
              compactAnswer: z.string().max(500).optional().default(""),
              solution: z.string().max(25_000).optional().default(""),
            }),
          )
          .max(200),
      }),
    )
    .max(20),
});

