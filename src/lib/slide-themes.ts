export type SlideThemeId =
  | "classic"
  | "pw_obsidian"
  | "byjus_violet"
  | "chalkboard_emerald"
  | "cobalt_wave"
  | "warm_parchment";

export type SlideMeshId =
  | "theme"
  | "aurora_prism"
  | "cosmic_nebula"
  | "sunset_amber"
  | "emerald_matrix"
  | "frost_silk";

export type SlideGlowColorId = "theme" | "cyan" | "amber" | "violet" | "emerald" | "rose";

export type SlideWatermarkType = "text" | "logo" | "both";
export type SlideWatermarkPosition = "center_diagonal" | "bottom_right" | "top_right" | "tiled";

export interface SlideWatermarkConfig {
  enabled: boolean;
  type: SlideWatermarkType;
  text: string;
  logoDataUrl?: string | undefined;
  position: SlideWatermarkPosition;
  opacity: number; // 5..50 (%)
  scale: number; // 50..180 (%)
  rotation: number; // -45..45 (deg)
}

export const DEFAULT_WATERMARK_CONFIG: SlideWatermarkConfig = {
  enabled: false,
  type: "text",
  text: "Mathematics by Ved Sir",
  position: "center_diagonal",
  opacity: 12,
  scale: 100,
  rotation: -30,
};

/** Returns recommended default opacity and rotation for a given watermark position. */
export function defaultWatermarkStyleForPosition(position: SlideWatermarkPosition): {
  opacity: number;
  rotation: number;
} {
  if (position === "bottom_right" || position === "top_right") {
    return { opacity: 35, rotation: 0 };
  }
  return { opacity: 12, rotation: -30 };
}

export interface SlideThemeSpec {
  id: SlideThemeId;
  name: string;
  tagline: string;
  isDark: boolean;
  bgHex: string;
  bgSecondaryHex: string;
  fgHex: string;
  mutedHex: string;
  accentHex: string;
  accentAltHex: string;
  borderHex: string;
  swatchStyle: string;
}

export interface SlideMeshSpec {
  id: SlideMeshId;
  name: string;
  stops: [string, string, string];
  swatchStyle: string;
}

export interface SlideGlowSpec {
  id: SlideGlowColorId;
  name: string;
  hex: string | null; // null => inherit active theme accent
}

export const SLIDE_THEMES: readonly SlideThemeSpec[] = [
  {
    id: "pw_obsidian",
    name: "PW Studio Dark",
    tagline: "Smartboard Slate",
    isDark: true,
    bgHex: "0B1120",
    bgSecondaryHex: "111A2E",
    fgHex: "F8FAFC",
    mutedHex: "94A3B8",
    accentHex: "F59E0B",
    accentAltHex: "38BDF8",
    borderHex: "1E293B",
    swatchStyle: "linear-gradient(135deg, #0B1120 0%, #16233D 65%, #1E293B 100%)",
  },
  {
    id: "byjus_violet",
    name: "Cosmic Violet",
    tagline: "Royal Indigo",
    isDark: true,
    bgHex: "170F34",
    bgSecondaryHex: "2A1454",
    fgHex: "FFFFFF",
    mutedHex: "C4B5FD",
    accentHex: "FBBF24",
    accentAltHex: "A78BFA",
    borderHex: "3B246B",
    swatchStyle: "linear-gradient(135deg, #170F34 0%, #2A1454 60%, #3B1D6E 100%)",
  },
  {
    id: "chalkboard_emerald",
    name: "Emerald Slate",
    tagline: "Chalkboard Green",
    isDark: true,
    bgHex: "081C15",
    bgSecondaryHex: "0E2E22",
    fgHex: "ECFDF5",
    mutedHex: "99C2B3",
    accentHex: "34D399",
    accentAltHex: "FCD34D",
    borderHex: "164433",
    swatchStyle: "linear-gradient(135deg, #081C15 0%, #0E2E22 70%, #164433 100%)",
  },
  {
    id: "cobalt_wave",
    name: "Azure Studio",
    tagline: "Light Wave",
    isDark: false,
    bgHex: "F8FAFC",
    bgSecondaryHex: "EFF6FF",
    fgHex: "0F172A",
    mutedHex: "475569",
    accentHex: "1D4ED8",
    accentAltHex: "0284C7",
    borderHex: "CBD5E1",
    swatchStyle: "linear-gradient(135deg, #FFFFFF 0%, #EFF6FF 65%, #DBEAFE 100%)",
  },
  {
    id: "warm_parchment",
    name: "Warm Ivory",
    tagline: "Editorial Cream",
    isDark: false,
    bgHex: "FAF7F0",
    bgSecondaryHex: "F3ECE0",
    fgHex: "1C1917",
    mutedHex: "57534E",
    accentHex: "0F766E",
    accentAltHex: "B45309",
    borderHex: "E7DFCF",
    swatchStyle: "linear-gradient(135deg, #FAF7F0 0%, #F3ECE0 70%, #EAE0CF 100%)",
  },
  {
    id: "classic",
    name: "Classic White",
    tagline: "Clean Paper",
    isDark: false,
    bgHex: "FFFFFF",
    bgSecondaryHex: "F8FAFC",
    fgHex: "1F2D2D",
    mutedHex: "5B6B6B",
    accentHex: "0F766E",
    accentAltHex: "334155",
    borderHex: "E2E8F0",
    swatchStyle: "linear-gradient(135deg, #FFFFFF 0%, #F8FAFC 100%)",
  },
] as const;

export const SLIDE_MESH_PRESETS: readonly SlideMeshSpec[] = [
  {
    id: "theme",
    name: "Theme Default",
    stops: ["38BDF8", "F59E0B", "6366F1"],
    swatchStyle: "linear-gradient(135deg, #1E293B 0%, #334155 100%)",
  },
  {
    id: "aurora_prism",
    name: "Aurora Prism",
    stops: ["0EA5E9", "6366F1", "14B8A6"],
    swatchStyle:
      "radial-gradient(circle at 20% 20%, #0EA5E9, transparent 58%), radial-gradient(circle at 82% 28%, #6366F1, transparent 56%), radial-gradient(circle at 50% 88%, #14B8A6, #0F172A 80%)",
  },
  {
    id: "cosmic_nebula",
    name: "Cosmic Nebula",
    stops: ["8B5CF6", "EC4899", "3B82F6"],
    swatchStyle:
      "radial-gradient(circle at 18% 25%, #8B5CF6, transparent 58%), radial-gradient(circle at 84% 20%, #EC4899, transparent 54%), radial-gradient(circle at 55% 88%, #3B82F6, #140D2E 82%)",
  },
  {
    id: "sunset_amber",
    name: "Amber Horizon",
    stops: ["F59E0B", "F97316", "BE185D"],
    swatchStyle:
      "radial-gradient(circle at 22% 22%, #F59E0B, transparent 56%), radial-gradient(circle at 80% 30%, #F97316, transparent 54%), radial-gradient(circle at 50% 90%, #BE185D, #1C1026 82%)",
  },
  {
    id: "emerald_matrix",
    name: "Emerald Flux",
    stops: ["10B981", "06B6D4", "EAB308"],
    swatchStyle:
      "radial-gradient(circle at 20% 25%, #10B981, transparent 58%), radial-gradient(circle at 82% 25%, #06B6D4, transparent 55%), radial-gradient(circle at 50% 88%, #EAB308, #071913 82%)",
  },
  {
    id: "frost_silk",
    name: "Frost Silk",
    stops: ["60A5FA", "A78BFA", "34D399"],
    swatchStyle:
      "radial-gradient(circle at 20% 20%, #93C5FD, transparent 58%), radial-gradient(circle at 80% 30%, #C4B5FD, transparent 58%), radial-gradient(circle at 52% 85%, #6EE7B7, #F8FAFC 80%)",
  },
] as const;

export const SLIDE_GLOW_COLORS: readonly SlideGlowSpec[] = [
  { id: "theme", name: "Auto", hex: null },
  { id: "cyan", name: "Sky", hex: "38BDF8" },
  { id: "amber", name: "Gold", hex: "F59E0B" },
  { id: "violet", name: "Violet", hex: "A78BFA" },
  { id: "emerald", name: "Emerald", hex: "34D399" },
  { id: "rose", name: "Coral", hex: "FB7185" },
] as const;

export interface SlideStudioStyle {
  theme: SlideThemeId;
  brandText: string;
  showHeaderMeta: boolean;
  customBgDataUrl?: string | undefined;
  customBgTone: "dark" | "light";
  mesh: SlideMeshId;
  meshIntensity: number;
  glassEnabled: boolean;
  glassBlur: number;
  glassOpacity: number;
  glowEnabled: boolean;
  glowColor: SlideGlowColorId;
  glowIntensity: number;
  watermark: SlideWatermarkConfig;
}

export const DEFAULT_STUDIO_STYLE: SlideStudioStyle = {
  theme: "pw_obsidian",
  brandText: "",
  showHeaderMeta: true,
  customBgTone: "dark",
  mesh: "aurora_prism",
  meshIntensity: 68,
  glassEnabled: true,
  glassBlur: 14,
  glassOpacity: 20,
  glowEnabled: true,
  glowColor: "theme",
  glowIntensity: 55,
  watermark: { ...DEFAULT_WATERMARK_CONFIG },
};

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace(/^#/, "");
  if (clean.length !== 6) return { r: 56, g: 189, b: 248 };
  const num = Number.parseInt(clean, 16);
  if (Number.isNaN(num)) return { r: 56, g: 189, b: 248 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function rgbaFromHex(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const a = Math.min(1, Math.max(0, Number(alpha.toFixed(3))));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export function getSlideThemeSpec(themeId?: string | null): SlideThemeSpec {
  return SLIDE_THEMES.find((t) => t.id === themeId) ?? SLIDE_THEMES[5]!;
}

export function getSlideMeshSpec(meshId?: string | null): SlideMeshSpec {
  return SLIDE_MESH_PRESETS.find((m) => m.id === meshId) ?? SLIDE_MESH_PRESETS[0]!;
}

export function normalizeWatermarkConfig(value?: Partial<SlideWatermarkConfig> | null): SlideWatermarkConfig {
  const validType: SlideWatermarkType =
    value?.type === "logo" || value?.type === "both" || value?.type === "text"
      ? value.type
      : DEFAULT_WATERMARK_CONFIG.type;
  const validPos: SlideWatermarkPosition =
    value?.position === "bottom_right" ||
    value?.position === "top_right" ||
    value?.position === "tiled" ||
    value?.position === "center_diagonal"
      ? value.position
      : DEFAULT_WATERMARK_CONFIG.position;
  const posDefaults = defaultWatermarkStyleForPosition(validPos);
  return {
    enabled: Boolean(value?.enabled),
    type: validType,
    text: typeof value?.text === "string" ? value.text.slice(0, 80) : DEFAULT_WATERMARK_CONFIG.text,
    ...(value?.logoDataUrl ? { logoDataUrl: value.logoDataUrl } : {}),
    position: validPos,
    opacity: clampNumber(value?.opacity, posDefaults.opacity, 5, 50),
    scale: clampNumber(value?.scale, DEFAULT_WATERMARK_CONFIG.scale, 50, 180),
    rotation: clampNumber(value?.rotation, posDefaults.rotation, -45, 45),
  };
}

export function normalizeStudioStyle(value?: Partial<SlideStudioStyle> | null): SlideStudioStyle {
  const validTheme = SLIDE_THEMES.some((t) => t.id === value?.theme)
    ? (value!.theme as SlideThemeId)
    : DEFAULT_STUDIO_STYLE.theme;
  const validMesh = SLIDE_MESH_PRESETS.some((m) => m.id === value?.mesh)
    ? (value!.mesh as SlideMeshId)
    : DEFAULT_STUDIO_STYLE.mesh;
  const validGlowColor = SLIDE_GLOW_COLORS.some((g) => g.id === value?.glowColor)
    ? (value!.glowColor as SlideGlowColorId)
    : DEFAULT_STUDIO_STYLE.glowColor;
  return {
    theme: validTheme,
    brandText: typeof value?.brandText === "string" ? value.brandText.slice(0, 80) : "",
    showHeaderMeta: value?.showHeaderMeta ?? true,
    ...(value?.customBgDataUrl ? { customBgDataUrl: value.customBgDataUrl } : {}),
    customBgTone: value?.customBgTone === "light" ? "light" : "dark",
    mesh: validMesh,
    meshIntensity: clampNumber(value?.meshIntensity, DEFAULT_STUDIO_STYLE.meshIntensity, 0, 100),
    glassEnabled: value?.glassEnabled ?? DEFAULT_STUDIO_STYLE.glassEnabled,
    glassBlur: clampNumber(value?.glassBlur, DEFAULT_STUDIO_STYLE.glassBlur, 0, 28),
    glassOpacity: clampNumber(value?.glassOpacity, DEFAULT_STUDIO_STYLE.glassOpacity, 5, 55),
    glowEnabled: value?.glowEnabled ?? DEFAULT_STUDIO_STYLE.glowEnabled,
    glowColor: validGlowColor,
    glowIntensity: clampNumber(value?.glowIntensity, DEFAULT_STUDIO_STYLE.glowIntensity, 0, 100),
    watermark: normalizeWatermarkConfig(value?.watermark),
  };
}

export interface ResolvedSlideAppearance {
  theme: SlideThemeSpec;
  isDark: boolean;
  fgHex: string;
  mutedHex: string;
  accentHex: string;
  accentAltHex: string;
  bgHex: string;
  customBgDataUrl?: string | undefined;
  scrimRgba?: string | undefined;
  bgSvgDataUrl: string;
  bgCacheKey: string;
  meshId: SlideMeshId;
  meshIntensity: number;
  glassEnabled: boolean;
  glassBlur: number;
  glassOpacity: number;
  glassBgRgba: string;
  glassBorderRgba: string;
  glassFillHex: string;
  glassFillTransparency: number;
  glowEnabled: boolean;
  glowHex: string;
  glowIntensity: number;
  outerBorderCss: string;
  outerShadowCss: string;
  cardBorderCss: string;
  cardShadowCss: string;
}

export function resolveSlideAppearance(
  slideThemeOverride: SlideThemeId | undefined,
  studioInput: SlideStudioStyle,
): ResolvedSlideAppearance {
  const studio = normalizeStudioStyle(studioInput);
  const theme = getSlideThemeSpec(slideThemeOverride ?? studio.theme);
  const isCustom = Boolean(studio.customBgDataUrl);
  const isDark = isCustom ? studio.customBgTone === "dark" : theme.isDark;

  const fgHex = isCustom ? (isDark ? "F8FAFC" : "0F172A") : theme.fgHex;
  const mutedHex = isCustom ? (isDark ? "CBD5E1" : "475569") : theme.mutedHex;
  const accentHex = isCustom ? (isDark ? "FBBF24" : theme.accentHex) : theme.accentHex;
  const accentAltHex = theme.accentAltHex;
  const bgHex = isCustom ? (isDark ? "0B1120" : "FFFFFF") : theme.bgHex;

  const glowSpec = SLIDE_GLOW_COLORS.find((g) => g.id === studio.glowColor);
  const glowHex = glowSpec?.hex ?? accentHex;
  const glowStrength = studio.glowEnabled ? studio.glowIntensity / 100 : 0;

  // Frosted glass tint tuned for high WCAG contrast on both dark and light slides
  const opacityFrac = studio.glassOpacity / 100;
  const glassFillHex = isDark ? "0F172A" : "FFFFFF";
  const glassBgRgba = isDark
    ? rgbaFromHex("0F172A", Math.min(0.68, 0.24 + opacityFrac * 0.75))
    : rgbaFromHex("FFFFFF", Math.min(0.84, 0.36 + opacityFrac * 0.85));
  const glassFillTransparency = isDark
    ? Math.round((1 - Math.min(0.68, 0.24 + opacityFrac * 0.75)) * 100)
    : Math.round((1 - Math.min(0.84, 0.36 + opacityFrac * 0.85)) * 100);

  const glassBorderRgba =
    glowStrength > 0
      ? rgbaFromHex(glowHex, 0.22 + glowStrength * 0.36)
      : isDark
        ? "rgba(255, 255, 255, 0.16)"
        : "rgba(15, 23, 42, 0.12)";

  const outerBorderCss =
    glowStrength > 0
      ? rgbaFromHex(glowHex, 0.35 + glowStrength * 0.5)
      : isDark
        ? rgbaFromHex(theme.borderHex, 0.9)
        : rgbaFromHex(theme.borderHex, 1);

  const outerShadowCss =
    glowStrength > 0
      ? [
          `0 0 ${Math.round(14 + glowStrength * 26)}px ${rgbaFromHex(glowHex, 0.16 + glowStrength * 0.26)}`,
          `0 0 ${Math.round(4 + glowStrength * 10)}px ${rgbaFromHex(accentAltHex, 0.12 + glowStrength * 0.16)}`,
          `inset 0 0 ${Math.round(12 + glowStrength * 22)}px ${rgbaFromHex(glowHex, 0.08 + glowStrength * 0.14)}`,
        ].join(", ")
      : "var(--shadow-paper)";

  const cardBorderCss = studio.glassEnabled ? glassBorderRgba : "transparent";
  const cardShadowCss = studio.glassEnabled
    ? [
        isDark ? "0 12px 32px rgba(2, 6, 23, 0.38)" : "0 10px 28px rgba(15, 23, 42, 0.08)",
        `inset 0 1px 0 ${isDark ? "rgba(255, 255, 255, 0.16)" : "rgba(255, 255, 255, 0.85)"}`,
        ...(glowStrength > 0
          ? [`0 0 ${Math.round(10 + glowStrength * 18)}px ${rgbaFromHex(glowHex, 0.12 + glowStrength * 0.2)}`]
          : []),
      ].join(", ")
    : "none";

  const bgCacheKey = `${theme.id}:${studio.mesh}:${studio.meshIntensity}`;
  const bgSvgDataUrl = buildThemeBackgroundSvg(theme.id, studio.mesh, studio.meshIntensity);

  return {
    theme,
    isDark,
    fgHex,
    mutedHex,
    accentHex,
    accentAltHex,
    bgHex,
    ...(studio.customBgDataUrl ? { customBgDataUrl: studio.customBgDataUrl } : {}),
    ...(isCustom
      ? { scrimRgba: isDark ? "rgba(9, 13, 26, 0.62)" : "rgba(255, 255, 255, 0.80)" }
      : {}),
    bgSvgDataUrl,
    bgCacheKey,
    meshId: studio.mesh,
    meshIntensity: studio.meshIntensity,
    glassEnabled: studio.glassEnabled,
    glassBlur: studio.glassBlur,
    glassOpacity: studio.glassOpacity,
    glassBgRgba,
    glassBorderRgba,
    glassFillHex,
    glassFillTransparency,
    glowEnabled: studio.glowEnabled,
    glowHex,
    glowIntensity: studio.glowIntensity,
    outerBorderCss,
    outerShadowCss,
    cardBorderCss,
    cardShadowCss,
  };
}

const svgBgCache = new Map<string, string>();
const MAX_SVG_CACHE = 48;

function buildMeshSvgLayer(meshId: SlideMeshId, isDark: boolean, intensity: number): string {
  if (meshId === "theme" || intensity <= 0) return "";
  const spec = getSlideMeshSpec(meshId);
  const [c1, c2, c3] = spec.stops;
  const k = Math.min(1, Math.max(0, intensity / 100));
  const a1 = Number(((isDark ? 0.42 : 0.24) * k).toFixed(3));
  const a2 = Number(((isDark ? 0.36 : 0.22) * k).toFixed(3));
  const a3 = Number(((isDark ? 0.32 : 0.2) * k).toFixed(3));
  return `
    <defs>
      <radialGradient id="meshA" cx="16%" cy="22%" r="54%">
        <stop offset="0%" stop-color="#${c1}" stop-opacity="${a1}" />
        <stop offset="62%" stop-color="#${c1}" stop-opacity="${(a1 * 0.24).toFixed(3)}" />
        <stop offset="100%" stop-color="#${c1}" stop-opacity="0" />
      </radialGradient>
      <radialGradient id="meshB" cx="85%" cy="18%" r="50%">
        <stop offset="0%" stop-color="#${c2}" stop-opacity="${a2}" />
        <stop offset="60%" stop-color="#${c2}" stop-opacity="${(a2 * 0.22).toFixed(3)}" />
        <stop offset="100%" stop-color="#${c2}" stop-opacity="0" />
      </radialGradient>
      <radialGradient id="meshC" cx="56%" cy="92%" r="58%">
        <stop offset="0%" stop-color="#${c3}" stop-opacity="${a3}" />
        <stop offset="64%" stop-color="#${c3}" stop-opacity="${(a3 * 0.2).toFixed(3)}" />
        <stop offset="100%" stop-color="#${c3}" stop-opacity="0" />
      </radialGradient>
    </defs>
    <rect width="1920" height="1080" fill="url(#meshA)" />
    <rect width="1920" height="1080" fill="url(#meshB)" />
    <rect width="1920" height="1080" fill="url(#meshC)" />
  `;
}

/**
 * Generates crisp 1920x1080 vector studio backgrounds (with optional multi-orb gradient mesh)
 * shared by the slide stage, fullscreen smartboard presentation, PDF print view, and PowerPoint (.pptx) exporter.
 */
export function buildThemeBackgroundSvg(
  themeId: SlideThemeId,
  meshId: SlideMeshId = "theme",
  meshIntensity = 0,
): string {
  const key = `${themeId}:${meshId}:${meshIntensity}`;
  const cached = svgBgCache.get(key);
  if (cached) return cached;

  const t = getSlideThemeSpec(themeId);
  let inner = "";

  if (themeId === "pw_obsidian") {
    inner = `
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#${t.bgHex}" />
          <stop offset="55%" stop-color="#${t.bgSecondaryHex}" />
          <stop offset="100%" stop-color="#090F1D" />
        </linearGradient>
        <radialGradient id="glow1" cx="84%" cy="14%" r="48%">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.16" />
          <stop offset="100%" stop-color="#38BDF8" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="glow2" cx="12%" cy="88%" r="42%">
          <stop offset="0%" stop-color="#F59E0B" stop-opacity="0.11" />
          <stop offset="100%" stop-color="#F59E0B" stop-opacity="0" />
        </radialGradient>
        <pattern id="dots" width="44" height="44" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.2" fill="#94A3B8" fill-opacity="0.15" />
        </pattern>
      </defs>
      <rect width="1920" height="1080" fill="url(#bg)" />
      ${buildMeshSvgLayer(meshId, true, meshIntensity)}
      <rect width="1920" height="1080" fill="url(#dots)" />
      <rect width="1920" height="1080" fill="url(#glow1)" />
      <rect width="1920" height="1080" fill="url(#glow2)" />
      <rect x="0" y="0" width="1920" height="6" fill="#F59E0B" />
      <rect x="0" y="0" width="640" height="6" fill="#38BDF8" />
      <circle cx="1840" cy="120" r="240" fill="none" stroke="#38BDF8" stroke-opacity="0.12" stroke-width="1.5" />
      <circle cx="1840" cy="120" r="320" fill="none" stroke="#F59E0B" stroke-opacity="0.09" stroke-width="1" />
      <path d="M 0 980 L 220 1080 L 0 1080 Z" fill="#38BDF8" fill-opacity="0.05" />
      <rect x="64" y="1026" width="1792" height="1.5" fill="#94A3B8" fill-opacity="0.16" />
    `;
  } else if (themeId === "byjus_violet") {
    inner = `
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#140D2E" />
          <stop offset="50%" stop-color="#241248" />
          <stop offset="100%" stop-color="#190E36" />
        </linearGradient>
        <radialGradient id="halo" cx="82%" cy="18%" r="50%">
          <stop offset="0%" stop-color="#A78BFA" stop-opacity="0.22" />
          <stop offset="100%" stop-color="#A78BFA" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="amber" cx="14%" cy="86%" r="40%">
          <stop offset="0%" stop-color="#FBBF24" stop-opacity="0.12" />
          <stop offset="100%" stop-color="#FBBF24" stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#bg)" />
      ${buildMeshSvgLayer(meshId, true, meshIntensity)}
      <rect width="1920" height="1080" fill="url(#halo)" />
      <rect width="1920" height="1080" fill="url(#amber)" />
      <rect x="0" y="0" width="1920" height="6" fill="#A78BFA" />
      <rect x="0" y="0" width="520" height="6" fill="#FBBF24" />
      <circle cx="1760" cy="180" r="290" fill="none" stroke="#C4B5FD" stroke-opacity="0.14" stroke-width="1.5" />
      <circle cx="1760" cy="180" r="410" fill="none" stroke="#FBBF24" stroke-opacity="0.10" stroke-width="1" stroke-dasharray="10 12" />
      <path d="M 0 880 Q 340 1000 720 1080 L 0 1080 Z" fill="#A78BFA" fill-opacity="0.06" />
      <rect x="64" y="1026" width="1792" height="1.5" fill="#C4B5FD" fill-opacity="0.18" />
    `;
  } else if (themeId === "chalkboard_emerald") {
    inner = `
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#071913" />
          <stop offset="60%" stop-color="#0D291E" />
          <stop offset="100%" stop-color="#081C15" />
        </linearGradient>
        <pattern id="grid" width="60" height="60" patternUnits="userSpaceOnUse">
          <path d="M 60 0 L 0 0 0 60" fill="none" stroke="#34D399" stroke-opacity="0.06" stroke-width="1" />
        </pattern>
        <radialGradient id="chalkglow" cx="50%" cy="45%" r="60%">
          <stop offset="0%" stop-color="#34D399" stop-opacity="0.09" />
          <stop offset="100%" stop-color="#34D399" stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#bg)" />
      ${buildMeshSvgLayer(meshId, true, meshIntensity)}
      <rect width="1920" height="1080" fill="url(#grid)" />
      <rect width="1920" height="1080" fill="url(#chalkglow)" />
      <rect x="28" y="24" width="1864" height="1032" rx="18" fill="none" stroke="#34D399" stroke-opacity="0.18" stroke-width="1.5" />
      <rect x="64" y="1026" width="1792" height="1.5" fill="#34D399" fill-opacity="0.18" />
    `;
  } else if (themeId === "cobalt_wave") {
    inner = `
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#FFFFFF" />
          <stop offset="60%" stop-color="#F8FAFC" />
          <stop offset="100%" stop-color="#EFF6FF" />
        </linearGradient>
        <pattern id="lightdots" width="48" height="48" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.2" fill="#1D4ED8" fill-opacity="0.09" />
        </pattern>
      </defs>
      <rect width="1920" height="1080" fill="url(#bg)" />
      ${buildMeshSvgLayer(meshId, false, meshIntensity)}
      <rect width="1920" height="1080" fill="url(#lightdots)" />
      <path d="M 1220 0 L 1920 0 L 1920 520 Q 1580 340 1220 0 Z" fill="#1D4ED8" fill-opacity="0.06" />
      <path d="M 0 840 Q 480 980 960 1080 L 0 1080 Z" fill="#0284C7" fill-opacity="0.05" />
      <rect x="0" y="0" width="1920" height="7" fill="#1D4ED8" />
      <rect x="0" y="0" width="480" height="7" fill="#0284C7" />
      <rect x="64" y="1026" width="1792" height="1.5" fill="#CBD5E1" />
    `;
  } else if (themeId === "warm_parchment") {
    inner = `
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#FCF9F2" />
          <stop offset="100%" stop-color="#F3ECE0" />
        </linearGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#bg)" />
      ${buildMeshSvgLayer(meshId, false, meshIntensity)}
      <rect x="32" y="28" width="1856" height="1024" rx="14" fill="none" stroke="#0F766E" stroke-opacity="0.16" stroke-width="1.5" />
      <rect x="0" y="0" width="1920" height="6" fill="#0F766E" />
      <path d="M 1640 28 L 1888 28 L 1888 240" fill="none" stroke="#B45309" stroke-opacity="0.24" stroke-width="2" />
      <path d="M 280 1052 L 32 1052 L 32 840" fill="none" stroke="#B45309" stroke-opacity="0.24" stroke-width="2" />
    `;
  } else {
    inner = `
      <rect width="1920" height="1080" fill="#FFFFFF" />
      ${buildMeshSvgLayer(meshId, false, meshIntensity)}
      <rect x="64" y="88" width="1792" height="1" fill="#E2E8F0" />
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080">${inner}</svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  if (svgBgCache.size >= MAX_SVG_CACHE) {
    const oldest = svgBgCache.keys().next().value;
    if (oldest !== undefined) svgBgCache.delete(oldest);
  }
  svgBgCache.set(key, url);
  return url;
}
