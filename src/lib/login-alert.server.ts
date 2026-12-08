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

export const DEFAULT_GMAIL_USER = "mathbyved@gmail.com";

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

function encodeHeaderUtf8(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ");
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function sanitiseHeaderAddress(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function buildMimeMessage(params: {
  from: string;
  to: string;
  email: LoginAlertEmail;
  boundary?: string;
}): string {
  const boundary = params.boundary ?? `examforge_${Date.now().toString(36)}`;
  const raw = [
    `From: ${sanitiseHeaderAddress(params.from)}`,
    `To: ${sanitiseHeaderAddress(params.to)}`,
    `Subject: ${encodeHeaderUtf8(params.email.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(params.email.text, "utf8").toString("base64"),
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(params.email.html, "utf8").toString("base64"),
    "",
    `--${boundary}--`,
  ].join("\r\n");

  // RFC 5321 dot-stuffing for lines beginning with "."
  return raw.replace(/(^|\r\n)\./g, "$1..");
}

export interface EmailProviderConfig {
  gmail?: { user: string; pass: string; from: string };
  resend?: { apiKey: string; from: string };
}

export function resolveEmailProviders(env: Record<string, string | undefined>): EmailProviderConfig {
  const config: EmailProviderConfig = {};
  const gmailPass = (env["GMAIL_APP_PASSWORD"] || env["SMTP_PASS"] || "").replace(/\s+/g, "").trim();
  const gmailUser = (env["GMAIL_USER"] || env["SMTP_USER"] || DEFAULT_GMAIL_USER).trim();
  if (gmailPass && gmailUser) {
    config.gmail = {
      user: gmailUser,
      pass: gmailPass,
      from: (env["GMAIL_FROM"] || `ExamForge Studio <${gmailUser}>`).trim(),
    };
  }
  const resendKey = (env["RESEND_API_KEY"] || "").trim();
  const resendFrom = (env["LOGIN_ALERT_FROM"] || "").trim();
  if (resendKey && resendFrom) {
    config.resend = { apiKey: resendKey, from: resendFrom };
  }
  return config;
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

export async function sendGmailSmtpEmail(params: {
  user: string;
  pass: string;
  from: string;
  to: string;
  email: LoginAlertEmail;
}): Promise<{ ok: boolean; error?: string }> {
  const tls = await import("node:tls");
  return new Promise((resolve) => {
    const socket = tls.connect({
      host: "smtp.gmail.com",
      port: 465,
      servername: "smtp.gmail.com",
      timeout: 10_000,
    });

    let settled = false;
    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore close errors
      }
      resolve(result);
    };

    let buffer = "";
    let waiting: { resolve: (line: string) => void; reject: (err: Error) => void } | null = null;

    const readResponse = () =>
      new Promise<string>((res, rej) => {
        waiting = { resolve: res, reject: rej };
        drain();
      });

    const drain = () => {
      if (!waiting) return;
      const lines = buffer.split("\r\n");
      // SMTP multi-line responses have a dash after the 3-digit code; final line has a space.
      for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i]!;
        if (/^\d{3} /.test(line)) {
          const full = lines.slice(0, i + 1).join("\r\n");
          buffer = lines.slice(i + 1).join("\r\n");
          const w = waiting;
          waiting = null;
          w.resolve(full);
          return;
        }
      }
    };

    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      drain();
    });
    socket.on("timeout", () => {
      waiting?.reject(new Error("Gmail SMTP timed out"));
      finish({ ok: false, error: "Gmail SMTP timed out" });
    });
    socket.on("error", (err: Error) => {
      waiting?.reject(err);
      finish({ ok: false, error: `Gmail SMTP error: ${err.message}` });
    });

    const sendCmd = async (cmd: string, expectedCode: string) => {
      socket.write(`${cmd}\r\n`);
      const resp = await readResponse();
      if (!resp.split("\r\n").pop()?.startsWith(expectedCode)) {
        throw new Error(`SMTP expected ${expectedCode}, got: ${resp.slice(0, 160)}`);
      }
    };

    void (async () => {
      try {
        const greet = await readResponse();
        if (!greet.startsWith("220")) throw new Error(`SMTP greeting failed: ${greet.slice(0, 120)}`);
        await sendCmd("EHLO examforge.local", "250");
        await sendCmd("AUTH LOGIN", "334");
        await sendCmd(Buffer.from(params.user, "utf8").toString("base64"), "334");
        await sendCmd(Buffer.from(params.pass, "utf8").toString("base64"), "235");
        await sendCmd(`MAIL FROM:<${params.user}>`, "250");
        await sendCmd(`RCPT TO:<${params.to}>`, "250");
        await sendCmd("DATA", "354");
        const mime = buildMimeMessage({ from: params.from, to: params.to, email: params.email });
        await sendCmd(`${mime}\r\n.`, "250");
        socket.write("QUIT\r\n");
        finish({ ok: true });
      } catch (err) {
        finish({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    })();
  });
}

async function deliverOne(
  providers: EmailProviderConfig,
  to: string,
  email: LoginAlertEmail,
): Promise<{ ok: boolean; error?: string }> {
  let lastError: string | undefined;
  if (providers.gmail) {
    const res = await sendGmailSmtpEmail({ ...providers.gmail, to, email });
    if (res.ok) return res;
    lastError = res.error;
    console.error("[login-alert] Gmail SMTP failed, trying fallback:", res.error);
  }
  if (providers.resend) {
    const res = await sendResendEmail({ ...providers.resend, to, email });
    if (res.ok) return res;
    lastError = res.error;
    console.error("[login-alert] Resend failed:", res.error);
  }
  return { ok: false, error: lastError ?? "No email provider succeeded" };
}

export async function notifyLoginViaEmail(params: {
  userId: string;
  claimEmail?: string | null | undefined;
  userAgent: string;
}): Promise<{ sent: number; skipped?: string }> {
  const providers = resolveEmailProviders(process.env);
  if (!providers.gmail && !providers.resend) {
    console.warn(
      "[login-alert] Skipping email: set GMAIL_APP_PASSWORD (for mathbyved@gmail.com) or RESEND_API_KEY + LOGIN_ALERT_FROM.",
    );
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

  const results = await Promise.allSettled(recipients.map((to) => deliverOne(providers, to, email)));

  let sent = 0;
  for (const r of results) {
    if (r.status === "fulfilled" && r.value.ok) {
      sent++;
    } else if (r.status === "rejected") {
      console.error("[login-alert]", r.reason);
    }
  }
  return { sent };
}
