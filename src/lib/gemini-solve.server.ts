// Solves questions with the school's own free Gemini key, so no Lovable AI credits are used.
const MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash", "gemini-3-flash-preview"];

export async function geminiSolve(q: { content: string; options?: string[]; subject: string; classLevel: string; marks: number }) {
  const key = process.env["GEMINI_API_KEY_NEW"] || process.env["GEMINI_API_KEY"];
  if (!key) throw new Error("Gemini key is not set up yet.");
  const prompt = `You are a CBSE ${q.classLevel} ${q.subject} examiner. Write the marking-scheme solution for this ${q.marks}-mark question.
Rules: number each step; show formulas, substitutions and units; use $...$ LaTeX for maths (\\dfrac for fractions); end with "Final answer: ...". For an MCQ, start with the correct option letter like "(b)" and give a short reason. Return only the solution text.

Question:
${q.content}${q.options?.length ? `\nOptions:\n${q.options.join("\n")}` : ""}`;
  let lastErr = "Gemini request failed.";
  for (const model of MODELS) {
    const generationConfig = model.startsWith("gemini-2.5-")
      ? { temperature: 0.2, maxOutputTokens: 4096, thinkingConfig: { thinkingBudget: 0 } }
      : { temperature: 0.2, maxOutputTokens: 4096 };
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig }),
    });
    if (!r.ok) {
      lastErr = r.status === 429 ? "Gemini free daily limit reached. Try again tomorrow." : `Gemini request failed (${r.status}).`;
      continue;
    }
    const j = (await r.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
    const text = j.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("").trim();
    if (text) return text;
    lastErr = "Gemini returned an empty solution.";
  }
  throw new Error(lastErr);
}
