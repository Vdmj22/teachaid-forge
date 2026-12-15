import { useState } from "react";
import { ChevronDown, ChevronUp, ImagePlus, Layers, Palette, RotateCcw, Sparkles, Stamp, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { sanitizeImageDataUrl } from "@/lib/figure-roundtrip";
import {
  DEFAULT_STUDIO_STYLE,
  DEFAULT_WATERMARK_CONFIG,
  defaultWatermarkStyleForPosition,
  SLIDE_GLOW_COLORS,
  SLIDE_MESH_PRESETS,
  SLIDE_THEMES,
  type SlideStudioStyle,
  type SlideThemeId,
  type SlideWatermarkConfig,
  type SlideWatermarkPosition,
  type SlideWatermarkType,
} from "@/lib/slide-themes";

export function SlideStudioBar({
  value,
  onChange,
}: {
  value: SlideStudioStyle;
  onChange: (next: SlideStudioStyle) => void;
}) {
  const [effectsOpen, setEffectsOpen] = useState(true);

  function setTheme(theme: SlideThemeId) {
    onChange({
      ...value,
      theme,
      customBgDataUrl: undefined,
    });
  }

  function patchWatermark(patch: Partial<SlideWatermarkConfig>) {
    onChange({
      ...value,
      watermark: {
        ...value.watermark,
        ...patch,
      },
    });
  }

  function handleWatermarkPosition(position: SlideWatermarkPosition) {
    const defaults = defaultWatermarkStyleForPosition(position);
    patchWatermark({
      position,
      opacity: defaults.opacity,
      rotation: defaults.rotation,
    });
  }

  function handleWatermarkLogo(file: File) {
    if (!file.type.startsWith("image/")) {
      toast.error("Please pick a PNG, SVG, or JPG logo image.");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      toast.error("Logo image must be under 3 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const safe = sanitizeImageDataUrl(String(reader.result));
      if (!safe) {
        toast.error("Unsupported or invalid logo file.");
        return;
      }
      patchWatermark({
        enabled: true,
        logoDataUrl: safe.dataUrl,
        type: value.watermark.type === "text" ? "both" : value.watermark.type,
      });
      toast.success("Watermark logo uploaded.");
    };
    reader.readAsDataURL(file);
  }

  function resetEffects() {
    onChange({
      ...value,
      mesh: DEFAULT_STUDIO_STYLE.mesh,
      meshIntensity: DEFAULT_STUDIO_STYLE.meshIntensity,
      glassEnabled: DEFAULT_STUDIO_STYLE.glassEnabled,
      glassBlur: DEFAULT_STUDIO_STYLE.glassBlur,
      glassOpacity: DEFAULT_STUDIO_STYLE.glassOpacity,
      glowEnabled: DEFAULT_STUDIO_STYLE.glowEnabled,
      glowColor: DEFAULT_STUDIO_STYLE.glowColor,
      glowIntensity: DEFAULT_STUDIO_STYLE.glowIntensity,
      watermark: { ...DEFAULT_WATERMARK_CONFIG },
    });
  }

  function handleCustomBg(file: File) {
    if (!file.type.startsWith("image/")) {
      toast.error("Please pick a PNG, JPG, or WebP background image.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error("Background image must be under 4 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const safe = sanitizeImageDataUrl(String(reader.result));
      if (!safe) {
        toast.error("Unsupported or invalid image file.");
        return;
      }
      onChange({
        ...value,
        customBgDataUrl: safe.dataUrl,
      });
      toast.success("Custom slide background applied.");
    };
    reader.readAsDataURL(file);
  }

  return (
    <div
      aria-label="Slide studio background, effects and branding"
      className="mb-3 rounded-xl border border-border bg-card p-3 shadow-paper"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <Palette className="size-3.5 text-primary" />
          <span>Studio Theme &amp; Effects</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChange({ ...value, glassEnabled: !value.glassEnabled })}
            aria-pressed={value.glassEnabled}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              value.glassEnabled
                ? "border-primary bg-primary/10 text-primary"
                : "border-input bg-background text-muted-foreground hover:bg-muted"
            }`}
          >
            <Layers className="size-3.5" />
            Glass
          </button>
          <button
            type="button"
            onClick={() => onChange({ ...value, glowEnabled: !value.glowEnabled })}
            aria-pressed={value.glowEnabled}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              value.glowEnabled
                ? "border-primary bg-primary/10 text-primary"
                : "border-input bg-background text-muted-foreground hover:bg-muted"
            }`}
          >
            <Sparkles className="size-3.5" />
            Glow
          </button>
          <button
            type="button"
            onClick={() => patchWatermark({ enabled: !value.watermark.enabled })}
            aria-pressed={value.watermark.enabled}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              value.watermark.enabled
                ? "border-primary bg-primary/10 text-primary"
                : "border-input bg-background text-muted-foreground hover:bg-muted"
            }`}
          >
            <Stamp className="size-3.5" />
            Watermark
          </button>
          <button
            type="button"
            onClick={() => setEffectsOpen((v) => !v)}
            aria-expanded={effectsOpen}
            className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted whitespace-nowrap shrink-0"
          >
            <span>{effectsOpen ? "Hide effects" : "Customize effects"}</span>
            {effectsOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted whitespace-nowrap shrink-0">
            <ImagePlus className="size-3.5" />
            <span>{value.customBgDataUrl ? "Change image" : "Custom bg"}</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) handleCustomBg(file);
              }}
            />
          </label>
          {value.customBgDataUrl && (
            <>
              <div
                className="flex items-center gap-0.5 rounded-md border border-input bg-muted/50 p-0.5 text-xs"
                role="group"
                aria-label="Custom background text contrast"
              >
                <button
                  type="button"
                  onClick={() => onChange({ ...value, customBgTone: "dark" })}
                  className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap ${
                    value.customBgTone === "dark"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Light text
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ ...value, customBgTone: "light" })}
                  className={`rounded px-2 py-0.5 font-medium transition-colors whitespace-nowrap ${
                    value.customBgTone === "light"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Dark text
                </button>
              </div>
              <button
                type="button"
                onClick={() => onChange({ ...value, customBgDataUrl: undefined })}
                className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-xs text-destructive hover:bg-muted whitespace-nowrap"
                title="Remove custom background image"
              >
                <Trash2 className="size-3.5" /> Remove bg
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {SLIDE_THEMES.map((t) => {
          const active = !value.customBgDataUrl && value.theme === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTheme(t.id)}
              aria-pressed={active}
              className={`group flex flex-col items-start gap-1.5 rounded-lg border p-2 text-left transition-all ${
                active
                  ? "border-primary bg-primary/5 ring-2 ring-primary/25"
                  : "border-border bg-background hover:border-primary/40 hover:bg-muted/40"
              }`}
            >
              <div
                className="relative h-9 w-full overflow-hidden rounded border border-black/10"
                style={{ background: t.swatchStyle }}
              >
                <div
                  className="h-1 w-full"
                  style={{
                    background: `linear-gradient(90deg, #${t.accentAltHex} 0%, #${t.accentHex} 100%)`,
                  }}
                />
                <div className="mt-1.5 space-y-1 px-2">
                  <div
                    className="h-1 w-2/3 rounded-full opacity-90"
                    style={{ backgroundColor: `#${t.fgHex}` }}
                  />
                  <div
                    className="h-1 w-1/2 rounded-full opacity-55"
                    style={{ backgroundColor: `#${t.mutedHex}` }}
                  />
                </div>
              </div>
              <div className="min-w-0 w-full">
                <div className="truncate text-xs font-semibold text-foreground">{t.name}</div>
                <div className="truncate text-[11px] text-muted-foreground">{t.tagline}</div>
              </div>
            </button>
          );
        })}
      </div>

      {effectsOpen && (
        <div className="mt-3 grid gap-3 border-t border-border/70 pt-3 md:grid-cols-3">
          {/* Gradient Mesh Background */}
          <div className="space-y-2 rounded-lg border border-border/70 bg-background/60 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Gradient Mesh</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {value.mesh === "theme" ? "Off" : `${value.meshIntensity}%`}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {SLIDE_MESH_PRESETS.map((m) => {
                const active = value.mesh === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChange({ ...value, mesh: m.id })}
                    aria-pressed={active}
                    title={m.name}
                    className={`flex items-center gap-1.5 rounded-md border px-1.5 py-1 text-left transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    <span
                      className="size-3.5 shrink-0 rounded-sm border border-black/15"
                      style={{ background: m.swatchStyle }}
                    />
                    <span className="truncate text-[11px] font-medium">
                      {m.id === "theme" ? "None" : m.name.split(" ")[0]}
                    </span>
                  </button>
                );
              })}
            </div>
            <label className="block space-y-1 text-[11px] text-muted-foreground">
              <div className="flex justify-between">
                <span>Mesh blend</span>
                <span className="font-mono tabular-nums">{value.meshIntensity}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                disabled={value.mesh === "theme"}
                value={value.meshIntensity}
                aria-label="Gradient mesh intensity"
                onChange={(e) => onChange({ ...value, meshIntensity: Number(e.target.value) })}
                className="w-full accent-[oklch(0.42_0.082_196)] disabled:opacity-40"
              />
            </label>
          </div>

          {/* Glassmorphism Panel */}
          <div className="space-y-2 rounded-lg border border-border/70 bg-background/60 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Glassmorphism Card</span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <input
                  type="checkbox"
                  checked={value.glassEnabled}
                  onChange={(e) => onChange({ ...value, glassEnabled: e.target.checked })}
                  className="size-3.5 accent-[oklch(0.42_0.082_196)]"
                />
                Enable
              </label>
            </div>
            <label className="block space-y-1 text-[11px] text-muted-foreground">
              <div className="flex justify-between">
                <span>Backdrop blur</span>
                <span className="font-mono tabular-nums">{value.glassBlur}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={28}
                step={1}
                disabled={!value.glassEnabled}
                value={value.glassBlur}
                aria-label="Glass backdrop blur"
                onChange={(e) => onChange({ ...value, glassBlur: Number(e.target.value) })}
                className="w-full accent-[oklch(0.42_0.082_196)] disabled:opacity-40"
              />
            </label>
            <label className="block space-y-1 text-[11px] text-muted-foreground">
              <div className="flex justify-between">
                <span>Frosted tint</span>
                <span className="font-mono tabular-nums">{value.glassOpacity}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={55}
                step={1}
                disabled={!value.glassEnabled}
                value={value.glassOpacity}
                aria-label="Glass frosted tint opacity"
                onChange={(e) => onChange({ ...value, glassOpacity: Number(e.target.value) })}
                className="w-full accent-[oklch(0.42_0.082_196)] disabled:opacity-40"
              />
            </label>
          </div>

          {/* Glowing Border */}
          <div className="space-y-2 rounded-lg border border-border/70 bg-background/60 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Glowing Borders</span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <input
                  type="checkbox"
                  checked={value.glowEnabled}
                  onChange={(e) => onChange({ ...value, glowEnabled: e.target.checked })}
                  className="size-3.5 accent-[oklch(0.42_0.082_196)]"
                />
                Enable
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Border glow color">
              {SLIDE_GLOW_COLORS.map((g) => {
                const active = value.glowColor === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    disabled={!value.glowEnabled}
                    onClick={() => onChange({ ...value, glowColor: g.id })}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                      active
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span
                      className="size-2.5 rounded-full border border-black/20"
                      style={{
                        background: g.hex
                          ? `#${g.hex}`
                          : "conic-gradient(#38BDF8, #A78BFA, #F59E0B, #34D399, #38BDF8)",
                      }}
                    />
                    <span>{g.name}</span>
                  </button>
                );
              })}
            </div>
            <label className="block space-y-1 text-[11px] text-muted-foreground">
              <div className="flex justify-between">
                <span>Glow intensity</span>
                <span className="font-mono tabular-nums">{value.glowIntensity}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                disabled={!value.glowEnabled}
                value={value.glowIntensity}
                aria-label="Border glow intensity"
                onChange={(e) => onChange({ ...value, glowIntensity: Number(e.target.value) })}
                className="w-full accent-[oklch(0.42_0.082_196)] disabled:opacity-40"
              />
            </label>
          </div>

          {/* Customizable Watermark (Logo Image & Text) */}
          <div className="space-y-2.5 rounded-lg border border-border/70 bg-background/60 p-3 md:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Stamp className="size-3.5 text-primary" />
                <span className="text-xs font-semibold text-foreground">Watermark (Logo &amp; Text)</span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={value.watermark.enabled}
                  onChange={(e) => patchWatermark({ enabled: e.target.checked })}
                  className="size-3.5 accent-[oklch(0.42_0.082_196)]"
                />
                Enable Watermark
              </label>
            </div>

            <div className={`grid gap-3 md:grid-cols-3 ${value.watermark.enabled ? "" : "opacity-55"}`}>
              {/* Watermark Type & Content */}
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-muted-foreground">Watermark Type</div>
                <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-muted/50 p-0.5">
                  {(
                    [
                      { id: "text", label: "Text" },
                      { id: "logo", label: "Logo" },
                      { id: "both", label: "Both" },
                    ] as { id: SlideWatermarkType; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patchWatermark({ enabled: true, type: opt.id })}
                      aria-pressed={value.watermark.type === opt.id}
                      className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        value.watermark.type === opt.id
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {(value.watermark.type === "text" || value.watermark.type === "both") && (
                  <input
                    type="text"
                    value={value.watermark.text}
                    onChange={(e) => patchWatermark({ text: e.target.value })}
                    placeholder="e.g. Mathematics by Ved Sir"
                    aria-label="Watermark text"
                    className="h-8 w-full rounded-md border border-input bg-card px-2.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring/40"
                  />
                )}

                {(value.watermark.type === "logo" || value.watermark.type === "both") && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-card px-2.5 py-1.5 text-[11px] font-medium text-foreground hover:bg-muted whitespace-nowrap">
                      <Upload className="size-3.5" />
                      <span>{value.watermark.logoDataUrl ? "Change logo" : "Upload logo (PNG/SVG/JPG)"}</span>
                      <input
                        type="file"
                        accept="image/png,image/svg+xml,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) handleWatermarkLogo(file);
                        }}
                      />
                    </label>
                    {value.watermark.logoDataUrl && (
                      <>
                        <img
                          src={value.watermark.logoDataUrl}
                          alt="Watermark logo preview"
                          referrerPolicy="no-referrer"
                          className="h-7 max-w-16 rounded border border-border bg-white/80 object-contain p-0.5"
                        />
                        <button
                          type="button"
                          onClick={() => patchWatermark({ logoDataUrl: undefined })}
                          className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-[11px] text-destructive hover:bg-muted"
                          title="Remove watermark logo"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Position */}
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-muted-foreground">Placement Position</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: "center_diagonal", label: "Center Diagonal" },
                      { id: "bottom_right", label: "Bottom-Right" },
                      { id: "top_right", label: "Top-Right" },
                      { id: "tiled", label: "Tiled Pattern" },
                    ] as { id: SlideWatermarkPosition; label: string }[]
                  ).map((pos) => (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() => handleWatermarkPosition(pos.id)}
                      aria-pressed={value.watermark.position === pos.id}
                      className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        value.watermark.position === pos.id
                          ? "border-primary bg-primary/10 text-foreground"
                          : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Opacity, Scale, Rotation Sliders */}
              <div className="space-y-1.5">
                <label className="block space-y-0.5 text-[11px] text-muted-foreground">
                  <div className="flex justify-between">
                    <span>Opacity</span>
                    <span className="font-mono tabular-nums">{value.watermark.opacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={50}
                    step={1}
                    disabled={!value.watermark.enabled}
                    value={value.watermark.opacity}
                    aria-label="Watermark opacity"
                    onChange={(e) => patchWatermark({ opacity: Number(e.target.value) })}
                    className="w-full accent-[oklch(0.42_0.082_196)] disabled:opacity-40"
                  />
                </label>
                <label className="block space-y-0.5 text-[11px] text-muted-foreground">
                  <div className="flex justify-between">
                    <span>Size / Scale</span>
                    <span className="font-mono tabular-nums">{value.watermark.scale}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={180}
                    step={5}
                    disabled={!value.watermark.enabled}
                    value={value.watermark.scale}
                    aria-label="Watermark scale"
                    onChange={(e) => patchWatermark({ scale: Number(e.target.value) })}
                    className="w-full accent-[oklch(0.42_0.082_196)] disabled:opacity-40"
                  />
                </label>
                <label className="block space-y-0.5 text-[11px] text-muted-foreground">
                  <div className="flex items-center justify-between gap-2">
                    <span>Rotation</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={!value.watermark.enabled}
                        onClick={() => patchWatermark({ rotation: -30 })}
                        className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] hover:bg-muted disabled:opacity-40"
                      >
                        -30°
                      </button>
                      <button
                        type="button"
                        disabled={!value.watermark.enabled}
                        onClick={() => patchWatermark({ rotation: 0 })}
                        className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] hover:bg-muted disabled:opacity-40"
                      >
                        0°
                      </button>
                      <span className="min-w-8 text-right font-mono tabular-nums">{value.watermark.rotation}°</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={-45}
                    max={45}
                    step={5}
                    disabled={!value.watermark.enabled}
                    value={value.watermark.rotation}
                    aria-label="Watermark rotation angle"
                    onChange={(e) => patchWatermark({ rotation: Number(e.target.value) })}
                    className="w-full accent-[oklch(0.42_0.082_196)] disabled:opacity-40"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-border/70 pt-2.5">
        <label className="flex min-w-[220px] flex-1 items-center gap-2 text-xs text-muted-foreground">
          <span className="whitespace-nowrap font-medium">Footer / Batch</span>
          <input
            type="text"
            value={value.brandText}
            onChange={(e) => onChange({ ...value, brandText: e.target.value })}
            placeholder="e.g. Mathematics by Ved Sir · Lakshya Batch"
            className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring/40"
          />
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-foreground whitespace-nowrap">
          <input
            type="checkbox"
            checked={value.showHeaderMeta}
            onChange={(e) => onChange({ ...value, showHeaderMeta: e.target.checked })}
            className="size-3.5 accent-[oklch(0.42_0.082_196)]"
          />
          Show chapter &amp; marks header
        </label>
        <button
          type="button"
          onClick={resetEffects}
          className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground whitespace-nowrap shrink-0"
          title="Reset glass, glow, and mesh settings to defaults"
        >
          <RotateCcw className="size-3" />
          Reset effects
        </button>
      </div>
    </div>
  );
}
