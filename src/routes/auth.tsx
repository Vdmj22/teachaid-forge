import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { AppShell } from "@/components/AppShell";
import { oauthReturnPath } from "@/lib/oauth-return-path";
import { useSchool, refreshSchool } from "@/lib/school";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in · ExamForge Studio" },
      { name: "description", content: "Sign in to your school's shared ExamForge question bank." },
      { property: "og:title", content: "Sign in · ExamForge Studio" },
      { property: "og:description", content: "Sign in to your school's shared ExamForge question bank." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { next?: string } => ({ next: oauthReturnPath(search["next"]) }),
  component: AuthPage,
});

const PENDING = "examforge.pendingJoin";
type Portal = "teacher" | "parent" | "admin";
const PORTALS: { id: Portal; label: string; blurb: string }[] = [
  { id: "teacher", label: "Teacher", blurb: "Build papers, worksheets and slides for your classes." },
  { id: "parent", label: "Parent", blurb: "View worksheets and papers shared by your child's school." },
  { id: "admin", label: "School admin", blurb: "Manage staff, parents, permissions and the question bank." },
];

function AuthPage() {
  const navigate = useNavigate();
  const next = oauthReturnPath(Route.useSearch().next);
  const { user } = useSchool();
  const [portal, setPortal] = useState<Portal>("teacher");
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const c = q.get("code");
    const r = q.get("role");
    if (r === "parent" || r === "teacher") setPortal(r);
    if (c) { setCode(c.toUpperCase()); setMode("up"); }
  }, []);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      await refreshSchool();
      if (next !== "/") window.location.replace(next);
      else void navigate({ to: portal === "admin" ? "/school" : "/designer", replace: true });
    })();
  }, [user, navigate, portal, next]);

  function rememberCode() {
    if (portal !== "admin") localStorage.setItem(PENDING, JSON.stringify({ code: code.trim(), role: portal }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    rememberCode();
    try {
      if (mode === "up") {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: new URL(next !== "/" ? next : "/auth", window.location.origin).href } });
        if (error) throw error;
        if (!data.session) toast.success("Check your email to confirm your account, then sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    rememberCode();
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: new URL(next !== "/" ? `/auth?next=${encodeURIComponent(next)}` : "/auth", window.location.origin).href,
      extraParams: { prompt: "select_account" },
    });
    if (result.error) toast.error(result.error.message ?? "Google sign-in failed.");
  }

  const input = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
  const active = PORTALS.find((p) => p.id === portal) ?? PORTALS[0];
  if (!active) return null;
  return (
    <AppShell>
      <div className="mx-auto max-w-md">
        <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted p-1" role="tablist">
          {PORTALS.map((p) => (
            <button key={p.id} role="tab" aria-selected={portal === p.id} onClick={() => setPortal(p.id)}
              className={`rounded-md px-2 py-2 text-sm font-medium ${portal === p.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="rounded-lg border border-border bg-card p-6">
          <h1 className="font-display text-2xl font-bold">{active.label} {mode === "in" ? "sign in" : "sign up"}</h1>
          <p className="mb-4 text-sm text-muted-foreground">{active.blurb}</p>
          <button onClick={google} className="mb-4 w-full rounded-md border border-input px-3 py-2 text-sm font-medium hover:bg-muted">
            Continue with Google
          </button>
          <form onSubmit={submit} className="space-y-3">
            <input className={input} type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input className={input} type="password" required minLength={6} placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
            {portal !== "admin" && (
              <div>
                <input className={`${input} font-mono uppercase tracking-widest`} placeholder="School join code (first time only)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
                <p className="mt-1 text-xs text-muted-foreground">Get this from your school admin. After sign-in you choose your subjects and wait for admin approval.</p>
              </div>
            )}
            <button disabled={busy} className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
              {busy ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}
            </button>
          </form>
          <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="mt-4 text-sm text-primary">
            {mode === "in" ? "New here? Create an account" : "Have an account? Sign in"}
          </button>
        </div>
      </div>
    </AppShell>
  );
}
