import { createClient } from "@supabase/supabase-js";
import { ToolError, type ToolContext } from "@lovable.dev/mcp-js";
import type { Database } from "@/integrations/supabase/types";

function runtimeEnv(name: string): string | undefined {
  const runtime = globalThis as typeof globalThis & { Deno?: { env?: { get?: (key: string) => string | undefined } }; process?: { env?: Record<string, string | undefined> } };
  return runtime.Deno?.env?.get?.(name) ?? runtime.process?.env?.[name];
}
function configuredEnv(names: string[]) {
  for (const name of names) { const value = runtimeEnv(name)?.trim(); if (value) return value; }
  return undefined;
}
function publishableKey() {
  const direct = configuredEnv(["SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_PUBLISHABLE_KEY"]);
  if (direct) return direct;
  try {
    const keys: unknown = JSON.parse(runtimeEnv("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    if (keys && typeof keys === "object" && !Array.isArray(keys)) {
      const values = Object.values(keys);
      const key = values.find((value): value is string => typeof value === "string" && value.startsWith("sb_publishable_"));
      if (key) return key;
    }
  } catch { /* retain legacy fallback */ }
  const legacy = configuredEnv(["SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY"]);
  if (!legacy) throw new ToolError("Connection configuration is unavailable.");
  return legacy;
}
export function supabaseForUser(ctx: ToolContext) {
  const token = ctx.getToken();
  if (!token || !ctx.isAuthenticated()) throw new ToolError("Sign in to ExamForge first.");
  const url = configuredEnv(["SUPABASE_URL", "VITE_SUPABASE_URL"]);
  if (!url) throw new ToolError("Connection configuration is unavailable.");
  const key = publishableKey();
  return createClient<Database>(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` }, fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      if (headers.get("Authorization") === `Bearer ${key}` && key.startsWith("sb_")) headers.delete("Authorization");
      headers.set("apikey", key);
      return fetch(input, { ...init, headers });
    } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export async function callerSchool(ctx: ToolContext) {
  const db = supabaseForUser(ctx);
  const userId = ctx.getUserId();
  if (!userId) throw new ToolError("Sign in to ExamForge first.");
  const { data: member, error } = await db.from("school_members").select("school_id,role,status,can_bank,subjects").eq("user_id", userId).eq("status", "active").maybeSingle();
  if (error || !member) throw new ToolError("An approved school membership is required.");
  return { db, member, userId };
}
