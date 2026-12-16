import { describe, expect, it } from "vitest";
import {
  buildFigListExport,
  collectReadyFigureUpdates,
  parseAndValidateFigImport,
} from "./figure-batch";
import { normalizeFigureSvg, resolveQuestionFigureUrl } from "./figure-roundtrip";
import { formatQuestionCode, formatShortQuestionId, formatStaffQuestionId, needsFigureImage } from "./qbank";
import { slidesFromWorksheetQuestions } from "./slide-transfer";
import type { Question } from "./types";

function makeQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: "09eeb741-aaaa-bbbb-cccc-000000000001",
    qCode: "EF-14704",
    content: "In the given figure, find the angle $x$.",
    options: [],
    figureDescription: "",
    marks: 3,
    difficulty: "Medium",
    questionType: "Short Answer",
    chapter: "Triangles",
    subject: "Mathematics",
    classLevel: "Class 10",
    board: "CBSE",
    year: "",
    createdAt: 1700000000000,
    ...overrides,
  };
}

describe("formatQuestionCode & formatStaffQuestionId", () => {
  it("prefers q_code when present and trimmed", () => {
    expect(formatQuestionCode(makeQuestion({ qCode: "  EF-14704  " }))).toBe("EF-14704");
  });

  it("falls back to 8-char uppercase id prefix when q_code is missing", () => {
    expect(formatShortQuestionId("09eeb741-3456-7890")).toBe("09EEB741");
    expect(formatQuestionCode(makeQuestion({ qCode: undefined, id: "abcdef12-3456-7890" }))).toBe("ABCDEF12");
    expect(formatQuestionCode(makeQuestion({ qCode: "   ", id: "9f8e7d6c-1111" }))).toBe("9F8E7D6C");
  });

  it("displays both q_code and 8-char uppercase UUID prefix on staff cards", () => {
    expect(formatStaffQuestionId(makeQuestion({ qCode: "EF-14704", id: "09eeb741-1234-5678" }))).toBe(
      "EF-14704 · 09EEB741",
    );
    expect(formatStaffQuestionId(makeQuestion({ qCode: undefined, id: "09eeb741-1234-5678" }))).toBe("09EEB741");
  });
});

describe("needsFigureImage & resolveQuestionFigureUrl", () => {
  it("marks questions needing a figure until figureSvg or diagramDataUrl is set", () => {
    const needs = makeQuestion({ figureDescription: "Right triangle ABC", needsFigure: true });
    expect(needsFigureImage(needs)).toBe(true);

    const hasSvg = makeQuestion({
      figureDescription: "Right triangle ABC",
      needsFigure: true,
      figureSvg: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>',
    });
    expect(needsFigureImage(hasSvg)).toBe(false);

    const hasRaster = makeQuestion({
      figureDescription: "Right triangle ABC",
      diagramDataUrl: "data:image/png;base64,AAAA",
    });
    expect(needsFigureImage(hasRaster)).toBe(false);
  });

  it("prefers figureSvg over diagramDataUrl and falls back cleanly", () => {
    const svgUrl = resolveQuestionFigureUrl({
      figureSvg: '<svg width="100" height="80"><rect width="100" height="80"/></svg>',
      diagramDataUrl: "https://broken.example.com/placeholder.png",
    });
    expect(svgUrl?.startsWith("data:image/svg+xml;")).toBe(true);

    const fallbackUrl = resolveQuestionFigureUrl({
      figureSvg: "   ",
      diagramDataUrl: "data:image/png;base64,FALLBACK",
    });
    expect(fallbackUrl).toBe("data:image/png;base64,FALLBACK");
  });

  it("sanitizes dangerous tags/event handlers, escapes bare ampersands, and guarantees viewBox on SVGs", () => {
    const dirty =
      '<svg width="200" height="120" onload="alert(1)"><script>evil()</script><text x="10" y="20">A & B</text><circle cx="50" cy="50" r="30" onclick="hack()"/><foreignObject><div>no</div></foreignObject></svg>';
    const clean = normalizeFigureSvg(dirty);
    expect(clean).toBeTruthy();
    expect(clean).not.toMatch(/<script/i);
    expect(clean).not.toMatch(/onload/i);
    expect(clean).not.toMatch(/onclick/i);
    expect(clean).not.toMatch(/foreignObject/i);
    expect(clean).toContain("A &amp; B");
    expect(clean).toContain('viewBox="0 0 200 120"');
    expect(clean).toContain('xmlns="http://www.w3.org/2000/svg"');
  });
});

describe("buildFigListExport", () => {
  const bank: Question[] = [
    makeQuestion({
      id: "id-10000-aaaa",
      qCode: "EF-00101",
      figureDescription: "Circle with tangent",
      needsFigure: true,
    }),
    makeQuestion({
      id: "id-20000-bbbb",
      qCode: "EF-00102",
      figureDescription: "Already has SVG",
      figureSvg: '<svg viewBox="0 0 10 10"><line x1="0" y1="0" x2="10" y2="10"/></svg>',
      needsFigure: false,
    }),
    makeQuestion({
      id: "09eeb741-cccc",
      qCode: undefined,
      figureDescription: "Parallelogram ABCD",
    }),
  ];

  it("exports only checked questions when selectedIds is non-empty", () => {
    const res = buildFigListExport(bank, new Set(["id-20000-bbbb"]));
    expect(res.source).toBe("selected");
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toEqual({
      q_code: "EF-00102",
      subject: "Mathematics",
      chapter: "Triangles",
      content: "In the given figure, find the angle $x$.",
      figure_description: "Already has SVG",
      svg: "",
    });
  });

  it("exports all needs-figure questions when no checkboxes are selected", () => {
    const res = buildFigListExport(bank, new Set());
    expect(res.source).toBe("needs_figure");
    expect(res.items.map((r) => r.q_code)).toEqual(["EF-00101", "09EEB741"]);
    expect(res.items.every((r) => r.svg === "")).toBe(true);
  });
});

describe("parseAndValidateFigImport", () => {
  const bank: Question[] = [
    makeQuestion({ id: "09eeb741-alpha-1111", qCode: "EF-14704", content: "Find perimeter of triangle ABC." }),
    makeQuestion({ id: "a1b2c3d4-beta-2222", qCode: "EF-14705", content: "Find area of shaded region." }),
    makeQuestion({ id: "ff00ee11-gamma-3333", qCode: undefined, content: "Draw ray diagram." }),
  ];

  it("matches by q_code, 8-char UUID prefix, full id, or combined staff label (case-insensitive)", () => {
    const payload = JSON.stringify([
      {
        q_code: " ef-14704 ",
        svg: '<svg viewBox="0 0 100 100" onload="alert(1)"><script>x()</script><polygon points="10,90 50,10 90,90"/></svg>',
      },
      {
        q_code: "a1b2c3d4",
        svg: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="30"/></svg>',
      },
      {
        q_code: "FF00EE11",
        svg: "   ",
      },
      {
        q_code: "EF-99999",
        svg: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
      },
      {
        q_code: "EF-14704 · 09EEB741",
        svg: "not an svg string",
      },
    ]);

    const res = parseAndValidateFigImport(payload, bank);
    expect(res.parseError).toBeNull();
    expect(res.rows).toHaveLength(5);

    expect(res.rows[0]!.status).toBe("ready");
    expect(res.rows[0]!.matchedQuestion?.id).toBe("09eeb741-alpha-1111");
    expect(res.rows[0]!.sanitizedSvg).not.toMatch(/<script|onload/i);

    expect(res.rows[1]!.status).toBe("ready");
    expect(res.rows[1]!.matchedQuestion?.id).toBe("a1b2c3d4-beta-2222");

    expect(res.rows[2]!.status).toBe("skipped_empty");
    expect(res.rows[2]!.matchedQuestion?.id).toBe("ff00ee11-gamma-3333");

    expect(res.rows[3]!.status).toBe("invalid_code");
    expect(res.rows[4]!.status).toBe("invalid_svg");

    const updates = collectReadyFigureUpdates(res.rows);
    expect(updates.map((u) => u.id)).toEqual(["09eeb741-alpha-1111", "a1b2c3d4-beta-2222"]);
  });

  it("strips markdown json fences and recovers every complete q_code + svg pair from truncated AI JSON", () => {
    const truncated = `Here are the generated diagrams:
\`\`\`json
[
  {
    "q_code": "EF-14704",
    "content": "Empty entry that must not steal next SVG",
    "svg": ""
  },
  {
    "q_code": "a1b2c3d4",
    "content": "Shaded region",
    "svg": "<svg viewBox=\\"0 0 120 80\\"><circle cx=\\"60\\" cy=\\"40\\" r=\\"25\\" stroke=\\"#111\\" fill=\\"none\\"/></svg>"
  },
  {
    "q_code": "FF00EE11",
    "svg": "<svg viewBox=\\"0 0 120 80\\"><line x1=\\"10\\" y1=\\"10\\" x2=\\"100\\" y2=\\"70\\"/></svg>"
  },
  {
    "q_code": "EF-14704",
    "svg": "<svg viewBox=\\"0 0 120 80\\"><path d=\\"M 0 0 L 50`;

    const res = parseAndValidateFigImport(truncated, bank);
    expect(res.parseError).toBeNull();
    expect(res.recoveredFromTruncatedJson).toBe(true);
    expect(res.rows).toHaveLength(3);

    expect(res.rows[0]!.status).toBe("skipped_empty");
    expect(res.rows[0]!.matchedQuestion?.id).toBe("09eeb741-alpha-1111");

    expect(res.rows[1]!.status).toBe("ready");
    expect(res.rows[1]!.matchedQuestion?.id).toBe("a1b2c3d4-beta-2222");
    expect(res.rows[1]!.sanitizedSvg).toContain("<circle");

    expect(res.rows[2]!.status).toBe("ready");
    expect(res.rows[2]!.matchedQuestion?.id).toBe("ff00ee11-gamma-3333");
    expect(res.rows[2]!.sanitizedSvg).toContain("<line");

    const updates = collectReadyFigureUpdates(res.rows);
    expect(updates).toHaveLength(2);
  });

  it("parses pasted raw <svg data-qid=...> blocks directly using either q_code or 8-char UUID prefix", () => {
    const raw = `
      <svg data-qid="EF-14704" viewBox="0 0 120 80">
        <line x1="10" y1="70" x2="110" y2="70" stroke="#000" />
      </svg>
      <svg data-qid="a1b2c3d4" viewBox="0 0 120 80" onclick="bad()">
        <circle cx="60" cy="40" r="25" stroke="#000" fill="none" />
      </svg>
    `;

    const res = parseAndValidateFigImport(raw, bank);
    expect(res.parseError).toBeNull();
    expect(res.rows).toHaveLength(2);
    expect(res.rows.every((r) => r.status === "ready")).toBe(true);
    expect(res.rows[1]!.sanitizedSvg).not.toMatch(/onclick/i);
  });

  it("deduplicates multiple ready updates for the same question by keeping the last entry", () => {
    const payload = JSON.stringify([
      { q_code: "EF-14704", svg: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="2"/></svg>' },
      { q_code: "09eeb741", svg: '<svg viewBox="0 0 10 10"><rect width="8" height="8"/></svg>' },
    ]);
    const res = parseAndValidateFigImport(payload, bank);
    const updates = collectReadyFigureUpdates(res.rows);
    expect(updates).toHaveLength(1);
    expect(updates[0]!.figureSvg).toContain("<rect");
  });

  it("rejects inputs exceeding 1,500,000 characters immediately before parsing", () => {
    const huge = "a".repeat(1_500_001);
    const res = parseAndValidateFigImport(huge, bank);
    expect(res.rows).toHaveLength(0);
    expect(res.parseError).toMatch(/2 MB|1,500,000/i);
  });

  it("caps batch imports at 200 items and flags SVGs larger than 60 KB as invalid", () => {
    const many = Array.from({ length: 215 }, (_, i) => ({
      q_code: i === 0 ? "EF-14704" : "EF-14705",
      svg:
        i === 0
          ? `<svg viewBox="0 0 100 100"><text>${"x".repeat(62 * 1024)}</text></svg>`
          : '<svg viewBox="0 0 10 10"><rect width="8" height="8"/></svg>',
    }));
    const res = parseAndValidateFigImport(JSON.stringify(many), bank);
    expect(res.parseError).toBeNull();
    expect(res.rows).toHaveLength(200);
    expect(res.truncatedItemCount).toBe(15);
    expect(res.rows[0]!.status).toBe("invalid_svg");
    expect(res.rows[1]!.status).toBe("ready");
  });

  it("handles adversarial malformed JSON in linear time without backtracking freezes", () => {
    // Classic catastrophic-backtracking payload against naive lookahead + [\s\S]*? regexes
    const adversarial =
      '[{"q_code":"EF-14704","noise":"' +
      '"q_code":"x" '.repeat(4000) +
      '","svg":"<svg viewBox=\\"0 0 10 10\\"><rect';
    const start = performance.now();
    const res = parseAndValidateFigImport(adversarial, bank);
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(200);
    expect(res.rows).toHaveLength(0);
  });
});

describe("staff-only q_code isolation in slide transfer", () => {
  it("transfers figureSvg inline + data URL and never leaks q_code or UUID prefix onto generated slides", () => {
    const q = makeQuestion({
      id: "09eeb741-9999-8888-7777-666666666666",
      qCode: "EF-14704",
      figureSvg: '<svg viewBox="0 0 100 60"><rect width="80" height="40"/></svg>',
    });
    const { slides } = slidesFromWorksheetQuestions([q], {
      board: "CBSE",
      subject: "Mathematics",
      classLevel: "Class 10",
      examTitle: "Unit Test",
    });
    expect(slides).toHaveLength(1);
    expect(slides[0]!.figureSvg).toContain("<rect");
    expect(slides[0]!.diagramDataUrl?.startsWith("data:image/svg+xml;")).toBe(true);
    const serialized = JSON.stringify(slides[0]);
    expect(serialized).not.toContain("EF-14704");
    expect(serialized).not.toContain("09EEB741");
    expect(serialized).not.toContain("09eeb741");
  });
});
