import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { refreshSchool, useSchool } from "@/lib/school";
import { SUBJECTS } from "@/lib/types";

const PENDING = "examforge.pendingJoin";
const input = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

/** Shown to signed-in users who are not (yet) approved members of a school. */
export function JoinSchoolGate() {
  const { user, request } = useSchool();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [subjects, setSubjects] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PENDING);
      if (raw) {
        const p = JSON.parse(raw) as { code?: string };
        if (p.code) setCode(p.code.toUpperCase());
      }
    } catch { /* ignore */ }
    const meta = user?.user_metadata as { full_name?: string; name?: string } | undefined;
    setName(meta?.full_name ?? meta?.name ?? "");
  }, [user]);

  async function withdraw() {
    if (!user) return;
    await supabase.from("school_members").delete().eq("user_id", user.id);
    await refreshSchool();
  }

  if (request) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-paper">
        <h1 className="font-display text-2xl font-bold">
          {request.status === "pending" ? "Waiting for approval" : "Request declined"}
        </h1>
        <p className="my-3 text-sm text-muted-foreground">
          {request.status === "pending"
            ? `Your request to join ${request.schoolName} as a ${request.role}${request.subjects.length ? ` (${request.subjects.join(", ")})` : ""} has been sent. Your school admin must approve it before you can start.`
            : `${request.schoolName} declined your request. Check the join code with your school admin and try again.`}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button onClick={() => void refreshSchool()} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Check again</button>
          <button onClick={() => void withdraw()} className="rounded-md border border-input px-4 py-2 text-sm hover:bg-muted">
            {request.status === "pending" ? "Cancel request" : "Try another code"}
          </button>
        </div>
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (subjects.length === 0) return void toast.error("Pick at least one subject you teach.");
    setBusy(true);
    const { error } = await supabase.rpc("join_school_request", { _code: code, _role: "teacher", _subjects: subjects, _name: name });
    setBusy(false);
    if (error) return void toast.error(error.message);
    localStorage.removeItem(PENDING);
    toast.success("Request sent to your school admin.");
    await refreshSchool();
  }

  return (
    <div className="mx-auto max-w-lg rounded-xl border border-border bg-card p-6 shadow-paper">
      <h1 className="font-display text-2xl font-bold">Join your school as a teacher</h1>
      <p className="mb-4 text-sm text-muted-foreground">
        Signed in as <span className="font-medium text-foreground">{user?.email}</span>. Enter your school’s join code and teaching subjects — your school admin will approve your access.
      </p>
      <form onSubmit={submit} className="space-y-4">
        <input className={input} placeholder="Your full name" value={name} onChange={(e) => setName(e.target.value)} required />
        <input className={`${input} font-mono uppercase tracking-widest`} placeholder="School join code" value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())} required />
        <div>
          <p className="mb-2 text-sm font-semibold">Subjects you teach</p>
          <div className="flex flex-wrap gap-1.5">
            {SUBJECTS.map((s) => {
              const on = subjects.includes(s);
              return (
                <button type="button" key={s} onClick={() => setSubjects(on ? subjects.filter((x) => x !== s) : [...subjects, s])}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${on ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted"}`}>
                  {s}
                </button>
              );
            })}
          </div>
        </div>
        <button disabled={busy} className="w-full rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
          {busy ? "Sending…" : "Send request for approval"}
        </button>
      </form>
      <div className="mt-5 space-y-1.5 border-t border-border pt-4 text-center text-xs text-muted-foreground">
        <p>
          Setting up a new school? <Link to="/school" className="font-medium text-primary hover:underline">Register your school</Link>
        </p>
        <p>
          Parent looking for practice worksheets? Parent User IDs &amp; Passwords are created by your school admin — sign out and log in under the Parent tab.
        </p>
      </div>
    </div>
  );
}
