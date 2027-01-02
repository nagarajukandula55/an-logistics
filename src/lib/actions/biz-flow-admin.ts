"use server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { activationSchema, bookingMetaSchema, insurancePremiumPaisa, parseBookingMetaForm, parseShipmentContentsForm, partnerRefSchema, shipmentContentsSchema } from "@/lib/biz-flow-integration";
import { MLB_ZONES, loadMlbMatrices, mlbPickupZone, mlbQuote } from "@/lib/biz-flow-mlb-pricing";
import { dtdcVolumetricDivisor } from "@/lib/volumetric-weight";
import { boxWeights, storedBoxes } from "@/lib/shipment-boxes";
import { getManagedCourierBill } from "@/lib/managed-courier-bill";
import { GST_STATES } from "@/lib/gst-state-codes";
import { validGstin } from "@/lib/invoice-particulars";
import { preparePortalInvite, deliverPortalInvite } from "@/lib/portal-invites";
import { queueManagedEvent } from "@/lib/managed-notifications";
import { isInstantRequest } from "@/lib/managed-billing-mode";

export type BizAdminState = { ok: boolean; message?: string };
export async function saveBizFlowContentsAction(_: BizAdminState, form: FormData): Promise<BizAdminState> {
  await requireOnboardingAdmin();
  try {
    const partnerRef = partnerRefSchema.parse(form.get("partnerRef"));
    const requestId = z.string().min(1).parse(form.get("requestId"));
    const d = parseShipmentContentsForm(form);
    const bookingMeta = parseBookingMetaForm(form);
    if (form.get("verified") !== "yes" || form.get("restrictedGoodsClear") !== "yes") throw new Error("Confirm the partner's shipment details and prohibited-goods declaration.");
    await prisma.$transaction(async tx => {
      const r = await tx.bizFlowRequest.findFirst({ where: { partnerRef, requestId }, include: { request: { include: { shipment: { include: { invoiceLine: true } } } } } });
      if (!r || r.request.shipment?.invoiceLine || r.request.restrictedGoodsClear) throw new Error("Only legacy requests without a declaration can be updated.");
      await tx.managedBookingRequest.update({ where: { id: requestId }, data: { ...d, bookingMeta, restrictedGoodsClear: true, goodsReviewedAt: null, insurancePremiumPaisa: insurancePremiumPaisa(d.declaredValuePaisa, d.insuranceRequired) } });
      await tx.bizFlowRequest.update({ where: { id: r.id }, data: { approvedAmountPaisa: null, approvedInsurancePaisa: null, approvedTaxBasisPoints: null,
        approvedChargeableKg: null, approvedDivisor: null, approvedExtrasPaisa: null, approvedRtoPaisa: null, quoteApprovedAt: null, quoteNote: null } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    revalidatePath("/biz-flow-partners"); revalidatePath("/client-operations");
    return { ok: true, message: "Confirmed shipment contents saved." };
  } catch (e) { return { ok: false, message: e instanceof Error && !e.name.startsWith("Prisma") ? e.message : "Save failed." }; }
}
export async function manageBizFlowAction(_: BizAdminState, form: FormData): Promise<BizAdminState> {
  const { tenantId } = await requireOnboardingAdmin();
  try {
    const partnerRef = partnerRefSchema.parse(form.get("partnerRef"));
      const operation = z.enum(["APPROVE", "DISABLE", "ENABLE", "TERMS"]).parse(form.get("operation"));
    const invite = await prisma.$transaction(async tx => {
      const c = await tx.bizFlowConnection.findUnique({ where: { partnerRef } });
      if (!c) throw new Error("Partner not found.");
      if (operation === "APPROVE" && c.status === "PENDING") {
        const d = activationSchema.parse({ ...c, billingStateCode: c.billingStateCode || form.get("billingStateCode"), gstin: c.gstin ?? "", locations: c.locations });
        if (d.gstin && !validGstin(d.gstin)) throw new Error("Confirm the partner's GSTIN checksum before approval.");
        const rate = z.object({
          taxPercent: z.coerce.number().min(0).max(100).multipleOf(0.01),
          paymentDays: z.coerce.number().int().min(0).max(365),
        }).parse(Object.fromEntries(form));
        if (form.get("verified") !== "yes") throw new Error("Confirm the commercial terms first.");
        let customer;
        let billingStateCode = d.billingStateCode;
        if (c.requestedLogisticsId) {
          const target = await tx.customer.findUnique({ where: { logisticsId: c.requestedLogisticsId }, include: { bizFlowConnection: true, locations: true } });
          if (!target?.isActive || !target.managedOperations || target.bizFlowConnection || (target.gstin ?? "") !== d.gstin ||
              !target.locations.some(l => l.pickupEnabled) || !target.locations.some(l => l.deliveryEnabled))
            throw new Error("Existing Logistics ID could not be verified. Review the partner record.");
          billingStateCode = Object.entries(GST_STATES).find(([, name]) => name === target.billingState)?.[0] ?? "";
          if (!billingStateCode || !target.billingName || !target.billingAddress || !target.billingEmail)
            throw new Error("Complete the existing Logistics billing record before linking.");
          customer = await tx.customer.update({ where: { id: target.id }, data: { phone: target.phone || d.contactPhone,
            ...(target.managedBillingCycle !== "PER_SHIPMENT" ? { managedBillingCycle: "PER_SHIPMENT", managedBillingCutoverAt: new Date() } : {}) } });
        } else {
          const data = { name: d.businessName, billingName: d.businessName, billingAddress: d.billingAddress, billingState: GST_STATES[d.billingStateCode],
            email: d.contactEmail, billingEmail: d.billingEmail || d.contactEmail, phone: d.contactPhone, gstin: d.gstin, tenantId, kind: "BUSINESS" as const,
            isActive: true, managedOperations: true, managedBillingCycle: "PER_SHIPMENT" as const, sourceSystem: "MY_BIZ_FLOW", sourceReference: partnerRef };
          customer = c.customerId ? await tx.customer.update({ where: { id: c.customerId }, data }) : await tx.customer.create({ data });
          for (const l of d.locations) {
            const values = { ...l, contactName: l.contactName || null, contactPhone: l.contactPhone || null };
            await tx.customerLocation.upsert({ where: { customerId_code: { customerId: customer.id, code: l.code } },
              create: { customerId: customer.id, ...values }, update: values });
          }
        }
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { status: "ACTIVE", customerId: customer.id, billingStateCode,
          ...(c.requestedLogisticsId ? { businessName: customer.billingName || customer.name, billingAddress: customer.billingAddress!,
            billingEmail: customer.billingEmail, contactEmail: customer.email || d.contactEmail, contactPhone: customer.phone || d.contactPhone, gstin: customer.gstin } : {}),
          taxBasisPoints: Math.round(rate.taxPercent * 100), paymentDays: rate.paymentDays } });
        return preparePortalInvite(tx, customer.id, customer.email || d.contactEmail);
      } else if (operation === "DISABLE" && c.status === "ACTIVE") {
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { status: "DISABLED" } });
      } else if (operation === "ENABLE" && c.status === "DISABLED" && c.customerId) {
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { status: "ACTIVE" } });
      } else if (operation === "TERMS" && c.status === "ACTIVE") {
        const terms = z.object({ taxPercent: z.coerce.number().min(0).max(100).multipleOf(0.01), paymentDays: z.coerce.number().int().min(0).max(365) }).parse(Object.fromEntries(form));
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { taxBasisPoints: Math.round(terms.taxPercent * 100), paymentDays: terms.paymentDays } });
      } else throw new Error("Invalid status change.");
      return null;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const delivery = await deliverPortalInvite(invite);
    revalidatePath("/biz-flow-partners"); revalidatePath("/client-operations");
    return { ok: true, message: operation === "APPROVE" ? `Partner approved. Portal invitation · ${delivery}.` : "Partner service updated." };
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
      const location = c?.customerId ? await tx.customerLocation.findFirst({ where: { customerId: c.customerId, pincode, pickupEnabled: true } }) : null;
      if (!c || !location) throw new Error("Pickup location not found.");
      if (mlbPickupZone(pincode, {}, location.state).zone === "SZ") throw new Error("South locations use the South schedule automatically.");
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
      lane: z.string().min(1).max(40), extraRupees: z.string().regex(/^\d{1,6}(?:\.\d{1,2})?$/).default("0"),
      extraReason: z.string().trim().max(300).default("") }).parse(Object.fromEntries(form));
    if (form.get("verified") !== "yes") throw new Error("Confirm the service and destination lane.");
    const extras = Math.round(Number(d.extraRupees) * 100);
    if (extras && (!d.extraReason || form.get("extrasAgreed") !== "yes")) throw new Error("Record the charge reason and partner agreement.");
    await prisma.$transaction(async tx => {
      const c = await tx.bizFlowConnection.findUnique({ where: { partnerRef: d.partnerRef }, include: { customer: true } });
      const r = await tx.bizFlowRequest.findFirst({ where: { partnerRef: d.partnerRef, requestId: d.requestId }, include: { request: { include: { shipment: { include: { invoiceLine: true } }, location: true, prepaymentLine: true } } } });
      const s = r?.request.shipment;
      const prepaid = !!c?.customer && !!r && isInstantRequest(c.customer, r.request.createdAt) && r.request.status === "REQUESTED";
      if (!c?.customerId || c.status !== "ACTIVE" || c.taxBasisPoints == null || !r || r.request.prepaymentLine ||
          (prepaid ? r.request.customerId !== c.customerId : !s || !!s.invoiceLine || s.customerId !== c.customerId))
        throw new Error("An unbilled shipment or open instant-payment request is required.");
      const measured = prepaid ? r.request : s!;
      const snapshot = measured.pickupSnapshot as { pincode?: string; state?: string | null } | null;
      const zone = mlbPickupZone(snapshot?.pincode ?? r.request.location.pincode, c.mlbZoneOverrides, snapshot?.state ?? r.request.location.state).zone;
      if (!zone) throw new Error("Confirm the pickup zone first.");
      const divisor = dtdcVolumetricDivisor(d.service);
      const kg = boxWeights(storedBoxes(measured), divisor).chargeableKg;
      const bill = s ? getManagedCourierBill(s.billingReview) : null;
      const useBilled = form.get("useBilledWeight") === "yes";
      if (useBilled && (!bill || bill.status !== "APPROVED" || form.get("billedWeightAgreed") !== "yes"))
        throw new Error("Approve the courier bill and confirm the partner agreed to the billed weight.");
      const quoteKg = useBilled ? bill!.billedWeightKg : kg;
      const q = mlbQuote(zone, d.service, d.lane, quoteKg, await loadMlbMatrices(tx));
      const rto = !prepaid && s?.status === "RTO" ? q.amountPaisa : 0;
      if (rto && form.get("rtoAgreed") !== "yes") throw new Error("Confirm the return charge with the partner.");
      const contents = shipmentContentsSchema.safeParse({ packedItems: r.request.packedItems, declaredValuePaisa: r.request.declaredValuePaisa, insuranceRequired: r.request.insuranceRequired });
      if (!contents.success || !bookingMetaSchema.safeParse(r.request.bookingMeta).success || !r.request.restrictedGoodsClear || !r.request.goodsReviewedAt) throw new Error("Confirm booking details and complete the prohibited-goods review first.");
      const premium = insurancePremiumPaisa(contents.data.declaredValuePaisa, contents.data.insuranceRequired);
      if (contents.data.insuranceRequired && form.get("insuranceConfirmed") !== "yes") throw new Error("Confirm insurance arrangements before approving the quote.");
      if (!Number.isSafeInteger(q.amountPaisa) || q.amountPaisa + premium + extras + rto > 2147483647) throw new Error("Quote exceeds supported limit.");
      const approvedAt = new Date();
      if (useBilled && s && bill) {
        const review = s.billingReview as Record<string, unknown>;
        await tx.managedShipment.update({ where: { id: s.id }, data: { billingReview: { ...review, courierBill: {
          ...bill, quoteApprovedAt: approvedAt.toISOString(), quoteBilledWeightKg: quoteKg,
        } } as Prisma.InputJsonObject } });
      }
      await tx.bizFlowRequest.update({ where: { id: r.id }, data: { approvedAmountPaisa: q.amountPaisa + premium + extras + rto, approvedInsurancePaisa: premium, approvedExtrasPaisa: extras + rto, approvedRtoPaisa: rto,
        approvedTaxBasisPoints: c.taxBasisPoints, approvedChargeableKg: kg, approvedDivisor: divisor, quoteApprovedAt: approvedAt,
        quoteNote: `MLB ${zone} · ${q.service} · ${q.lane} · ${q.source}${useBilled ? ` · Agreed courier weight ${quoteKg} kg` : ""}${rto ? " · RTO at forwarding freight" : ""}${extras ? ` · Additional charge: ${d.extraReason}` : ""}` } });
      await queueManagedEvent(tx, r.request.customerId, `quote:${r.requestId}:${approvedAt.toISOString()}`, "QUOTE");
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    revalidatePath("/biz-flow-partners");
    return { ok: true, message: "MLB shipment quote approved." };
  } catch (e) { return { ok: false, message: e instanceof Error && !e.name.startsWith("Prisma") ? e.message : "Quote approval failed." }; }
}
