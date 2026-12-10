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
    <div className="min-h-screen bg-background pb-20 md:pb-0">
      <header className="no-print sticky top-0 z-40 border-b border-border/70 bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1400px] items-center gap-2 px-3 py-2.5 md:gap-3 md:px-6 md:py-3">
          <Link to={perms.canDirectBank ? "/" : "/designer"} className="flex min-w-0 shrink-0 items-center gap-2">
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
                className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-secondary-foreground"
                activeProps={{ className: "bg-primary text-primary-foreground shadow-paper hover:bg-primary hover:text-primary-foreground" }}
              >
                <Icon className="size-4 shrink-0" />
                {to === "/designer" && role === "parent" ? "Practice Worksheet" : label}
              </Link>
            ))}
          </nav>
          <button
            type="button"
            onClick={toggle}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="ml-auto inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-input hover:bg-muted md:ml-0"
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
      <main className="mx-auto max-w-[1400px] px-4 py-5 md:px-6 md:py-8">{gated ? <JoinSchoolGate /> : children}</main>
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
        <span className="hidden rounded-full border border-border bg-muted px-3 py-1 text-xs text-muted-foreground lg:inline">
          Guest · saved on this device
        </span>
        <Link to="/auth" className="shrink-0 whitespace-nowrap rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-paper sm:px-4 sm:py-2 sm:text-sm">
          School sign in
        </Link>
      </div>
    );
  return (
    <div className="flex items-center gap-2">
      {role === "teacher" || role === "parent" ? (
        <span className="hidden max-w-40 truncate rounded-full border border-border bg-muted px-2.5 py-1 text-xs xl:inline">{school?.name} · {role}</span>
      ) : (
        <Link to="/school" className="hidden max-w-40 truncate rounded-full border border-border bg-muted px-2.5 py-1 text-xs hover:bg-secondary xl:inline">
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
        className="inline-flex size-9 items-center justify-center gap-1 rounded-full border border-input text-sm hover:bg-muted md:w-auto md:px-3"
      >
        <LogOut className="size-4" /> <span className="hidden md:inline">Sign out</span>
      </button>
    </div>
  );
}

/** Hides a page from teachers the school admin has not given access to. */
export function Guard({ need, children }: { need: "canDirectBank" | "canIngest" | "canSlides"; children: ReactNode }) {
  const { ready, perms } = useSchool();
  if (!ready) return <AppShell><p className="text-sm text-muted-foreground">Loading…</p></AppShell>;
  if (perms[need]) return <>{children}</>;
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
