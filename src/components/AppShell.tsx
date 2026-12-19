import { Link, useNavigate, useLocation } from "@tanstack/react-router";
import { JoinSchoolGate } from "@/components/JoinSchoolGate";
import { ReportIssueButton } from "@/components/ReportIssueDialog";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/lib/school";
import { BookOpenCheck, FileStack, ScanLine, LayoutTemplate, LayoutDashboard, Moon, Sun, LogOut, School, Presentation, KeyRound, Keyboard, TableProperties, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useTheme } from "@/lib/theme";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/", label: "Question Bank", icon: FileStack },
  { to: "/blueprint", label: "Blueprint", icon: TableProperties },
  { to: "/designer", label: "Paper Designer", icon: LayoutTemplate },
  { to: "/ingest", label: "Ingestion Terminal", icon: ScanLine },
  { to: "/slides", label: "Slides", icon: Presentation },
  { to: "/school", label: "My School", icon: School },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { theme, toggle } = useTheme();
  const { perms, user, school, role, ready } = useSchool();
  const path = useLocation({ select: (l) => l.pathname });
  const gated = ready && !!user && !school && path !== "/auth" && path !== "/school";
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && shortcutsOpen) {
        setShortcutsOpen(false);
        return;
      }
      if (e.key !== "?") return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.matches("input, textarea, select") || t.isContentEditable)) return;
      e.preventDefault();
      setShortcutsOpen((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcutsOpen]);

  const nav = NAV.filter(
    (n) =>
      (n.to !== "/dashboard" || role === "teacher") &&
      (n.to !== "/" || perms.canDirectBank) &&
      (n.to !== "/blueprint" || role !== "parent") &&
      (n.to !== "/ingest" || perms.canIngest) &&
      (n.to !== "/slides" || perms.canSlides) &&
      (n.to !== "/school" || role === "admin" || role === "teacher" || (!!user && !school)),
  );
  return (
    <div className="min-h-screen bg-background pb-20 md:pb-0 print:min-h-0 print:bg-white print:pb-0">
      <header className="no-print sticky top-0 z-40 border-b border-border/70 bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1400px] items-center gap-2 px-3 py-2.5 md:gap-3 md:px-6 md:py-3">
          <Link to={role === "teacher" ? "/dashboard" : perms.canDirectBank || !user ? "/" : "/designer"} className="flex min-w-0 shrink-0 items-center gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-paper md:size-9">
              <BookOpenCheck className="size-4 md:size-5" />
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="whitespace-nowrap font-display text-sm font-bold tracking-tight sm:text-base md:text-lg">
                ExamForge <span className="text-primary">Studio</span>
              </span>
              <span className="hidden truncate text-[10px] font-medium tracking-wide text-muted-foreground sm:block">
                for Mathematics by Ved Sir
              </span>
            </span>
          </Link>
          <nav className="hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto md:flex">
            {nav.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                activeOptions={{ exact: to === "/" }}
                className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-secondary-foreground"
                activeProps={{ className: "bg-primary text-primary-foreground shadow-paper hover:bg-primary hover:text-primary-foreground" }}
              >
                <Icon className="size-4 shrink-0" />
                {to === "/designer" && role === "parent" ? "Practice Worksheet" : label}
              </Link>
            ))}
          </nav>
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className="hidden size-9 shrink-0 items-center justify-center rounded-md border border-input text-muted-foreground hover:bg-muted hover:text-foreground md:inline-flex"
          >
            <Keyboard className="size-4" />
          </button>
          <button
            type="button"
            onClick={toggle}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="ml-auto inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-input hover:bg-muted md:ml-0"
          >
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          <AccountArea />
        </div>
      </header>
      <nav
        aria-label="Main"
        className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-card/90 backdrop-blur-md md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto flex max-w-lg items-stretch justify-around px-1">
          {nav.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact: to === "/" }}
              className="group flex min-w-0 flex-1 flex-col items-center gap-1 py-2 text-[11px] font-medium text-muted-foreground"
              activeProps={{ className: "text-primary" }}
            >
              <span className="flex h-7 w-11 items-center justify-center rounded-full transition-colors group-aria-[current=page]:bg-secondary">
                <Icon className="size-5" />
              </span>
              <span className="truncate">
                {to === "/designer" && role === "parent"
                  ? "Worksheet"
                  : to === "/ingest"
                    ? "Ingest"
                    : label.replace("Question ", "").replace("Paper ", "").replace("My ", "")}
              </span>
            </Link>
          ))}
        </div>
      </nav>
      <main className="mx-auto max-w-[1400px] px-4 py-5 md:px-6 md:py-8 print:m-0 print:max-w-none print:p-0">{gated ? <JoinSchoolGate /> : children}</main>
      {shortcutsOpen && <KeyboardShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
    </div>
  );
}

const SHORTCUT_GROUPS: { title: string; items: { keys: string; label: string }[] }[] = [
  {
    title: "Global & Question Bank",
    items: [
      { keys: "/", label: "Focus Question Bank search" },
      { keys: "?", label: "Open or close this shortcuts guide" },
      { keys: "Esc", label: "Close dialogs or exit presentation" },
    ],
  },
  {
    title: "Classroom Slides (Presenting)",
    items: [
      { keys: "← / →", label: "Previous / next slide" },
      { keys: "A", label: "Reveal or hide answer & solution" },
      { keys: "P", label: "Toggle annotation pen" },
      { keys: "E", label: "Toggle eraser" },
    ],
  },
];

function KeyboardShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4"
      role="dialog"
      aria-label="Keyboard shortcuts"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-paper"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold">Keyboard Shortcuts</h2>
            <p className="text-xs text-muted-foreground">Speed up question browsing and live classroom teaching.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 space-y-4">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {group.title}
              </div>
              <div className="divide-y divide-border/60 rounded-lg border border-border bg-background/50">
                {group.items.map((item) => (
                  <div key={item.keys} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="text-foreground">{item.label}</span>
                    <kbd className="shrink-0 rounded border border-border bg-card px-2 py-0.5 font-mono text-xs font-semibold text-muted-foreground">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AccountArea() {
  const { ready, user, school, role } = useSchool();
  const navigate = useNavigate();
  const [accountOpen, setAccountOpen] = useState(false);
  if (!ready) return null;
  if (!user)
    return (
      <div className="flex items-center gap-2">
        <span className="hidden text-xs text-muted-foreground lg:inline">
          Guest mode · local device
        </span>
        <Link to="/auth" className="shrink-0 whitespace-nowrap rounded-md bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-paper hover:opacity-90 sm:text-sm">
          School sign in
        </Link>
      </div>
    );
  return (
    <div className="flex items-center gap-2">
      {role === "teacher" || role === "parent" ? (
        <button
          type="button"
          onClick={() => setAccountOpen(true)}
          title="Account & password settings"
          className="hidden max-w-48 items-center gap-1.5 truncate rounded-md border border-border bg-muted/60 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted xl:inline-flex"
        >
          <KeyRound className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{school?.name} · {role}</span>
        </button>
      ) : (
        <Link to="/school" className="hidden max-w-48 truncate rounded-md border border-border bg-muted/60 px-2.5 py-1.5 text-xs font-medium hover:bg-secondary xl:inline">
          {school ? `${school.name} · ${role}` : "Set up your school"}
        </Link>
      )}
      {role !== "admin" && <ReportIssueButton />}
      <button
        type="button"
        onClick={async () => {
          await supabase.auth.signOut();
          void navigate({ to: "/auth", replace: true });
        }}
        aria-label="Sign out"
        className="inline-flex size-9 items-center justify-center gap-1.5 rounded-md border border-input text-sm hover:bg-muted md:w-auto md:px-3"
      >
        <LogOut className="size-4" /> <span className="hidden md:inline">Sign out</span>
      </button>
      {accountOpen && (
        <AccountPasswordDialog
          email={user.email ?? ""}
          schoolName={school?.name ?? ""}
          role={role ?? ""}
          onClose={() => setAccountOpen(false)}
        />
      )}
    </div>
  );
}

function AccountPasswordDialog({
  email,
  schoolName,
  role,
  onClose,
}: {
  email: string;
  schoolName: string;
  role: string;
  onClose: () => void;
}) {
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
      toast.success("Password updated.");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4" role="dialog" aria-label="Account settings">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-paper">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold">Account settings</h2>
            <p className="text-xs text-muted-foreground">
              {email}{schoolName ? ` · ${schoolName}` : ""}{role ? ` · ${role}` : ""}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="size-4" />
          </button>
        </div>
        <form onSubmit={save} className="mt-4 space-y-3">
          <p className="text-sm text-muted-foreground">Set or change your account password for email sign-in.</p>
          <input
            type="password"
            required
            minLength={6}
            placeholder="New password (min 6 characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="Confirm new password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
              {busy ? "Saving…" : "Update password"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-4 py-2" aria-busy="true" aria-label="Loading">
      <div className="h-8 w-56 animate-pulse rounded-md bg-muted" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl border border-border bg-card" />
        ))}
      </div>
      <div className="h-44 animate-pulse rounded-xl border border-border bg-card" />
    </div>
  );
}

/** Hides a page from teachers the school admin has not given access to. */
export function Guard({ need, children }: { need: "canDirectBank" | "canIngest" | "canSlides"; children: ReactNode }) {
  const { ready, perms } = useSchool();
  if (!ready) return <AppShell><PageSkeleton /></AppShell>;
  if (perms[need]) return <>{children}</>;
  return (
    <AppShell>
      <div className="mx-auto max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-paper">
        <h1 className="font-display text-xl font-bold">No access</h1>
        <p className="my-3 text-sm text-muted-foreground">{need === "canDirectBank" ? "The question bank is available inside the Paper Designer — use \"Add from Question Bank\" there." : "Your school admin has not given you access to this page. Use the Paper Designer instead."}</p>
        <Link to="/designer" className="inline-flex rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Open Paper Designer</Link>
      </div>
    </AppShell>
  );
}
