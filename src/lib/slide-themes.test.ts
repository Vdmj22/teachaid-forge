import { describe, expect, it } from "vitest";
import { questionLayout } from "./slide-layout";
import {
  buildThemeBackgroundSvg,
  DEFAULT_STUDIO_STYLE,
  defaultWatermarkStyleForPosition,
  normalizeStudioStyle,
  normalizeWatermarkConfig,
  resolveSlideAppearance,
  SLIDE_GLOW_COLORS,
  SLIDE_MESH_PRESETS,
  SLIDE_THEMES,
} from "./slide-themes";

describe("slide-themes", () => {
  it("provides curated dark and light EdTech themes with valid 6-char hex tokens and SVGs", () => {
    expect(SLIDE_THEMES.length).toBeGreaterThanOrEqual(6);
    expect(SLIDE_THEMES.some((t) => t.id === "pw_obsidian" && t.isDark)).toBe(true);
    expect(SLIDE_THEMES.some((t) => t.id === "byjus_violet" && t.isDark)).toBe(true);
    expect(SLIDE_THEMES.some((t) => t.id === "classic" && !t.isDark)).toBe(true);

    for (const t of SLIDE_THEMES) {
      expect(t.bgHex).toMatch(/^[0-9A-F]{6}$/i);
      expect(t.fgHex).toMatch(/^[0-9A-F]{6}$/i);
      expect(t.accentHex).toMatch(/^[0-9A-F]{6}$/i);
      const svgUrl = buildThemeBackgroundSvg(t.id);
      expect(svgUrl.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
      expect(decodeURIComponent(svgUrl)).toContain('viewBox="0 0 1920 1080"');
    }
  });

  it("embeds multi-orb gradient mesh layers in composite SVG backgrounds when mesh is enabled", () => {
    expect(SLIDE_MESH_PRESETS.length).toBeGreaterThanOrEqual(6);
    const plainSvg = decodeURIComponent(buildThemeBackgroundSvg("pw_obsidian", "theme", 70));
    expect(plainSvg).not.toContain('id="meshA"');

    const meshSvg = decodeURIComponent(buildThemeBackgroundSvg("pw_obsidian", "cosmic_nebula", 80));
    expect(meshSvg).toContain('id="meshA"');
    expect(meshSvg).toContain('id="meshB"');
    expect(meshSvg).toContain('id="meshC"');
  });

  it("normalizes studio style with glass, glow, and mesh clamping and preserves layout theme overrides", () => {
    const style = normalizeStudioStyle({
      theme: "byjus_violet",
      brandText: "Ved Sir Maths · JEE Batch",
      showHeaderMeta: false,
      customBgTone: "light",
      mesh: "sunset_amber",
      meshIntensity: 140,
      glassEnabled: true,
      glassBlur: 99,
      glassOpacity: 2,
      glowEnabled: true,
      glowColor: "emerald",
      glowIntensity: -10,
    });
    expect(style.theme).toBe("byjus_violet");
    expect(style.brandText).toBe("Ved Sir Maths · JEE Batch");
    expect(style.showHeaderMeta).toBe(false);
    expect(style.customBgTone).toBe("light");
    expect(style.mesh).toBe("sunset_amber");
    expect(style.meshIntensity).toBe(100);
    expect(style.glassBlur).toBe(28);
    expect(style.glassOpacity).toBe(5);
    expect(style.glowColor).toBe("emerald");
    expect(style.glowIntensity).toBe(0);

    const fallback = normalizeStudioStyle({ theme: "nonexistent" as never, mesh: "bad" as never });
    expect(fallback.theme).toBe(DEFAULT_STUDIO_STYLE.theme);
    expect(fallback.mesh).toBe(DEFAULT_STUDIO_STYLE.mesh);

    const layout = questionLayout({ theme: "chalkboard_emerald", fontSize: 30 });
    expect(layout.theme).toBe("chalkboard_emerald");
    expect(layout.fontSize).toBe(30);
  });

  it("resolves glassmorphism surfaces, glowing border shadows, and custom background contrast scrims", () => {
    expect(SLIDE_GLOW_COLORS.length).toBeGreaterThanOrEqual(6);

    const styled = resolveSlideAppearance(undefined, {
      ...DEFAULT_STUDIO_STYLE,
      theme: "pw_obsidian",
      mesh: "aurora_prism",
      meshIntensity: 72,
      glassEnabled: true,
      glassBlur: 18,
      glassOpacity: 24,
      glowEnabled: true,
      glowColor: "cyan",
      glowIntensity: 80,
    });
    expect(styled.glassEnabled).toBe(true);
    expect(styled.glassBlur).toBe(18);
    expect(styled.glassBgRgba).toContain("rgba(15, 23, 42");
    expect(styled.glowHex).toBe("38BDF8");
    expect(styled.outerShadowCss).toContain("rgba(56, 189, 248");
    expect(styled.cardShadowCss).toContain("rgba(56, 189, 248");
    expect(styled.bgCacheKey).toBe("pw_obsidian:aurora_prism:72");

    const disabled = resolveSlideAppearance(undefined, {
      ...DEFAULT_STUDIO_STYLE,
      glassEnabled: false,
      glowEnabled: false,
    });
    expect(disabled.cardBorderCss).toBe("transparent");
    expect(disabled.cardShadowCss).toBe("none");
    expect(disabled.outerShadowCss).toBe("var(--shadow-paper)");

    const darkCustom = resolveSlideAppearance(undefined, {
      ...DEFAULT_STUDIO_STYLE,
      customBgDataUrl: "data:image/png;base64,AAA",
      customBgTone: "dark",
    });
    expect(darkCustom.isDark).toBe(true);
    expect(darkCustom.fgHex).toBe("F8FAFC");
    expect(darkCustom.scrimRgba).toContain("rgba(9, 13, 26");

    const lightCustom = resolveSlideAppearance(undefined, {
      ...DEFAULT_STUDIO_STYLE,
      customBgDataUrl: "data:image/png;base64,AAA",
      customBgTone: "light",
    });
    expect(lightCustom.isDark).toBe(false);
    expect(lightCustom.fgHex).toBe("0F172A");
    expect(lightCustom.scrimRgba).toContain("rgba(255, 255, 255");
  });

  it("normalizes watermark config with position-aware opacity/rotation defaults and clamping", () => {
    expect(defaultWatermarkStyleForPosition("center_diagonal")).toEqual({ opacity: 12, rotation: -30 });
    expect(defaultWatermarkStyleForPosition("tiled")).toEqual({ opacity: 12, rotation: -30 });
    expect(defaultWatermarkStyleForPosition("bottom_right")).toEqual({ opacity: 35, rotation: 0 });
    expect(defaultWatermarkStyleForPosition("top_right")).toEqual({ opacity: 35, rotation: 0 });

    const cornerDefault = normalizeWatermarkConfig({
      enabled: true,
      type: "logo",
      position: "bottom_right",
      logoDataUrl: "data:image/png;base64,BBB",
    });
    expect(cornerDefault.opacity).toBe(35);
    expect(cornerDefault.rotation).toBe(0);
    expect(cornerDefault.logoDataUrl).toBe("data:image/png;base64,BBB");

    const clamped = normalizeWatermarkConfig({
      enabled: true,
      type: "both",
      text: "ExamForge Studio",
      position: "tiled",
      opacity: 90,
      scale: 300,
      rotation: -90,
    });
    expect(clamped.opacity).toBe(50);
    expect(clamped.scale).toBe(180);
    expect(clamped.rotation).toBe(-45);
  });
});
