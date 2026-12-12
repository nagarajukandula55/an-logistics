"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { sendEmailWithResult } from "@/lib/email";
import { renderBrandedEmail } from "@/lib/branded-email";
import { AN_LOGISTICS_EMAIL_LOGO } from "@/lib/email-logo";
import { getEmailConfig } from "@/lib/integration-settings";

const schema = z.object({
  recipient: z.email().max(254),
  recipientName: z.string().trim().min(2).max(160),
  subject: z.string().trim().min(5).max(180),
  body: z.string().trim().min(10).max(5000),
  template: z.enum(["INTRODUCTION", "FOLLOW_UP", "SERVICE_UPDATE", "CUSTOM"]),
});
type Input = z.infer<typeof schema>;
const hash = (data: Input) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
function htmlFor(data: Input) {
  return renderBrandedEmail({ label: "Customer communication", recipientName: data.recipientName, heading: data.subject, paragraphs: data.body.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean) });
}

export async function previewAdminEmailAction(input: Input) {
  await requireOnboardingAdmin();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message || "Complete the recipient and message." };
  const data = parsed.data;
  const config = await getEmailConfig();
  return { ok: true as const, html: htmlFor(data).replace("cid:an-logistics-logo", `data:image/png;base64,${AN_LOGISTICS_EMAIL_LOGO}`), digest: hash(data), sender: config.emailFrom || "Not configured", configured: Boolean(config.resendApiKey && config.emailFrom) };
}

export async function sendAdminEmailAction(input: Input, previewDigest: string, approved: boolean) {
  await requireOnboardingAdmin();
  if (approved !== true) return { ok: false as const, error: "Review the recipient and email before sending." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message || "Complete the recipient and message." };
  const data = parsed.data;
  if (!previewDigest || hash(data) !== previewDigest) return { ok: false as const, error: "The email changed. Review it again before sending." };
  const config = await getEmailConfig();
  if (!config.emailFrom || !config.resendApiKey) return { ok: false as const, error: "Configure Resend API key and sender before sending." };
  const recent = await prisma.adminEmailMessage.findFirst({ where: { recipient: data.recipient, subject: data.subject, body: data.body, status: { in: ["PENDING", "SENT", "UNCERTAIN"] }, createdAt: { gt: new Date(Date.now() - 10 * 60_000) } } });
  if (recent) return { ok: false as const, error: "This same email was already submitted recently. Check the send history before trying again." };
  const message = await prisma.adminEmailMessage.create({ data: { ...data, sender: config.emailFrom, status: "PENDING" } });
  const sent = await sendEmailWithResult({ to: data.recipient, subject: data.subject, html: htmlFor(data), idempotencyKey: `admin-email-${hash(data).slice(0, 32)}-${new Date().toISOString().slice(0, 10)}` });
  if (!sent.ok) {
    const uncertain = /unconfirmed/i.test(sent.error);
    await prisma.adminEmailMessage.update({ where: { id: message.id }, data: { status: uncertain ? "UNCERTAIN" : "FAILED", error: sent.error } });
    revalidatePath("/admin-emails");
    return { ok: false as const, error: sent.error };
  }
  try {
    await prisma.adminEmailMessage.update({ where: { id: message.id }, data: { status: "SENT", sentAt: new Date() } });
  } catch (error) {
    console.error(`[admin-emails] Resend accepted ${message.id}, but storing the sent status failed:`, error);
    return { ok: false as const, error: "Resend accepted this message, but the send history could not be updated. Check Resend before sending again." };
  }
  revalidatePath("/admin-emails");
  return { ok: true as const };
}
