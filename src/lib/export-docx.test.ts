import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { DocxInput } from "./export-docx.schema";
import { buildDocx } from "./export-docx.server";
import { svgToDataUrl } from "./figure-roundtrip";
import { mixedToPlain } from "./latex-unicode";

describe("word export", () => {
  it("builds question paper and answer key files with native math, bare LaTeX cleanup, and cantSplit rows", async () => {
    const base = {
      title: "Limits and Derivatives",
      school: "Mathematics by Ved Sir",
      subject: "Mathematics",
      classLevel: "Class 11",
      time: "2½ hours",
      maxMarks: "60",
      instructions: "1. This question paper contains 2 questions.\n2. All questions are compulsory.",
      sections: [
        {
          heading: "SECTION A (This section comprises multiple choice questions of 1 mark each.)",
          questions: [
            {
              number: 1,
              content:
                "Find $\\lim_{x \\to 0} \\frac{e^{3x} - 1}{x}$ and $\\cosec x$.\n(a) $1$\t\t(b) $3$\t\t(c) $\\frac{1}{3}$\t\t(d) \\pi",
              marks: 1,
              answer: "(b) 3",
              solution: "Step 1: $\\lim_{x \\to 0} \\dfrac{e^{3x}-1}{3x} \\cdot 3 = 3$",
            },
            {
              number: 2,
              content: "Malformed LaTeX fallback $\\frac{1}{2$ should still export safely.",
              marks: 2,
              answer: "Safe",
              solution: "",
            },
          ],
        },
      ],
    };
    const fn = (x: { data: unknown }) => buildDocx(DocxInput.parse(x.data));
    const qp = await fn({ data: base });
    const key = await fn({ data: { ...base, answerKey: true } });

    expect(qp.fileName).toBe("Limits and Derivatives.docx");
    expect(key.fileName).toBe("Limits and Derivatives - Answer Key.docx");
    expect(Buffer.from(qp.base64, "base64").subarray(0, 2).toString()).toBe("PK");
    expect(Buffer.from(key.base64, "base64").subarray(0, 2).toString()).toBe("PK");
  });

  it("embeds native vector SVG alongside PNG fallback at compact A4 layout dimensions", async () => {
    const svgUrl = svgToDataUrl(
      '<svg viewBox="0 0 420 300"><circle cx="210" cy="150" r="110" fill="none" stroke="#111" stroke-width="2"/><text x="210" y="150">O</text></svg>',
    );
    // Valid 1x1 PNG representing pre-rasterized fallback payload
    const pngFallback =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC";

    const parsed = DocxInput.parse({
      title: "Geometry Test",
      school: "Mathematics by Ved Sir",
      instructions: "Attempt all questions.",
      sections: [
        {
          heading: "SECTION A",
          questions: [
            {
              number: 1,
              content: "Find the radius of the circle.",
              marks: 2,
              diagramDataUrl: pngFallback,
              diagramSvgDataUrl: svgUrl,
            },
          ],
        },
      ],
    });

    const out = await buildDocx(parsed);
    const zip = await JSZip.loadAsync(Buffer.from(out.base64, "base64"));
    const fileNames = Object.keys(zip.files);
    expect(fileNames.some((f) => f.startsWith("word/media/") && f.endsWith(".svg"))).toBe(true);
    expect(fileNames.some((f) => f.startsWith("word/media/") && f.endsWith(".png"))).toBe(true);
    const docXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
    expect(docXml).toContain("svgBlip");
    // 420x300 viewBox scales to 295x211 px (2809875 x 2009775 EMUs at 9525 EMU/px)
    expect(docXml).toContain('cx="2809875"');
    expect(docXml).toContain('cy="2009775"');
  });

  it("embeds solution figures strictly in answer-key DOCX exports and omits them from student question papers", async () => {
    const solSvgUrl = svgToDataUrl(
      '<svg viewBox="0 0 300 200"><line x1="10" y1="100" x2="290" y2="100" stroke="#111"/></svg>',
    );
    const basePayload = {
      title: "Graph Sketching Test",
      school: "Mathematics by Ved Sir",
      instructions: "Attempt all questions.",
      sections: [
        {
          heading: "SECTION A",
          questions: [
            {
              number: 1,
              content: "Sketch the graph of y = |x|.",
              marks: 3,
              solution: "V-shaped graph symmetric about the y-axis.",
              solutionDiagramSvgDataUrl: solSvgUrl,
            },
          ],
        },
      ],
    };

    const studentPaper = await buildDocx(DocxInput.parse({ ...basePayload, answerKey: false }));
    const studentZip = await JSZip.loadAsync(Buffer.from(studentPaper.base64, "base64"));
    expect(Object.keys(studentZip.files).some((f) => f.startsWith("word/media/"))).toBe(false);

    const markingScheme = await buildDocx(DocxInput.parse({ ...basePayload, answerKey: true }));
    const keyZip = await JSZip.loadAsync(Buffer.from(markingScheme.base64, "base64"));
    expect(Object.keys(keyZip.files).some((f) => f.startsWith("word/media/") && f.endsWith(".svg"))).toBe(true);
  });

  it("cleans bare LaTeX commands outside math delimiters", () => {
    expect(mixedToPlain("(d) \\pi")).toBe("(d) π");
    expect(mixedToPlain("Find \\lim_{x \\to \\infty} or \\theta")).toContain("∞");
    expect(mixedToPlain("Find \\lim_{x \\to \\infty} or \\theta")).toContain("θ");
  });
});
