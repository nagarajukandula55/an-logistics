"use server";
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { COMPANY_PROFILE } from "@/lib/company-profile";
import { billingPeriod, priceManagedShipment } from "@/lib/managed-pricing";
import { queueManagedEvent } from "@/lib/managed-notifications";
import { calculateVolumetricWeight } from "@/lib/volumetric-weight";
import type { ManagedState } from "@/lib/actions/managed-operations";

const id = z.string().min(1);
function result(error: unknown): ManagedState {
  return { ok: false, error: error instanceof Error && !error.name.startsWith("Prisma") ? error.message : "Billing operation failed. Check the data and try again." };
}
function refresh() { revalidatePath("/client-operations"); revalidatePath("/portal/managed"); }
export async function saveManagedRateAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const d = z.object({
      customerId: id, billingName: z.string().trim().min(1).max(160), billingAddress: z.string().trim().min(1).max(500),
      gstin: z.string().trim().toUpperCase().regex(/^$|^[0-9A-Z]{15}$/),
      stepKg: z.coerce.number().min(0.01).max(100).multipleOf(0.01), divisor: z.coerce.number().int().min(1).max(1000000),
      priceRupees: z.string().regex(/^\d{1,7}(?:\.\d{1,2})?$/), taxPercent: z.coerce.number().min(0).max(100).multipleOf(0.01),
      paymentDays: z.coerce.number().int().min(0).max(365),
    }).parse(Object.fromEntries(form));
    const customer = await prisma.customer.findFirst({ where: { id: d.customerId, managedOperations: true, isActive: true }, include: { bizFlowConnection: true } });
    if (!customer) throw new Error("Managed client not found.");
    if (customer.bizFlowConnection) throw new Error("My Biz Flow clients use approved MLB shipment quotes.");
    const pricePerStepPaisa = Math.round(Number(d.priceRupees) * 100);
    if (pricePerStepPaisa > 2147483647) throw new Error("Rate exceeds supported limit.");
    const rate = { stepKg: d.stepKg, divisor: d.divisor, pricePerStepPaisa, taxBasisPoints: Math.round(d.taxPercent * 100), paymentDays: d.paymentDays };
    await prisma.$transaction([
      prisma.customer.update({ where: { id: d.customerId }, data: { billingName: d.billingName, billingAddress: d.billingAddress, gstin: d.gstin || null } }),
      prisma.managedRate.upsert({ where: { customerId: d.customerId }, create: { customerId: d.customerId, ...rate }, update: rate }),
    ]);
    refresh(); return { ok: true, message: "Billing settings saved." };
  } catch (error) { return result(error); }
}
export async function draftManagedInvoiceAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const d = z.object({ customerId: id, from: z.string(), to: z.string() }).parse(Object.fromEntries(form));
    const { start, end } = billingPeriod(d.from, d.to);
    await prisma.$transaction(async tx => {
      const customer = await tx.customer.findFirst({ where: { id: d.customerId, managedOperations: true, isActive: true }, include: { managedRate: true, bizFlowConnection: true } });
      if (!customer || !customer.billingName || !customer.billingAddress) throw new Error("Save billing details first.");
      const shipments = await tx.managedShipment.findMany({ where: { customerId: d.customerId, status: "DELIVERED", statusAt: { gte: start, lt: end }, invoiceLine: null },
        include: { requests: { include: { bizFlowRequest: true } } } });
      if (!shipments.length) throw new Error("No unbilled delivered shipments in this delivery date range.");
      const rate = customer.managedRate, biz = customer.bizFlowConnection;
      if (biz ? biz.paymentDays == null : !rate) throw new Error("Billing terms are missing.");
      const lines = shipments.map(s => {
        if (!biz) return { shipmentId: s.id, awb: s.awb, ...priceManagedShipment(s, rate!), stepKg: rate!.stepKg, pricePerStepPaisa: rate!.pricePerStepPaisa, taxBasisPoints: rate!.taxBasisPoints };
        const quote = s.requests.find(r => r.bizFlowRequest?.partnerRef === biz.partnerRef)?.bizFlowRequest;
        if (!quote || quote.approvedAmountPaisa == null || quote.approvedTaxBasisPoints == null || !quote.approvedChargeableKg || !quote.quoteApprovedAt ||
            !s.weightKg || !s.lengthCm || !s.breadthCm || !s.heightCm) throw new Error(`Approve the MLB quote for AWB ${s.awb} first.`);
        const kg = calculateVolumetricWeight({ actualWeightKg: s.weightKg, lengthCm: s.lengthCm, widthCm: s.breadthCm, heightCm: s.heightCm }).chargeableWeightKg;
        if (kg !== quote.approvedChargeableKg) throw new Error(`Measurements changed. Reapprove the quote for AWB ${s.awb}.`);
        return { shipmentId: s.id, awb: s.awb, chargeableKg: kg, steps: 1, stepKg: kg, pricePerStepPaisa: quote.approvedAmountPaisa,
          taxBasisPoints: quote.approvedTaxBasisPoints, amountPaisa: quote.approvedAmountPaisa,
          taxPaisa: Math.round(quote.approvedAmountPaisa * quote.approvedTaxBasisPoints / 10000), pricingNote: quote.quoteNote };
      });
      const subtotalPaisa = lines.reduce((a, l) => a + l.amountPaisa, 0), taxPaisa = lines.reduce((a, l) => a + l.taxPaisa, 0);
      if (subtotalPaisa + taxPaisa > 2147483647) throw new Error("Invoice exceeds supported limit.");
      await tx.managedInvoice.create({ data: {
        number: `MINV-${new Date().getUTCFullYear()}-${randomBytes(6).toString("hex").toUpperCase()}`, customerId: d.customerId,
        subtotalPaisa, taxPaisa, totalPaisa: subtotalPaisa + taxPaisa, paymentDays: biz ? biz.paymentDays! : rate!.paymentDays,
        billTo: { name: customer.billingName, address: customer.billingAddress, gstin: customer.gstin },
        seller: { name: COMPANY_PROFILE.invoiceName, address: COMPANY_PROFILE.address, gstin: COMPANY_PROFILE.gstin },
        lines: { create: lines },
      } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
    refresh(); return { ok: true, message: "Draft invoice created. Review before issuing." };
  } catch (error) { return result(error); }
}
export async function changeManagedInvoiceAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const d = z.object({ invoiceId: id, operation: z.enum(["ISSUE", "PAID", "DELETE"]), paymentRef: z.string().trim().max(120).optional() }).parse(Object.fromEntries(form));
    await prisma.$transaction(async tx => {
      const invoice = await tx.managedInvoice.findUnique({ where: { id: d.invoiceId }, include: { customer: { include: { managedRate: true } } } });
      if (!invoice) throw new Error("Invoice not found.");
      if (d.operation === "DELETE" && invoice.status === "DRAFT") { await tx.managedInvoice.delete({ where: { id: invoice.id } }); return; }
      if (d.operation === "ISSUE" && invoice.status === "DRAFT") {
        const now = new Date(), days = invoice.paymentDays;
        const changed = await tx.managedInvoice.updateMany({ where: { id: invoice.id, status: "DRAFT" }, data: { status: "ISSUED", issuedAt: now, dueAt: new Date(now.getTime() + days * 86400000) } });
        if (!changed.count) throw new Error("Invoice was already changed.");
        await queueManagedEvent(tx, invoice.customerId, `invoice:${invoice.id}`, "INVOICE"); return;
      }
      if (d.operation === "PAID" && invoice.status === "ISSUED" && d.paymentRef) {
        const changed = await tx.managedInvoice.updateMany({ where: { id: invoice.id, status: "ISSUED" }, data: { status: "PAID", paidAt: new Date(), paymentRef: d.paymentRef } });
        if (!changed.count) throw new Error("Invoice was already changed.");
        return;
      }
      throw new Error("Invalid invoice status or missing payment reference.");
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    refresh(); return { ok: true, message: "Invoice updated." };
  } catch (error) { return result(error); }
}
