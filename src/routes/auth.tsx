import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { useSchool } from "@/lib/school";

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

function AuthPage() {
  const navigate = useNavigate();
  const { user } = useSchool();
  const [mode, setMode] = useState<"in" | "up" | "forgot">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) void navigate({ to: "/school", replace: true });
  }, [user, navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const mail = email.trim().toLowerCase();
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(mail, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        toast.success("Password reset link sent. Check your email.");
        setMode("in");
      } else if (mode === "up") {
        const { data, error } = await supabase.auth.signUp({
          email: mail,
          password,
          options: { emailRedirectTo: window.location.origin + "/school" },
        });
        if (error) throw error;
        if (!data.session) toast.success("Check your email to confirm your account, then sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (error) {
          if (/invalid login/i.test(error.message))
            throw new Error("Wrong email or password. Use “Forgot password?” to set a new one.");
          throw error;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sign-in failed.";
      toast.error(
        /failed to fetch|network/i.test(msg)
          ? "Can't reach the sign-in server right now. Please wait a minute and try again."
          : msg,
      );
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
  const title = mode === "in" ? "Sign in" : mode === "up" ? "Create account" : "Reset password";
  return (
    <AppShell>
      <div className="mx-auto max-w-sm rounded-lg border border-border bg-card p-6">
        <h1 className="font-display text-2xl font-bold">{title}</h1>
        <p className="mb-4 text-sm text-muted-foreground">
          {mode === "forgot"
            ? "Enter your email and we'll send a link to set a new password."
            : "Use your email (user ID) and password."}
        </p>
        <form onSubmit={submit} className="space-y-3">
          <input className={input} type="email" required autoComplete="username" placeholder="Email / User ID" value={email} onChange={(e) => setEmail(e.target.value)} />
          {mode !== "forgot" && (
            <input className={input} type="password" required minLength={6} autoComplete={mode === "up" ? "new-password" : "current-password"} placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
          )}
          <button disabled={busy} className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
            {busy ? "Please wait…" : mode === "in" ? "Sign in" : mode === "up" ? "Create account" : "Send reset link"}
          </button>
        </form>
        <div className="mt-4 flex flex-col items-start gap-2 text-sm">
          {mode === "in" && (
            <button onClick={() => setMode("forgot")} className="text-primary">Forgot password?</button>
          )}
          <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="text-primary">
            {mode === "in" ? "New here? Create an account" : "Back to sign in"}
          </button>
        </div>
      </div>
    </AppShell>
  );
}
