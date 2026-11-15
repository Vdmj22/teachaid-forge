import { Link, useNavigate, useLocation } from "@tanstack/react-router";
import { JoinSchoolGate } from "@/components/JoinSchoolGate";
import { ReportIssueButton } from "@/components/ReportIssueDialog";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/lib/school";
import { BookOpenCheck, FileStack, ScanLine, LayoutTemplate, Moon, Sun, LogOut, School, Presentation } from "lucide-react";
import type { ReactNode } from "react";
import { useTheme } from "@/lib/theme";

const NAV = [
  { to: "/", label: "Question Bank", icon: FileStack },
  { to: "/ingest", label: "Ingestion Terminal", icon: ScanLine },
  { to: "/designer", label: "Paper Designer", icon: LayoutTemplate },
  { to: "/slides", label: "Slides", icon: Presentation },
  { to: "/school", label: "My School", icon: School },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { theme, toggle } = useTheme();
  const { perms, user, school, role, ready } = useSchool();
  const path = useLocation({ select: (l) => l.pathname });
  const gated = ready && !!user && !school && path !== "/auth" && path !== "/school";
  const nav = NAV.filter(
    (n) =>
      (n.to !== "/" || perms.canDirectBank) &&
      (n.to !== "/ingest" || perms.canIngest) &&
      (n.to !== "/slides" || perms.canSlides) &&
      (n.to !== "/school" || role === "admin" || (!!user && !school)),
  );
  return (
    <div className="min-h-screen bg-background">
      <header className="no-print sticky top-0 z-40 border-b border-border bg-card/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-4 px-5 py-3">
          <Link to={perms.canDirectBank ? "/" : "/designer"} className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <BookOpenCheck className="size-5" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight">
              ExamForge <span className="text-primary">Studio</span>
            </span>
          </Link>
          <nav className="flex flex-1 flex-wrap items-center gap-1">
            {nav.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                activeOptions={{ exact: to === "/" }}
                className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-secondary-foreground"
                activeProps={{ className: "bg-secondary text-secondary-foreground" }}
              >
                <Icon className="size-4" />
                {label}
              </Link>
            ))}
          </nav>
          <button
            type="button"
            onClick={toggle}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {theme === "dark" ? "Light" : "Dark"}
          </button>
          <AccountArea />
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-5 py-6">{gated ? <JoinSchoolGate /> : children}</main>
    </div>
  );
}

function AccountArea() {
  const { ready, user, school, role } = useSchool();
  const navigate = useNavigate();
  if (!ready) return null;
  if (!user)
    return (
      <div className="flex items-center gap-2">
        <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs text-muted-foreground">
          Guest · saved on this device
        </span>
        <Link to="/auth" className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
          School sign in
        </Link>
      </div>
    );
  return (
    <div className="flex items-center gap-2">
      {role === "teacher" || role === "parent" ? (
        <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs">{school?.name} · {role}</span>
      ) : (
        <Link to="/school" className="rounded-full border border-border bg-muted px-3 py-1 text-xs hover:bg-secondary">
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
        className="inline-flex items-center gap-1 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted"
      >
        <LogOut className="size-4" /> Sign out
      </button>
    </div>
  );
}

/** Hides a page from teachers the school admin has not given access to. */
export function Guard({ need, children }: { need: "canDirectBank" | "canIngest" | "canSlides"; children: ReactNode }) {
  const { ready, perms } = useSchool();
  if (!ready && need === "canDirectBank") return <AppShell><p className="text-sm text-muted-foreground">Loading…</p></AppShell>;
  if (!ready || perms[need]) return <>{children}</>;
  return (
    <AppShell>
      <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-6 text-center">
        <h1 className="font-display text-xl font-bold">No access</h1>
        <p className="my-3 text-sm text-muted-foreground">{need === "canDirectBank" ? "The question bank is available inside the Paper Designer — use \"Add from Question Bank\" there." : "Your school admin has not given you access to this page. Use the Paper Designer instead."}</p>
        <Link to="/designer" className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">Open Paper Designer</Link>
      </div>
    </AppShell>
  );
}
