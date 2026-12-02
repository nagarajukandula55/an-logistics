"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { sendEmail } from "@/lib/email";
import { renderQuotationHtml, type ProposalTatSnapshot } from "@/lib/quotation-html";

export type ProposalEmailType = "PROPOSAL" | "FOLLOW_UP" | "TAT_UPDATE" | "DISCUSSION_REMINDER";
const intros: Record<ProposalEmailType, string> = {
  PROPOSAL: "Please review the selected indicative services, rates and available pincode-wise TAT below. We will confirm the final rates after our discussion.",
  FOLLOW_UP: "Following up on the indicative proposal below. Please share your preferred services and volumes so we can agree the final commercial schedule.",
  TAT_UPDATE: "Please review the available indicative pincode-wise TAT alongside the proposed rate schedule. Missing pincodes require separate confirmation.",
  DISCUSSION_REMINDER: "We would like to discuss your shipping requirements and confirm the final commercial schedule. The indicative proposal is attached below for reference.",
};

export async function sendProposalEmailAction(id: string, triggerType: ProposalEmailType) {
  await requireOnboardingAdmin();
  if (!(triggerType in intros)) throw new Error("Choose a valid email type");
  const q = await prisma.quotation.findUnique({ where: { id }, include: { application: true, customer: true, courierPartner: true, documentTemplate: true, emailEvents: { orderBy: { sentAt: "desc" }, take: 1 } } });
  if (!q) throw new Error("Proposal not found");
  if (triggerType === "PROPOSAL" && !["DRAFT", "REVISION_REQUESTED"].includes(q.status)) throw new Error("Only a draft or requested revision can be sent as a proposal");
  if (triggerType !== "PROPOSAL" && q.status !== "SENT") throw new Error("Send the proposal before sending follow-up emails");
  const tat = q.tatSnapshot as ProposalTatSnapshot | null;
  if (triggerType === "TAT_UPDATE" && !tat?.rows?.length) throw new Error("No matching pincode TAT rows are available in this proposal");
  const last = q.emailEvents[0];
  if (last?.triggerType === triggerType && Date.now() - last.sentAt.getTime() < 5 * 60_000) throw new Error("This email was sent recently. Refresh the register before sending it again.");
  const recipient = q.application?.email ?? q.customer?.email;
  if (!recipient) throw new Error("Recipient email is missing");
  const subject = `${triggerType === "PROPOSAL" ? "Indicative proposal" : triggerType === "TAT_UPDATE" ? "Pincode-wise TAT update" : triggerType === "FOLLOW_UP" ? "Proposal follow-up" : "Discussion reminder"} ${q.quoteNumber} - AN Logistics`;
  const document = renderQuotationHtml({
    quoteNumber: q.quoteNumber, customerName: q.application?.company || q.application?.name || q.customer?.name || "Customer",
    courierName: q.courierPartner?.name || "Selected courier services", templateSource: q.templateSource as "AN_LOGISTICS" | "COURIER",
    validUntil: q.validUntil, terms: q.termsSnapshot,
    rates: q.rateSnapshot as Array<{ zone: string; minWeightKg: number; maxWeightKg: number; price: number }>,
    tat, templateHtml: q.documentTemplate?.html,
  });
  const intro = `<p style="font-family:Arial,sans-serif">${intros[triggerType]}</p>`;
  const html = /<body[^>]*>/i.test(document) ? document.replace(/<body[^>]*>/i, match => `${match}${intro}`) : `${intro}${document}`;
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
