"use server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { activationSchema, partnerRefSchema } from "@/lib/biz-flow-integration";
import { MLB_ZONES, loadMlbMatrices, mlbPickupZone, mlbQuote } from "@/lib/biz-flow-mlb-pricing";
import { calculateVolumetricWeight } from "@/lib/volumetric-weight";

export type BizAdminState = { ok: boolean; message?: string };
export async function manageBizFlowAction(_: BizAdminState, form: FormData): Promise<BizAdminState> {
  const { tenantId } = await requireOnboardingAdmin();
  try {
    const partnerRef = partnerRefSchema.parse(form.get("partnerRef"));
      const operation = z.enum(["APPROVE", "DISABLE", "ENABLE", "TERMS"]).parse(form.get("operation"));
    await prisma.$transaction(async tx => {
      const c = await tx.bizFlowConnection.findUnique({ where: { partnerRef } });
      if (!c) throw new Error("Partner not found.");
      if (operation === "APPROVE" && c.status === "PENDING") {
        const d = activationSchema.parse({ ...c, gstin: c.gstin ?? "", locations: c.locations });
        const rate = z.object({
          taxPercent: z.coerce.number().min(0).max(100).multipleOf(0.01),
          paymentDays: z.coerce.number().int().min(0).max(365),
        }).parse(Object.fromEntries(form));
        if (form.get("verified") !== "yes") throw new Error("Confirm the commercial terms first.");
        const customer = await tx.customer.create({ data: { name: d.businessName, billingName: d.businessName, billingAddress: d.billingAddress,
          email: d.contactEmail, billingEmail: d.contactEmail, phone: d.contactPhone, gstin: d.gstin, tenantId, kind: "BUSINESS", managedOperations: true } });
        await tx.customerLocation.createMany({ data: d.locations.map(l => ({ ...l, customerId: customer.id, contactName: l.contactName || null, contactPhone: l.contactPhone || null })) });
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { status: "ACTIVE", customerId: customer.id, taxBasisPoints: Math.round(rate.taxPercent * 100), paymentDays: rate.paymentDays } });
      } else if (operation === "DISABLE" && c.status === "ACTIVE") {
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { status: "DISABLED" } });
      } else if (operation === "ENABLE" && c.status === "DISABLED" && c.customerId) {
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { status: "ACTIVE" } });
      } else if (operation === "TERMS" && c.status === "ACTIVE") {
        const terms = z.object({ taxPercent: z.coerce.number().min(0).max(100).multipleOf(0.01), paymentDays: z.coerce.number().int().min(0).max(365) }).parse(Object.fromEntries(form));
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { taxBasisPoints: Math.round(terms.taxPercent * 100), paymentDays: terms.paymentDays } });
      } else throw new Error("Invalid status change.");
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    revalidatePath("/biz-flow-partners"); revalidatePath("/client-operations");
    return { ok: true, message: "Partner service updated." };
  } catch (e) { return { ok: false, message: e instanceof Error && !e.name.startsWith("Prisma") ? e.message : "Update failed. Refresh and retry." }; }
}

export async function setBizFlowZoneAction(_: BizAdminState, form: FormData): Promise<BizAdminState> {
  await requireOnboardingAdmin();
  try {
    const partnerRef = partnerRefSchema.parse(form.get("partnerRef"));
    const pincode = z.string().regex(/^[1-9]\d{5}$/).parse(form.get("pincode"));
    const zone = z.enum(MLB_ZONES).parse(form.get("zone"));
    if (form.get("verified") !== "yes") throw new Error("Confirm the origin zone with the rate schedule.");
    await prisma.$transaction(async tx => {
      const c = await tx.bizFlowConnection.findUnique({ where: { partnerRef } });
      if (!c?.customerId || !await tx.customerLocation.findFirst({ where: { customerId: c.customerId, pincode, pickupEnabled: true } })) throw new Error("Pickup location not found.");
      if (mlbPickupZone(pincode, {}).zone === "SZ") throw new Error("South locations use the South schedule automatically.");
      const overrides = c.mlbZoneOverrides && typeof c.mlbZoneOverrides === "object" && !Array.isArray(c.mlbZoneOverrides) ? c.mlbZoneOverrides : {};
      await tx.bizFlowConnection.update({ where: { partnerRef }, data: { mlbZoneOverrides: { ...overrides, [pincode]: zone } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    revalidatePath("/biz-flow-partners");
    return { ok: true, message: "MLB origin zone saved." };
  } catch (e) { return { ok: false, message: e instanceof Error && !e.name.startsWith("Prisma") ? e.message : "Zone update failed." }; }
}

export async function approveBizFlowQuoteAction(_: BizAdminState, form: FormData): Promise<BizAdminState> {
  await requireOnboardingAdmin();
  try {
    const d = z.object({ partnerRef: partnerRefSchema, requestId: z.string().min(1), service: z.enum(["EXPRESS", "AIR_CARGO", "SURFACE_CARGO"]),
      lane: z.string().min(1).max(40) }).parse(Object.fromEntries(form));
    if (form.get("verified") !== "yes") throw new Error("Confirm the service and destination lane.");
    await prisma.$transaction(async tx => {
      const c = await tx.bizFlowConnection.findUnique({ where: { partnerRef: d.partnerRef } });
      const r = await tx.bizFlowRequest.findFirst({ where: { partnerRef: d.partnerRef, requestId: d.requestId }, include: { request: { include: { shipment: { include: { invoiceLine: true } }, location: true } } } });
      const s = r?.request.shipment;
      if (!c?.customerId || c.status !== "ACTIVE" || c.taxBasisPoints == null || !r || !s || s.invoiceLine ||
          s.customerId !== c.customerId || !s.weightKg || !s.lengthCm || !s.breadthCm || !s.heightCm) throw new Error("A confirmed, unbilled shipment with measurements and tax terms is required.");
      const snapshot = s.pickupSnapshot as { pincode?: string } | null;
      const zone = mlbPickupZone(snapshot?.pincode ?? r.request.location.pincode, c.mlbZoneOverrides).zone;
      if (!zone) throw new Error("Confirm the pickup zone first.");
      const kg = calculateVolumetricWeight({ actualWeightKg: s.weightKg, lengthCm: s.lengthCm, widthCm: s.breadthCm, heightCm: s.heightCm }).chargeableWeightKg;
      const q = mlbQuote(zone, d.service, d.lane, kg, await loadMlbMatrices(tx));
      if (!Number.isSafeInteger(q.amountPaisa) || q.amountPaisa > 2147483647) throw new Error("Quote exceeds supported limit.");
      await tx.bizFlowRequest.update({ where: { id: r.id }, data: { approvedAmountPaisa: q.amountPaisa,
        approvedTaxBasisPoints: c.taxBasisPoints, approvedChargeableKg: kg, quoteApprovedAt: new Date(),
        quoteNote: `MLB ${zone} · ${q.service} · ${q.lane} · ${q.source}` } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    revalidatePath("/biz-flow-partners");
    return { ok: true, message: "MLB shipment quote approved." };
  } catch (e) { return { ok: false, message: e instanceof Error && !e.name.startsWith("Prisma") ? e.message : "Quote approval failed." }; }
}
