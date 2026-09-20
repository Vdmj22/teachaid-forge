import katex from "katex";
import "katex/dist/katex.min.css";
import { useMemo } from "react";
import { cn } from "@/lib/utils";

function renderSegment(tex: string, display: boolean) {
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      output: "html",
      strict: false,
    });
  } catch {
    return escapeHtml(tex);
  }
}

function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function mathToHtml(source: string): string {
  const parts = source.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]*?\$)/g);
  return parts
    .map((part) => {
      if (part.startsWith("$$") && part.endsWith("$$") && part.length > 4)
        return renderSegment(part.slice(2, -2), true);
      if (part.startsWith("$") && part.endsWith("$") && part.length > 2)
        return renderSegment(part.slice(1, -1), false);
      return escapeHtml(part).replace(/\n/g, "<br/>");
    })
    .join("");
}

export function MathText({ children, className }: { children: string; className?: string }) {
  const html = useMemo(() => mathToHtml(children ?? ""), [children]);
  return (
    <div
      className={cn("math-body leading-relaxed", className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
