"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { AgreementKind, AgreementStatus } from "@prisma/client";
import { sendAgreementForSignature } from "@/lib/agreements";

const createAgreementSchema = z.object({
  customerId: z.string().min(1, "Select a customer"),
  sourceQuotationId: z.string().optional(),
  kind: z.nativeEnum(AgreementKind),
  templateSource: z.enum(["AN_LOGISTICS", "COURIER"]),
  partyType: z.enum(["CLIENT", "AGENT"]),
  templateVersion: z.string().min(1, "Template version is required"),
  documentUrl: z.string().url("Enter a valid document URL"),
  commercialTerms: z.string().trim().min(80, "Summarize the confirmed commercial terms and fortnightly payment terms").max(10000),
  signerName: z.string().optional(),
  signerEmail: z.string().email().optional().or(z.literal("")),
  sellRateCardId: z.string().optional(),
  documentTemplateId: z.string().optional(),
  renewalDate: z.string().optional(),
});

export async function createAgreementAction(_prev: { ok: boolean; error?: string }, formData: FormData) {
  await requireOnboardingAdmin();

  const parsed = createAgreementSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const data = parsed.data;

  const customer = await prisma.customer.findUnique({ where: { id: data.customerId }, include: { onboardingApplication: true } });
  const confirmedDirectProposal = customer && await prisma.quotation.findFirst({ where: { customerId: data.customerId, applicationId: null, status: "ACCEPTED" }, select: { id: true } });
  if (!customer || !(customer.onboardingApplication?.notes.includes("[RATES_CONFIRMED]") || confirmedDirectProposal)) return { ok: false, error: "Confirm final rates in onboarding or the direct proposal workflow before creating an agreement" };
  if (confirmedDirectProposal && !customer.onboardingApplication && (!data.sourceQuotationId || !await prisma.quotation.findFirst({ where: { id: data.sourceQuotationId, customerId: data.customerId, applicationId: null, status: "ACCEPTED" }, select: { id: true } }))) return { ok: false, error: "Select the confirmed proposal for this agreement" };
  if (!data.sellRateCardId) return { ok: false, error: "Select the finalized customer rate card that the client will sign" };
  if (data.sellRateCardId && !await prisma.sellRateCard.findFirst({ where: { id: data.sellRateCardId, customerId: data.customerId, isFinalized: true, ...(data.sourceQuotationId ? { sourceQuotationId: data.sourceQuotationId } : {}) } })) return { ok: false, error: "Select the finalized rate card attached to this confirmed proposal" };
  if (data.documentTemplateId && !await prisma.documentTemplate.findFirst({ where: { id: data.documentTemplateId, kind: "AGREEMENT", isActive: true } })) return { ok: false, error: "Agreement format was not found" };
  const rateCard = data.sellRateCardId ? await prisma.sellRateCard.findUnique({ where: { id: data.sellRateCardId }, include: { slabs: true } }) : null;
  await prisma.agreement.create({
    data: {
      customerId: data.customerId,
      sourceQuotationId: data.sourceQuotationId || null,
      kind: data.kind,
      templateSource: data.templateSource,
      partyType: data.partyType,
      templateVersion: data.templateVersion,
      documentUrl: data.documentUrl,
      termsSnapshot: data.commercialTerms,
      signerName: data.signerName || null,
      signerEmail: data.signerEmail || null,
      sellRateCardId: data.sellRateCardId || null,
      documentTemplateId: data.documentTemplateId || null,
      rateSnapshot: rateCard?.slabs ?? undefined,
      renewalDate: data.renewalDate ? new Date(data.renewalDate) : null,
      status: AgreementStatus.DRAFT,
    },
  });

  revalidatePath("/agreements");
  return { ok: true };
}

const updateAgreementSchema = z.object({
  agreementId: z.string().min(1),
  kind: z.nativeEnum(AgreementKind),
  templateSource: z.enum(["AN_LOGISTICS", "COURIER"]),
  partyType: z.enum(["CLIENT", "AGENT"]),
  templateVersion: z.string().min(1, "Template version is required"),
  documentUrl: z.string().url("Enter a valid document URL"),
  signerName: z.string().optional(),
  signerEmail: z.string().email().optional().or(z.literal("")),
  sellRateCardId: z.string().optional(),
  documentTemplateId: z.string().optional(),
  renewalDate: z.string().optional(),
});

// Sent and signed agreements are immutable; prepare a new version for amendments.
export async function updateAgreementAction(_prev: { ok: boolean; error?: string }, formData: FormData) {
  await requireOnboardingAdmin();

  const agreementId = String(formData.get("agreementId") ?? "");
  const existing = agreementId ? await prisma.agreement.findUnique({ where: { id: agreementId } }) : null;
  if (!existing) return { ok: false, error: "Agreement not found" };
  // Check immutability before validating editable fields so a malformed
  // request can never obscure the more important locked-state response.
  if (existing.status !== "DRAFT") return { ok: false, error: "Sent and signed agreements are locked. Create a new version." };

  const parsed = updateAgreementSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const data = parsed.data;

  if (existing.termsSnapshot && (data.sellRateCardId !== existing.sellRateCardId || data.templateVersion !== existing.templateVersion)) return { ok: false, error: "Frozen terms and rates cannot be replaced. Prepare a new draft." };
  if (data.sellRateCardId && !await prisma.sellRateCard.findFirst({ where: { id: data.sellRateCardId, customerId: existing.customerId, isFinalized: true } })) return { ok: false, error: "Select a finalized customer rate card before saving the agreement" };
  if (data.documentTemplateId && !await prisma.documentTemplate.findFirst({ where: { id: data.documentTemplateId, kind: "AGREEMENT", isActive: true } })) return { ok: false, error: "Agreement format was not found" };
  const rateCard = data.sellRateCardId ? await prisma.sellRateCard.findUnique({ where: { id: data.sellRateCardId }, include: { slabs: true } }) : null;
  if (existing.termsSnapshot && formData.get("documentMatches") !== "on") return {ok:false,error:"Confirm that the PDF contains the reviewed terms and exact rate schedule."};
  const newSellRateCardId = data.sellRateCardId || null;

  await prisma.$transaction(async (tx) => {
    await tx.agreement.update({
      where: { id: data.agreementId, status: "DRAFT" },
      data: {
        kind: data.kind,
        templateSource: data.templateSource,
        partyType: data.partyType,
        templateVersion: data.templateVersion,
        documentUrl: data.documentUrl,
        signerName: data.signerName || null,
        signerEmail: data.signerEmail || null,
        sellRateCardId: newSellRateCardId,
        documentTemplateId: data.documentTemplateId !== undefined ? data.documentTemplateId || null : existing.documentTemplateId,
        rateSnapshot: rateCard?.slabs ?? undefined,
        renewalDate: data.renewalDate ? new Date(data.renewalDate) : null,
      },
    });


  });

  revalidatePath("/agreements");
  return { ok: true };
}

export async function sendAgreementForSignatureAction(formData: FormData) {
  await requireOnboardingAdmin();
  const agreementId = String(formData.get("agreementId") ?? "");
  if (!agreementId) throw new Error("Missing agreement id");

  const agreement = await prisma.agreement.findUnique({ where: { id: agreementId }, select: { status: true } });
  if (agreement?.status === "DRAFT" && formData.get("documentMatches") !== "on") throw new Error("Review the finalized rate table and confirm the signing PDF matches before sending.");

  await sendAgreementForSignature(agreementId);
  revalidatePath("/agreements");
}

export async function voidAgreementAction(formData: FormData) {
  await requireOnboardingAdmin();
  const agreementId = String(formData.get("agreementId") ?? "");
  if (!agreementId) throw new Error("Missing agreement id");

  await prisma.agreement.update({
    where: { id: agreementId, status: "DRAFT" },
    data: { status: AgreementStatus.VOID },
  });
  revalidatePath("/agreements");
}
