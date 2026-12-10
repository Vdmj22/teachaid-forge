import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { Component, Suspense, useState, type ReactNode } from "react";
import { ArrowRight, CreditCard, FileStack, LayoutTemplate, Package, Plus, Search, RefreshCw } from "lucide-react";
import { AppShell, PageSkeleton } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/lib/school";
import { ownPaperSummary } from "@/lib/teacher-dashboard";

export const Route = createFileRoute("/dashboard")({
  head: () => ({ meta: [
    { title: "Teacher Dashboard · ExamForge Studio" },
    { name: "description", content: "Your saved exam papers, worksheets, teacher subscription and purchased content in ExamForge Studio." },
    { property: "og:title", content: "Teacher Dashboard · ExamForge Studio" },
    { property: "og:description", content: "Manage your own papers, worksheets, subscription and purchased content." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: DashboardPage,
});

function paperOptions(schoolId: string, userId: string) {
  return queryOptions({
    queryKey: ["teacher-dashboard", schoolId, userId],
    queryFn: async () => {
      const rows = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from("saved_papers")
          .select("id,title,kind,created_by,updated_at,config")
          .eq("school_id", schoolId).eq("created_by", userId)
          .order("updated_at", { ascending: false }).order("id")
          .range(offset, offset + 499);
        if (error) throw new Error("Your saved papers could not be loaded. Please retry.");
        rows.push(...(data ?? []));
        if (!data || data.length < 500) return ownPaperSummary(rows, userId);
      }
    },
    staleTime: 0,
  });
}

function DashboardPage() {
  const { ready, user, school, role } = useSchool();
  return <AppShell>
    {!ready ? <PageSkeleton /> : !user ? <div className="mx-auto max-w-lg py-12 text-center">
      <LayoutTemplate className="mx-auto mb-4 size-10 text-primary" />
      <h1 className="font-display text-2xl font-bold">Teacher dashboard</h1>
      <Button asChild className="mt-5"><Link to="/auth" search={{ next: "/dashboard", role: "teacher" }}>Teacher sign in <ArrowRight /></Link></Button>
    </div> : role === "parent" ? <div className="py-8"><h1 className="font-display text-2xl font-bold">Parent practice</h1><Button asChild className="mt-4"><Link to="/designer">Open Practice Worksheet</Link></Button></div> : school ?
      <DashboardError><Suspense fallback={<PageSkeleton />}><DashboardContent schoolId={school.id} userId={user.id} schoolName={school.name} /></Suspense></DashboardError> : null}
  </AppShell>;
}

class DashboardError extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    return this.state.failed ? <div role="alert" className="py-10 text-center"><p>Your saved papers could not be loaded.</p><Button variant="outline" className="mt-4" onClick={() => this.setState({ failed: false })}><RefreshCw />Retry</Button></div> : this.props.children;
  }
}

function DashboardContent({ schoolId, userId, schoolName }: { schoolId: string; userId: string; schoolName: string }) {
  const { data, refetch, isFetching } = useSuspenseQuery(paperOptions(schoolId, userId));
  const [search, setSearch] = useState("");
  const { perms } = useSchool();
  const papers = data.papers.filter((paper) => paper.title.toLowerCase().includes(search.toLowerCase()));
  return <div className="space-y-8">
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
      <div><p className="mb-2 text-sm font-medium text-primary">{schoolName}</p><h1 className="font-display text-3xl font-bold">Teacher dashboard</h1></div>
      <Button asChild><Link to="/designer"><Plus />Paper Designer</Link></Button>
    </div>
    <div className="grid grid-cols-2 gap-5 border-b border-border pb-6 md:grid-cols-4">
      {[{ label: "Question papers", value: data.paperCount, icon: FileStack }, { label: "Worksheets", value: data.worksheetCount, icon: LayoutTemplate }, { label: "Subscription", value: "Not connected", icon: CreditCard }, { label: "Purchases", value: "Not connected", icon: Package }].map(({ label, value, icon: Icon }) =>
        <div key={label}><Icon className="mb-3 size-5 text-primary" /><div className="text-xl font-semibold">{value}</div><p className="mt-1 text-sm text-muted-foreground">{label}</p></div>)}
    </div>
    <section aria-labelledby="saved-papers-heading">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 id="saved-papers-heading" className="font-display text-xl font-bold">My saved papers <span className="text-muted-foreground">({data.papers.length})</span></h2>
        <div className="flex items-center gap-2"><label className="flex items-center gap-2 rounded-md border border-input bg-card px-3"><Search className="size-4 text-muted-foreground" /><input aria-label="Search saved papers" placeholder="Search papers…" value={search} onChange={(event) => setSearch(event.target.value)} className="h-9 w-40 bg-transparent text-sm outline-none sm:w-52" /></label><Button variant="outline" size="icon" aria-label="Refresh saved papers" title="Refresh saved papers" disabled={isFetching} onClick={() => void refetch()}><RefreshCw className={isFetching ? "animate-spin" : ""} /></Button></div>
      </div>
      {papers.length ? <div className="divide-y divide-border border-y border-border">{papers.map((paper) => {
        const config = paper.config && typeof paper.config === "object" && !Array.isArray(paper.config) ? paper.config : {};
        const metadata = [config["classLevel"] ? String(config["classLevel"]).replace(/^(?:class\s*)?/i, "Class ") : "", config["subject"] ? String(config["subject"]) : "", paper.kind === "worksheet" ? "Worksheet" : "Question paper"].filter(Boolean).join(" · ");
        return <div key={paper.id} className="flex items-center justify-between gap-3 py-4"><div className="min-w-0"><h3 className="break-words font-semibold">{paper.title}</h3><p className="mt-1 text-xs text-muted-foreground">{metadata}</p><p className="mt-1 text-xs text-muted-foreground">Updated {new Date(paper.updated_at).toLocaleDateString("en-IN")}</p></div><Button asChild variant="outline" size="sm"><Link to="/designer" search={{ paper: paper.id }}>Open <ArrowRight /></Link></Button></div>;
      })}</div> : <div className="border-y border-border py-10 text-center"><FileStack className="mx-auto mb-3 size-8 text-muted-foreground" /><p className="font-medium">{search ? "No papers match your search." : "No saved papers yet."}</p>{!search && <Button asChild variant="link" className="mt-2"><Link to="/designer">Create a question paper <ArrowRight /></Link></Button>}</div>}
    </section>
    <div className="grid gap-8 border-t border-border pt-6 md:grid-cols-2">
      <section aria-labelledby="subscription-heading"><CreditCard className="mb-3 size-6 text-primary" /><h2 id="subscription-heading" className="font-display text-xl font-bold">My subscription</h2><p className="mt-3 text-sm text-muted-foreground">Subscription billing is not connected yet. No subscription status is available.</p></section>
      <section aria-labelledby="purchases-heading"><Package className="mb-3 size-6 text-primary" /><h2 id="purchases-heading" className="font-display text-xl font-bold">Purchased content</h2><p className="mt-3 text-sm text-muted-foreground">Purchase records are not connected yet. Purchased content will appear here once payments are set up.</p></section>
    </div>
    <div className="flex flex-wrap gap-3"><Button asChild variant="outline"><Link to="/designer"><LayoutTemplate />Open Paper Designer</Link></Button>{perms.canIngest && <Button asChild variant="outline"><Link to="/ingest">Import questions <ArrowRight /></Link></Button>}{perms.canSlides && <Button asChild variant="outline"><Link to="/slides">Classroom slides <ArrowRight /></Link></Button>}</div>
  </div>;
}