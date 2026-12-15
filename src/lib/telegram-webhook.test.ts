import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  session: null as Record<string, unknown> | null,
  files: [] as Array<{ file_id: string; mime_type: string; file_size: number; message_id: number }>,
  questions: [] as Array<Record<string, unknown>>,
  questionUpdates: [] as Array<Record<string, unknown>>,
  bank: [] as Array<Record<string, unknown>>,
  replies: [] as string[],
  inferenceCalls: 0,
}));

vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock("@/integrations/supabase/client.server", () => {
  const from = (table: string) => {
    let operation = "read";
    let payload: unknown;
    const filters: Record<string, unknown> = {};
    let statuses: string[] | undefined;
    let rangeSlice: [number, number] | undefined;
    const execute = () => {
      let data: unknown = [];
      if (table === "telegram_links") data = { school_id: "test-school" };
      if (table === "schools") data = { id: "test-school", created_by: "test-owner" };
      if (table === "telegram_sessions") {
        if (operation === "update" && state.session) Object.assign(state.session, payload);
        data = filters["id"] || statuses?.includes(String(state.session?.["status"])) ? state.session : null;
      }
      if (table === "telegram_session_files") data = [...state.files].sort((a, b) => a.message_id - b.message_id);
      if (table === "questions" && operation === "insert") state.questions.push(...payload as Array<Record<string, unknown>>);
      if (table === "questions" && operation === "update") state.questionUpdates.push(payload as Record<string, unknown>);
      if (table === "questions" && operation === "read") {
        data = rangeSlice ? state.bank.slice(rangeSlice[0], rangeSlice[1] + 1) : state.bank;
      }
      return { data, error: null };
    };
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { filters[key] = value; return query; },
      in: (_key: string, values: string[]) => { statuses = values; return query; },
      order: () => query,
      limit: () => query,
      range: (fromIdx: number, toIdx: number) => { rangeSlice = [fromIdx, toIdx]; return query; },
      update: (value: unknown) => { operation = "update"; payload = value; return query; },
      insert: (value: unknown) => { operation = "insert"; payload = value; return query; },
      single: async () => execute(),
      maybeSingle: async () => execute(),
      then: (resolve: (value: ReturnType<typeof execute>) => unknown) => Promise.resolve(execute()).then(resolve),
    };
    return query;
  };
  return {
    supabaseAdmin: {
      from,
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === "claim_telegram_upload") {
          if (state.session?.["status"] !== "awaiting_upload") return { data: null, error: null };
          state.session["status"] = "processing";
          return { data: { ...state.session }, error: null };
        }
        const duplicate = state.files.some((f) => f.message_id === args["_message"]);
        const created = !state.session;
        if (created) state.session = {
          id: "test-session", school_id: "test-school", chat_id: 123, status: "awaiting_course",
          file_id: args["_file"], file_mime: args["_mime"], input_text: "", course: "", class_level: "", subject: "", semester: "",
        };
        if (!duplicate) state.files.push({ file_id: String(args["_file"]), mime_type: String(args["_mime"]), file_size: Number(args["_size"]), message_id: Number(args["_message"]) });
        return { data: { session: state.session, created, duplicate, count: state.files.length }, error: null };
      },
    },
  };
});

import { Route } from "@/routes/api/public/telegram/webhook";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); state.bank = []; });

describe("Telegram album import end to end", () => {
  it("imports a same-stem MCQ with different options and skips only the exact copy", async () => {
    state.session = { id: "test-session", school_id: "test-school", chat_id: 123, status: "awaiting_upload", course: "CBSE", class_level: "Class 10", subject: "Mathematics", semester: "", input_text: "", file_id: null, file_mime: null };
    state.files = [{ file_id: "page-one", mime_type: "image/jpeg", file_size: 3, message_id: 1 }];
    state.questions = []; state.replies = []; state.inferenceCalls = 0;
    const content = "Which of the following is correct?";
    state.bank = [{ content, options: ["2", "3"], class_level: "Class 10", subject: "Mathematics", board: "CBSE", chapter: "Real Numbers", marks: 1, question_type: "MCQ", figure_description: "", diagram_data_url: null }];
    vi.stubEnv("TELEGRAM_API_KEY", "test-connection");
    vi.stubEnv("GEMINI_API_KEY_NEW", "test-gemini");
    vi.stubEnv("LOVABLE_API_KEY", "test-gateway");
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>;
      if (url.endsWith("/sendMessage")) { state.replies.push(String(body["text"])); return Response.json({ ok: true }); }
      if (url.endsWith("/getFile")) return Response.json({ result: { file_path: "page.jpg", file_size: 3 } });
      if (url.includes("/file/")) return new Response(new Uint8Array([1, 2, 3]));
      if (url.includes("generativelanguage.googleapis.com")) return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ sourceQuestionCount: 2, questions: [
        { content, options: ["2", "3"], chapter: "Real Numbers", questionType: "MCQ", marks: 1, answer: "(a)" },
        { content, options: ["4", "5"], chapter: "Real Numbers", questionType: "MCQ", marks: 1, answer: "(b)" },
      ] }) }] } }] });
      throw new Error(`Unexpected test request: ${url}`);
    }));
    const handler = (Route as unknown as { server: { handlers: { POST: (args: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
    const secret = createHash("sha256").update("telegram-webhook:test-connection").digest("base64url");
    await handler({ request: new Request("http://localhost/api/public/telegram/webhook", { method: "POST", headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret }, body: JSON.stringify({ message: { chat: { id: 123 }, text: "/done" } }) }) });
    expect(state.questions).toHaveLength(1);
    expect(state.questions[0]?.["options"]).toEqual(["4", "5"]);
    expect(state.questionUpdates).toHaveLength(0);
    expect(state.session["skipped_count"]).toBe(1);
    expect(state.session["status"]).toBe("completed");
  });
  it("never updates existing bank questions even when a duplicate arrives with a different year", async () => {
    state.session = { id: "test-session", school_id: "test-school", chat_id: 123, status: "awaiting_upload", course: "CBSE", class_level: "Class 10", subject: "Mathematics", semester: "", input_text: "", file_id: null, file_mime: null };
    state.files = [{ file_id: "page-one", mime_type: "image/jpeg", file_size: 3, message_id: 1 }];
    state.questions = []; state.questionUpdates = []; state.replies = []; state.inferenceCalls = 0;
    const content = "Prove that $\\sqrt{2}$ is irrational.";
    state.bank = [{ id: "existing-q1", year: "2024", content, options: [], class_level: "Class 10", subject: "Mathematics", board: "CBSE", chapter: "Real Numbers", marks: 3, question_type: "Short Answer", figure_description: "", diagram_data_url: null }];
    vi.stubEnv("TELEGRAM_API_KEY", "test-connection");
    vi.stubEnv("GEMINI_API_KEY_NEW", "test-gemini");
    vi.stubEnv("LOVABLE_API_KEY", "test-gateway");
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>;
      if (url.endsWith("/sendMessage")) { state.replies.push(String(body["text"])); return Response.json({ ok: true }); }
      if (url.endsWith("/getFile")) return Response.json({ result: { file_path: "page.jpg", file_size: 3 } });
      if (url.includes("/file/")) return new Response(new Uint8Array([1, 2, 3]));
      if (url.includes("generativelanguage.googleapis.com")) return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ sourceQuestionCount: 1, questions: [
        { content, options: [], chapter: "Real Numbers", questionType: "Short Answer", marks: 3, year: "2099", answer: "Proof" },
      ] }) }] } }] });
      throw new Error(`Unexpected test request: ${url}`);
    }));
    const handler = (Route as unknown as { server: { handlers: { POST: (args: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
    const secret = createHash("sha256").update("telegram-webhook:test-connection").digest("base64url");
    await handler({ request: new Request("http://localhost/api/public/telegram/webhook", { method: "POST", headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret }, body: JSON.stringify({ message: { chat: { id: 123 }, text: "/done" } }) }) });
    expect(state.questionUpdates).toHaveLength(0);
    expect(state.questions).toHaveLength(0);
    expect(state.session["skipped_count"]).toBe(1);
    expect(state.session["status"]).toBe("completed");
  });
  it("keeps both pages through metadata and confirmation, then saves their solutions in one import", async () => {
    state.session = null; state.files = []; state.questions = []; state.replies = []; state.inferenceCalls = 0;
    vi.stubEnv("TELEGRAM_API_KEY", "test-connection");
    vi.stubEnv("GEMINI_API_KEY_NEW", "test-gemini");
    vi.stubEnv("LOVABLE_API_KEY", "test-gateway");
    const secret = createHash("sha256").update("telegram-webhook:test-connection").digest("base64url");
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>;
      if (url.endsWith("/sendMessage")) { state.replies.push(String(body["text"])); return Response.json({ ok: true }); }
      if (url.endsWith("/getFile")) return Response.json({ result: { file_path: `${String(body["file_id"])}.jpg`, file_size: 3 } });
      if (url.includes("/file/")) return new Response(new Uint8Array([1, 2, 3]));
      if (url.includes("generativelanguage.googleapis.com")) {
        state.inferenceCalls++;
        const contents = body["contents"] as Array<{ parts: Array<{ inline_data?: { data: string } }> }>;
        expect(contents[0]?.parts.filter((p) => p.inline_data)).toHaveLength(2);
        return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
          board: "CBSE", subject: "Mathematics", classLevel: "Class 10", sourceQuestionCount: 2,
          questions: [
            { content: "Find the sum of 2 and 3.", answer: "5", solution: "2 + 3 = 5.", year: "2026", questionType: "Short Answer", marks: 2 },
            { content: "Find the product of 4 and 7.", answer: "28", solution: "4 × 7 = 28.", year: "2026", questionType: "Short Answer", marks: 2 },
          ],
        }) }] } }] });
      }
      throw new Error(`Unexpected test request: ${url}`);
    }));
    const handler = (Route as unknown as { server: { handlers: { POST: (args: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
    const send = (message: Record<string, unknown>) => handler({ request: new Request("http://localhost/api/public/telegram/webhook", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret },
      body: JSON.stringify({ message: { chat: { id: 123 }, ...message } }),
    }) });
    const first = { message_id: 1, photo: [{ file_id: "page-one", file_size: 3 }] };
    expect((await send(first)).status).toBe(200);
    await send({ message_id: 2, photo: [{ file_id: "page-two", file_size: 3 }] });
    await send(first); // Telegram redelivery must not append another page.
    expect(state.files).toHaveLength(2);
    await send({ text: "CBSE" }); await send({ text: "Class 10" }); await send({ text: "Mathematics" });
    expect(state.session?.["status"]).toBe("awaiting_upload");
    expect(state.inferenceCalls).toBe(0);
    await send({ text: "Please keep the printed years." });
    expect(state.inferenceCalls).toBe(0);
    expect((await send({ text: "/done" })).status).toBe(200);
    expect(state.inferenceCalls).toBe(1);
    expect(state.questions.map((q) => q["answer"])).toEqual(["5", "28"]);
    expect(state.questions.every((q) => q["solution"] && q["year"] === "2026" && q["import_batch"] === "telegram-test-session")).toBe(true);
    expect(state.session?.["status"]).toBe("completed");
    expect(state.replies.some((text) => text.includes("Saved 2 questions"))).toBe(true);
    await send({ text: "/done" });
    expect(state.inferenceCalls).toBe(1);
    expect(state.questions).toHaveLength(2);
  });
});