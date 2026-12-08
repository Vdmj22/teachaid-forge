export interface LoginAlertDetails {
  displayName: string;
  userEmail: string;
  role: string;
  schoolName: string;
  timestamp: Date;
  userAgent: string;
}

export interface LoginAlertEmail {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normaliseEmail(value: string | null | undefined): string | null {
  const email = (value ?? "").trim().toLowerCase();
  return email && email.includes("@") ? email : null;
}

/**
 * Deduplicates recipient addresses so both the signing-in teacher/member and all active
 * school admins are notified without sending duplicates when an admin signs in.
 */
export function collectLoginRecipients(params: {
  userEmail?: string | null | undefined;
  adminEmails: Array<string | null | undefined>;
}): string[] {
  const seen = new Set<string>();
  const recipients: string[] = [];
  for (const raw of [params.userEmail, ...params.adminEmails]) {
    const email = normaliseEmail(raw);
    if (email && !seen.has(email)) {
      seen.add(email);
      recipients.push(email);
    }
  }
  return recipients;
}

function formatRole(role: string): string {
  const clean = role.trim().toLowerCase();
  if (!clean) return "Member";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function formatTimestamp(date: Date): string {
  try {
    return `${date.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    })} IST`;
  } catch {
    return date.toISOString();
  }
}

export function buildLoginAlertEmail(details: LoginAlertDetails): LoginAlertEmail {
  const who = details.displayName.trim() || details.userEmail.trim() || "Unknown user";
  const roleLabel = formatRole(details.role);
  const school = details.schoolName.trim() || "ExamForge Studio";
  const when = formatTimestamp(details.timestamp);
  const device = details.userAgent.trim() || "Unknown browser";

  const subject = `[ExamForge] Login alert: ${who} (${roleLabel}) — ${school}`;
  const text = [
    `New login detected on ${school}.`,
    "",
    `User: ${who}`,
    `Email: ${details.userEmail}`,
    `Role: ${roleLabel}`,
    `Time: ${when}`,
    `Device: ${device}`,
    "",
    "If you did not recognize this login, please change your password or contact your school admin immediately.",
  ].join("\n");

  const html = `
<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:20px;color:#1e293b;">
  <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a;">New login on ${escapeHtml(school)}</h2>
  <p style="margin:0 0 16px;font-size:14px;color:#475569;">A sign-in was recorded for your ExamForge Studio account.</p>
  <table style="width:100%;border-collapse:collapse;font-size:14px;border:1px solid #e2e8f0;border-radius:8px;">
    <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;width:110px;">User</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;">${escapeHtml(who)}</td></tr>
    <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">Email</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(details.userEmail)}</td></tr>
    <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">Role</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(roleLabel)}</td></tr>
    <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">Time</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(when)}</td></tr>
    <tr><td style="padding:8px 12px;color:#64748b;">Device</td><td style="padding:8px 12px;word-break:break-word;">${escapeHtml(device)}</td></tr>
  </table>
  <p style="margin:16px 0 0;font-size:12px;color:#64748b;">If you did not recognize this login, please change your password or contact your school admin immediately.</p>
</div>`.trim();

  return { subject, text, html };
}

export async function sendResendEmail(
  params: { apiKey: string; from: string; to: string; email: LoginAlertEmail },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      subject: params.email.subject,
      text: params.email.text,
      html: params.email.html,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    return { ok: false, error: `Resend HTTP ${res.status}: ${body.slice(0, 200)}` };
  }
  return { ok: true };
}

export async function notifyLoginViaEmail(params: {
  userId: string;
  claimEmail?: string | null | undefined;
  userAgent: string;
}): Promise<{ sent: number; skipped?: string }> {
  const apiKey = process.env["RESEND_API_KEY"]?.trim();
  const from = process.env["LOGIN_ALERT_FROM"]?.trim();
  if (!apiKey || !from) {
    console.warn("[login-alert] Skipping email: RESEND_API_KEY or LOGIN_ALERT_FROM is not configured.");
    return { sent: 0, skipped: "not_configured" };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: member } = await supabaseAdmin
    .from("school_members")
    .select("school_id, display_name, email, role, status, schools(name)")
    .eq("user_id", params.userId)
    .maybeSingle();

  let userEmail = member?.email?.trim() || params.claimEmail?.trim() || "";
  if (!userEmail) {
    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(params.userId);
    userEmail = authUser.user?.email ?? "";
  }

  let adminEmails: Array<string | null> = [];
  if (member?.school_id) {
    const { data: admins } = await supabaseAdmin
      .from("school_members")
      .select("email")
      .eq("school_id", member.school_id)
      .eq("role", "admin")
      .eq("status", "active");
    adminEmails = (admins ?? []).map((a) => a.email);
  }

  const recipients = collectLoginRecipients({ userEmail, adminEmails });
  if (recipients.length === 0) {
    return { sent: 0, skipped: "no_recipients" };
  }

  const schoolRow = member?.schools as { name?: string } | null | undefined;
  const email = buildLoginAlertEmail({
    displayName: member?.display_name ?? "",
    userEmail: userEmail || recipients[0]!,
    role: member?.status === "pending" ? `${member.role} (pending)` : (member?.role ?? "user"),
    schoolName: schoolRow?.name ?? "ExamForge Studio",
    timestamp: new Date(),
    userAgent: params.userAgent,
  });

  const results = await Promise.allSettled(
    recipients.map((to) => sendResendEmail({ apiKey, from, to, email })),
  );

  let sent = 0;
  for (const r of results) {
    if (r.status === "fulfilled" && r.value.ok) {
      sent++;
    } else if (r.status === "fulfilled") {
      console.error("[login-alert]", r.value.error);
    } else {
      console.error("[login-alert]", r.reason);
    }
  }
  return { sent };
}
