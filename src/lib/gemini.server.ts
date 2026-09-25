const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const TEXT_MODEL = "gemini-3.6-flash";
const IMAGE_MODEL = "gemini-3.1-flash-image";

type GeminiPart = {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
};

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
  error?: { message?: string; status?: string };
};

export class GeminiServiceError extends Error {
  readonly code: "quota" | "busy" | "configuration" | "provider";
  readonly retryAfterSeconds: number | undefined;

  constructor(
    code: GeminiServiceError["code"],
    message: string,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "GeminiServiceError";
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type GeminiFile = { name: string; mimeType: string; dataUrl: string };

function getApiKey() {
  const key = process.env["GEMINI_API_KEY_NEW"] || process.env["GEMINI_API_KEY"];
  if (!key) throw new Error("Gemini is not connected. Add GEMINI_API_KEY to run this action.");
  return key;
}

function dataPart(file: GeminiFile) {
  const comma = file.dataUrl.indexOf(",");
  if (comma < 0) throw new Error(`The file ${file.name} could not be read.`);
  return {
    inlineData: {
      mimeType: file.mimeType || "application/pdf",
      data: file.dataUrl.slice(comma + 1),
    },
  };
}

async function requestGemini(model: string, body: Record<string, unknown>, attempts = 5) {
  const key = getApiKey();
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const response = await fetch(`${GEMINI_API_BASE}/models/${model}:generateContent?key=${key}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as GeminiResponse;
    if (response.ok) return payload;

    const detail = payload.error?.message || `Request failed with status ${response.status}.`;
    const retryHeader = Number(response.headers.get("retry-after"));
    const retryMatch = detail.match(/retry in\s+([\d.]+)s/i);
    const retryAfterSeconds = Number.isFinite(retryHeader) && retryHeader > 0
      ? Math.ceil(retryHeader)
      : retryMatch
        ? Math.ceil(Number(retryMatch[1]))
        : undefined;

    // A free-tier quota response will not recover by retrying immediately. Return control
    // to the screen so the user's pasted text and selected files remain intact.
    if (response.status === 429) {
      const waitMessage = retryAfterSeconds
        ? ` Try again in about ${retryAfterSeconds} seconds.`
        : " Try again shortly, or check your Gemini billing and rate limits.";
      throw new GeminiServiceError(
        "quota",
        `Gemini's request limit has been reached.${waitMessage}`,
        retryAfterSeconds,
      );
    }

    const isBusy = response.status === 503 || /high demand|overloaded/i.test(detail);
    const canRetry = isBusy || response.status >= 500;
    if (canRetry && attempt < attempts - 1) {
      const wait = retryAfterSeconds
        ? retryAfterSeconds * 1000
        : 800 * 2 ** attempt + Math.random() * 400;
      await new Promise((resolve) => setTimeout(resolve, wait));
      continue;
    }

    if (isBusy) {
      throw new GeminiServiceError(
        "busy",
        "Gemini is busy right now. It was retried a few times — please try again in a minute.",
        retryAfterSeconds,
      );
    }
    if (response.status === 400 && /api key/i.test(detail)) {
      throw new GeminiServiceError(
        "configuration",
        "The Gemini API key is invalid or cannot use the selected model.",
      );
    }
    throw new GeminiServiceError("provider", `Gemini request failed: ${detail}`);
  }
  throw new GeminiServiceError("provider", "Gemini did not return a response.");
}

const SCHEMA_DROP = new Set(["additionalProperties", "$schema", "definitions", "$defs", "exclusiveMinimum", "exclusiveMaximum", "default", "examples"]);

function sanitizeSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeSchema);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SCHEMA_DROP.has(key)) continue;
      out[key] = sanitizeSchema(val);
    }
    return out;
  }
  return value;
}

export async function generateStructured<T>({
  instruction,
  prompt,
  files = [],
  schema,
}: {
  instruction: string;
  prompt: string;
  files?: GeminiFile[];
  schema: Record<string, unknown>;
}): Promise<T> {
  const payload = await requestGemini(TEXT_MODEL, {
    systemInstruction: { parts: [{ text: instruction }] },
    contents: [{ role: "user", parts: [{ text: prompt }, ...files.map(dataPart)] }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: sanitizeSchema(schema),
    },
  });
  const text = payload.candidates?.[0]?.content?.parts?.find((part) => part.text)?.text;
  if (!text) throw new Error("Gemini returned no structured result.");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Gemini returned an unreadable structured result.");
  }
}

const DIAGRAM_BRIEF = (description: string, question: string) =>
  `Question: ${question}\n\nFigure specification: ${description}`;

async function generateRasterDiagram(description: string, question: string) {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new Error("AI image generation is not configured.");
  const prompt = `Create a clean, accurate monochrome academic exam diagram for this question.\n\n${DIAGRAM_BRIEF(description, question)}\n\nUse a white background, crisp black lines, clear labels only where required by the specification, no decorative elements, no answer annotations, no watermark, and no title. The diagram must be suitable for printing in a CBSE or ICSE question paper.`;
  const res = await fetch("https://ai.gateway.lovable.dev/v1/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "openai/gpt-image-2.5-sunburst", prompt }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    data?: Array<{ b64_json?: string }>;
    error?: { message?: string } | string;
    message?: string;
  };
  if (!res.ok) {
    const msg = typeof payload.error === "string" ? payload.error : payload.error?.message || payload.message;
    throw new Error(msg || `Image generation failed (${res.status}).`);
  }
  const b64 = payload.data?.[0]?.b64_json;
  if (!b64) throw new Error("No diagram image was returned.");
  return { mimeType: "image/png", dataUrl: `data:image/png;base64,${b64}` };
}

function cleanSvg(raw: string) {
  const start = raw.indexOf("<svg");
  const end = raw.lastIndexOf("</svg>");
  if (start < 0 || end < 0) throw new Error("Gemini did not return a usable diagram.");
  let svg = raw.slice(start, end + 6);
  // Strip anything that could execute or load remote content.
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*"(?!#)[^"]*"/gi, "");
  if (!/viewBox=/.test(svg)) svg = svg.replace("<svg", '<svg viewBox="0 0 400 300"');
  return svg;
}

async function generateVectorDiagram(description: string, question: string) {
  const result = await generateStructured<{ svg: string }>({
    instruction: `You are a technical draughtsman producing print-ready SVG diagrams for CBSE/ICSE exam papers.
Return ONE self-contained SVG string.
Rules:
- Root <svg> with xmlns="http://www.w3.org/2000/svg", a viewBox, and width/height attributes.
- White background rect, black strokes (stroke-width 2), fill="none" for shapes unless shading is required.
- Label points, lengths and angles with <text> (font-family="serif", font-size 14) exactly as the specification requires.
- Geometrically accurate coordinates; draw circuits, graphs with axes and ticks, or geometry figures as specified.
- No scripts, no external images, no answer annotations, no title, no watermark, no decorative elements.`,
    prompt: DIAGRAM_BRIEF(description, question),
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["svg"],
      properties: { svg: { type: "string" } },
    },
  });
  const svg = cleanSvg(result.svg ?? "");
  const base64 = Buffer.from(svg, "utf8").toString("base64");
  return { mimeType: "image/svg+xml", dataUrl: `data:image/svg+xml;base64,${base64}`, svg };
}

export async function generateDiagram(description: string, question: string) {
  try {
    return await generateRasterDiagram(description, question);
  } catch {
    // Image generation can be quota-limited or busy; fall back to a vector drawing.
    return generateVectorDiagram(description, question);
  }
}