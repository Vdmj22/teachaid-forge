import { describe, expect, it, vi } from "vitest";
import {
  buildLoginAlertEmail,
  collectLoginRecipients,
  sendResendEmail,
} from "./login-alert.server";

describe("login alert email", () => {
  it("notifies both the signing-in teacher and active school admins without duplicates", () => {
    expect(
      collectLoginRecipients({
        userEmail: "Teacher@School.edu",
        adminEmails: ["admin@school.edu", "co-admin@school.edu", "ADMIN@SCHOOL.EDU", null, ""],
      }),
    ).toEqual(["teacher@school.edu", "admin@school.edu", "co-admin@school.edu"]);
  });

  it("deduplicates when an admin signs in", () => {
    expect(
      collectLoginRecipients({
        userEmail: "admin@school.edu",
        adminEmails: ["Admin@School.edu"],
      }),
    ).toEqual(["admin@school.edu"]);
  });

  it("builds subject, text, and escaped HTML body", () => {
    const email = buildLoginAlertEmail({
      displayName: "Priya <Admin>",
      userEmail: "priya@school.edu",
      role: "teacher",
      schoolName: "Ved & Co Academy",
      timestamp: new Date("2026-12-08T02:15:00.000Z"),
      userAgent: "Mozilla/5.0",
    });
    expect(email.subject).toContain("Priya <Admin>");
    expect(email.subject).toContain("(Teacher)");
    expect(email.subject).toContain("Ved & Co Academy");
    expect(email.text).toContain("priya@school.edu");
    expect(email.html).toContain("Priya &lt;Admin&gt;");
    expect(email.html).toContain("Ved &amp; Co Academy");
    expect(email.html).not.toContain("<Admin>");
  });

  it("posts JSON payload to Resend API", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "re_123" }), { status: 200 }));
    const email = buildLoginAlertEmail({
      displayName: "Ved",
      userEmail: "ved@school.edu",
      role: "admin",
      schoolName: "Test School",
      timestamp: new Date("2026-12-08T02:15:00.000Z"),
      userAgent: "Chrome",
    });
    const res = await sendResendEmail(
      { apiKey: "re_test_key", from: "ExamForge <alerts@yourdomain.com>", to: "ved@school.edu", email },
      fetchMock as unknown as typeof fetch,
    );
    expect(res).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer re_test_key" }),
      }),
    );
  });
});
