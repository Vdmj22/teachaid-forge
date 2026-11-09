import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Set new password · ExamForge Studio" },
      { name: "description", content: "Choose a new password for your ExamForge account." },
      { property: "og:title", content: "Set new password · ExamForge Studio" },
      { property: "og:description", content: "Choose a new password for your ExamForge account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPage,
});

function ResetPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      toast.error("Passwords do not match.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Password updated. You're signed in.");
    void navigate({ to: "/school", replace: true });
  }

  const input = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
  return (
    <AppShell>
      <div className="mx-auto max-w-sm rounded-lg border border-border bg-card p-6">
        <h1 className="font-display text-2xl font-bold">Set new password</h1>
        <p className="mb-4 text-sm text-muted-foreground">Open this page from the link in your email.</p>
        <form onSubmit={submit} className="space-y-3">
          <input className={input} type="password" required minLength={6} autoComplete="new-password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <input className={input} type="password" required minLength={6} autoComplete="new-password" placeholder="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <button disabled={busy} className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
            {busy ? "Saving…" : "Save password"}
          </button>
        </form>
      </div>
    </AppShell>
  );
}
