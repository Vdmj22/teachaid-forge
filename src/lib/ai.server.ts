import { callStructured } from "./ai-gateway.server";

export class AiServiceError extends Error {
  readonly retryAfterSeconds: number | undefined = undefined;
}

export type AiFile = { name: string; mimeType: string; dataUrl: string };

function filePart(file: AiFile) {
  if (file.mimeType.startsWith("image/")) return { type: "input_image", image_url: file.dataUrl };
  return { type: "input_file", filename: file.name, file_data: file.dataUrl };
}

export async function generateStructured<T>({
  instruction,
  prompt,
  files = [],
  schema,
}: {
  instruction: string;
  prompt: string;
  files?: AiFile[];
  schema: Record<string, unknown>;
}): Promise<T> {
  try {
    return await callStructured<T>({
      instructions: instruction,
      input: [
        { role: "user", content: [{ type: "input_text", text: prompt }, ...files.map(filePart)] },
      ],
      schemaName: "result",
      schema,
    });
  } catch (error) {
    throw new AiServiceError(error instanceof Error ? error.message : "AI request failed.");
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