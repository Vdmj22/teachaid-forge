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

const COLORS = ["#111111", "#d92d20", "#1570ef", "#079455", "#f79009", "#7a5af8", "#ffffff"];
const W = 1600;
const H = 900;

interface Props {
  value?: string | undefined;
  onChange: (dataUrl: string | undefined) => void;
  tool: InkTool;
}

/** Transparent drawing layer that sits over a 16:9 slide. */
export function InkLayer({ value, onChange, tool }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const history = useRef<ImageData[]>([]);
  const start = useRef<{ x: number; y: number } | null>(null);
  const snapshot = useRef<ImageData | null>(null);
  const [laser, setLaser] = useState<{ x: number; y: number } | null>(null);
  const trail = useRef<{ x: number; y: number; t: number }[]>([]);
  const [, force] = useState(0);
  const loadedFor = useRef<string | undefined>("__init");

  const ctx = () => canvasRef.current?.getContext("2d") ?? null;

  useEffect(() => {
    if (loadedFor.current === value) return;
    loadedFor.current = value;
    const c = ctx();
    if (!c) return;
    c.clearRect(0, 0, W, H);
    history.current = [];
    if (value) {
      const img = new Image();
      img.onload = () => c.drawImage(img, 0, 0, W, H);
      img.src = value;
    }
  }, [value]);

  useEffect(() => {
    if (tool !== "laser") return;
    const id = setInterval(() => {
      const now = Date.now();
      trail.current = trail.current.filter((p) => now - p.t < 400);
      force((n) => n + 1);
    }, 40);
    return () => clearInterval(id);
  }, [tool]);

  const pos = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  const settings = () => (window as unknown as { __ink?: { color: string; size: number } }).__ink ?? { color: COLORS[1]!, size: 4 };

  function style(c: CanvasRenderingContext2D) {
    const { color, size } = settings();
    c.lineCap = "round";
    c.lineJoin = "round";
    c.globalCompositeOperation = tool === "eraser" ? "destination-out" : "source-over";
    c.globalAlpha = tool === "highlighter" ? 0.35 : 1;
    c.strokeStyle = color;
    c.lineWidth = tool === "highlighter" ? size * 6 : tool === "eraser" ? size * 8 : size;
  }

  function down(e: React.PointerEvent) {
    if (tool === "none") return;
    e.stopPropagation();
    const p = pos(e);
    if (tool === "laser") return;
    const c = ctx();
    if (!c) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    history.current.push(c.getImageData(0, 0, W, H));
    if (history.current.length > 30) history.current.shift();
    start.current = p;
    snapshot.current = c.getImageData(0, 0, W, H);
    style(c);
    c.beginPath();
    c.moveTo(p.x, p.y);
  }

  function move(e: React.PointerEvent) {
    const p = pos(e);
    if (tool === "laser") {
      setLaser(p);
      trail.current.push({ ...p, t: Date.now() });
      return;
    }
    const c = ctx();
    const s = start.current;
    if (!c || !s) return;
    if (tool === "pen" || tool === "highlighter" || tool === "eraser") {
      if (tool === "highlighter") {
        c.putImageData(snapshot.current!, 0, 0);
        style(c);
        c.lineTo(p.x, p.y);
        c.stroke();
      } else {
        c.lineTo(p.x, p.y);
        c.stroke();
      }
      return;
    }
    c.putImageData(snapshot.current!, 0, 0);
    style(c);
    c.beginPath();
    if (tool === "line" || tool === "arrow") {
      c.moveTo(s.x, s.y);
      c.lineTo(p.x, p.y);
      if (tool === "arrow") {
        const a = Math.atan2(p.y - s.y, p.x - s.x);
        const L = 14 + c.lineWidth * 3;
        c.moveTo(p.x, p.y);
        c.lineTo(p.x - L * Math.cos(a - 0.45), p.y - L * Math.sin(a - 0.45));
        c.moveTo(p.x, p.y);
        c.lineTo(p.x - L * Math.cos(a + 0.45), p.y - L * Math.sin(a + 0.45));
      }
    } else if (tool === "rect") {
      c.rect(s.x, s.y, p.x - s.x, p.y - s.y);
    } else if (tool === "circle") {
      c.ellipse((s.x + p.x) / 2, (s.y + p.y) / 2, Math.abs(p.x - s.x) / 2, Math.abs(p.y - s.y) / 2, 0, 0, Math.PI * 2);
    }
    c.stroke();
  }

  function up() {
    if (!start.current) return;
    start.current = null;
    const c = ctx();
    if (c) {
      c.globalAlpha = 1;
      c.globalCompositeOperation = "source-over";
    }
    const url = canvasRef.current!.toDataURL("image/png");
    loadedFor.current = url;
    onChange(url);
  }

  // expose undo / clear via DOM events
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const undo = () => {
      const c = ctx();
      const prev = history.current.pop();
      if (!c || !prev) return;
      c.putImageData(prev, 0, 0);
      const url = el.toDataURL("image/png");
      loadedFor.current = url;
      onChange(url);
    };
    const clear = () => {
      ctx()?.clearRect(0, 0, W, H);
      history.current = [];
      loadedFor.current = undefined;
      onChange(undefined);
    };
    window.addEventListener("ink:undo", undo);
    window.addEventListener("ink:clear", clear);
    return () => {
      window.removeEventListener("ink:undo", undo);
      window.removeEventListener("ink:clear", clear);
    };
  }, [onChange]);

  const active = tool !== "none";
  return (
    <div className={`absolute inset-0 ${active ? "" : "pointer-events-none"}`} style={{ cursor: tool === "laser" ? "none" : active ? "crosshair" : "default" }}>
      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        className="h-full w-full touch-none"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={() => { up(); setLaser(null); }}
        onClick={(e) => active && e.stopPropagation()}
      />
      {tool === "laser" && (
        <svg viewBox={`0 0 ${W} ${H}`} className="pointer-events-none absolute inset-0 h-full w-full">
          {trail.current.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={6 + (i / trail.current.length) * 6} fill="#ff1a1a" opacity={(i / trail.current.length) * 0.5} />
          ))}
          {laser && <circle cx={laser.x} cy={laser.y} r={12} fill="#ff1a1a" style={{ filter: "drop-shadow(0 0 10px #ff1a1a)" }} />}
        </svg>
      )}
    </div>
  );
}

const TOOLS: { id: InkTool; label: string; icon: typeof PenLine }[] = [
  { id: "none", label: "Pointer (no drawing)", icon: MousePointer2 },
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
  const [color, setColor] = useState(COLORS[1]!);
  const [size, setSize] = useState(4);
  useEffect(() => {
    (window as unknown as { __ink?: { color: string; size: number } }).__ink = { color, size };
  }, [color, size]);
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-card p-1.5 shadow-paper" onClick={(e) => e.stopPropagation()}>
      {TOOLS.map((t) => (
        <button
          key={t.id}
          title={t.label}
          aria-label={t.label}
          onClick={() => setTool(t.id)}
          className={`rounded-md p-2 ${tool === t.id ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
        >
          <t.icon className="size-4" />
        </button>
      ))}
      <span className="mx-1 h-6 w-px bg-border" />
      {COLORS.map((c) => (
        <button
          key={c}
          aria-label={`Colour ${c}`}
          onClick={() => setColor(c)}
          className={`size-6 rounded-full border border-border ${color === c ? "ring-2 ring-ring ring-offset-1" : ""}`}
          style={{ background: c }}
        />
      ))}
      <input type="range" min={2} max={14} value={size} onChange={(e) => setSize(Number(e.target.value))} className="mx-1 w-20" aria-label="Pen size" />
      <button title="Undo" aria-label="Undo" onClick={() => window.dispatchEvent(new Event("ink:undo"))} className="rounded-md p-2 hover:bg-muted"><Undo2 className="size-4" /></button>
      <button title="Clear drawing" aria-label="Clear drawing" onClick={() => window.dispatchEvent(new Event("ink:clear"))} className="rounded-md p-2 text-destructive hover:bg-muted"><Trash2 className="size-4" /></button>
    </div>
  );
}
