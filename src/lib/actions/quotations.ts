"use server";

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { renderQuotationHtml } from "@/lib/quotation-html";
import { revalidatePath } from "next/cache";

const inputSchema = z.object({
  recipientMode: z.enum(["APPLICATION", "DIRECT"]),
  applicationId: z.string(), recipientName: z.string().trim().max(160), recipientEmail: z.string().trim().max(254),
  courierPartnerId: z.string().min(1), title: z.string().trim().min(3).max(160), terms: z.string().trim().min(10).max(5000),
  validUntil: z.string().optional(), templateSource: z.enum(["AN_LOGISTICS", "COURIER"]).default("AN_LOGISTICS"),
  documentTemplateId: z.string().optional(), rateCardId: z.string().optional(), ratesJson: z.string(),
});
const rateSchema = z.array(z.object({
  zone: z.string().trim().min(1), minWeightKg: z.number().nonnegative().finite(),
  maxWeightKg: z.number().positive().finite(), price: z.number().positive().finite(),
}).refine(rate => rate.maxWeightKg > rate.minWeightKg)).min(1).max(250);

export async function createQuotationAction(formData: FormData) {
  await requireOnboardingAdmin();
  const input = inputSchema.parse({ ...Object.fromEntries(formData), applicationId: String(formData.get("applicationId") ?? ""), recipientName: String(formData.get("recipientName") ?? ""), recipientEmail: String(formData.get("recipientEmail") ?? "") });
  let rates: z.infer<typeof rateSchema>;
  try { rates = rateSchema.parse(JSON.parse(input.ratesJson)); }
  catch { throw new Error("Enter valid positive prices and weight bands before creating a quotation"); }
  const application = input.recipientMode === "APPLICATION" && input.applicationId ? await prisma.partnerApplication.findUnique({ where: { id: input.applicationId } }) : null;
  if (input.recipientMode === "APPLICATION" && (!application || application.status === "REJECTED")) throw new Error("Select an active applicant");
  const recipientName = application?.company || application?.name || input.recipientName;
  const recipientEmail = application?.email || input.recipientEmail;
  if (!recipientName || recipientName.length < 2) throw new Error("Enter the prospect's name");
  if (!z.email().safeParse(recipientEmail).success) throw new Error("Enter a valid prospect email address");
  const courier = await prisma.courierPartner.findUnique({ where: { id: input.courierPartnerId } });
  if (!courier || courier.status !== "ACTIVE") throw new Error("Select an active courier");
  if (input.documentTemplateId && !await prisma.documentTemplate.findFirst({ where: { id: input.documentTemplateId, kind: "QUOTATION", isActive: true, OR: [{ courierPartnerId: courier.id }, { courierPartnerId: null }] } })) throw new Error("Selected quotation format is not assigned to this courier");
  if (input.rateCardId && !await prisma.sellRateCard.findFirst({ where: { id: input.rateCardId, courierPartnerId: courier.id, audience: "DEFAULT", isActive: true, isFinalized: true } })) throw new Error("Selected rate card must be finalized before it can be used in a quotation");
  const quotation = await prisma.quotation.create({ data: {
    quoteNumber: `ANQ-${new Date().getFullYear()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    applicationId: application?.id ?? null, recipientName, recipientEmail, courierPartnerId: courier.id, status: "DRAFT",
    title: input.title, templateSource: input.templateSource, documentTemplateId: input.documentTemplateId || null,
    validUntil: input.validUntil ? new Date(`${input.validUntil}T23:59:59+05:30`) : null,
    termsSnapshot: input.terms, rateSnapshot: rates,
  } });
  revalidatePath("/quotations");
  return quotation;
}

export async function quotationHtmlAction(id: string) {
  await requireOnboardingAdmin();
  const quote = await prisma.quotation.findUniqueOrThrow({ where: { id }, include: { application: true, courierPartner: true, documentTemplate: true } });
  return renderQuotationHtml({
    quoteNumber: quote.quoteNumber,
    customerName: quote.recipientName || quote.application?.company || quote.application?.name || "Customer",
    courierName: quote.courierPartner?.name || "Courier", templateSource: quote.templateSource as "AN_LOGISTICS" | "COURIER",
    validUntil: quote.validUntil, terms: quote.termsSnapshot,
    rates: quote.rateSnapshot as Array<{ zone: string; minWeightKg: number; maxWeightKg: number; price: number }>,
    templateHtml: quote.documentTemplate?.html,
  });
}
