import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
export const Route = createFileRoute("/.lovable/oauth/consent")({
  ssr: false,
  head: () => ({ meta: [
    { title: "Connect an assistant · ExamForge" },
    { name: "description", content: "Review an assistant's request to access your ExamForge account." },
    { property: "og:title", content: "Connect an assistant · ExamForge" },
    { property: "og:description", content: "Approve or decline assistant access with your school permissions." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: (s: Record<string, unknown>) => ({ authorization_id: typeof s['authorization_id'] === "string" ? s['authorization_id'] : "" }),
  beforeLoad: async ({ search, location }) => {
    if (!search.authorization_id) throw new Error("This connection request is missing or expired. Start again from your assistant.");
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!data.session) throw redirect({ to: "/auth", search: { next: location.pathname + location.searchStr + location.hash } });
  },
  loader: async ({ location }) => {
    const id = new URLSearchParams(location.searchStr).get("authorization_id");
    if (!id) throw new Error("Start a new connection request from your assistant.");
    const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
    if (error) throw error;
    if ('redirect_url' in data && data.redirect_url) throw redirect({ href: data.redirect_url });
    return data;
  },
  component: Consent,
  errorComponent: ({ error }) => <main className="mx-auto max-w-lg p-6"><h1 className="font-display text-xl">Connection unavailable</h1><p role="alert" className="mt-3 text-muted-foreground">{error instanceof Error ? error.message : "This request could not be loaded. Start again from your assistant."}</p><a href="/auth" className="mt-4 inline-block text-primary">Return to sign in</a></main>,
});
function Consent() {
  const details = Route.useLoaderData();
  const { authorization_id } = Route.useSearch();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!("client" in details)) return <p className="p-6">Returning to your assistant…</p>;
  const scopes = details.scope.split(" ").filter(Boolean);
  async function decide(approve: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const result = approve ? await supabase.auth.oauth.approveAuthorization(authorization_id) : await supabase.auth.oauth.denyAuthorization(authorization_id);
      if (result.error) throw result.error;
      if (!result.data?.redirect_url) throw new Error("The connection could not return to your assistant. Please try again.");
      window.location.assign(result.data.redirect_url);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Connection failed. Please try again."); setBusy(false); }
  }
  return <main className="mx-auto max-w-lg px-5 py-12">
    <p className="font-display text-lg text-primary">ExamForge</p>
    <h1 className="mt-4 font-display text-2xl font-bold">Connect {details.client.name} to ExamForge</h1>
    <p className="mt-3 text-muted-foreground">This lets {details.client.name} use this app as you.</p>
    <p className="mt-4 text-sm">Signed in as {details.user.email}</p>
    <p className="mt-2 break-all text-sm text-muted-foreground">Return address: {details.redirect_uri}</p>
    <ul className="my-5 list-disc space-y-2 pl-5 text-sm">
      {scopes.map(scope => <li key={scope}>{scope === "openid" || scope === "profile" ? "Share your basic profile" : scope === "email" ? "Share your email address" : `Additional permission requested: ${scope}`}</li>)}
      <li>Read permitted school questions and saved papers.</li>
    </ul>
    <p className="text-sm text-muted-foreground">Your school permissions still apply. Teachers cannot access other teachers' papers. No editing or deletion is enabled.</p>
    {error && <p role="alert" className="mt-4 text-destructive">{error}</p>}
    <div className="mt-6 flex flex-wrap gap-3"><Button disabled={busy} onClick={() => void decide(true)}>{busy ? "Please wait…" : "Approve connection"}</Button><Button variant="outline" disabled={busy} onClick={() => void decide(false)}>Cancel connection</Button></div>
  </main>;
}
