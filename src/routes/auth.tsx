import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { AppShell } from "@/components/AppShell";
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
  const { user, school } = useSchool();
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
      const raw = localStorage.getItem(PENDING);
      if (raw && !school) {
        localStorage.removeItem(PENDING);
        const p = JSON.parse(raw) as { code: string; role: string };
        const { error } = await supabase.rpc("join_school_as", { _code: p.code, _role: p.role });
        if (error) toast.error(error.message); else { toast.success("You've joined your school."); await refreshSchool(); }
      }
      void navigate({ to: portal === "admin" ? "/school" : "/designer", replace: true });
    })();
  }, [user, school, navigate, portal]);

  function rememberCode() {
    if (portal !== "admin" && code.trim()) localStorage.setItem(PENDING, JSON.stringify({ code: code.trim(), role: portal }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    rememberCode();
    try {
      if (mode === "up") {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + "/auth" } });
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
      redirect_uri: window.location.origin + "/auth",
      extraParams: { prompt: "select_account" },
    });
    if (result.error) toast.error(result.error.message ?? "Google sign-in failed.");
  }

  const input = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
  const active = PORTALS.find((p) => p.id === portal)!;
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
                <p className="mt-1 text-xs text-muted-foreground">Get this from your school admin, or sign in with the email they invited.</p>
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
