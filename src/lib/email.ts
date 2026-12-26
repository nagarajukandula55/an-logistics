/**
 * Thin wrapper over Resend's HTTP API (no SDK dependency — same plain-fetch
 * pattern as wallet.ts/accounting-sync.ts). Used to send signed-agreement
 * copies and renewal reminders. No-ops (logs and returns) if RESEND_API_KEY
 * isn't set, so local/dev environments don't need it configured.
 */
import { AN_LOGISTICS_EMAIL_LOGO } from "@/lib/email-logo";
import { getEmailConfig } from "@/lib/integration-settings";

type EmailAttachment = {
  filename: string;
  content: Buffer;
  contentId?: string;
  contentType?: string;
};

type EmailParams = {
  to: string | string[];
  subject: string;
  html: string;
  attachments?: EmailAttachment[];
  idempotencyKey?: string;
};

export type EmailSendResult = { ok: true } | { ok: false; error: string };

export async function sendEmailWithResult(params: EmailParams): Promise<EmailSendResult> {
  const config = await getEmailConfig();
  const apiKey = config.resendApiKey;
  const from = config.emailFrom;
  if (!apiKey || !from) {
    console.error("[email] RESEND_API_KEY/EMAIL_FROM not set — skipped email:", params.subject);
    return { ok: false, error: "Email sending is not configured. Set RESEND_API_KEY and EMAIL_FROM on the server." };
  }

  try {
    const attachments = [...(params.attachments ?? [])];
    if (params.html.includes('src="cid:an-logistics-logo"') && !attachments.some(attachment => attachment.contentId === "an-logistics-logo")) {
      attachments.push({ filename: "an-logistics-logo.png", content: Buffer.from(AN_LOGISTICS_EMAIL_LOGO, "base64"), contentId: "an-logistics-logo", contentType: "image/png" });
    }
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...(params.idempotencyKey ? { "Idempotency-Key": params.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from,
        to: params.to,
        subject: params.subject,
        html: params.html,
        ...(config.emailReplyTo ? { reply_to: config.emailReplyTo } : {}),
        attachments: attachments.map((a) => ({
          filename: a.filename,
          content: a.content.toString("base64"),
          ...(a.contentId ? { content_id: a.contentId } : {}),
          ...(a.contentType ? { content_type: a.contentType } : {}),
        })),
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(`[email] Send failed: ${response.status} ${detail}`);
      if (response.status === 403 && /domain is not verified/i.test(detail)) {
        const domain = from.match(/@([\w.-]+)/)?.[1] ?? "sender";
        return { ok: false, error: `The ${domain} sender domain is not verified in Resend. Verify it in the Resend account used by this site, then retry. No email was sent.` };
      }
      return { ok: false, error: `Email provider rejected this message (HTTP ${response.status}). No email was sent. Check the server logs.` };
    }
    return { ok: true };
  } catch (error) {
    console.error("[email] Send request failed:", error);
    return { ok: false, error: "Could not reach the email provider. Delivery is unconfirmed; check Resend before retrying." };
  }
}

export async function sendEmail(params: EmailParams): Promise<boolean> {
  return (await sendEmailWithResult(params)).ok;
}
