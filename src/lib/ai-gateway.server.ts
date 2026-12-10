const GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/responses";

type JsonSchema = Record<string, unknown>;

interface CallOptions {
  instructions: string;
  input: unknown;
  schemaName: string;
  schema: JsonSchema;
}

const GEMINI_FALLBACK_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];

function toGeminiParts(input: unknown): Array<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [];
  const items = Array.isArray(input) ? input : [{ content: [{ type: "input_text", text: String(input ?? "") }] }];
  for (const item of items) {
    const content = (item as { content?: unknown[] })?.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      const p = part as { type?: string; text?: string; image_url?: string; file_data?: string };
      if (p.type === "input_text" && typeof p.text === "string") {
        parts.push({ text: p.text });
      } else if (
        (p.type === "input_image" && typeof p.image_url === "string") ||
        (p.type === "input_file" && typeof p.file_data === "string")
      ) {
        const raw = p.type === "input_image" ? p.image_url! : p.file_data!;
        const match = raw.match(/^data:([^;]+);base64,([\s\S]+)$/);
        if (match) {
          parts.push({ inlineData: { mimeType: match[1]!, data: match[2]!.replace(/\s+/g, "") } });
        }
      }
    }
  }
  return parts.length ? parts : [{ text: "" }];
}

async function callGeminiStructured<T>(
  key: string,
  { instructions, input, schema }: CallOptions,
): Promise<T> {
  const parts = toGeminiParts(input);
  let lastErr = "Gemini request failed.";
  for (const model of GEMINI_FALLBACK_MODELS) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instructions }] },
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
            responseJsonSchema: schema,
          },
        }),
      },
    );
    if (!res.ok) {
      lastErr =
        res.status === 429
          ? "AI is busy right now. Please try again in a moment."
          : `Gemini request failed (${res.status}).`;
      continue;
    }
    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const text = payload.candidates?.[0]?.content?.parts
      ?.filter((p) => !p.thought)
      .map((p) => p.text ?? "")
      .join("")
      .trim();
    if (text) return JSON.parse(text) as T;
    lastErr = "The AI returned an empty response. Please try again.";
  }
  throw new Error(lastErr);
}

/**
 * Calls the Lovable AI Gateway Responses API with a strict JSON schema and
 * returns the parsed object. Falls back to GEMINI_API_KEY when LOVABLE_API_KEY
 * is not present (e.g. in AI Studio preview or local development).
 */
export async function callStructured<T>({
  instructions,
  input,
  schemaName,
  schema,
}: CallOptions): Promise<T> {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) {
    const geminiKey = process.env["GEMINI_API_KEY_NEW"] || process.env["GEMINI_API_KEY"];
    if (geminiKey) return callGeminiStructured<T>(geminiKey, { instructions, input, schemaName, schema });
    throw new Error("AI is not configured for this project.");
  }

  const res = await fetch(GATEWAY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Lovable-API-Key": key,
      "X-Lovable-AIG-SDK": "fetch",
    },
    body: JSON.stringify({
      model: "openai/gpt-6-astra",
      instructions,
      input,
      stream: true,
      reasoning: { effort: "low", summary: "auto" },
      text: {
        format: {
          type: "json_schema",
          name: schemaName,
          strict: true,
          schema,
        },
      },
    }),
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    if (res.status === 429) throw new Error("AI is busy right now. Please try again in a moment.");
    if (res.status === 402) throw new Error("AI credits are exhausted. Please top up to continue.");
    throw new Error(`AI request failed (${res.status}). ${detail.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      for (const line of part.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const evt = JSON.parse(payload) as {
            type?: string;
            delta?: string;
            response?: { output_text?: string };
          };
          if (evt.type === "response.output_text.delta" && typeof evt.delta === "string") {
            text += evt.delta;
          } else if (evt.type === "response.completed" && evt.response?.output_text) {
            if (!text) text = evt.response.output_text;
          }
        } catch {
          /* ignore malformed keepalive frames */
        }
      }
    }
  }

  if (!text.trim()) throw new Error("The AI returned an empty response. Please try again.");
  return JSON.parse(text) as T;
}
