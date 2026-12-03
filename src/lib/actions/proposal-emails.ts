"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { sendEmailWithResult } from "@/lib/email";
import { type ProposalTatSnapshot } from "@/lib/quotation-html";
import { proposalEmailSubject, renderProposalEmailHtml, type ProposalEmailType } from "@/lib/proposal-email-template";
import { AN_LOGISTICS_EMAIL_LOGO } from "@/lib/email-logo";

const LOGO_CID = "an-logistics-logo";

export type { ProposalEmailType } from "@/lib/proposal-email-template";

const emailSchema = z.string().trim().email().max(254);
const types: ProposalEmailType[] = ["PROPOSAL", "FOLLOW_UP", "TAT_UPDATE", "DISCUSSION_REMINDER"];
const digest = (recipient: string, subject: string, html: string) => createHash("sha256").update(`${recipient}\0${subject}\0${html}`).digest("hex");

async function prepareEmail(id: string, triggerType: ProposalEmailType, recipientInput?: string, customMessage?: string, subjectInput?: string, bodyInput?: string) {
  await requireOnboardingAdmin();
  if (!types.includes(triggerType)) throw new Error("Choose a valid email type");
  const q = await prisma.quotation.findUnique({ where: { id }, include: { application: true, customer: true, courierPartner: true, emailEvents: { orderBy: { sentAt: "desc" }, take: 1 } } });
  if (!q) throw new Error("Proposal not found");
  if (!Array.isArray(q.rateSnapshot) || q.rateSnapshot.length === 0) throw new Error("Add rates to the proposal before emailing the client");
  if (triggerType === "PROPOSAL" && !["DRAFT", "REVISION_REQUESTED"].includes(q.status)) throw new Error("Only a draft or requested revision can be sent as a proposal");
  if (triggerType !== "PROPOSAL" && q.status !== "SENT") throw new Error("Send the proposal before sending follow-up emails");
  const tat = q.tatSnapshot as ProposalTatSnapshot | null;
  if (triggerType === "TAT_UPDATE" && !tat?.rows?.length) throw new Error("No matching pincode TAT rows are available in this proposal");
  const candidate = recipientInput?.trim() || (triggerType !== "PROPOSAL" ? q.emailEvents[0]?.recipient : null) || q.recipientEmail || q.application?.email || q.customer?.email || "";
  const parsed = emailSchema.safeParse(candidate);
  if (!parsed.success) throw new Error("Enter a valid recipient email address before sending");
  const recipient = parsed.data;
  const personalMessage = z.string().trim().max(1000).parse(customMessage ?? "");
  const subject = z.string().trim().min(5).max(180).parse(subjectInput?.trim() || proposalEmailSubject(triggerType, q.quoteNumber));
  const bodyText = bodyInput === undefined ? undefined : z.string().trim().min(10).max(1500).parse(bodyInput);
  const html = renderProposalEmailHtml({
    type: triggerType, quoteNumber: q.quoteNumber, customerName: q.recipientName || q.application?.company || q.application?.name || q.customer?.name || "Customer",
    title: q.title, validUntil: q.validUntil, terms: q.termsSnapshot,
    rates: q.rateSnapshot as Array<{ zone: string; minWeightKg: number; maxWeightKg: number; price: number }>, tat, personalMessage, bodyText, logoSrc: `cid:${LOGO_CID}`,
  });
  return { q, recipient, subject, html };
}

export async function previewProposalEmailAction(id: string, triggerType: ProposalEmailType, recipientInput?: string, customMessage?: string, subjectInput?: string, bodyInput?: string) {
  const { recipient, subject, html } = await prepareEmail(id, triggerType, recipientInput, customMessage, subjectInput, bodyInput);
  return { recipient, subject, html: html.replace(`cid:${LOGO_CID}`, `data:image/png;base64,${AN_LOGISTICS_EMAIL_LOGO}`), previewDigest: digest(recipient, subject, html), sender: process.env.EMAIL_FROM || "Sender not configured", senderConfigured: Boolean(process.env.EMAIL_FROM && process.env.RESEND_API_KEY) };
}

export async function sendProposalEmailAction(id: string, triggerType: ProposalEmailType, recipientInput: string, recipientConfirmed: boolean, previewDigest: string, customMessage?: string, subjectInput?: string, bodyInput?: string) {
  if (recipientConfirmed !== true) throw new Error("Review the email and confirm the recipient before sending");
  const { q, recipient, subject, html } = await prepareEmail(id, triggerType, recipientInput, customMessage, subjectInput, bodyInput);
  if (!previewDigest || digest(recipient, subject, html) !== previewDigest) throw new Error("The proposal changed since your preview. Review the email again before sending.");
  const last = q.emailEvents[0];
  if (last?.triggerType === triggerType && last.recipient.toLowerCase() === recipient.toLowerCase() && Date.now() - last.sentAt.getTime() < 5 * 60_000) throw new Error("This email was sent recently. Refresh the register before sending it again.");
  const sent = await sendEmailWithResult({ to: recipient, subject, html, attachments: [{ filename: "an-logistics-logo.png", content: Buffer.from(AN_LOGISTICS_EMAIL_LOGO, "base64"), contentId: LOGO_CID, contentType: "image/png" }] });
  if (!sent.ok) return { ok: false as const, error: sent.error };
  const now = new Date();
  await prisma.$transaction([
    prisma.quotationEmailEvent.create({ data: { quotationId: q.id, triggerType, source: "ADMIN", recipient, subject, sentAt: now } }),
    prisma.quotation.update({ where: { id: q.id }, data: triggerType === "PROPOSAL" ? { status: "SENT", sentAt: now, recipientEmail: recipient } : {} }),
    ...(triggerType === "PROPOSAL" && q.applicationId ? [prisma.partnerApplication.updateMany({ where: { id: q.applicationId, status: { in: ["NEW", "CONTACTED"] } }, data: { status: "QUOTATION" } })] : []),
  ]);
  revalidatePath("/quotations"); revalidatePath("/onboarding");
  return { ok: true as const, sentAt: now.toISOString(), recipient };
}
