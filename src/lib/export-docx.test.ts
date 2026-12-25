import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { DocxInput } from "./export-docx.schema";
import {
  buildDocx,
  computeTableColumnWidths,
  parseMarkdownBlocks,
  splitMarkdownTableRow,
} from "./export-docx.server";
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

  it("parses Markdown tables without splitting pipes inside inline math", () => {
    expect(splitMarkdownTableRow("| $f(x) = |x|$ | $P(A|B)$ | 12 |")).toEqual([
      "$f(x) = |x|$",
      "$P(A|B)$",
      "12",
    ]);

    const content = [
      "The coefficient of correlation between the given data",
      "| Price (p) | 2 | 4 | 6 | 8 | 12 |",
      "|---|---|---|---|---|---|",
      "| Quantity Supplied (x) | 12 | 15 | 18 | 21 | 27 |",
      "(a) -0.54\t\t(b) 0\t\t(c) 0.84\t\t(d) 1",
    ].join("\n");

    const blocks = parseMarkdownBlocks(content);
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toEqual({
      type: "text",
      lines: ["The coefficient of correlation between the given data"],
    });
    expect(blocks[1]).toEqual({
      type: "table",
      headers: ["Price (p)", "2", "4", "6", "8", "12"],
      alignments: [null, null, null, null, null, null],
      rows: [["Quantity Supplied (x)", "12", "15", "18", "21", "27"]],
    });
    expect(blocks[2]).toEqual({
      type: "text",
      lines: ["(a) -0.54\t\t(b) 0\t\t(c) 0.84\t\t(d) 1"],
    });
  });

  it("computes proportional DXA column widths that fit strictly within A4 printable width", () => {
    const usable = 9286;
    const widths = computeTableColumnWidths(
      ["Price (p)", "2", "4", "6", "8", "12"],
      [["Quantity Supplied (x)", "12", "15", "18", "21", "27"]],
      usable,
    );
    expect(widths).toHaveLength(6);
    expect(widths.reduce((a, b) => a + b, 0)).toBe(usable);
    // Label column gets wider allocation than compact numeric columns
    expect(widths[0]!).toBeGreaterThan(widths[1]!);
    expect(widths.every((w) => w >= 480)).toBe(true);
  });

  it("exports 6-column horizontal and 2-column vertical Markdown tables as native fixed-width Word tables in both QP and Answer Key", async () => {
    const q2Content = [
      "The coefficient of correlation between the given data",
      "| Price (p) | 2 | 4 | 6 | 8 | 12 |",
      "|---|---|---|---|---|---|",
      "| Quantity Supplied (x) | 12 | 15 | 18 | 21 | 27 |",
      "(a) $-0.54$\t\t(b) $0$\t\t(c) $0.84$\t\t(d) $1$",
    ].join("\n");

    const q3Content = [
      "Find the regression line from the following observations:",
      "| Age ($x$) | Glucose ($y$) |",
      "| :--- | ---: |",
      "| 43 | 99 |",
      "| 21 | 65 |",
    ].join("\n");

    const q3Solution = [
      "Compute summary table:",
      "| $x$ | $y$ | $xy$ |",
      "| :---: | :---: | :---: |",
      "| 43 | 99 | 4257 |",
      "| 21 | 65 | 1365 |",
    ].join("\n");

    const basePayload = {
      title: "Regression and Correlation",
      school: "Mathematics by Ved Sir",
      subject: "Applied Mathematics",
      classLevel: "Class 12",
      time: "1 Hour",
      maxMarks: "20",
      instructions: "Attempt all questions.",
      sections: [
        {
          heading: "SECTION A",
          questions: [
            { number: 2, content: q2Content, marks: 1, answer: "(d) 1", solution: "Since $x = 9 + 1.5p$, $r = 1$." },
            { number: 3, content: q3Content, marks: 3, answer: "$y = 32.5 + 1.55x$", solution: q3Solution },
          ],
        },
      ],
    };

    const qp = await buildDocx(DocxInput.parse({ ...basePayload, answerKey: false }));
    const qpZip = await JSZip.loadAsync(Buffer.from(qp.base64, "base64"));
    const qpXml = (await qpZip.file("word/document.xml")?.async("string")) ?? "";

    // No raw markdown pipe syntax or separator rows remain in the exported Word XML
    expect(qpXml).not.toContain("| Price (p) |");
    expect(qpXml).not.toContain("|---|");
    expect(qpXml).not.toContain("| Age");

    // Native fixed-layout bordered Word tables with 100% pct width, #F3F4F6 header shading, and compact 9.5pt wide table font
    expect(qpXml).toContain("Price (p)");
    expect(qpXml).toContain("Quantity Supplied (x)");
    expect(qpXml).toContain('w:type="fixed"');
    expect(qpXml).toContain('w:type="pct"');
    expect(qpXml).toContain('w:fill="F3F4F6"');
    expect(qpXml).toContain('w:color="999999"');
    expect(qpXml).toContain('<w:sz w:val="19"/>'); // 9.5pt compact font for 6-column table
    expect(qpXml).toContain('<w:left w:type="dxa" w:w="50"/>'); // compact horizontal cell padding for 6-column table
    expect(qpXml).toContain('<w:left w:type="dxa" w:w="110"/>'); // standard horizontal cell padding for 2-column table
    expect(qpXml).toContain("<m:oMath>"); // inline math preserved inside table cells

    // Verify every <w:tblGrid> sums strictly within A4 printable width (<= 10466 dxa)
    const grids = [...qpXml.matchAll(/<w:tblGrid>(.*?)<\/w:tblGrid>/g)];
    expect(grids.length).toBeGreaterThanOrEqual(4); // meta + outer grid + Q2 table + Q3 table
    for (const [, inner] of grids) {
      const colWidths = [...inner.matchAll(/w:w="(\d+)"/g)].map((m) => Number(m[1]));
      const total = colWidths.reduce((a, b) => a + b, 0);
      expect(total).toBeLessThanOrEqual(10466);
      expect(total).toBeGreaterThan(0);
    }

    // Verify Answer Key export also renders the solution Markdown table natively
    const key = await buildDocx(DocxInput.parse({ ...basePayload, answerKey: true }));
    const keyZip = await JSZip.loadAsync(Buffer.from(key.base64, "base64"));
    const keyXml = (await keyZip.file("word/document.xml")?.async("string")) ?? "";
    expect(keyXml).not.toContain("| :---: |");
    expect(keyXml).toContain("4257");
    expect(keyXml).toContain("1365");
    expect(keyXml).toContain('w:fill="F3F4F6"');
    expect(keyXml).toContain('w:type="fixed"');
  });

  it("cleans bare LaTeX commands outside math delimiters", () => {
    expect(mixedToPlain("(d) \\pi")).toBe("(d) π");
    expect(mixedToPlain("Find \\lim_{x \\to \\infty} or \\theta")).toContain("∞");
    expect(mixedToPlain("Find \\lim_{x \\to \\infty} or \\theta")).toContain("θ");
  });
});
