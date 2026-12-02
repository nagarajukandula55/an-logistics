"use server";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";

const schema = z.object({
  applicationId: z.string().min(1),
  title: z.string().trim().min(3).max(160),
  matrixIds: z.array(z.string().min(1)).min(1).max(4),
  lanes: z.array(z.string()).max(12),
  originPincode: z.string().regex(/^$|^[1-9][0-9]{5}$/),
  destinationPincodes: z.array(z.string().regex(/^[1-9][0-9]{5}$/)).max(20),
  validUntil: z.string().regex(/^$|^\d{4}-\d{2}-\d{2}$/),
});

export async function createProposalAction(formData: FormData) {
  await requireOnboardingAdmin();
  const input = schema.parse({
    applicationId: formData.get("applicationId"), title: formData.get("title"),
    matrixIds: formData.getAll("matrixIds"), lanes: formData.getAll("lanes"),
    originPincode: String(formData.get("originPincode") ?? "").trim(),
    destinationPincodes: [...new Set(String(formData.get("destinationPincodes") ?? "").split(/[\s,;]+/).map(s => s.trim()).filter(Boolean))],
    validUntil: String(formData.get("validUntil") ?? ""),
  });
  const application = await prisma.partnerApplication.findUnique({ where: { id: input.applicationId } });
  if (!application || application.status === "REJECTED") throw new Error("Select an active applicant");
  const matrices = await prisma.courierCostRateMatrix.findMany({
    where: { id: { in: input.matrixIds }, isActive: true, effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] },
    include: { courierPartner: { select: { name: true } }, rows: { where: { isActive: true } } },
  });
  if (matrices.length !== new Set(input.matrixIds).size) throw new Error("A selected rate schedule is unavailable");
  if (matrices.some(m => m.matrixType === "CPDP_ECOM" && m.levelCode !== "NEL0")) throw new Error("Only NEL0 may be offered as the default CPDP plan");
  const rates = matrices.flatMap(matrix => matrix.rows
    .filter(row => !input.lanes.length || input.lanes.includes(row.lane))
    .map(row => ({
      category: matrix.matrixType === "CPDP_ECOM" ? "E-commerce" : matrix.matrixType === "DOMESTIC_TS_BASE" ? "Branch" : "MLB",
      schedule: matrix.name, courierName: matrix.courierPartner.name, serviceCode: matrix.serviceCode,
      zone: row.lane, minWeightKg: row.minWeightKg, maxWeightKg: row.maxWeightKg, weightBasis: row.weightBasis,
      price: Math.round(row.costPrice * 2 * 100) / 100,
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
    applicationId: application.id, title: input.title, status: "DRAFT", templateSource: "AN_LOGISTICS",
    termsSnapshot: "These are indicative discussion rates, not final or binding rates. Confirm services, destination lanes, chargeable weight, coverage, fuel surcharge, taxes, pickup, COD, insurance and other charges after discussion. Final pricing and TAT apply only when confirmed in the agreed commercial schedule.",
    rateSnapshot: rates as Prisma.InputJsonValue,
    tatSnapshot: { originPincode: input.originPincode || null, requestedPincodes: input.destinationPincodes, rows: tat } as Prisma.InputJsonValue,
    validUntil: input.validUntil ? new Date(`${input.validUntil}T23:59:59+05:30`) : null,
  } });
  revalidatePath("/quotations");
  return { id: quote.id, rateCount: rates.length, tatCount: tat.length, missingTatCount: input.destinationPincodes.filter(pin => !tat.some(row => row.destinationPincode === pin)).length };
}
