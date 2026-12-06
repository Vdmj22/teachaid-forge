import { describe, expect, it } from "vitest";
import { sanitizeSvg, svgToDataUrl } from "./figure-roundtrip";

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

  it("strips double-quoted, single-quoted, and unquoted event handlers", () => {
    const dirty = `<svg onload="alert(1)" onclick='alert(2)' onmouseover=alert(3)><rect width="10" height="10"/></svg>`;
    const clean = sanitizeSvg(dirty);
    expect(clean).not.toMatch(/\son\w+=/i);
    expect(clean).toContain('<rect width="10" height="10"/>');
  });

  it("strips external and javascript hrefs while keeping internal # fragment refs", () => {
    const dirty =
      '<svg><defs><path id="p" d="M0 0"/></defs><use href="#p"/><use xlink:href="javascript:alert(1)"/><image href="https://evil.test/x.png"/></svg>';
    const clean = sanitizeSvg(dirty);
    expect(clean).toContain('href="#p"');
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
});
