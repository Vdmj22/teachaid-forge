import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { TelegramSessionsCard } from "@/components/TelegramSessionsCard";
import { refreshSchool, useSchool } from "@/lib/school";
import { getLocalQuestions, importLocalToSchool } from "@/lib/store";
import { SUBJECTS } from "@/lib/types";

export const Route = createFileRoute("/school")({
  head: () => ({
    meta: [
      { title: "My school · ExamForge Studio" },
      { name: "description", content: "Create or join a school, manage teachers and share one question bank." },
      { property: "og:title", content: "My school · ExamForge Studio" },
      { property: "og:description", content: "Create or join a school, manage teachers and share one question bank." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SchoolPage,
});

const input = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const btn = "rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60";

function SchoolPage() {
  const { ready, user, school, role } = useSchool();
  if (!ready) return <AppShell><p className="text-sm text-muted-foreground">Loading…</p></AppShell>;
  if (!user)
    return (
      <AppShell>
        <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-6 text-center">
          <h1 className="font-display text-2xl font-bold">School accounts</h1>
          <p className="my-3 text-sm text-muted-foreground">Sign in to create or join your school's shared question bank.</p>
          <Link to="/auth" className={btn}>Sign in</Link>
        </div>
      </AppShell>
    );
  if (school && role !== "admin")
    return (
      <AppShell>
        <div className="mx-auto max-w-md space-y-4">
          <div className="rounded-lg border border-border bg-card p-6 text-center">
            <h1 className="font-display text-xl font-bold">Admins only</h1>
            <p className="my-3 text-sm text-muted-foreground">Only your school admin can manage the school.</p>
            <Link to="/designer" className={btn}>Open Paper Designer</Link>
          </div>
          <PasswordCard email={user.email ?? ""} />
        </div>
      </AppShell>
    );
  return <AppShell>{school ? <SchoolAdmin school={school} isAdmin={role === "admin"} /> : <Onboard email={user.email ?? ""} />}</AppShell>;
}

function Onboard({ email }: { email: string }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(fn: "create_school" | "join_school") {
    setBusy(true);
    const { error } = fn === "create_school"
      ? await supabase.rpc("create_school", { _name: name })
      : await supabase.rpc("join_school", { _code: code });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(fn === "create_school" ? "School created — you're the admin." : "Request sent — waiting for admin approval.");
    await refreshSchool();
  }
  return (
    <div className="mx-auto grid max-w-3xl gap-4 md:grid-cols-2">
      <div className="rounded-lg border border-border bg-card p-5">
        <h2 className="font-display text-lg font-bold">Register a school</h2>
        <p className="mb-3 text-sm text-muted-foreground">You'll become its admin.</p>
        <input className={input} placeholder="School name" value={name} onChange={(e) => setName(e.target.value)} />
        <button disabled={busy} onClick={() => run("create_school")} className={`${btn} mt-3`}>Create school</button>
      </div>
      <div className="rounded-lg border border-border bg-card p-5">
        <h2 className="font-display text-lg font-bold">Join with a code</h2>
        <p className="mb-3 text-sm text-muted-foreground">Ask your school admin for the join code.</p>
        <input className={input} placeholder="e.g. 4F9A21BC" value={code} onChange={(e) => setCode(e.target.value)} />
        <button disabled={busy} onClick={() => run("join_school")} className={`${btn} mt-3`}>Join school</button>
      </div>
      <p className="text-sm text-muted-foreground md:col-span-2">Invited by email? Sign in with that address and you'll be added automatically.</p>
      <div className="md:col-span-2">
        <PasswordCard email={email} />
      </div>
    </div>
  );
}

type Member = { id: string; user_id: string; email: string | null; status: string; display_name: string; role: "admin" | "teacher" | "parent"; subjects: string[]; can_ingest: boolean; can_bank: boolean; can_slides: boolean };
type Invite = { id: string; email: string; role: "admin" | "teacher" | "parent" };
type Role = "admin" | "teacher" | "parent";
type Report = { id: string; email: string; category: string; message: string; status: string; created_at: string };

function SchoolAdmin({ school, isAdmin }: { school: { id: string; name: string; joinCode: string }; isAdmin: boolean }) {
  const { user } = useSchool();
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("teacher");
  const [importing, setImporting] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const localCount = getLocalQuestions().length;

  const load = useCallback(async () => {
    const m = await supabase.from("school_members").select("id, user_id, email, status, display_name, role, subjects, can_ingest, can_bank, can_slides").eq("school_id", school.id).order("created_at");
    setMembers((m.data ?? []) as Member[]);
    if (isAdmin) {
      const r = await supabase.from("school_reports").select("id, email, category, message, status, created_at").eq("school_id", school.id).order("created_at", { ascending: false });
      setReports((r.data ?? []) as Report[]);
    }
    if (isAdmin) {
      const i = await supabase.from("school_invites").select("id, email, role").eq("school_id", school.id);
      setInvites((i.data ?? []) as Invite[]);
    }
  }, [school.id, isAdmin]);
  useEffect(() => { void load(); }, [load]);

  async function invite() {
    const { error } = await supabase.from("school_invites").insert({ school_id: school.id, email: email.trim().toLowerCase(), role: inviteRole });
    if (error) { toast.error(error.message); return; }
    const link = `${window.location.origin}/auth?code=${school.joinCode}&role=${inviteRole === "admin" ? "teacher" : inviteRole}`;
    void navigator.clipboard?.writeText(`You're invited to ${school.name} on ExamForge. Sign in with ${email.trim()} here: ${link}`).catch(() => {});
    toast.success(`Invite saved and message copied — paste it into WhatsApp or email. ${email} joins automatically when they sign in.`);
    setEmail("");
    void load();
  }
  async function setRole(m: Member, r: Role) {
    const { error } = await supabase.from("school_members").update({ role: r }).eq("id", m.id);
    if (error) toast.error(error.message); else void load();
  }
  async function setPerm(m: Member, patch: Partial<Pick<Member, "subjects" | "can_ingest" | "can_bank" | "can_slides">>) {
    setMembers((ms) => ms.map((x) => (x.id === m.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from("school_members").update(patch).eq("id", m.id);
    if (error) { toast.error(error.message); void load(); }
  }
  async function remove(m: Member) {
    if (!window.confirm(`Remove ${m.email ?? "this member"} from the school?`)) return;
    const { error } = await supabase.from("school_members").delete().eq("id", m.id);
    if (error) toast.error(error.message); else void load();
  }
  async function decide(m: Member, status: "active" | "rejected") {
    const { error } = await supabase.from("school_members").update({ status }).eq("id", m.id);
    if (error) return void toast.error(error.message);
    toast.success(status === "active" ? `${m.display_name || m.email} approved` : "Request declined");
    void load();
  }
  async function resolveReport(r: Report) {
    const status = r.status === "open" ? "resolved" : "open";
    setReports((l) => l.map((x) => (x.id === r.id ? { ...x, status } : x)));
    const { error } = await supabase.from("school_reports").update({ status }).eq("id", r.id);
    if (error) { toast.error(error.message); void load(); }
  }
  const pending = members.filter((m) => m.status === "pending");
  const activeMembers = members.filter((m) => m.status === "active");
  async function cancelInvite(id: string) {
    await supabase.from("school_invites").delete().eq("id", id);
    void load();
  }
  async function doImport() {
    setImporting(true);
    const n = await importLocalToSchool();
    setImporting(false);
    if (n) toast.success(`${n} questions copied into ${school.name}'s bank.`);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="rounded-lg border border-border bg-card p-5">
        <h1 className="font-display text-2xl font-bold">{school.name}</h1>
        <p className="text-sm text-muted-foreground">You are signed in as {isAdmin ? "an admin" : "a teacher"}.</p>
        {isAdmin && (
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {(["teacher", "parent"] as const).map((r) => (
              <button key={r} onClick={() => { void navigator.clipboard.writeText(`${window.location.origin}/auth?code=${school.joinCode}&role=${r}`); toast.success(`${r === "teacher" ? "Teacher" : "Parent"} sign-up link copied`); }} className="rounded-md border border-input px-2 py-1 hover:bg-muted">Copy {r} sign-up link</button>
            ))}
          </div>
        )}
        {isAdmin && (
          <p className="mt-3 text-sm">Join code: <span className="rounded bg-muted px-2 py-1 font-mono font-bold tracking-widest">{school.joinCode}</span></p>
        )}
      </div>

      <PasswordCard email={user?.email ?? ""} />

      {isAdmin && <TelegramCard schoolId={school.id} />}
      {isAdmin && <TelegramSessionsCard schoolId={school.id} />}

      {localCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-5">
          <p className="text-sm">{localCount} questions are saved on this device. Copy them into the school bank?</p>
          <button disabled={importing} onClick={doImport} className={btn}>{importing ? "Copying…" : "Import to school bank"}</button>
        </div>
      )}

      {isAdmin && pending.length > 0 && (
        <div className="rounded-lg border-2 border-accent bg-card p-5">
          <h2 className="mb-3 font-display text-lg font-bold">Waiting for approval ({pending.length})</h2>
          <ul className="divide-y divide-border">
            {pending.map((m) => (
              <li key={m.id} className="space-y-2 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex-1"><strong>{m.display_name || "—"}</strong> · {m.email}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs capitalize">{m.role}</span>
                </div>
                {m.role === "teacher" && (
                  <div className="flex flex-wrap gap-1">
                    {SUBJECTS.map((s) => {
                      const on = m.subjects.includes(s);
                      return (
                        <button key={s} onClick={() => setPerm(m, { subjects: on ? m.subjects.filter((x) => x !== s) : [...m.subjects, s] })}
                          className={`rounded-full border px-2 py-0.5 text-xs ${on ? "border-primary bg-primary/10 text-primary" : "border-border"}`}>{s}</button>
                      );
                    })}
                  </div>
                )}
                <div className="flex gap-2">
                  <button onClick={() => void decide(m, "active")} className={btn}>Approve</button>
                  <button onClick={() => void decide(m, "rejected")} className="rounded-md border border-input px-3 py-2 text-sm text-destructive hover:bg-muted">Decline</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-lg border border-border bg-card p-5">
        <h2 className="mb-3 font-display text-lg font-bold">Staff</h2>
        <ul className="divide-y divide-border">
          {activeMembers.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
              <span className="flex-1">{m.display_name ? `${m.display_name} · ` : ""}{m.email ?? "Member"}{m.user_id === user?.id ? " (you)" : ""}</span>
              {isAdmin && m.user_id !== user?.id ? (
                <>
                  <select value={m.role} onChange={(e) => setRole(m, e.target.value as Role)} className="rounded-md border border-input bg-background px-2 py-1">
                    <option value="teacher">Teacher</option>
                    <option value="parent">Parent</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button onClick={() => remove(m)} className="text-destructive">Remove</button>
                </>
              ) : (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs capitalize">{m.role}</span>
              )}
              {isAdmin && m.role === "teacher" && (
                <div className="w-full space-y-2 rounded-md bg-muted/50 p-3 text-xs">
                  <div className="flex flex-wrap gap-3">
                    <label className="flex items-center gap-1"><input type="checkbox" checked={m.can_bank} onChange={(e) => setPerm(m, { can_bank: e.target.checked })} /> Question bank in Paper Designer</label>
                    <label className="flex items-center gap-1"><input type="checkbox" checked={m.can_ingest} onChange={(e) => setPerm(m, { can_ingest: e.target.checked })} /> Import via Ingestion Terminal</label>
                    <label className="flex items-center gap-1"><input type="checkbox" checked={m.can_slides} onChange={(e) => setPerm(m, { can_slides: e.target.checked })} /> Slides</label>
                  </div>
                  <div>
                    <p className="mb-1 font-semibold">Subjects {m.subjects.length ? `(${m.subjects.length})` : "(none picked = all subjects)"}</p>
                    <div className="flex flex-wrap gap-1">
                      {SUBJECTS.map((s) => {
                        const on = m.subjects.includes(s);
                        return (
                          <button key={s} onClick={() => setPerm(m, { subjects: on ? m.subjects.filter((x) => x !== s) : [...m.subjects, s] })}
                            className={`rounded-full border px-2 py-0.5 ${on ? "border-primary bg-primary/10 text-primary" : "border-border"}`}>{s}</button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      {isAdmin && <TeacherActivity schoolId={school.id} members={activeMembers} />}

      {isAdmin && (
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-3 font-display text-lg font-bold">Reports from teachers & parents ({reports.filter((r) => r.status === "open").length} open)</h2>
          {reports.length === 0 ? (
            <p className="text-sm text-muted-foreground">No reports yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {reports.map((r) => (
                <li key={r.id} className={`py-3 text-sm ${r.status === "resolved" ? "opacity-60" : ""}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{r.category}</span>
                    <span className="flex-1 text-xs text-muted-foreground">{r.email} · {new Date(r.created_at).toLocaleString()}</span>
                    <button onClick={() => void resolveReport(r)} className="text-xs text-primary">{r.status === "open" ? "Mark resolved" : "Reopen"}</button>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap">{r.message}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-3 font-display text-lg font-bold">Invite by email</h2>
          <div className="flex flex-wrap gap-2">
            <input className={`${input} flex-1`} type="email" placeholder="teacher@school.edu" value={email} onChange={(e) => setEmail(e.target.value)} />
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)} className="rounded-md border border-input bg-background px-2">
              <option value="teacher">Teacher</option>
              <option value="parent">Parent</option>
                    <option value="admin">Admin</option>
            </select>
            <button disabled={!email.includes("@")} onClick={invite} className={btn}>Invite</button>
          </div>
          {invites.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
              {invites.map((i) => (
                <li key={i.id} className="flex justify-between">
                  <span>{i.email} · {i.role} · pending</span>
                  <button onClick={() => { void navigator.clipboard.writeText(`${window.location.origin}/auth?code=${school.joinCode}&role=${i.role === "parent" ? "parent" : "teacher"}`); toast.success("Invite link copied"); }} className="ml-auto mr-3 text-primary">Copy link</button>
                  <button onClick={() => cancelInvite(i.id)} className="text-destructive">Cancel</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function TeacherActivity({ schoolId, members }: { schoolId: string; members: Member[] }) {
  const [papers, setPapers] = useState<{ id: string; title: string; created_by: string; created_at: string }[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    void supabase
      .from("saved_papers")
      .select("id, title, created_by, created_at")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .then(({ data }) => setPapers((data ?? []) as never));
  }, [schoolId]);
  async function del(id: string, title: string) {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    const { error } = await supabase.from("saved_papers").delete().eq("id", id);
    if (error) return void toast.error(error.message);
    setPapers((l) => l.filter((p) => p.id !== id));
  }
  const staff = members.filter((m) => m.role !== "parent");
  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <h2 className="font-display text-lg font-bold">Teacher activity</h2>
      <p className="text-sm text-muted-foreground">{papers.length} papers / worksheets in total.</p>
      <ul className="mt-3 divide-y divide-border">
        {staff.map((m) => {
          const mine = papers.filter((p) => p.created_by === m.user_id);
          return (
            <li key={m.id} className="py-2">
              <button className="flex w-full justify-between text-left text-sm" onClick={() => setOpen(open === m.id ? null : m.id)}>
                <span>{m.email} <span className="text-xs text-muted-foreground">({m.role})</span></span>
                <span className="font-semibold">{mine.length}</span>
              </button>
              {open === m.id && (
                <ul className="mt-2 space-y-1 pl-3 text-xs">
                  {mine.length === 0 && <li className="text-muted-foreground">No papers yet.</li>}
                  {mine.map((p) => (
                    <li key={p.id} className="flex justify-between gap-2">
                      <span>{p.title} · {new Date(p.created_at).toLocaleDateString()}</span>
                      <button className="text-destructive hover:underline" onClick={() => void del(p.id, p.title)}>Delete</button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TelegramCard({ schoolId }: { schoolId: string }) {
  const [code, setCode] = useState("");
  const [links, setLinks] = useState<{ chat_id: number; telegram_username: string; created_at: string }[]>([]);
  const load = useCallback(async () => {
    const rpc = await supabase.rpc("get_school_telegram_code", { _school: schoolId });
    if (!rpc.error && typeof rpc.data === "string") {
      setCode(rpc.data);
    } else {
      const { data: s } = await supabase.from("schools").select("telegram_code").eq("id", schoolId).single();
      setCode((s as { telegram_code?: string } | null)?.telegram_code ?? "");
    }
    const { data } = await supabase.from("telegram_links").select("chat_id, telegram_username, created_at").eq("school_id", schoolId);
    setLinks(data ?? []);
  }, [schoolId]);
  useEffect(() => { void load(); }, [load]);
  async function unlink(id: number) {
    await supabase.from("telegram_links").delete().eq("chat_id", id);
    void load();
  }
  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <h2 className="font-display text-lg font-bold">Telegram bot</h2>
      <p className="mt-1 text-sm text-muted-foreground">Send notes or a photo to <a className="font-semibold underline" href="https://t.me/VedSirExamBot" target="_blank" rel="noreferrer">@VedSirExamBot</a> and questions (with diagrams) are saved to this bank automatically.</p>
      <p className="mt-3 text-sm">First time only, send this to the bot:</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className="rounded bg-muted px-2 py-1 font-mono font-bold">/link {code}</span>
        <button className="rounded-md border border-input px-2 py-1 text-xs hover:bg-muted" onClick={() => { void navigator.clipboard.writeText(`/link ${code}`); toast.success("Copied"); }}>Copy</button>
        <a className="rounded-md border border-input px-2 py-1 text-xs hover:bg-muted" href={`https://t.me/VedSirExamBot?start=${code}`} target="_blank" rel="noreferrer">Open in Telegram</a>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Keep this code private — anyone with it can add questions to your bank.</p>
      {links.length > 0 && (
        <ul className="mt-3 divide-y divide-border text-sm">
          {links.map((l) => (
            <li key={l.chat_id} className="flex items-center justify-between py-2">
              <span>{l.telegram_username ? `@${l.telegram_username}` : `Chat ${l.chat_id}`} · linked {new Date(l.created_at).toLocaleDateString()}</span>
              <button className="text-xs text-destructive hover:underline" onClick={() => void unlink(l.chat_id)}>Unlink</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PasswordCard({ email }: { email: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 6) {
      toast.error("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirm) {
      toast.error("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setPassword("");
      setConfirm("");
      toast.success("Password saved! You can now sign in with Email + Password or Google.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <h2 className="font-display text-lg font-bold">Account password</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Set or update a password for <span className="font-medium text-foreground">{email || "your account"}</span> so you can sign in with both Google and Email + Password.
      </p>
      <form onSubmit={save} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <input
          className={input}
          type="password"
          required
          minLength={6}
          placeholder="New password (min 6 chars)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <input
          className={input}
          type="password"
          required
          minLength={6}
          placeholder="Confirm password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        <button disabled={busy} className={btn}>
          {busy ? "Saving…" : "Save password"}
        </button>
      </form>
    </div>
  );
}
