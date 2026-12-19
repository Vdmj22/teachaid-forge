import { describe, expect, it } from "vitest";
import { normalizeFigureSvg, sanitizeImageDataUrl, sanitizeSvg, svgToDataUrl } from "./figure-roundtrip";

describe("sanitizeSvg", () => {
  it("strips script tags, foreignObject, and embedded objects", () => {
    const dirty =
      '<svg viewBox="0 0 100 100"><script>alert(1)</script><script src="x"/><foreignObject><body>x</body></foreignObject><iframe src="https://evil.test"/>' +
      '<circle cx="50" cy="50" r="20"/></svg>';
    const clean = sanitizeSvg(dirty);
    expect(clean).not.toMatch(/<script/i);
    expect(clean).not.toMatch(/<foreignObject/i);
    expect(clean).not.toMatch(/<iframe/i);
    expect(clean).toContain('<circle cx="50" cy="50" r="20"/>');
  });

  it("strips double-quoted, single-quoted, unquoted, and slash-delimited event handlers", () => {
    const dirty = `<svg onload="alert(1)" onclick='alert(2)' onmouseover=alert(3)><rect/onload="alert(4)" width="10" height="10"/></svg>`;
    const clean = sanitizeSvg(dirty);
    expect(clean).not.toMatch(/on\w+=/i);
    expect(clean).toContain('width="10"');
  });

  it("strips animate, style, object, embed, and external hrefs while keeping internal # fragment refs", () => {
    const dirty =
      '<svg><style>.a{background:url(javascript:alert(1))}</style><animate attributeName="href" to="javascript:alert(1)"/><defs><path id="p" d="M0 0"/></defs><use href="#p"/><use xlink:href="javascript:alert(1)"/><image href="https://evil.test/x.png"/></svg>';
    const clean = sanitizeSvg(dirty);
    expect(clean).toContain('href="#p"');
    expect(clean).not.toMatch(/<style/i);
    expect(clean).not.toMatch(/<animate/i);
    expect(clean).not.toMatch(/javascript:/i);
    expect(clean).not.toMatch(/evil\.test/i);
  });

  it("encodes UTF-8 SVG into a data URL with xmlns", () => {
    const url = svgToDataUrl('<svg viewBox="0 0 10 10"><text>θ = 90°</text></svg>');
    expect(url.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const decoded = Buffer.from(url.split(",")[1]!, "base64").toString("utf8");
    expect(decoded).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(decoded).toContain("θ = 90°");
  });

  it("strips inline max-height: 145px !important, rigid dimensions, and overflow: hidden while keeping xMidYMid meet", () => {
    const stored =
      '<svg viewBox="0 0 280 260" width="280" height="145" overflow="hidden" preserveAspectRatio="none" style="max-height: 145px !important; height: 145px; overflow: hidden; stroke-linecap: round;"><circle cx="140" cy="130" r="110"/></svg>';
    const normalized = normalizeFigureSvg(stored);
    expect(normalized).toBeTruthy();
    expect(normalized).not.toMatch(/max-height/i);
    expect(normalized).not.toMatch(/145px/i);
    expect(normalized).not.toMatch(/overflow\s*=\s*["']?hidden/i);
    expect(normalized).not.toMatch(/\s(?:width|height)\s*=/i);
    expect(normalized).toContain('viewBox="0 0 280 260"');
    expect(normalized).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(normalized).toContain('overflow="visible"');
    expect(normalized).toContain("stroke-linecap: round");

    const dataUrl = svgToDataUrl(stored);
    const decoded = Buffer.from(dataUrl.split(",")[1]!, "base64").toString("utf8");
    expect(decoded).toContain('width="280"');
    expect(decoded).toContain('height="260"');
    expect(decoded).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(decoded).toContain('overflow="visible"');
  });
});

describe("sanitizeImageDataUrl", () => {
  it("allows safe raster data URLs and rejects external URLs or non-image data URLs", () => {
    expect(sanitizeImageDataUrl("data:image/png;base64,AAAA")).toEqual({
      dataUrl: "data:image/png;base64,AAAA",
      mime: "image/png",
    });
    expect(sanitizeImageDataUrl("https://evil.test/pic.png")).toBeNull();
    expect(sanitizeImageDataUrl("data:text/html;base64,PHNjcmlwdD4=")).toBeNull();
  });

  it("sanitizes inline SVG data URLs and rejects oversized payloads", () => {
    const dirtySvg = Buffer.from('<svg onload="alert(1)"><script>x()</script><circle r="5"/></svg>').toString("base64");
    const cleaned = sanitizeImageDataUrl(`data:image/svg+xml;base64,${dirtySvg}`);
    expect(cleaned).not.toBeNull();
    expect(cleaned!.mime).toBe("image/svg+xml");
    const decoded = Buffer.from(cleaned!.dataUrl.split(",")[1]!, "base64").toString("utf8");
    expect(decoded).not.toMatch(/onload|<script/i);
    expect(decoded).toContain('<circle r="5"/>');

    const huge = `data:image/png;base64,${"A".repeat(200)}`;
    expect(sanitizeImageDataUrl(huge, 50)).toBeNull();
  });
});
