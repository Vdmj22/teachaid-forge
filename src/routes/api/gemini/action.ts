import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const RequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("structured"),
    instruction: z.string().min(1).max(20000),
    prompt: z.string().min(1).max(200000),
    files: z
      .array(z.object({ name: z.string(), mimeType: z.string(), dataUrl: z.string() }))
      .max(10)
      .default([]),
    schema: z.record(z.unknown()),
  }),
  z.object({
    action: z.literal("diagram"),
    description: z.string().min(1).max(5000),
    question: z.string().min(1).max(20000),
  }),
]);

export const Route = createFileRoute("/api/gemini/action")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const origin = request.headers.get("origin");
          if (origin && origin !== new URL(request.url).origin) {
            return Response.json({ error: "Cross-site requests are not allowed." }, { status: 403 });
          }
          const parsed = RequestSchema.safeParse(await request.json());
          if (!parsed.success) {
            return Response.json({ error: "Invalid Gemini action request." }, { status: 400 });
          }
          const gemini = await import("@/lib/gemini.server");
          if (parsed.data.action === "diagram") {
            return Response.json(
              await gemini.generateDiagram(parsed.data.description, parsed.data.question),
            );
          }
          return Response.json(
            await gemini.generateStructured({
              instruction: parsed.data.instruction,
              prompt: parsed.data.prompt,
              files: parsed.data.files,
              schema: parsed.data.schema,
            }),
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : "Gemini action failed.";
          const code = error && typeof error === "object" && "code" in error ? error.code : null;
          const status = code === "quota" ? 429 : message.includes("not connected") ? 503 : 502;
          return Response.json({ error: message }, { status });
        }
      },
    },
  },
});