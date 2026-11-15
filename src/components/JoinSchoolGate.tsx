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
  const [role, setRole] = useState<"teacher" | "parent">("teacher");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [subjects, setSubjects] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PENDING);
      if (raw) {
        const p = JSON.parse(raw) as { code?: string; role?: string };
        if (p.code) setCode(p.code.toUpperCase());
        if (p.role === "parent" || p.role === "teacher") setRole(p.role);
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
      <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-6 text-center">
        <h1 className="font-display text-2xl font-bold">
          {request.status === "pending" ? "Waiting for approval" : "Request declined"}
        </h1>
        <p className="my-3 text-sm text-muted-foreground">
          {request.status === "pending"
            ? `Your request to join ${request.schoolName} as a ${request.role}${request.subjects.length ? ` (${request.subjects.join(", ")})` : ""} has been sent. Your school admin must approve it before you can start.`
            : `${request.schoolName} declined your request. Check the join code with your school admin and try again.`}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button onClick={() => void refreshSchool()} className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">Check again</button>
          <button onClick={() => void withdraw()} className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted">
            {request.status === "pending" ? "Cancel request" : "Try another code"}
          </button>
        </div>
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (role === "teacher" && subjects.length === 0) return void toast.error("Pick at least one subject you teach.");
    setBusy(true);
    const { error } = await supabase.rpc("join_school_request", { _code: code, _role: role, _subjects: subjects, _name: name });
    setBusy(false);
    if (error) return void toast.error(error.message);
    localStorage.removeItem(PENDING);
    toast.success("Request sent to your school admin.");
    await refreshSchool();
  }

  return (
    <div className="mx-auto max-w-lg rounded-lg border border-border bg-card p-6">
      <h1 className="font-display text-2xl font-bold">Join your school</h1>
      <p className="mb-4 text-sm text-muted-foreground">Signed in as {user?.email}. Tell us who you are — your school admin will approve you.</p>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted p-1">
          {(["teacher", "parent"] as const).map((r) => (
            <button type="button" key={r} onClick={() => setRole(r)}
              className={`rounded-md px-2 py-2 text-sm font-medium capitalize ${role === r ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
              I'm a {r}
            </button>
          ))}
        </div>
        <input className={input} placeholder="Your full name" value={name} onChange={(e) => setName(e.target.value)} required />
        <input className={`${input} font-mono uppercase tracking-widest`} placeholder="School join code" value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())} required />
        {role === "teacher" && (
          <div>
            <p className="mb-2 text-sm font-semibold">Subjects you teach</p>
            <div className="flex flex-wrap gap-1.5">
              {SUBJECTS.map((s) => {
                const on = subjects.includes(s);
                return (
                  <button type="button" key={s} onClick={() => setSubjects(on ? subjects.filter((x) => x !== s) : [...subjects, s])}
                    className={`rounded-full border px-3 py-1 text-xs ${on ? "border-primary bg-primary/10 text-primary" : "border-border"}`}>
                    {s}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <button disabled={busy} className="w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
          {busy ? "Sending…" : "Send request for approval"}
        </button>
      </form>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        Setting up a new school? <Link to="/school" className="text-primary">Register your school</Link>
      </p>
    </div>
  );
}
