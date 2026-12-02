"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { sendEmail } from "@/lib/email";
import { type ProposalTatSnapshot } from "@/lib/quotation-html";
import { proposalEmailSubject, renderProposalEmailHtml, type ProposalEmailType } from "@/lib/proposal-email-template";

export type { ProposalEmailType } from "@/lib/proposal-email-template";

const emailSchema = z.string().trim().email().max(254);
const types: ProposalEmailType[] = ["PROPOSAL", "FOLLOW_UP", "TAT_UPDATE", "DISCUSSION_REMINDER"];
const digest = (recipient: string, subject: string, html: string) => createHash("sha256").update(`${recipient}\0${subject}\0${html}`).digest("hex");

async function prepareEmail(id: string, triggerType: ProposalEmailType, recipientInput?: string) {
  await requireOnboardingAdmin();
  if (!types.includes(triggerType)) throw new Error("Choose a valid email type");
  const q = await prisma.quotation.findUnique({ where: { id }, include: { application: true, customer: true, courierPartner: true, emailEvents: { orderBy: { sentAt: "desc" }, take: 1 } } });
  if (!q) throw new Error("Proposal not found");
  if (triggerType === "PROPOSAL" && !["DRAFT", "REVISION_REQUESTED"].includes(q.status)) throw new Error("Only a draft or requested revision can be sent as a proposal");
  if (triggerType !== "PROPOSAL" && q.status !== "SENT") throw new Error("Send the proposal before sending follow-up emails");
  const tat = q.tatSnapshot as ProposalTatSnapshot | null;
  if (triggerType === "TAT_UPDATE" && !tat?.rows?.length) throw new Error("No matching pincode TAT rows are available in this proposal");
  const candidate = recipientInput?.trim() || (triggerType !== "PROPOSAL" ? q.emailEvents[0]?.recipient : null) || q.application?.email || q.customer?.email || "";
  const parsed = emailSchema.safeParse(candidate);
  if (!parsed.success) throw new Error("Enter a valid recipient email address before sending");
  const recipient = parsed.data;
  const subject = proposalEmailSubject(triggerType, q.quoteNumber);
  const html = renderProposalEmailHtml({
    type: triggerType, quoteNumber: q.quoteNumber, customerName: q.application?.company || q.application?.name || q.customer?.name || "Customer",
    title: q.title, validUntil: q.validUntil, terms: q.termsSnapshot,
    rates: q.rateSnapshot as Array<{ zone: string; minWeightKg: number; maxWeightKg: number; price: number }>, tat,
  });
  return { q, recipient, subject, html };
}

export async function previewProposalEmailAction(id: string, triggerType: ProposalEmailType, recipientInput?: string) {
  const { recipient, subject, html } = await prepareEmail(id, triggerType, recipientInput);
  return { recipient, subject, html, previewDigest: digest(recipient, subject, html), sender: process.env.EMAIL_FROM || "Sender not configured", senderConfigured: Boolean(process.env.EMAIL_FROM && process.env.RESEND_API_KEY) };
}

export async function sendProposalEmailAction(id: string, triggerType: ProposalEmailType, recipientInput: string, recipientConfirmed: boolean, previewDigest: string) {
  if (recipientConfirmed !== true) throw new Error("Review the email and confirm the recipient before sending");
  const { q, recipient, subject, html } = await prepareEmail(id, triggerType, recipientInput);
  if (!previewDigest || digest(recipient, subject, html) !== previewDigest) throw new Error("The proposal changed since your preview. Review the email again before sending.");
  const last = q.emailEvents[0];
  if (last?.triggerType === triggerType && last.recipient.toLowerCase() === recipient.toLowerCase() && Date.now() - last.sentAt.getTime() < 5 * 60_000) throw new Error("This email was sent recently. Refresh the register before sending it again.");
  const sent = await sendEmail({ to: recipient, subject, html });
  if (!sent) throw new Error("Email could not be sent. Check RESEND_API_KEY, EMAIL_FROM and the server logs.");
  const now = new Date();
  await prisma.$transaction([
    prisma.quotationEmailEvent.create({ data: { quotationId: q.id, triggerType, source: "ADMIN", recipient, subject, sentAt: now } }),
    prisma.quotation.update({ where: { id: q.id }, data: triggerType === "PROPOSAL" ? { status: "SENT", sentAt: now } : {} }),
    ...(triggerType === "PROPOSAL" && q.applicationId ? [prisma.partnerApplication.updateMany({ where: { id: q.applicationId, status: { in: ["NEW", "CONTACTED"] } }, data: { status: "QUOTATION" } })] : []),
  ]);
  revalidatePath("/quotations"); revalidatePath("/onboarding");
  return { sentAt: now.toISOString(), recipient };
}
