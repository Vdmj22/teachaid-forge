import React, { useMemo, useState } from "react";
import { extractSvgFromDataUrl, normalizeFigureSvg } from "@/lib/figure-roundtrip";

interface QuestionFigureProps {
  figureSvg?: string | null | undefined;
  diagramDataUrl?: string | null | undefined;
  imageUrl?: string | null | undefined;
  alt?: string | undefined;
  className?: string | undefined;
  loading?: "lazy" | "eager" | undefined;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy | undefined;
  onBroken?: (() => void) | undefined;
}

const ALLOWED_SVG_TAGS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "defs",
  "marker",
  "clippath",
  "lineargradient",
  "radialgradient",
  "stop",
  "pattern",
  "mask",
  "use",
  "title",
  "desc",
]);

const SVG_ATTR_TO_REACT: Record<string, string> = {
  viewbox: "viewBox",
  preserveaspectratio: "preserveAspectRatio",
  "stroke-width": "strokeWidth",
  "stroke-dasharray": "strokeDasharray",
  "stroke-dashoffset": "strokeDashoffset",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  "stroke-miterlimit": "strokeMiterlimit",
  "stroke-opacity": "strokeOpacity",
  "fill-opacity": "fillOpacity",
  "fill-rule": "fillRule",
  "clip-rule": "clipRule",
  "clip-path": "clipPath",
  "font-family": "fontFamily",
  "font-size": "fontSize",
  "font-style": "fontStyle",
  "font-weight": "fontWeight",
  "text-anchor": "textAnchor",
  "dominant-baseline": "dominantBaseline",
  "alignment-baseline": "alignmentBaseline",
  "letter-spacing": "letterSpacing",
  "marker-start": "markerStart",
  "marker-mid": "markerMid",
  "marker-end": "markerEnd",
  "stop-color": "stopColor",
  "stop-opacity": "stopOpacity",
  "vector-effect": "vectorEffect",
  "paint-order": "paintOrder",
  "shape-rendering": "shapeRendering",
  markerwidth: "markerWidth",
  markerheight: "markerHeight",
  markerunits: "markerUnits",
  refx: "refX",
  refy: "refY",
  gradientunits: "gradientUnits",
  gradienttransform: "gradientTransform",
  patternunits: "patternUnits",
  patterntransform: "patternTransform",
  spreadmethod: "spreadMethod",
  class: "className",
  "xlink:href": "href",
};

const ALLOWED_SVG_ATTRS = new Set([
  "id",
  "viewBox",
  "preserveAspectRatio",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "dx",
  "dy",
  "d",
  "points",
  "transform",
  "fill",
  "fillOpacity",
  "fillRule",
  "stroke",
  "strokeWidth",
  "strokeDasharray",
  "strokeDashoffset",
  "strokeLinecap",
  "strokeLinejoin",
  "strokeMiterlimit",
  "strokeOpacity",
  "opacity",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "textAnchor",
  "dominantBaseline",
  "alignmentBaseline",
  "letterSpacing",
  "markerStart",
  "markerMid",
  "markerEnd",
  "markerWidth",
  "markerHeight",
  "markerUnits",
  "orient",
  "refX",
  "refY",
  "clipPath",
  "clipRule",
  "mask",
  "offset",
  "stopColor",
  "stopOpacity",
  "gradientUnits",
  "gradientTransform",
  "patternUnits",
  "patternTransform",
  "spreadMethod",
  "vectorEffect",
  "paintOrder",
  "shapeRendering",
  "href",
  "className",
  "width",
  "height",
]);

function svgTagName(rawTag: string): string | null {
  const lower = rawTag.toLowerCase();
  if (!ALLOWED_SVG_TAGS.has(lower)) return null;
  if (lower === "clippath") return "clipPath";
  if (lower === "lineargradient") return "linearGradient";
  if (lower === "radialgradient") return "radialGradient";
  return lower;
}

const ROOT_SVG_DISALLOWED_STYLE_PROPS = new Set([
  "width",
  "minWidth",
  "maxWidth",
  "height",
  "minHeight",
  "maxHeight",
  "overflow",
  "overflowX",
  "overflowY",
  "display",
  "margin",
]);

function normalizeSvgFontSizeValue(raw: string, isItalic: boolean): string {
  const m = raw.trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*(px|pt)?$/i);
  if (!m) return raw;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num <= 0) return raw;
  const unit = (m[2]?.toLowerCase() ?? "") as "" | "px" | "pt";
  const px = unit === "pt" ? num * (4 / 3) : num;
  if (px >= 11.5) return raw;
  const target = isItalic ? 12.5 : 12;
  return unit === "px" || unit === "pt" ? `${target}px` : String(target);
}

function parseSafeSvgStyle(rawStyle: string, isRootSvg = false): React.CSSProperties | undefined {
  const out: Record<string, string> = {};
  for (const decl of rawStyle.split(";")) {
    const idx = decl.indexOf(":");
    if (idx === -1) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!val || /url\s*\(|expression\s*\(|javascript:/i.test(val)) continue;
    const reactProp = SVG_ATTR_TO_REACT[prop] ?? prop;
    if (isRootSvg && ROOT_SVG_DISALLOWED_STYLE_PROPS.has(reactProp)) continue;
    if (ALLOWED_SVG_ATTRS.has(reactProp)) out[reactProp] = val;
  }
  return Object.keys(out).length ? (out as React.CSSProperties) : undefined;
}

function stripClippingClasses(className: string): string {
  return className
    .split(/\s+/)
    .filter((token) => {
      if (!token) return false;
      if (/^(?:overflow-hidden|overflow-clip|overflow-x-hidden|overflow-y-hidden)$/.test(token)) return false;
      if (/^(?:max-h-|h-)/.test(token)) return false;
      return true;
    })
    .join(" ");
}

function domNodeToReact(
  node: ChildNode,
  key: string,
  isRootSvg = false,
  inheritedItalic = false,
): React.ReactNode {
  if (node.nodeType === 3) {
    return node.textContent;
  }
  if (node.nodeType !== 1) return null;
  const el = node as Element;
  const tag = svgTagName(el.tagName);
  if (!tag) return null;

  const props: Record<string, unknown> = { key };
  let rootInlineStyle: React.CSSProperties | undefined;
  let inlineStyleObj: Record<string, string> | undefined;
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i]!;
    const lowerName = attr.name.toLowerCase();
    if (lowerName.startsWith("on")) continue;
    if (lowerName === "style") {
      const styleObj = parseSafeSvgStyle(attr.value, isRootSvg);
      if (styleObj) {
        if (isRootSvg) rootInlineStyle = styleObj;
        else {
          inlineStyleObj = { ...(styleObj as Record<string, string>) };
          props["style"] = inlineStyleObj;
        }
      }
      continue;
    }
    const reactName = SVG_ATTR_TO_REACT[lowerName] ?? attr.name;
    if (!ALLOWED_SVG_ATTRS.has(reactName)) continue;
    if (reactName === "href" && !attr.value.trim().startsWith("#")) continue;
    if ((reactName === "width" || reactName === "height") && isRootSvg) continue;
    if (/javascript:|vbscript:|data\s*:\s*text\/html/i.test(attr.value)) continue;
    props[reactName] = attr.value;
  }

  const fontStyleRaw = String(inlineStyleObj?.["fontStyle"] ?? props["fontStyle"] ?? "").trim().toLowerCase();
  const isItalic =
    fontStyleRaw === "italic" || fontStyleRaw === "oblique"
      ? true
      : fontStyleRaw === "normal"
        ? false
        : inheritedItalic;

  if (!isRootSvg && (tag === "g" || tag === "text" || tag === "tspan")) {
    if (typeof props["fontSize"] === "string") {
      props["fontSize"] = normalizeSvgFontSizeValue(props["fontSize"], isItalic);
    }
    if (inlineStyleObj && typeof inlineStyleObj["fontSize"] === "string") {
      inlineStyleObj["fontSize"] = normalizeSvgFontSizeValue(inlineStyleObj["fontSize"], isItalic);
    }
  }

  if (isRootSvg) {
    props["className"] = "question-figure-svg block w-full max-w-[300px] h-auto max-h-none overflow-visible mx-auto my-2";
    props["role"] = "img";
    props["preserveAspectRatio"] = "xMidYMid meet";
    props["overflow"] = "visible";
    props["style"] = {
      ...(rootInlineStyle ?? {}),
      display: "block",
      margin: "8px auto",
      width: "100%",
      height: "auto",
      maxHeight: "none",
      overflow: "visible",
    };
  }

  const children: React.ReactNode[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = domNodeToReact(el.childNodes[i]!, `${key}-${i}`, false, isItalic);
    if (child !== null && child !== undefined) children.push(child);
  }
  return React.createElement(tag, props, ...children);
}

function buildSafeSvgElement(cleanSvg: string, alt: string): React.ReactNode | null {
  if (typeof DOMParser === "undefined") return null;
  const parser = new DOMParser();
  let svgEl: Element | null = null;

  const xmlDoc = parser.parseFromString(cleanSvg, "image/svg+xml");
  if (!xmlDoc.querySelector("parsererror")) {
    const root = xmlDoc.documentElement;
    if (root && root.tagName.toLowerCase() === "svg") svgEl = root;
  }

  if (!svgEl) {
    const htmlDoc = parser.parseFromString(cleanSvg, "text/html");
    svgEl = htmlDoc.querySelector("svg");
  }
  if (!svgEl) return null;

  const rendered = domNodeToReact(svgEl, "svg-root", true);
  if (!React.isValidElement(rendered)) return null;
  return React.cloneElement(rendered as React.ReactElement<Record<string, unknown>>, {
    "aria-label": alt,
  });
}

/**
 * Renders a question's diagram cleanly:
 * 1. Whenever `figure_svg` is non-empty and valid, ALWAYS renders inline sanitized SVG
 *    inside an unclipped container with proportional `xMidYMid meet` scaling,
 *    and NEVER renders an `<img>` element for `diagram_data_url` / `image_url`.
 * 2. When `figure_svg` is absent, falls back to `diagram_data_url` / `image_url`
 *    with an `onError` handler that hides broken images cleanly instead of showing a broken icon.
 */
export function QuestionFigure({
  figureSvg,
  diagramDataUrl,
  imageUrl,
  alt = "Question diagram",
  className = "w-full rounded-md border border-border bg-white object-contain",
  loading = "lazy",
  referrerPolicy,
  onBroken,
}: QuestionFigureProps) {
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);

  const normalizedSvg = useMemo(
    () => normalizeFigureSvg(figureSvg) ?? extractSvgFromDataUrl(diagramDataUrl),
    [figureSvg, diagramDataUrl],
  );
  const inlineSvgNode = useMemo(
    () => (normalizedSvg ? buildSafeSvgElement(normalizedSvg, alt) : null),
    [normalizedSvg, alt],
  );

  // Rule 1: If figure_svg is present, ALWAYS render figure_svg and never render fallback <img>.
  if (normalizedSvg) {
    if (!inlineSvgNode) return null;
    const safeContainerClass = stripClippingClasses(className);
    return (
      <div
        className={`question-figure-svg-wrap flex items-center justify-center overflow-visible ${safeContainerClass}`}
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          height: "auto",
          maxHeight: "none",
          overflow: "visible",
          padding: "2px 4px",
        }}
        data-figure-source="svg"
      >
        {inlineSvgNode}
      </div>
    );
  }

  // Rule 2: Fallback <img> for diagram_data_url / image_url, hidden cleanly on load error.
  const fallbackSrc = (diagramDataUrl || imageUrl || "").trim();
  if (!fallbackSrc || brokenSrc === fallbackSrc) return null;

  return (
    <img
      src={fallbackSrc}
      alt={alt}
      loading={loading}
      referrerPolicy={referrerPolicy}
      className={className}
      onError={() => {
        setBrokenSrc(fallbackSrc);
        onBroken?.();
      }}
    />
  );
}
