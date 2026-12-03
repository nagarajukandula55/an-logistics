"use server";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { PROPOSAL_DISCUSSION_TERMS } from "@/lib/proposal-terms";
import { getPincodeCoverage } from "@/lib/pincode-coverage";
import { INDIA_STATES_AND_UTS } from "@/lib/india-states";
import { scheduleOriginZone } from "@/lib/schedule-origin-zone";
import { mlbSafeSellRate } from "@/lib/mlb-safe-rate";

const schema = z.object({
  recipientMode: z.enum(["APPLICATION", "DIRECT"]),
  applicationId: z.string(),
  recipientName: z.string().trim().max(160),
  recipientEmail: z.string().trim().max(254),
  title: z.string().trim().min(3).max(160),
  terms: z.string().trim().min(20).max(5000),
  documentTemplateId: z.string(),
  matrixIds: z.array(z.string().min(1)).min(1).max(6),
  originZone: z.string().min(2).max(100),
  lanes: z.array(z.string()).max(12),
  coverageScope: z.enum(["WITHIN_STATE", "PAN_INDIA", "SELECTED_LANES"]),
  destinationState: z.string().trim().max(100),
  originPincode: z.string().regex(/^$|^[1-9][0-9]{5}$/),
  destinationPincodes: z.array(z.string().regex(/^[1-9][0-9]{5}$/)).max(20),
  validUntil: z.string().regex(/^$|^\d{4}-\d{2}-\d{2}$/),
});

export async function createProposalAction(formData: FormData) {
  await requireOnboardingAdmin();
  const input = schema.parse({
    recipientMode: formData.get("recipientMode"), applicationId: String(formData.get("applicationId") ?? ""),
    recipientName: String(formData.get("recipientName") ?? ""), recipientEmail: String(formData.get("recipientEmail") ?? ""),
    title: formData.get("title"), terms: formData.get("terms"), documentTemplateId: String(formData.get("documentTemplateId") ?? ""),
    matrixIds: formData.getAll("matrixIds"), originZone: formData.get("originZone"), lanes: formData.getAll("lanes"),
    coverageScope: formData.get("coverageScope"), destinationState: String(formData.get("destinationState") ?? ""),
    originPincode: String(formData.get("originPincode") ?? "").trim(),
    destinationPincodes: [...new Set(String(formData.get("destinationPincodes") ?? "").split(/[\s,;]+/).map(s => s.trim()).filter(Boolean))],
    validUntil: String(formData.get("validUntil") ?? ""),
  });
  const application = input.recipientMode === "APPLICATION" && input.applicationId
    ? await prisma.partnerApplication.findUnique({ where: { id: input.applicationId } }) : null;
  if (input.recipientMode === "APPLICATION" && (!application || application.status === "REJECTED")) throw new Error("Select an active applicant");
  const recipientName = application?.company || application?.name || input.recipientName;
  const recipientEmail = application?.email || input.recipientEmail;
  if (!recipientName || recipientName.length < 2) throw new Error("Enter the prospect's name");
  if (!z.email().safeParse(recipientEmail).success) throw new Error("Enter a valid prospect email address");
  if (input.coverageScope === "WITHIN_STATE" && !input.destinationState) throw new Error("Enter the destination state for within-state transfers");
  if (input.coverageScope === "WITHIN_STATE") {
    if (!INDIA_STATES_AND_UTS.some(state => state.toLowerCase() === input.destinationState.toLowerCase())) throw new Error("Choose a valid Indian state for within-state transfers");
    for (const pin of [input.originPincode, ...input.destinationPincodes].filter(Boolean)) {
      const known = getPincodeCoverage(pin);
      if (known && known.state.toLowerCase() !== input.destinationState.toLowerCase()) throw new Error(`Pincode ${pin} is outside ${input.destinationState}; remove it or change the requested scope`);
    }
  }
  if (input.coverageScope !== "PAN_INDIA" && !input.lanes.length) throw new Error("Select the indicative destination lanes for this scope; confirm them with the courier before sending");
  const matrices = await prisma.courierCostRateMatrix.findMany({
    where: { id: { in: input.matrixIds }, isActive: true, effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] },
    include: { courierPartner: { select: { name: true } }, rows: { where: { isActive: true } } },
  });
  if (matrices.length !== new Set(input.matrixIds).size) throw new Error("A selected rate schedule is unavailable");
  if (matrices.some(matrix => scheduleOriginZone(matrix.matrixType, matrix.name, matrix.sourceSheet) !== input.originZone)) throw new Error("Choose schedules from the selected workbook origin zone only");
  if (matrices.some(m => m.matrixType === "CPDP_ECOM" && m.levelCode !== "NEL0")) throw new Error("Only NEL0 may be offered as the default CPDP plan");
  const courierIds = [...new Set(matrices.map(matrix => matrix.courierPartnerId))];
  if (input.documentTemplateId && !await prisma.documentTemplate.findFirst({ where: { id: input.documentTemplateId, kind: "QUOTATION", isActive: true, OR: [{ courierPartnerId: null }, ...(courierIds.length === 1 ? [{ courierPartnerId: courierIds[0] }] : [])] }, select: { id: true } })) throw new Error("The selected quotation document template is not available for these services");
  const rates = matrices.flatMap(matrix => matrix.rows
    .filter(row => input.coverageScope === "PAN_INDIA" || input.lanes.includes(row.lane))
    .map(row => ({
      category: matrix.matrixType === "CPDP_ECOM" ? "E-commerce B2B" : matrix.matrixType === "DOMESTIC_TS_BASE" ? "Branch" : matrix.customerSegment.startsWith("B2C_ECOM") ? "E-commerce B2C" : "MLB",
      schedule: matrix.name, courierName: matrix.courierPartner.name, serviceCode: matrix.serviceCode,
      zone: row.lane, minWeightKg: row.minWeightKg, maxWeightKg: row.maxWeightKg, weightBasis: row.weightBasis,
      price: matrix.matrixType === "MLB_REVERSE" ? mlbSafeSellRate({ costPrice: row.costPrice, weightBasis: row.weightBasis, minWeightKg: row.minWeightKg, maxWeightKg: row.maxWeightKg, pickupChargePerKg: matrix.pickupChargePerKg, pickupMinimumCharge: matrix.pickupMinimumCharge, fuelSurchargePercent: matrix.fuelSurchargePercent, includesFuelSurcharge: matrix.includesFuelSurcharge, bookCost: matrix.bookCost }) : Math.round(row.costPrice * 2 * 100) / 100,
    })));
  if (!rates.length || rates.length > 250) throw new Error("Select lanes or fewer schedules to keep the proposal between 1 and 250 rate rows");

  let tat: Array<{ originPincode: string | null; destinationPincode: string; tatDays: number; serviceCode: string | null; destinationCity: string | null }> = [];
  if (input.destinationPincodes.length) {
    const current = await prisma.tatMatrix.findFirst({ where: { isActive: true, effectiveFrom: { lte: new Date() } }, orderBy: { effectiveFrom: "desc" }, select: { id: true } });
    if (current) {
      const rows = await prisma.tatRateRow.findMany({ where: { matrixId: current.id, destinationPincode: { in: input.destinationPincodes }, ...(input.originPincode ? { OR: [{ originPincode: input.originPincode }, { originPincode: null }] } : { originPincode: null }) }, orderBy: [{ destinationPincode: "asc" }, { originPincode: "desc" }], take: 100 });
      const selectedServices = new Set(matrices.map(matrix => matrix.serviceCode));
      const best = new Map<string, typeof rows[number]>();
      for (const row of rows.filter(row => !row.serviceCode || selectedServices.has(row.serviceCode))) {
        const key = `${row.destinationPincode}|${row.serviceCode || ""}`;
        const previous = best.get(key);
        if (!previous || (input.originPincode && row.originPincode === input.originPincode && previous.originPincode !== input.originPincode)) best.set(key, row);
      }
      tat = [...best.values()].map(row => ({ originPincode: row.originPincode, destinationPincode: row.destinationPincode, tatDays: row.tatDays, serviceCode: row.serviceCode, destinationCity: row.destinationCity }));
    }
  }
  const quote = await prisma.quotation.create({ data: {
    quoteNumber: `ANP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    applicationId: application?.id ?? null, recipientName, recipientEmail, title: input.title, status: "DRAFT", templateSource: "AN_LOGISTICS", documentTemplateId: input.documentTemplateId || null,
    termsSnapshot: `${input.terms}\nRequested coverage: ${input.coverageScope === "WITHIN_STATE" ? `Transfers within ${input.destinationState}` : input.coverageScope === "PAN_INDIA" ? "Pan India, subject to courier coverage" : `Selected destination lanes: ${input.lanes.join(", ")}`}. The applicable lane for each route will be confirmed before final pricing.\n${PROPOSAL_DISCUSSION_TERMS}`,
    rateSnapshot: rates as Prisma.InputJsonValue,
    tatSnapshot: { originPincode: input.originPincode || null, requestedPincodes: input.destinationPincodes, rows: tat, coverageScope: input.coverageScope, destinationState: input.coverageScope === "WITHIN_STATE" ? input.destinationState : null } as Prisma.InputJsonValue,
    validUntil: input.validUntil ? new Date(`${input.validUntil}T23:59:59+05:30`) : null,
  } });
  revalidatePath("/quotations");
  return { id: quote.id, rateCount: rates.length, tatCount: tat.length, missingTatCount: input.destinationPincodes.filter(pin => !tat.some(row => row.destinationPincode === pin)).length };
}
