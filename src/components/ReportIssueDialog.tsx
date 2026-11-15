import { useState } from "react";
import { toast } from "sonner";
import { LifeBuoy, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/lib/school";

const CATEGORIES = ["Wrong question / answer", "Missing chapter or topic", "Print / PDF / Word problem", "Access or permission", "Other"];

export function ReportIssueButton() {
  const { school, user } = useSchool();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<string>(CATEGORIES[0]!);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  if (!school || !user) return null;

  async function send() {
    if (!message.trim()) return void toast.error("Describe the issue first.");
    setBusy(true);
    const { error } = await supabase.from("school_reports").insert({
      school_id: school!.id, email: user!.email ?? "", category, message: message.trim(),
    });
    setBusy(false);
    if (error) return void toast.error(error.message);
    toast.success("Sent to your school admin.");
    setMessage(""); setOpen(false);
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted">
        <LifeBuoy className="size-4" /> Report issue
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4" onClick={() => setOpen(false)}>
          <div className="w-full max-w-md rounded-lg border border-border bg-card p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Report an issue to admin</h2>
              <button onClick={() => setOpen(false)} aria-label="Close"><X className="size-4" /></button>
            </div>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="mb-3 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} placeholder="What went wrong? Mention the paper or question if you can."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
            <button disabled={busy} onClick={() => void send()} className="mt-3 w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
              {busy ? "Sending…" : "Send to admin"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
