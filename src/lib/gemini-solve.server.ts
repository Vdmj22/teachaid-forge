// Solves questions with the school's own Gemini key, so no Lovable AI credits are used.
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { buildSolutionUserPrompt, GEMINI_SOLVE_SYSTEM_INSTRUCTION } from "./ai-prompt-safety";
import { getGeminiApiKeys, isInvalidKeyError } from "./gemini-keys.server";

const MODELS = [
  { id: "gemini-4-hydrogen", mode: "gemini4" as const },
  { id: "gemini-3.5-flash-lite", mode: "gemini3" as const },
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function geminiSolve(q: { content: string; options?: string[]; subject: string; classLevel: string; marks: number }) {
  const keys = getGeminiApiKeys();
  if (!keys.length) throw new Error("Gemini key is not set up yet.");
  const prompt = buildSolutionUserPrompt(q);
  const errors: string[] = [];
  for (let keyIdx = 0; keyIdx < keys.length; keyIdx++) {
    const ai = new GoogleGenAI({
      apiKey: keys[keyIdx]!,
      httpOptions: { timeout: 45_000, headers: { "User-Agent": "aistudio-build" } },
    });
    let keyInvalid = false;
    for (const model of MODELS) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const config =
            model.mode === "gemini4"
              ? {
                  systemInstruction: GEMINI_SOLVE_SYSTEM_INSTRUCTION,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
                }
              : {
                  systemInstruction: GEMINI_SOLVE_SYSTEM_INSTRUCTION,
                };
          const response = await ai.models.generateContent({
            model: model.id,
            contents: prompt,
            config,
          });
          const text = (response.text ?? "").trim();
          if (text) return text;
          errors.push(`${model.id}: returned an empty solution.`);
          break;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (isInvalidKeyError(msg)) {
            keyInvalid = true;
            errors.push(`${model.id}: API key rejected.`);
            break;
          }
          if (/429|RESOURCE_EXHAUSTED|503|UNAVAILABLE/i.test(msg) && attempt === 0) {
            await sleep(1000);
            continue;
          }
          errors.push(
            /429|RESOURCE_EXHAUSTED/i.test(msg)
              ? `${model.id}: Gemini free daily limit reached.`
              : `${model.id}: ${msg.slice(0, 180)}`,
          );
          break;
        }
      }
      if (keyInvalid) break;
    }
    if (!keyInvalid) break;
  }
  if (errors.length && errors.every((e) => /API key rejected/i.test(e))) {
    throw new Error("Gemini API key is invalid or expired. Please check your key in Settings > Secrets.");
  }
  throw new Error(errors.join(" ; ") || "Gemini request failed.");
}
