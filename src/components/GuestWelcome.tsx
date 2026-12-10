import { Link } from "@tanstack/react-router";
import { ArrowRight, BookOpenCheck, FileText, GraduationCap, ShieldCheck, Users } from "lucide-react";

const ROLE_CARDS = [
  {
    role: "teacher",
    title: "Teachers",
    description: "Assemble board-ready Section A–E papers, export Word, PDF, or LaTeX, and present live classroom slides.",
    cta: "Teacher sign in",
    icon: GraduationCap,
  },
  {
    role: "parent",
    title: "Parents & Students",
    description: "Generate fresh, chapter-wise practice worksheets and marking schemes tailored to your child’s class and board.",
    cta: "Parent portal sign in",
    icon: Users,
  },
  {
    role: "admin",
    title: "School Admins",
    description: "Curate a shared CBSE/ICSE question bank, approve teachers, connect Telegram photo ingest, and manage parent logins.",
    cta: "Admin sign in",
    icon: ShieldCheck,
  },
] as const;

const CAPABILITIES = [
  {
    index: "01.",
    title: "Structured CBSE & ICSE Bank",
    detail: "Filter by board, class, chapter, marks, difficulty, favorites, and unused status with live KaTeX maths rendering.",
  },
  {
    index: "02.",
    title: "Print, Word & LaTeX Export",
    detail: "Generate A4 papers with board-style meta boxes, page-break previews, answer keys, and clean .tex source code.",
  },
  {
    index: "03.",
    title: "Slides & Parent Practice Portal",
    detail: "Turn questions into classroom slides with live ink annotation, or give parents randomized practice worksheets.",
  },
] as const;

export function GuestWelcome() {
  return (
    <div className="mx-auto max-w-5xl py-4 md:py-10">
      <section className="rounded-xl border border-border bg-card p-6 shadow-paper md:p-10">
        <div className="max-w-3xl">
          <p className="text-sm font-medium text-primary">
            ExamForge Studio · Mathematics by Ved Sir
          </p>
          <h1
            className="mt-3 font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl"
            style={{ textWrap: "balance" }}
          >
            Curate board-grade question banks, exam papers, and practice worksheets in one studio.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground">
            Built for CBSE and ICSE classrooms. Sign in to access your school’s shared question bank, or try the Paper Designer right away on this device.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              to="/auth"
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-paper transition-opacity hover:opacity-90"
            >
              Sign in to your school
              <ArrowRight className="size-4" />
            </Link>
            <Link
              to="/designer"
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md border border-input bg-background px-5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              <FileText className="size-4" />
              Try Paper Designer as guest
            </Link>
          </div>
        </div>

        <div className="mt-8 grid gap-4 border-t border-border pt-8 md:grid-cols-3">
          {ROLE_CARDS.map(({ role, title, description, cta, icon: Icon }) => (
            <Link
              key={role}
              to="/auth"
              search={{ role } as never}
              className="group flex flex-col justify-between rounded-lg border border-border bg-background/60 p-5 transition-colors hover:border-primary/60 hover:bg-background"
            >
              <div>
                <Icon className="size-5 text-primary" />
                <h2 className="mt-3 font-display text-lg font-bold text-foreground">{title}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary group-hover:underline">
                {cta}
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-8 grid gap-6 px-1 md:grid-cols-3">
        {CAPABILITIES.map((item) => (
          <div key={item.index} className="space-y-1.5 border-t border-border pt-4">
            <p className="font-mono text-xs font-semibold tabular-nums text-muted-foreground">{item.index}</p>
            <h3 className="font-display text-base font-bold text-foreground">{item.title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{item.detail}</p>
          </div>
        ))}
      </section>

      <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <BookOpenCheck className="size-3.5 text-primary" />
          ExamForge Studio for Mathematics by Ved Sir
        </span>
        <span>CBSE · ICSE · JEE · NEET · Board-ready DOCX, PDF &amp; LaTeX</span>
      </footer>
    </div>
  );
}
