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

async function requestGemini(model: string, body: Record<string, unknown>) {
  const key = getApiKey();
  const attempts = 5;
  let response: Response | undefined;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    response = await fetch(`${GEMINI_API_BASE}/models/${model}:generateContent?key=${key}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok || (response.status !== 429 && response.status < 500)) break;
    if (attempt < attempts - 1) {
      const wait = 800 * 2 ** attempt + Math.random() * 400;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }

  if (!response) throw new Error("Gemini did not return a response.");
  const payload = (await response.json().catch(() => ({}))) as GeminiResponse;
  if (!response.ok) {
    const detail = payload.error?.message || `Request failed with status ${response.status}.`;
    if (response.status === 429) throw new Error(`Gemini quota is currently exhausted. ${detail}`);
    if (response.status === 503 || /high demand|overloaded/i.test(detail)) {
      throw new Error("Gemini is busy right now. It was retried a few times — please try again in a minute.");
    }
    if (response.status === 400 && /api key/i.test(detail)) {
      throw new Error("The Gemini API key is invalid or cannot use the selected model.");
    }
    throw new Error(`Gemini request failed: ${detail}`);
  }
  return payload;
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

export async function generateDiagram(description: string, question: string) {
  const payload = await requestGemini(IMAGE_MODEL, {
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Create a clean, accurate monochrome academic exam diagram for this question.\n\nQuestion: ${question}\n\nFigure specification: ${description}\n\nUse a white background, crisp black lines, clear labels only where required by the specification, no decorative elements, no answer annotations, no watermark, and no title. The diagram must be suitable for printing in a CBSE or ICSE question paper.`,
          },
        ],
      },
    ],
    generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
  });
  const image = payload.candidates?.[0]?.content?.parts?.find((part) => part.inlineData)?.inlineData;
  if (!image?.data) throw new Error("Gemini did not return a diagram image.");
  const mimeType = image.mimeType || "image/png";
  return { mimeType, dataUrl: `data:${mimeType};base64,${image.data}` };
}