import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Circle,
  Eraser,
  Highlighter,
  Minus,
  MousePointer2,
  PenLine,
  Square,
  Trash2,
  Undo2,
  Zap,
} from "lucide-react";

export type InkTool = "none" | "pen" | "highlighter" | "line" | "arrow" | "rect" | "circle" | "eraser" | "laser";

const COLORS = [
  { hex: "#111111", name: "Black" },
  { hex: "#ef4444", name: "Red" },
  { hex: "#2563eb", name: "Blue" },
  { hex: "#10b981", name: "Green" },
  { hex: "#f59e0b", name: "Amber" },
  { hex: "#8b5cf6", name: "Violet" },
  { hex: "#ffffff", name: "White" },
] as const;

const inkSettings = {
  color: COLORS[1].hex as string,
  size: 4,
};

interface Props {
  value?: string | undefined;
  slideKey?: string | undefined;
  onChange: (dataUrl: string | undefined) => void;
  tool: InkTool;
}

interface Pt {
  x: number;
  y: number;
}

const MAX_HISTORY = 30;

function cloneCanvasBitmap(source: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement("canvas");
  copy.width = source.width;
  copy.height = source.height;
  const ctx = copy.getContext("2d");
  if (ctx && source.width > 0 && source.height > 0) {
    ctx.drawImage(source, 0, 0);
  }
  return copy;
}

/**
 * High-DPI, zero-lag transparent drawing overlay that sits directly above
 * slide content, watermark, and glass/mesh layers (z-30) and below the floating toolbar (z-40).
 */
export function InkLayer({ value, slideKey, onChange, tool }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const laserCanvasRef = useRef<HTMLCanvasElement>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const historyRef = useRef<HTMLCanvasElement[]>([]);
  const drawingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const startRef = useRef<Pt | null>(null);
  const pointsRef = useRef<Pt[]>([]);

  // Track which committed dataUrl + slideKey is currently painted to avoid redundant reloads
  const committedUrlRef = useRef<string | undefined>("__init");
  const activeSlideKeyRef = useRef<string | undefined>(slideKey);
  const latestValueRef = useRef<string | undefined>(value);
  latestValueRef.current = value;

  const toolRef = useRef<InkTool>(tool);
  toolRef.current = tool;

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Laser trail stored purely in refs and painted via requestAnimationFrame (zero React re-renders)
  const laserTrailRef = useRef<{ x: number; y: number; t: number }[]>([]);
  const laserPosRef = useRef<Pt | null>(null);

  function ensureBaseCanvas(w: number, h: number): HTMLCanvasElement {
    if (!baseCanvasRef.current) {
      baseCanvasRef.current = document.createElement("canvas");
    }
    if (baseCanvasRef.current.width !== w || baseCanvasRef.current.height !== h) {
      baseCanvasRef.current.width = w;
      baseCanvasRef.current.height = h;
    }
    return baseCanvasRef.current;
  }

  function paintDataUrlToCanvas(canvas: HTMLCanvasElement, dataUrl: string | undefined, expectedKey: string | undefined) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    if (!dataUrl) return;
    const img = new Image();
    img.onload = () => {
      // Guard against stale async load if the user already navigated to another slide
      if (activeSlideKeyRef.current !== expectedKey) return;
      if (latestValueRef.current !== dataUrl) return;
      const c = canvasRef.current;
      const drawCtx = c?.getContext("2d");
      if (!c || !drawCtx || c.width === 0 || c.height === 0) return;
      drawCtx.save();
      drawCtx.setTransform(1, 0, 0, 1, 0, 0);
      drawCtx.clearRect(0, 0, c.width, c.height);
      drawCtx.drawImage(img, 0, 0, c.width, c.height);
      drawCtx.restore();
    };
    img.src = dataUrl;
  }

  // Sync backing store dimensions (scaled by devicePixelRatio) on mount and container/window resize
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const nextW = Math.max(1, Math.round(rect.width * dpr));
      const nextH = Math.max(1, Math.round(rect.height * dpr));

      if (laserCanvasRef.current) {
        if (laserCanvasRef.current.width !== nextW || laserCanvasRef.current.height !== nextH) {
          laserCanvasRef.current.width = nextW;
          laserCanvasRef.current.height = nextH;
        }
      }

      if (canvas.width === nextW && canvas.height === nextH) return;

      // Preserve existing visible ink across window / fullscreen resize
      const hadBitmap = canvas.width > 0 && canvas.height > 0;
      const prevBitmap = hadBitmap ? cloneCanvasBitmap(canvas) : null;

      canvas.width = nextW;
      canvas.height = nextH;
      ensureBaseCanvas(nextW, nextH);

      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, nextW, nextH);
        if (latestValueRef.current) {
          paintDataUrlToCanvas(canvas, latestValueRef.current, activeSlideKeyRef.current);
        } else if (prevBitmap) {
          ctx.drawImage(prevBitmap, 0, 0, nextW, nextH);
        }
      }
    };

    syncSize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncSize) : null;
    ro?.observe(container);
    window.addEventListener("resize", syncSize);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", syncSize);
    };
  }, []);

  // Reload per-slide annotations whenever slideKey or value changes externally
  useEffect(() => {
    const slideChanged = activeSlideKeyRef.current !== slideKey;
    activeSlideKeyRef.current = slideKey;

    if (!slideChanged && committedUrlRef.current === value) return;
    committedUrlRef.current = value;

    drawingRef.current = false;
    pointerIdRef.current = null;
    startRef.current = null;
    pointsRef.current = [];
    if (slideChanged) {
      historyRef.current = [];
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    paintDataUrlToCanvas(canvas, value, slideKey);
  }, [value, slideKey]);

  // Smooth requestAnimationFrame loop for Laser Pointer (zero React state updates per frame)
  useEffect(() => {
    const laserCanvas = laserCanvasRef.current;
    if (tool !== "laser") {
      laserTrailRef.current = [];
      laserPosRef.current = null;
      if (laserCanvas) {
        laserCanvas.getContext("2d")?.clearRect(0, 0, laserCanvas.width, laserCanvas.height);
      }
      return;
    }

    let rafId = 0;
    const renderLaser = () => {
      const lc = laserCanvasRef.current;
      const ctx = lc?.getContext("2d");
      if (lc && ctx) {
        ctx.clearRect(0, 0, lc.width, lc.height);
        const now = performance.now();
        laserTrailRef.current = laserTrailRef.current.filter((pt) => now - pt.t < 380);
        const trail = laserTrailRef.current;
        const unit = Math.max(1, lc.width / 1600);

        for (let i = 0; i < trail.length; i++) {
          const pt = trail[i]!;
          const progress = (i + 1) / trail.length;
          ctx.beginPath();
          ctx.fillStyle = `rgba(255, 32, 32, ${(progress * 0.45).toFixed(3)})`;
          ctx.arc(pt.x, pt.y, (5 + progress * 6) * unit, 0, Math.PI * 2);
          ctx.fill();
        }
        if (laserPosRef.current) {
          ctx.save();
          ctx.shadowColor = "#ff1a1a";
          ctx.shadowBlur = 14 * unit;
          ctx.fillStyle = "#ff2424";
          ctx.beginPath();
          ctx.arc(laserPosRef.current.x, laserPosRef.current.y, 10 * unit, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(renderLaser);
    };
    rafId = window.requestAnimationFrame(renderLaser);
    return () => window.cancelAnimationFrame(rafId);
  }, [tool]);

  // Global Undo / Clear events dispatched by InkToolbar
  useEffect(() => {
    const handleUndo = () => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      const prev = historyRef.current.pop();
      if (!canvas || !ctx || !prev) return;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(prev, 0, 0, canvas.width, canvas.height);
      ctx.restore();
      const url = canvas.toDataURL("image/png");
      committedUrlRef.current = url;
      onChangeRef.current(url);
    };

    const handleClear = () => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        if (canvas.width > 0 && canvas.height > 0) {
          historyRef.current.push(cloneCanvasBitmap(canvas));
          if (historyRef.current.length > MAX_HISTORY) historyRef.current.shift();
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      committedUrlRef.current = undefined;
      onChangeRef.current(undefined);
    };

    window.addEventListener("ink:undo", handleUndo);
    window.addEventListener("ink:clear", handleClear);
    return () => {
      window.removeEventListener("ink:undo", handleUndo);
      window.removeEventListener("ink:clear", handleClear);
    };
  }, []);

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>): Pt {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  function configureStroke(ctx: CanvasRenderingContext2D, activeTool: InkTool, canvasWidth: number) {
    const unit = Math.max(0.75, canvasWidth / 1600);
    const baseSize = inkSettings.size * unit;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalCompositeOperation = activeTool === "eraser" ? "destination-out" : "source-over";
    ctx.globalAlpha = activeTool === "highlighter" ? 0.34 : 1;
    ctx.strokeStyle = inkSettings.color;
    ctx.fillStyle = inkSettings.color;
    ctx.lineWidth =
      activeTool === "highlighter"
        ? baseSize * 5.5
        : activeTool === "eraser"
          ? baseSize * 7.5
          : baseSize;
  }

  function strokeSmoothPath(ctx: CanvasRenderingContext2D, pts: Pt[]) {
    if (pts.length === 0) return;
    ctx.beginPath();
    if (pts.length === 1) {
      const p = pts[0]!;
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + 0.01, p.y + 0.01);
      ctx.stroke();
      return;
    }
    ctx.moveTo(pts[0]!.x, pts[0]!.y);
    for (let i = 1; i < pts.length - 1; i++) {
      const cur = pts[i]!;
      const next = pts[i + 1]!;
      ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + next.x) / 2, (cur.y + next.y) / 2);
    }
    const last = pts[pts.length - 1]!;
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const activeTool = toolRef.current;
    if (activeTool === "none") return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.stopPropagation();
    e.preventDefault();

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || canvas.width === 0 || canvas.height === 0) return;

    const p = getPoint(e);
    if (activeTool === "laser") {
      laserPosRef.current = p;
      laserTrailRef.current.push({ x: p.x, y: p.y, t: performance.now() });
      return;
    }

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore if browser denies capture */
    }

    // Save undo snapshot & fast offscreen base copy for highlighter/shapes
    historyRef.current.push(cloneCanvasBitmap(canvas));
    if (historyRef.current.length > MAX_HISTORY) historyRef.current.shift();

    const base = ensureBaseCanvas(canvas.width, canvas.height);
    const baseCtx = base.getContext("2d");
    if (baseCtx) {
      baseCtx.clearRect(0, 0, base.width, base.height);
      baseCtx.drawImage(canvas, 0, 0);
    }

    drawingRef.current = true;
    pointerIdRef.current = e.pointerId;
    startRef.current = p;
    pointsRef.current = [p];

    if (activeTool === "pen" || activeTool === "eraser" || activeTool === "highlighter") {
      ctx.save();
      configureStroke(ctx, activeTool, canvas.width);
      strokeSmoothPath(ctx, pointsRef.current);
      ctx.restore();
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const activeTool = toolRef.current;
    if (activeTool === "none") return;

    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;

    const p = getPoint(e);
    if (activeTool === "laser") {
      laserPosRef.current = p;
      laserTrailRef.current.push({ x: p.x, y: p.y, t: performance.now() });
      return;
    }

    if (!drawingRef.current || pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();

    const ctx = canvas.getContext("2d");
    const s = startRef.current;
    if (!ctx || !s) return;

    if (activeTool === "pen" || activeTool === "eraser") {
      const pts = pointsRef.current;
      const prev = pts[pts.length - 1] ?? s;
      pts.push(p);

      ctx.save();
      configureStroke(ctx, activeTool, canvas.width);
      ctx.beginPath();
      if (pts.length >= 3) {
        const p0 = pts[pts.length - 3]!;
        const p1 = pts[pts.length - 2]!;
        const p2 = pts[pts.length - 1]!;
        const mid1x = (p0.x + p1.x) / 2;
        const mid1y = (p0.y + p1.y) / 2;
        const mid2x = (p1.x + p2.x) / 2;
        const mid2y = (p1.y + p2.y) / 2;
        ctx.moveTo(mid1x, mid1y);
        ctx.quadraticCurveTo(p1.x, p1.y, mid2x, mid2y);
      } else {
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    const base = baseCanvasRef.current;
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (base) ctx.drawImage(base, 0, 0);
    configureStroke(ctx, activeTool, canvas.width);

    if (activeTool === "highlighter") {
      pointsRef.current.push(p);
      strokeSmoothPath(ctx, pointsRef.current);
      ctx.restore();
      return;
    }

    ctx.beginPath();
    if (activeTool === "line" || activeTool === "arrow") {
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(p.x, p.y);
      if (activeTool === "arrow") {
        const angle = Math.atan2(p.y - s.y, p.x - s.x);
        const headLen = Math.max(14, ctx.lineWidth * 4.2);
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - headLen * Math.cos(angle - 0.45), p.y - headLen * Math.sin(angle - 0.45));
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - headLen * Math.cos(angle + 0.45), p.y - headLen * Math.sin(angle + 0.45));
      }
    } else if (activeTool === "rect") {
      ctx.rect(s.x, s.y, p.x - s.x, p.y - s.y);
    } else if (activeTool === "circle") {
      ctx.ellipse(
        (s.x + p.x) / 2,
        (s.y + p.y) / 2,
        Math.abs(p.x - s.x) / 2,
        Math.abs(p.y - s.y) / 2,
        0,
        0,
        Math.PI * 2,
      );
    }
    ctx.stroke();
    ctx.restore();
  }

  function finishStroke(e?: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    if (e && pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;

    const canvas = canvasRef.current;
    if (e && canvas) {
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        /* ignore */
      }
    }

    drawingRef.current = false;
    pointerIdRef.current = null;
    startRef.current = null;
    pointsRef.current = [];

    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    const url = canvas.toDataURL("image/png");
    committedUrlRef.current = url;
    onChangeRef.current(url);
  }

  const active = tool !== "none";

  return (
    <div
      ref={containerRef}
      data-testid="slide-ink-layer"
      className="absolute inset-0 z-30 select-none"
      style={{
        pointerEvents: active ? "auto" : "none",
        cursor: tool === "laser" ? "none" : active ? "crosshair" : "default",
      }}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none"
        style={{ pointerEvents: active ? "auto" : "none" }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onPointerLeave={() => {
          if (toolRef.current === "laser") laserPosRef.current = null;
        }}
        onClick={(e) => {
          if (active) e.stopPropagation();
        }}
      />
      <canvas
        ref={laserCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 block h-full w-full"
      />
    </div>
  );
}

const TOOLS: { id: InkTool; label: string; icon: typeof PenLine }[] = [
  { id: "none", label: "Pointer / Select (no drawing)", icon: MousePointer2 },
  { id: "pen", label: "Pen", icon: PenLine },
  { id: "highlighter", label: "Highlighter", icon: Highlighter },
  { id: "line", label: "Line", icon: Minus },
  { id: "arrow", label: "Arrow", icon: ArrowUpRight },
  { id: "rect", label: "Rectangle", icon: Square },
  { id: "circle", label: "Circle", icon: Circle },
  { id: "eraser", label: "Eraser", icon: Eraser },
  { id: "laser", label: "Laser pointer", icon: Zap },
];

export function InkToolbar({ tool, setTool }: { tool: InkTool; setTool: (t: InkTool) => void }) {
  const [color, setColor] = useState<string>(inkSettings.color);
  const [size, setSize] = useState<number>(inkSettings.size);

  function selectColor(hex: string) {
    inkSettings.color = hex;
    setColor(hex);
    if (tool === "none" || tool === "eraser") {
      setTool("pen");
    }
  }

  function changeSize(next: number) {
    inkSettings.size = next;
    setSize(next);
  }

  return (
    <div
      className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-card p-1.5 shadow-paper"
      onClick={(e) => e.stopPropagation()}
    >
      {TOOLS.map((t) => (
        <button
          key={t.id}
          type="button"
          title={t.label}
          aria-label={t.label}
          aria-pressed={tool === t.id}
          onClick={() => setTool(t.id)}
          className={`rounded-md p-2 transition-colors ${
            tool === t.id ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted"
          }`}
        >
          <t.icon className="size-4" />
        </button>
      ))}
      <span className="mx-1 h-6 w-px bg-border" />
      {COLORS.map((c) => (
        <button
          key={c.hex}
          type="button"
          title={c.name}
          aria-label={`Colour ${c.name}`}
          aria-pressed={color === c.hex}
          onClick={() => selectColor(c.hex)}
          className={`size-6 rounded-full border border-border transition-transform ${
            color === c.hex ? "scale-110 ring-2 ring-ring ring-offset-1" : "hover:scale-105"
          }`}
          style={{ backgroundColor: c.hex }}
        />
      ))}
      <label className="mx-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
        <input
          type="range"
          min={2}
          max={14}
          value={size}
          onChange={(e) => changeSize(Number(e.target.value))}
          className="w-20 accent-[oklch(0.42_0.082_196)]"
          aria-label="Brush size"
        />
        <span className="w-7 font-mono tabular-nums">{size}px</span>
      </label>
      <button
        type="button"
        title="Undo"
        aria-label="Undo"
        onClick={() => window.dispatchEvent(new Event("ink:undo"))}
        className="rounded-md p-2 text-foreground hover:bg-muted"
      >
        <Undo2 className="size-4" />
      </button>
      <button
        type="button"
        title="Clear drawing"
        aria-label="Clear drawing"
        onClick={() => window.dispatchEvent(new Event("ink:clear"))}
        className="rounded-md p-2 text-destructive hover:bg-muted"
      >
        <Trash2 className="size-4" />
      </button>
    </div>
  );
}
