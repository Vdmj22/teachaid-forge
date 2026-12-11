// Solves questions with the school's own Gemini key, so no Lovable AI credits are used.
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { getGeminiApiKeys, isInvalidKeyError } from "./gemini-keys.server";

const MODELS = [
  { id: "gemini-4-hydrogen", mode: "gemini4" as const },
  { id: "gemini-3.5-flash-lite", mode: "gemini3" as const },
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function geminiSolve(q: { content: string; options?: string[]; subject: string; classLevel: string; marks: number }) {
  const keys = getGeminiApiKeys();
  if (!keys.length) throw new Error("Gemini key is not set up yet.");
  const prompt = `You are a CBSE ${q.classLevel} ${q.subject} examiner. Write the marking-scheme solution for this ${q.marks}-mark question.
Rules: number each step; show formulas, substitutions and units; use $...$ LaTeX for maths (\\dfrac for fractions); end with "Final answer: ...". For an MCQ, start with the correct option letter like "(b)" and give a short reason. Keep the solution clear and concise. Return only the solution text.

Question:
${q.content}${q.options?.length ? `\nOptions:\n${q.options.join("\n")}` : ""}`;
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
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM } }
              : {};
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
