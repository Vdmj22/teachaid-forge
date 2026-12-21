import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageSkeleton } from "@/components/AppShell";
import { BankInsightsPanel } from "@/components/BankInsightsPanel";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { StudentWorksheetsReviewCard } from "@/components/StudentWorksheetsReviewCard";
import { TelegramSessionsCard } from "@/components/TelegramSessionsCard";
import {
  ANSWER_KEY_POLICY_OPTIONS,
  type AnswerKeyPolicy,
} from "@/lib/answer-key-policy";
import {
  setAllowDeletedSyllabus,
  useDeletedSyllabusUnlocked,
} from "@/lib/admin-settings";
import { sanitizeImageDataUrl } from "@/lib/figure-roundtrip";
import { createParentAccount } from "@/lib/parent-accounts.functions";
import { PARENT_DEFAULT_SIGNATURE } from "@/lib/parent-portal";
import { refreshSchool, useSchool } from "@/lib/school";
import { getLocalQuestions, importLocalToSchool } from "@/lib/store";
import {
  hashStudentPin,
  isValidStudentPin,
  listStudentWorksheets,
  readLocalStudentPinHash,
  writeLocalAnswerKeyPolicy,
  writeLocalStudentPinHash,
} from "@/lib/student-worksheets";
import {
  connectTelegramWebhook,
  getTelegramBotStatus,
  rotateTelegramLinkCode,
  type TelegramBotStatus,
} from "@/lib/telegram-admin.functions";
import { parseTelegramCodeMetadata } from "@/lib/telegram-link-code";
import { classList, formatClassList } from "@/lib/syllabus";
import { BOARDS, CLASS_LEVELS, SUBJECTS } from "@/lib/types";

export const Route = createFileRoute("/school")({
  head: () => ({
    meta: [
      { title: "My School · ExamForge Studio — Mathematics by Ved Sir" },
      { name: "description", content: "Manage teachers, parent worksheet logins, permissions, and your shared question bank." },
      { property: "og:title", content: "My School · ExamForge Studio — Mathematics by Ved Sir" },
      { property: "og:description", content: "Manage teachers, parent logins, permissions, and your shared question bank." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SchoolPage,
});

const input = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const btn = "rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60";

function SchoolPage() {
  const { ready, user, school, role } = useSchool();
  if (!ready) return <AppShell><PageSkeleton /></AppShell>;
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
  if (school && role === "teacher")
    return (
      <AppShell>
        <div className="mx-auto max-w-4xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5 shadow-paper">
            <div>
              <h1 className="font-display text-2xl font-bold">{school.name}</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Teacher · Review pending student practice worksheets and manage your account password.
              </p>
            </div>
            <Link to="/designer" className={btn}>Open Paper Designer</Link>
          </div>
          <StudentWorksheetsReviewCard schoolId={school.id} reviewerUserId={user.id} />
          <PasswordCard email={user.email ?? ""} />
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

type Member = {
  id: string;
  user_id: string;
  email: string | null;
  status: string;
  display_name: string;
  role: "admin" | "teacher" | "parent";
  subjects: string[];
  can_ingest: boolean;
  can_bank: boolean;
  can_slides: boolean;
  assigned_class?: string;
  assigned_board?: string;
  child_name?: string;
  signed_by?: string;
  exclude_teacher_used?: boolean;
  student_pin_hash?: string | null;
};
type Invite = { id: string; email: string; role: "admin" | "teacher" | "parent" };
type Role = "admin" | "teacher" | "parent";
type Report = { id: string; email: string; category: string; message: string; status: string; created_at: string };

type AdminTab = "overview" | "insights" | "staff" | "parents" | "integrations" | "reports";

function SchoolAdmin({
  school,
  isAdmin,
}: {
  school: {
    id: string;
    name: string;
    joinCode: string;
    logoDataUrl?: string | null;
    answerKeyPolicy: AnswerKeyPolicy;
  };
  isAdmin: boolean;
}) {
  const { user } = useSchool();
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("teacher");
  const [importing, setImporting] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const [pendingWorksheetCount, setPendingWorksheetCount] = useState(0);
  const [pendingRemove, setPendingRemove] = useState<Member | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const localCount = getLocalQuestions().length;

  const load = useCallback(async () => {
    const withPin = await supabase
      .from("school_members")
      .select("id, user_id, email, status, display_name, role, subjects, can_ingest, can_bank, can_slides, assigned_class, assigned_board, child_name, signed_by, exclude_teacher_used, student_pin_hash")
      .eq("school_id", school.id)
      .order("created_at");
    const full = withPin.error
      ? await supabase
          .from("school_members")
          .select("id, user_id, email, status, display_name, role, subjects, can_ingest, can_bank, can_slides, assigned_class, assigned_board, child_name, signed_by, exclude_teacher_used")
          .eq("school_id", school.id)
          .order("created_at")
      : withPin;
    const m = full.error
      ? await supabase
          .from("school_members")
          .select("id, user_id, email, status, display_name, role, subjects, can_ingest, can_bank, can_slides")
          .eq("school_id", school.id)
          .order("created_at")
      : full;
    setMembers((m.data ?? []) as Member[]);
    if (isAdmin) {
      const r = await supabase.from("school_reports").select("id, email, category, message, status, created_at").eq("school_id", school.id).order("created_at", { ascending: false });
      setReports((r.data ?? []) as Report[]);
      const i = await supabase.from("school_invites").select("id, email, role").eq("school_id", school.id);
      setInvites((i.data ?? []) as Invite[]);
      const sw = await listStudentWorksheets({ schoolId: school.id });
      setPendingWorksheetCount(sw.filter((row) => row.status === "pending_review").length);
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
  async function setPerm(
    m: Member,
    patch: Partial<
      Pick<
        Member,
        | "subjects"
        | "can_ingest"
        | "can_bank"
        | "can_slides"
        | "assigned_class"
        | "assigned_board"
        | "child_name"
        | "signed_by"
        | "exclude_teacher_used"
      >
    >,
  ) {
    setMembers((ms) => ms.map((x) => (x.id === m.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from("school_members").update(patch).eq("id", m.id);
    if (error) {
      toast.error(error.message);
      void load();
    }
  }
  async function confirmRemoveMember(m: Member) {
    const { error } = await supabase.from("school_members").delete().eq("id", m.id);
    if (error) toast.error(error.message);
    else void load();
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
  const staffMembers = activeMembers.filter((m) => m.role !== "parent");
  const parentMembers = activeMembers.filter((m) => m.role === "parent");
  const openReportCount = reports.filter((r) => r.status === "open").length;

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

  const tabs: { id: AdminTab; label: string; count?: number; highlight?: boolean }[] = [
    { id: "overview", label: "Overview" },
    { id: "insights", label: "Bank Insights" },
    { id: "staff", label: "Teachers & Staff", count: pending.length > 0 ? pending.length : staffMembers.length, highlight: pending.length > 0 },
    ...(isAdmin
      ? [
          {
            id: "parents" as const,
            label: "Parents & Students",
            count: pendingWorksheetCount > 0 ? pendingWorksheetCount : parentMembers.length,
            highlight: pendingWorksheetCount > 0,
          },
          { id: "integrations" as const, label: "Integrations" },
          { id: "reports" as const, label: "Reports", count: openReportCount, highlight: openReportCount > 0 },
        ]
      : []),
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold">{school.name}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
              Signed in as {isAdmin ? "school admin" : "teacher"} · {staffMembers.length} staff · {parentMembers.length} parents
            </p>
          </div>
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-border bg-muted/60 px-2.5 py-1.5 text-xs text-muted-foreground">
                Join code: <strong className="font-mono tracking-widest text-foreground">{school.joinCode}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(`${window.location.origin}/auth?code=${school.joinCode}&role=teacher`);
                  toast.success("Teacher sign-up link copied");
                }}
                className="rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
              >
                Copy teacher link
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(`${window.location.origin}/auth?role=parent`);
                  toast.success("Parent portal login link copied");
                }}
                className="rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
              >
                Copy parent login link
              </button>
            </div>
          )}
        </div>

        <div className="mt-4 flex gap-1 overflow-x-auto border-t border-border pt-3" role="tablist" aria-label="School administration sections">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors tabular-nums ${
                activeTab === t.id
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <span>{t.label}</span>
              {typeof t.count === "number" && t.count > 0 && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                    activeTab === t.id
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : t.highlight
                        ? "bg-accent/25 text-accent-foreground"
                        : "bg-muted text-muted-foreground"
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {isAdmin && pending.length > 0 && activeTab !== "staff" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent bg-card px-5 py-3 text-sm shadow-paper">
          <span>
            <strong>{pending.length}</strong> teacher join request{pending.length === 1 ? "" : "s"} waiting for approval.
          </span>
          <button type="button" onClick={() => setActiveTab("staff")} className={btn}>
            Review requests
          </button>
        </div>
      )}

      {isAdmin && pendingWorksheetCount > 0 && activeTab !== "parents" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/70 bg-amber-50/70 px-5 py-3 text-sm text-amber-950 shadow-paper dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-100">
          <span>
            <strong>{pendingWorksheetCount}</strong> student practice worksheet{pendingWorksheetCount === 1 ? "" : "s"} pending review.
          </span>
          <button type="button" onClick={() => setActiveTab("parents")} className={btn}>
            Review worksheets
          </button>
        </div>
      )}

      {activeTab === "overview" && (
        <div className="space-y-4">
          {localCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5 shadow-paper">
              <p className="text-sm">{localCount} questions are saved locally on this device. Copy them into {school.name}’s shared bank?</p>
              <button disabled={importing} onClick={doImport} className={btn}>{importing ? "Copying…" : "Import to school bank"}</button>
            </div>
          )}
          {isAdmin && (
            <AnswerKeyPolicyCard schoolId={school.id} policy={school.answerKeyPolicy} />
          )}
          {isAdmin && <DeletedSyllabusAccessCard />}
          {isAdmin && <SchoolLogoCard schoolId={school.id} logoDataUrl={school.logoDataUrl ?? null} />}
          <PasswordCard email={user?.email ?? ""} />
        </div>
      )}

      {activeTab === "insights" && <BankInsightsPanel />}

      {activeTab === "staff" && (
        <div className="space-y-4">
          {isAdmin && pending.length > 0 && (
            <div className="rounded-xl border-2 border-accent bg-card p-5 shadow-paper">
              <h2 className="mb-3 font-display text-lg font-bold">Waiting for approval ({pending.length})</h2>
              <ul className="divide-y divide-border">
                {pending.map((m) => (
                  <li key={m.id} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex-1"><strong>{m.display_name || "—"}</strong> · {m.email}</span>
                      <span className="text-xs capitalize text-muted-foreground">{m.role}</span>
                    </div>
                    {m.role === "teacher" && (
                      <div className="flex flex-wrap gap-1.5">
                        {SUBJECTS.map((s) => {
                          const on = m.subjects.includes(s);
                          return (
                            <button key={s} onClick={() => setPerm(m, { subjects: on ? m.subjects.filter((x) => x !== s) : [...m.subjects, s] })}
                              className={`rounded-md border px-2 py-0.5 text-xs ${on ? "border-primary bg-primary/10 text-primary" : "border-border"}`}>{s}</button>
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

          <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
            <h2 className="mb-3 font-display text-lg font-bold">Teachers &amp; Admins ({staffMembers.length})</h2>
            <ul className="divide-y divide-border">
              {staffMembers.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <span className="flex-1">
                    <strong>{m.display_name || m.email || "Member"}</strong>
                    {m.display_name && m.email ? <span className="text-muted-foreground"> · {m.email}</span> : null}
                    {m.user_id === user?.id ? <span className="text-muted-foreground"> (you)</span> : null}
                  </span>
                  {isAdmin && m.user_id !== user?.id ? (
                    <>
                      <select value={m.role} onChange={(e) => setRole(m, e.target.value as Role)} className="rounded-md border border-input bg-background px-2 py-1 text-xs">
                        <option value="teacher">Teacher</option>
                        <option value="parent">Parent</option>
                        <option value="admin">Admin</option>
                      </select>
                      <button onClick={() => setPendingRemove(m)} className="text-xs font-medium text-destructive hover:underline">Remove</button>
                    </>
                  ) : (
                    <span className="text-xs capitalize text-muted-foreground">{m.role}</span>
                  )}
                  {isAdmin && m.role === "teacher" && (
                    <div className="w-full space-y-2 rounded-md bg-muted/50 p-3 text-xs">
                      <div className="flex flex-wrap gap-3">
                        <label className="flex items-center gap-1.5"><input type="checkbox" checked={m.can_bank} onChange={(e) => setPerm(m, { can_bank: e.target.checked })} /> Question bank in Paper Designer</label>
                        <label className="flex items-center gap-1.5"><input type="checkbox" checked={m.can_ingest} onChange={(e) => setPerm(m, { can_ingest: e.target.checked })} /> Import via Ingestion Terminal</label>
                        <label className="flex items-center gap-1.5"><input type="checkbox" checked={m.can_slides} onChange={(e) => setPerm(m, { can_slides: e.target.checked })} /> Slides</label>
                      </div>
                      <div>
                        <p className="mb-1 font-semibold">Subjects {m.subjects.length ? `(${m.subjects.length})` : "(none picked = all subjects)"}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {SUBJECTS.map((s) => {
                            const on = m.subjects.includes(s);
                            return (
                              <button key={s} onClick={() => setPerm(m, { subjects: on ? m.subjects.filter((x) => x !== s) : [...m.subjects, s] })}
                                className={`rounded-md border px-2 py-0.5 ${on ? "border-primary bg-primary/10 text-primary" : "border-border"}`}>{s}</button>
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

          {isAdmin && (
            <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
              <h2 className="font-display text-lg font-bold">Invite teacher or admin by email</h2>
              <p className="mb-3 mt-1 text-xs text-muted-foreground">
                For parent practice accounts, switch to the{" "}
                <button type="button" onClick={() => setActiveTab("parents")} className="font-medium text-primary underline">
                  Parents &amp; Students
                </button>{" "}
                tab to create a class-locked User ID and password.
              </p>
              <div className="flex flex-wrap gap-2">
                <input className={`${input} flex-1`} type="email" placeholder="teacher@school.edu" value={email} onChange={(e) => setEmail(e.target.value)} />
                <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)} className="rounded-md border border-input bg-background px-3 py-2 text-sm">
                  <option value="teacher">Teacher</option>
                  <option value="admin">Admin</option>
                </select>
                <button disabled={!email.includes("@")} onClick={invite} className={btn}>Send invite</button>
              </div>
              {invites.length > 0 && (
                <ul className="mt-3 divide-y divide-border text-sm text-muted-foreground">
                  {invites.map((i) => (
                    <li key={i.id} className="flex items-center justify-between py-2">
                      <span>{i.email} · {i.role} · pending</span>
                      <div className="flex items-center gap-3 text-xs">
                        <button onClick={() => { void navigator.clipboard.writeText(`${window.location.origin}/auth?code=${school.joinCode}&role=teacher`); toast.success("Invite link copied"); }} className="text-primary hover:underline">Copy link</button>
                        <button onClick={() => cancelInvite(i.id)} className="text-destructive hover:underline">Cancel</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {isAdmin && <TeacherActivity schoolId={school.id} members={activeMembers} />}
        </div>
      )}

      {isAdmin && activeTab === "parents" && (
        <div className="space-y-4">
          <StudentWorksheetsReviewCard
            schoolId={school.id}
            reviewerUserId={user?.id ?? ""}
            parentLabels={Object.fromEntries(
              parentMembers.map((m) => [m.user_id, m.email || m.display_name || "Parent"]),
            )}
            onPendingCountChange={setPendingWorksheetCount}
          />
          <CreateParentCard schoolId={school.id} onCreated={() => void load()} />
          <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
            <h2 className="mb-3 font-display text-lg font-bold">Active Parent Accounts ({parentMembers.length})</h2>
            {parentMembers.length === 0 ? (
              <p className="text-sm text-muted-foreground">No parent accounts yet. Create one above and share the User ID &amp; Password with the parent.</p>
            ) : (
              <ul className="divide-y divide-border">
                {parentMembers.map((m) => (
                  <li key={m.id} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="flex-1">
                        <strong>{m.child_name || m.display_name || "Student"}</strong>
                        <span className="text-muted-foreground"> · {m.email ?? "Parent"}</span>
                        {m.assigned_class && m.assigned_board ? (
                          <span className="text-muted-foreground"> · {m.assigned_board} {m.assigned_class}</span>
                        ) : null}
                      </span>
                      <button onClick={() => setPendingRemove(m)} className="text-xs font-medium text-destructive hover:underline">Remove</button>
                    </div>
                    <div className="space-y-2 rounded-md bg-muted/50 p-3 text-xs">
                      <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-4">
                        <label className="space-y-1">
                          <span className="font-semibold">Child name</span>
                          <input
                            className={input}
                            defaultValue={m.child_name ?? ""}
                            placeholder="Student name"
                            onBlur={(e) => {
                              const v = e.target.value.trim();
                              if (v !== (m.child_name ?? "")) void setPerm(m, { child_name: v });
                            }}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold">Assigned class</span>
                          <select
                            className={input}
                            value={classList(m.assigned_class).length === 1 ? classList(m.assigned_class)[0] : m.assigned_class ?? ""}
                            onChange={(e) => void setPerm(m, { assigned_class: e.target.value })}
                          >
                            <option value="">Select class</option>
                            {classList(m.assigned_class).length > 1 && (
                              <option value={m.assigned_class ?? ""}>{m.assigned_class}</option>
                            )}
                            {CLASS_LEVELS.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold">Assigned board</span>
                          <select
                            className={input}
                            value={m.assigned_board ?? ""}
                            onChange={(e) => void setPerm(m, { assigned_board: e.target.value })}
                          >
                            <option value="">Select board</option>
                            {BOARDS.map((b) => <option key={b} value={b}>{b}</option>)}
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold">Signed by</span>
                          <input
                            className={input}
                            defaultValue={m.signed_by ?? PARENT_DEFAULT_SIGNATURE}
                            onBlur={(e) => {
                              const v = e.target.value.trim() || PARENT_DEFAULT_SIGNATURE;
                              if (v !== (m.signed_by ?? "")) void setPerm(m, { signed_by: v });
                            }}
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
                        <span className="font-semibold">Eligible classes:</span>
                        {CLASS_LEVELS.map((c) => {
                          const assigned = classList(m.assigned_class);
                          const checked = assigned.includes(c);
                          return (
                            <label key={c} className="inline-flex cursor-pointer items-center gap-1">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? [...assigned, c]
                                    : assigned.filter((item) => item !== c);
                                  if (!next.length) return;
                                  void setPerm(m, { assigned_class: formatClassList(next) });
                                }}
                              />
                              <span>{c.replace(/^Class\s+/i, "")}</span>
                            </label>
                          );
                        })}
                      </div>
                      <label className="flex items-center gap-2 pt-1">
                        <input
                          type="checkbox"
                          checked={m.exclude_teacher_used ?? true}
                          onChange={(e) => void setPerm(m, { exclude_teacher_used: e.target.checked })}
                        />
                        <span>Exclude questions used by teachers/admin in saved papers (uncheck to allow full bank)</span>
                      </label>
                      <ParentPinControl schoolId={school.id} member={m} onUpdated={() => void load()} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {isAdmin && activeTab === "integrations" && (
        <div className="space-y-4">
          <TelegramCard schoolId={school.id} />
          <TelegramSessionsCard schoolId={school.id} />
        </div>
      )}

      {isAdmin && activeTab === "reports" && (
        <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
          <h2 className="mb-3 font-display text-lg font-bold">Reports from teachers &amp; parents ({openReportCount} open)</h2>
          {reports.length === 0 ? (
            <p className="text-sm text-muted-foreground">No reports yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {reports.map((r) => (
                <li key={r.id} className={`py-3 text-sm ${r.status === "resolved" ? "opacity-60" : ""}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">{r.category}</span>
                    <span className="flex-1 text-xs text-muted-foreground">· {r.email} · {new Date(r.created_at).toLocaleString()}</span>
                    <button onClick={() => void resolveReport(r)} className="text-xs font-medium text-primary hover:underline">{r.status === "open" ? "Mark resolved" : "Reopen"}</button>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap">{r.message}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <ConfirmDialog
        open={pendingRemove !== null}
        title="Remove school member?"
        description={
          pendingRemove
            ? `Remove ${pendingRemove.email ?? "this member"} from the school?`
            : undefined
        }
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          const target = pendingRemove;
          setPendingRemove(null);
          if (target) void confirmRemoveMember(target);
        }}
        onCancel={() => setPendingRemove(null)}
      />
    </div>
  );
}

function TeacherActivity({ schoolId, members }: { schoolId: string; members: Member[] }) {
  const [papers, setPapers] = useState<{ id: string; title: string; created_by: string; created_at: string }[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => {
    void supabase
      .from("saved_papers")
      .select("id, title, created_by, created_at")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .then(({ data }) => setPapers((data ?? []) as never));
  }, [schoolId]);
  async function confirmDel(id: string) {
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
                      <button
                        className="text-destructive hover:underline"
                        onClick={() => setPendingDelete({ id: p.id, title: p.title })}
                      >
                        Delete
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete saved paper?"
        description={
          pendingDelete ? `Delete "${pendingDelete.title}"? This cannot be undone.` : undefined
        }
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          const target = pendingDelete;
          setPendingDelete(null);
          if (target) void confirmDel(target.id);
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}

function TelegramCard({ schoolId }: { schoolId: string }) {
  const fetchBotStatus = useServerFn(getTelegramBotStatus);
  const runConnectWebhook = useServerFn(connectTelegramWebhook);
  const runRotateCode = useServerFn(rotateTelegramLinkCode);
  const [code, setCode] = useState("");
  const [links, setLinks] = useState<{ chat_id: number; telegram_username: string; created_at: string }[]>([]);
  const [botStatus, setBotStatus] = useState<TelegramBotStatus | null>(null);
  const [switching, setSwitching] = useState(false);
  const [rotating, setRotating] = useState(false);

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
    try {
      const status = await fetchBotStatus({ data: { schoolId } });
      setBotStatus(status);
    } catch {
      // Non-blocking: card still shows school link code
    }
  }, [schoolId, fetchBotStatus]);

  useEffect(() => { void load(); }, [load]);

  async function unlink(id: number) {
    await supabase.from("telegram_links").delete().eq("chat_id", id);
    void load();
  }

  async function switchWebhook() {
    setSwitching(true);
    try {
      const updated = await runConnectWebhook({ data: { schoolId } });
      setBotStatus(updated);
      toast.success(
        updated.botUsername
          ? `Telegram webhook switched to @${updated.botUsername} on this app.`
          : "Telegram webhook connected to this app.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not connect Telegram webhook.");
    } finally {
      setSwitching(false);
    }
  }

  async function rotateCode() {
    setRotating(true);
    try {
      const res = await runRotateCode({ data: { schoolId } });
      setCode(res.code);
      toast.success("Generated a fresh single-use Telegram link code (valid for 1 hour).");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not rotate Telegram link code.");
    } finally {
      setRotating(false);
    }
  }

  const botUsername = botStatus?.botUsername || "VedSirExamBot";
  const codeStatus = parseTelegramCodeMetadata(code);
  const minutesLeft =
    codeStatus.valid && codeStatus.expiresAt
      ? Math.max(1, Math.ceil((codeStatus.expiresAt - Date.now()) / 60_000))
      : 0;

  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">Telegram bot</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Send notes or a photo to{" "}
            <a className="font-semibold underline" href={`https://t.me/${botUsername}`} target="_blank" rel="noreferrer">
              @{botUsername}
            </a>{" "}
            and questions (with diagrams) are saved to this bank automatically.
          </p>
        </div>
        {botStatus?.configured && (
          <button
            type="button"
            disabled={switching}
            onClick={() => void switchWebhook()}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
          >
            {switching
              ? "Switching…"
              : botStatus.webhookMatchesApp
                ? "Re-sync webhook"
                : "Switch webhook to this app"}
          </button>
        )}
      </div>

      {botStatus && !botStatus.configured && (
        <div className="mt-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
          <p className="font-semibold">New bot token not added to server secrets yet</p>
          <p className="mt-1 text-muted-foreground">
            To use your new Telegram bot instead of the old one, add <code className="font-mono">TELEGRAM_BOT_TOKEN</code> (from
            @BotFather) in AI Studio Settings → Secrets, then reload this page and click{" "}
            <strong>Switch webhook to this app</strong>.
          </p>
        </div>
      )}

      {botStatus?.configured && !botStatus.webhookMatchesApp && (
        <div className="mt-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
          <p className="font-semibold">
            {botStatus.webhookUrl
              ? "Telegram is currently pointing to an old URL — click Switch webhook to this app above."
              : "Telegram webhook is not set to this app yet."}
          </p>
          {botStatus.webhookUrl && (
            <p className="mt-1 break-all text-muted-foreground">Current webhook: {botStatus.webhookUrl}</p>
          )}
        </div>
      )}

      {botStatus?.configured && botStatus.webhookMatchesApp && (
        <p className="mt-2 text-xs text-success">
          Webhook connected to this app (@{botUsername}
          {botStatus.mode === "direct" ? " · Direct Bot API" : ""})
          {botStatus.lastErrorMessage ? ` · Last Telegram notice: ${botStatus.lastErrorMessage}` : ""}
        </p>
      )}

      <p className="mt-3 text-sm">First time only, send a single-use link code to the bot:</p>
      {codeStatus.valid ? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="rounded bg-muted px-2 py-1 font-mono text-xs font-bold">/link {code}</span>
          <button
            className="rounded-md border border-input px-2 py-1 text-xs hover:bg-muted"
            onClick={() => {
              void navigator.clipboard.writeText(`/link ${code}`);
              toast.success("Copied");
            }}
          >
            Copy
          </button>
          <a
            className="rounded-md border border-input px-2 py-1 text-xs hover:bg-muted"
            href={`https://t.me/${botUsername}?start=${code}`}
            target="_blank"
            rel="noreferrer"
          >
            Open in Telegram
          </a>
          <button
            type="button"
            disabled={rotating}
            onClick={() => void rotateCode()}
            className="rounded-md border border-input px-2 py-1 text-xs font-medium hover:bg-muted disabled:opacity-60"
          >
            {rotating ? "Generating…" : "Rotate code"}
          </button>
          <span className="text-xs text-muted-foreground">Single-use · expires in ~{minutesLeft} min</span>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
          <span>
            {codeStatus.reason === "used"
              ? "The previous single-use link code has already been used."
              : codeStatus.reason === "too_short"
                ? "Legacy short link codes are no longer accepted (minimum 16 characters required)."
                : "No active Telegram link code (previous code expired)."}
          </span>
          <button
            type="button"
            disabled={rotating}
            onClick={() => void rotateCode()}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
          >
            {rotating ? "Generating…" : "Generate single-use link code"}
          </button>
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        Each link code is single-use, expires after 1 hour, and should be kept private.
      </p>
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

function SchoolLogoCard({ schoolId, logoDataUrl }: { schoolId: string; logoDataUrl: string | null }) {
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose a PNG, JPG, or SVG logo image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Logo image must be under 2 MB.");
      return;
    }
    setBusy(true);
    try {
      const rawUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Failed to read logo file."));
        reader.readAsDataURL(file);
      });
      const safe = sanitizeImageDataUrl(rawUrl, 2 * 1024 * 1024);
      if (!safe) {
        toast.error("Unsupported or unsafe logo image.");
        return;
      }
      const { error } = await supabase.from("schools").update({ logo_data_url: safe.dataUrl }).eq("id", schoolId);
      if (error) throw error;
      toast.success("Logo saved — it will appear on parent worksheets.");
      await refreshSchool();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save logo.");
    } finally {
      setBusy(false);
    }
  }

  async function removeLogo() {
    setBusy(true);
    const { error } = await supabase.from("schools").update({ logo_data_url: null }).eq("id", schoolId);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Logo removed.");
    await refreshSchool();
  }

  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <h2 className="font-display text-lg font-bold">School / Coaching Logo</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Shown by default at the top of every parent Practice Worksheet alongside <strong>Mathematics by Ved Sir</strong>.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        {logoDataUrl ? (
          <img src={logoDataUrl} alt="School logo" className="h-14 max-w-44 rounded-md border border-border bg-white object-contain p-1.5" />
        ) : (
          <div className="flex h-14 items-center rounded-md border border-dashed border-border px-4 text-xs text-muted-foreground">
            No logo uploaded yet
          </div>
        )}
        <label className="cursor-pointer rounded-md border border-input px-3 py-2 text-sm font-medium hover:bg-muted">
          {busy ? "Uploading…" : logoDataUrl ? "Change logo" : "Upload logo"}
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {logoDataUrl && (
          <button type="button" disabled={busy} onClick={() => void removeLogo()} className="text-xs text-destructive hover:underline">
            Remove
          </button>
        )}
      </div>
    </div>
  );
}

function CreateParentCard({ schoolId, onCreated }: { schoolId: string; onCreated: () => void }) {
  const runCreate = useServerFn(createParentAccount);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [parentName, setParentName] = useState("");
  const [childName, setChildName] = useState("");
  const [assignedClass, setAssignedClass] = useState("Class 12");
  const [assignedBoard, setAssignedBoard] = useState("CBSE");
  const [subject, setSubject] = useState("Mathematics");
  const [signedBy, setSignedBy] = useState(PARENT_DEFAULT_SIGNATURE);
  const [excludeTeacherUsed, setExcludeTeacherUsed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lastCreated, setLastCreated] = useState<{ email: string; password: string; childName: string; assignedClass: string; assignedBoard: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await runCreate({
        data: {
          schoolId,
          email: email.trim(),
          password,
          parentName: parentName.trim(),
          childName: childName.trim(),
          assignedClass,
          assignedBoard,
          subjects: [subject],
          signedBy: signedBy.trim() || PARENT_DEFAULT_SIGNATURE,
          excludeTeacherUsed,
        },
      });
      setLastCreated({ email: res.email, password, childName: childName.trim(), assignedClass, assignedBoard });
      setEmail("");
      setPassword("");
      setParentName("");
      setChildName("");
      toast.success(`Parent account created for ${res.email}`);
      onCreated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create parent account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <h2 className="font-display text-lg font-bold">Create Parent Account</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Create a Parent User ID &amp; Password locked to one class and board. Share the credentials directly with the parent.
      </p>
      <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2">
        <input className={input} type="email" required placeholder="Parent Email / User ID" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className={input} type="text" required minLength={6} placeholder="Password (min 6 chars)" value={password} onChange={(e) => setPassword(e.target.value)} />
        <input className={input} required placeholder="Child / Student Name" value={childName} onChange={(e) => setChildName(e.target.value)} />
        <input className={input} placeholder="Parent Name (optional)" value={parentName} onChange={(e) => setParentName(e.target.value)} />
        <select aria-label="Assigned class" className={input} value={assignedClass} onChange={(e) => setAssignedClass(e.target.value)}>
          {CLASS_LEVELS.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Assigned board" className={input} value={assignedBoard} onChange={(e) => setAssignedBoard(e.target.value)}>
          {BOARDS.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        <select aria-label="Assigned subject" className={input} value={subject} onChange={(e) => setSubject(e.target.value)}>
          {SUBJECTS.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <input className={input} placeholder="Signed by (Teacher / Coaching)" value={signedBy} onChange={(e) => setSignedBy(e.target.value)} />
        <label className="flex items-center gap-2 text-xs sm:col-span-2">
          <input type="checkbox" checked={excludeTeacherUsed} onChange={(e) => setExcludeTeacherUsed(e.target.checked)} />
          <span>Exclude questions used by teachers/admin in saved papers (uncheck to allow full question bank)</span>
        </label>
        <div className="sm:col-span-2">
          <button disabled={busy} className={btn}>
            {busy ? "Creating…" : "Create parent login"}
          </button>
        </div>
      </form>
      {lastCreated && (
        <div className="mt-3 rounded-md border border-primary/30 bg-primary/5 p-3 text-xs">
          <p className="font-semibold">Ready to share with parent ({lastCreated.childName} · {lastCreated.assignedClass} · {lastCreated.assignedBoard}):</p>
          <p className="mt-1 font-mono">Login URL: {window.location.origin}/auth?role=parent</p>
          <p className="font-mono">User ID: {lastCreated.email} · Password: {lastCreated.password}</p>
          <button
            type="button"
            onClick={() => {
              const msg = `Mathematics by Ved Sir · ExamForge Studio Practice Portal\nStudent: ${lastCreated.childName} (${lastCreated.assignedClass} ${lastCreated.assignedBoard})\nLogin: ${window.location.origin}/auth?role=parent\nUser ID: ${lastCreated.email}\nPassword: ${lastCreated.password}`;
              void navigator.clipboard.writeText(msg);
              toast.success("Parent credentials copied");
            }}
            className="mt-2 rounded border border-input bg-card px-2 py-1 font-medium hover:bg-muted"
          >
            Copy credentials
          </button>
        </div>
      )}
    </div>
  );
}

function AnswerKeyPolicyCard({
  schoolId,
  policy,
}: {
  schoolId: string;
  policy: AnswerKeyPolicy;
}) {
  const [selected, setSelected] = useState<AnswerKeyPolicy>(policy);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSelected(policy);
  }, [policy]);

  async function save(next: AnswerKeyPolicy) {
    setSelected(next);
    setSaving(true);
    try {
      const { error } = await supabase
        .from("schools")
        .update({ answer_key_policy: next })
        .eq("id", schoolId);
      if (error) {
        const msg = String(error.message ?? "").toLowerCase();
        if (error.code === "42703" || error.code === "PGRST204" || msg.includes("answer_key_policy")) {
          writeLocalAnswerKeyPolicy(schoolId, next);
          await refreshSchool();
          toast.success("Answer Key Visibility updated locally (apply migration 0017 to sync across devices).");
          return;
        }
        throw error;
      }
      writeLocalAnswerKeyPolicy(schoolId, next);
      await refreshSchool();
      toast.success("Answer Key Visibility policy updated.");
    } catch (err) {
      setSelected(policy);
      toast.error(err instanceof Error ? err.message : "Could not update Answer Key Visibility.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">Answer Key Visibility</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Control who can toggle the compact final-page <strong>Answer Key</strong> on papers and practice worksheets.
          </p>
        </div>
        {saving && <span className="text-xs text-muted-foreground">Saving…</span>}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Answer Key Visibility policy">
        {ANSWER_KEY_POLICY_OPTIONS.map((opt) => {
          const active = selected === opt.value;
          return (
            <label
              key={opt.value}
              className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-xs transition-colors ${
                active
                  ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                  : "border-border bg-background hover:bg-muted/50"
              }`}
            >
              <span className="flex items-center gap-2 font-semibold text-foreground">
                <input
                  type="radio"
                  name="answer-key-policy"
                  value={opt.value}
                  checked={active}
                  disabled={saving}
                  onChange={() => void save(opt.value)}
                />
                {opt.label}
              </span>
              <span className="pl-5 text-[11px] leading-relaxed text-muted-foreground">
                {opt.description}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function ParentPinControl({
  schoolId,
  member,
  onUpdated,
}: {
  schoolId: string;
  member: Member;
  onUpdated: () => void;
}) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const hasPin = Boolean(member.student_pin_hash ?? readLocalStudentPinHash(member.user_id));

  async function savePin() {
    if (!isValidStudentPin(pin)) {
      toast.error("Student PIN must be exactly 4 digits.");
      return;
    }
    setBusy(true);
    try {
      const hash = await hashStudentPin(pin, `${schoolId}:${member.user_id}`);
      const { error } = await supabase
        .from("school_members")
        .update({ student_pin_hash: hash })
        .eq("id", member.id);
      if (error) {
        const msg = String(error.message ?? "").toLowerCase();
        if (error.code === "42703" || error.code === "PGRST204" || msg.includes("student_pin_hash")) {
          writeLocalStudentPinHash(member.user_id, hash);
          setPin("");
          toast.success("Student PIN saved locally (apply migration 0017 to sync across devices).");
          onUpdated();
          return;
        }
        throw error;
      }
      writeLocalStudentPinHash(member.user_id, hash);
      setPin("");
      toast.success("4-digit Student PIN updated.");
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save Student PIN.");
    } finally {
      setBusy(false);
    }
  }

  async function clearPin() {
    setBusy(true);
    try {
      const { error } = await supabase
        .from("school_members")
        .update({ student_pin_hash: null })
        .eq("id", member.id);
      if (error) {
        const msg = String(error.message ?? "").toLowerCase();
        if (error.code === "42703" || error.code === "PGRST204" || msg.includes("student_pin_hash")) {
          writeLocalStudentPinHash(member.user_id, null);
          toast.success("Student PIN cleared locally.");
          onUpdated();
          return;
        }
        throw error;
      }
      writeLocalStudentPinHash(member.user_id, null);
      toast.success("Student PIN cleared.");
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear Student PIN.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
      <span className="font-semibold">
        Student PIN (optional):{" "}
        <span className="font-normal text-muted-foreground">
          {hasPin ? "PIN active" : "Not set"}
        </span>
      </span>
      <input
        type="password"
        inputMode="numeric"
        maxLength={4}
        placeholder="4-digit PIN"
        aria-label={`4-digit Student PIN for ${member.child_name || member.email || "student"}`}
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
        className="w-28 rounded-md border border-input bg-background px-2 py-1 text-xs"
      />
      <button
        type="button"
        disabled={busy || pin.length !== 4}
        onClick={() => void savePin()}
        className="rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
      >
        {hasPin ? "Change PIN" : "Set PIN"}
      </button>
      {hasPin && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void clearPin()}
          className="text-xs text-destructive hover:underline disabled:opacity-50"
        >
          Clear PIN
        </button>
      )}
    </div>
  );
}

function DeletedSyllabusAccessCard() {
  const unlocked = useDeletedSyllabusUnlocked();

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="font-display text-lg font-bold">Deleted / Out-of-Syllabus Questions</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Questions tagged <span className="font-mono text-xs">DELETED (RD SHARMA)</span> or{" "}
            <span className="font-mono text-xs">Deleted(Syllabus)</span> stay hidden from recommendations,
            Auto-Select, Blueprint generation, Slides, and Parent Worksheets by default.
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {unlocked
              ? "Unlocked on this browser: staff still have to tick the explicit per-run \"Include Deleted Syllabus\" checkbox in a tool before deleted items appear."
              : "Locked (default): staff never accidentally pull deleted or rationalised syllabus questions."}
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold hover:bg-muted/50">
          <input
            type="checkbox"
            checked={unlocked}
            onChange={(e) => {
              const next = e.target.checked;
              setAllowDeletedSyllabus(next);
              toast.success(
                next
                  ? "Deleted-syllabus opt-in unlocked on this browser (still requires per-run opt-in)."
                  : "Deleted-syllabus questions locked and hidden everywhere.",
              );
            }}
          />
          <span>Unlock opt-in access</span>
        </label>
      </div>
    </div>
  );
}
