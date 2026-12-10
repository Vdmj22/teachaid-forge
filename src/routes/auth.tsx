import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { AppShell } from "@/components/AppShell";
import { oauthReturnPath } from "@/lib/oauth-return-path";
import { useSchool, refreshSchool } from "@/lib/school";
import { loginHome } from "@/lib/teacher-dashboard";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in · ExamForge Studio — Mathematics by Ved Sir" },
      { name: "description", content: "Sign in to ExamForge Studio for Mathematics by Ved Sir — teacher question bank, exam designer, and parent practice portal." },
      { property: "og:title", content: "Sign in · ExamForge Studio — Mathematics by Ved Sir" },
      { property: "og:description", content: "Sign in to ExamForge Studio for Mathematics by Ved Sir." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { next?: string; role?: string | undefined } => ({
    next: oauthReturnPath(search["next"]),
    ...(typeof search["role"] === "string" ? { role: search["role"] } : {}),
  }),
  component: AuthPage,
});

const PENDING = "examforge.pendingJoin";
type Portal = "teacher" | "parent" | "admin";
const PORTALS: { id: Portal; label: string; blurb: string }[] = [
  { id: "teacher", label: "Teacher", blurb: "Build papers, worksheets and slides for your classes." },
  { id: "parent", label: "Parent", blurb: "Generate fresh Practice Worksheets for your child's assigned class." },
  { id: "admin", label: "School admin", blurb: "Manage staff, parents, permissions and the question bank." },
];

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const next = oauthReturnPath(search.next);
  const { user, role, ready } = useSchool();
  const [portal, setPortal] = useState<Portal>(
    search.role === "parent" || search.role === "admin" || search.role === "teacher" ? search.role : "teacher",
  );
  const [mode, setMode] = useState<"in" | "up" | "reset">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const c = q.get("code");
    const r = q.get("role");
    const m = q.get("mode");
    if (r === "parent" || r === "teacher" || r === "admin") setPortal(r);
    if (m === "reset") setMode("reset");
    else if (c) { setCode(c.toUpperCase()); setMode("up"); }
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setMode("reset");
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!ready || !user || mode === "reset") return;
    void (async () => {
      await refreshSchool();
      if (next !== "/") window.location.replace(next);
      else void navigate({ to: loginHome(role, portal), replace: true });
    })();
  }, [ready, user, role, navigate, portal, mode, next]);

  function rememberCode() {
    if (portal !== "admin") localStorage.setItem(PENDING, JSON.stringify({ code: code.trim(), role: portal }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    rememberCode();
    try {
      if (mode === "reset") {
        if (password.length < 6) throw new Error("Password must be at least 6 characters.");
        if (password !== confirmPassword) throw new Error("Passwords do not match.");
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        toast.success("Password saved! You can now sign in with Email + Password or Google.");
        setMode("in");
        await refreshSchool();
        if (next !== "/") window.location.replace(next);
        else void navigate({ to: loginHome(role, portal), replace: true });
      } else if (mode === "up") {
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

  async function sendReset() {
    const target = email.trim();
    if (!target || !target.includes("@")) {
      toast.error("Enter your email address first, then click Forgot / set password.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(target, {
        redirectTo: `${window.location.origin}/auth?mode=reset`,
      });
      if (error) throw error;
      toast.success(`Password reset link sent to ${target}. Check your inbox (and spam).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send password reset email.");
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
        <div className="mb-4 text-center">
          <p className="font-display text-lg font-bold tracking-tight">
            ExamForge <span className="text-primary">Studio</span>
          </p>
          <p className="text-xs font-medium text-muted-foreground">
            Powered for Mathematics by Ved Sir
          </p>
        </div>
        <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted p-1" role="tablist">
          {PORTALS.map((p) => (
            <button key={p.id} role="tab" aria-selected={portal === p.id} onClick={() => { setPortal(p.id); if (p.id === "parent" && mode === "up") setMode("in"); }}
              className={`rounded-md px-2 py-2 text-sm font-medium ${portal === p.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="rounded-lg border border-border bg-card p-6">
          {mode === "reset" ? (
            <>
              <h1 className="font-display text-2xl font-bold">Set new password</h1>
              <p className="mb-4 text-sm text-muted-foreground">Choose a password so you can sign in with Email + Password as well as Google.</p>
              <form onSubmit={submit} className="space-y-3">
                <input className={input} type="password" required minLength={6} placeholder="New password (min 6 characters)" value={password} onChange={(e) => setPassword(e.target.value)} />
                <input className={input} type="password" required minLength={6} placeholder="Confirm new password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
                <button disabled={busy} className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
                  {busy ? "Saving…" : "Save password"}
                </button>
              </form>
              <button type="button" onClick={() => setMode("in")} className="mt-4 text-sm text-primary">
                Back to sign in
              </button>
            </>
          ) : (
            <>
              <h1 className="font-display text-2xl font-bold">{active.label} {mode === "in" || portal === "parent" ? "sign in" : "sign up"}</h1>
              <p className="mb-4 text-sm text-muted-foreground">{active.blurb}</p>
              {portal !== "parent" && (
                <button onClick={google} className="mb-4 w-full rounded-md border border-input px-3 py-2 text-sm font-medium hover:bg-muted">
                  Continue with Google
                </button>
              )}
              <form onSubmit={submit} className="space-y-3">
                <input className={input} type="email" required placeholder={portal === "parent" ? "Parent User ID (Email)" : "Email"} value={email} onChange={(e) => setEmail(e.target.value)} />
                <input className={input} type="password" required minLength={6} placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
                {portal === "teacher" && (
                  <div>
                    <input className={`${input} font-mono uppercase tracking-widest`} placeholder="School join code (first time only)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
                    <p className="mt-1 text-xs text-muted-foreground">Get this from your school admin. After sign-in you choose your subjects and wait for admin approval.</p>
                  </div>
                )}
                {portal === "parent" && (
                  <p className="text-xs text-muted-foreground">Parent User ID and Password are created and shared by your school admin.</p>
                )}
                <button disabled={busy} className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
                  {busy ? "Please wait…" : mode === "in" || portal === "parent" ? "Sign in" : "Create account"}
                </button>
              </form>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                {portal !== "parent" && (
                  <button type="button" onClick={() => setMode(mode === "in" ? "up" : "in")} className="text-primary">
                    {mode === "in" ? "New here? Create an account" : "Have an account? Sign in"}
                  </button>
                )}
                {mode === "in" && (
                  <button type="button" disabled={busy} onClick={() => void sendReset()} className="text-muted-foreground underline hover:text-foreground">
                    Forgot / set password?
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}
