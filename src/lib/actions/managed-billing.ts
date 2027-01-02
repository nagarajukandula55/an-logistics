"use server";
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { COMPANY_PROFILE } from "@/lib/company-profile";
import { billingPeriod, priceManagedShipment, validateManagedPeriod } from "@/lib/managed-pricing";
import { dispatchManagedNotifications, queueManagedEvent } from "@/lib/managed-notifications";
import { boxWeights, storedBoxes } from "@/lib/shipment-boxes";
import { getAccountingInvoiceBusiness, reserveAccountingInvoiceNumber, publishAnyPay, recoverPendingAccountingLink, syncAnyPay } from "@/lib/any-pay-accounting";
import { invoiceReviewSchema, sellerInvoiceDetails } from "@/lib/invoice-particulars";
import { GST_STATES, invoiceFinancialYear, invoiceLocalDate, validGstState } from "@/lib/gst-state-codes";
import { validGstin } from "@/lib/invoice-particulars";
import type { ManagedState } from "@/lib/actions/managed-operations";
import { storeShipmentDocument } from "@/lib/managed-document-storage";
import { bookingMetaSchema, shipmentContentsSchema, insurancePremiumPaisa } from "@/lib/biz-flow-integration";
import { isInstantRequest } from "@/lib/managed-billing-mode";
import { approvedBillWeight, getManagedCourierBill } from "@/lib/managed-courier-bill";

const id = z.string().min(1);
function result(error: unknown): ManagedState {
  return { ok: false, error: error instanceof Error && !error.name.startsWith("Prisma") ? error.message : "Billing operation failed. Check the data and try again." };
}
function refresh() { revalidatePath("/client-operations"); revalidatePath("/portal/managed"); }
export async function saveManagedBillingCycleAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const customerId = id.parse(form.get("customerId"));
    const managedBillingCycle = z.enum(["PER_SHIPMENT", "FORTNIGHTLY", "MONTHLY"]).parse(form.get("managedBillingCycle"));
    await prisma.$transaction(async tx => {
      const customer = await tx.customer.findFirst({ where: { id: customerId, managedOperations: true } });
      if (!customer) throw new Error("Managed client not found.");
      if (customer.managedBillingCycle === managedBillingCycle) return;
      const [open, unbilled, invoices] = await Promise.all([
        tx.managedBookingRequest.count({ where: { customerId, status: "REQUESTED" } }),
        tx.managedShipment.count({ where: { customerId, invoiceLine: null } }),
        tx.managedInvoice.count({ where: { customerId, status: { in: ["DRAFT", "REVIEW", "ISSUED"] } } }),
      ]);
      if (open || unbilled || invoices) throw new Error("Resolve open requests, unbilled shipments and outstanding invoices before changing billing mode.");
      await tx.customer.update({ where: { id: customerId }, data: { managedBillingCycle, managedBillingCutoverAt: null } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    refresh(); return { ok: true, message: "Billing mode saved." };
  } catch (error) { return result(error); }
}
export async function draftPrepaymentInvoiceAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const requestId = id.parse(form.get("requestId"));
    await prisma.$transaction(async tx => {
      const r = await tx.managedBookingRequest.findUnique({ where: { id: requestId }, include: {
        customer: { include: { managedRate: true, bizFlowConnection: true } }, bizFlowRequest: true,
        deliveryLocation: true, prepaymentLine: true,
      } });
      if (!r || r.status !== "REQUESTED" || r.customer.managedBillingCycle !== "PER_SHIPMENT" || !r.customer.isActive || !r.customer.managedOperations)
        throw new Error("An open instant-payment request is required.");
      if (!isInstantRequest(r.customer, r.createdAt)) throw new Error("This request belongs to the previous billing period.");
      if (r.prepaymentLine) throw new Error("A prepayment invoice already exists for this request.");
      const c = r.customer;
      if (!c.billingName || !c.billingAddress || !c.billingEmail || !c.billingState) throw new Error("Complete billing details first.");
      const contents = shipmentContentsSchema.parse({ packedItems: r.packedItems, declaredValuePaisa: r.declaredValuePaisa, insuranceRequired: r.insuranceRequired });
      if (!r.restrictedGoodsClear || !r.goodsReviewedAt || !bookingMetaSchema.safeParse(r.bookingMeta).success)
        throw new Error("Review booking details and prohibited goods first.");
      let chargeableKg: number, amountPaisa: number, taxBasisPoints: number, steps: number, stepKg: number, pricePerStepPaisa: number;
      let insurancePaisa = insurancePremiumPaisa(contents.declaredValuePaisa, contents.insuranceRequired), extrasPaisa = 0, pricingNote = "";
      if (c.bizFlowConnection) {
        const q = r.bizFlowRequest;
        if (!q?.quoteApprovedAt || q.approvedAmountPaisa == null || q.approvedInsurancePaisa == null || q.approvedTaxBasisPoints == null ||
            !q.approvedDivisor || !q.approvedChargeableKg) throw new Error("Approve the MLB quote for this request first.");
        chargeableKg = boxWeights(storedBoxes(r), q.approvedDivisor).chargeableKg;
        if (chargeableKg !== q.approvedChargeableKg) throw new Error("Reapprove the changed measurements.");
        amountPaisa = q.approvedAmountPaisa; taxBasisPoints = q.approvedTaxBasisPoints;
        insurancePaisa = q.approvedInsurancePaisa; extrasPaisa = q.approvedExtrasPaisa ?? 0;
        steps = 1; stepKg = chargeableKg; pricePerStepPaisa = amountPaisa; pricingNote = q.quoteNote ?? "";
      } else {
        const rate = c.managedRate;
        if (!rate || form.get("verified") !== "yes") throw new Error("Save the agreed rate and confirm the charges.");
        const extra = z.string().regex(/^\d{1,6}(?:\.\d{1,2})?$/).parse(form.get("extras") || "0");
        extrasPaisa = Math.round(Number(extra) * 100);
        pricingNote = z.string().trim().max(300).parse(form.get("reason") || "");
        if (extrasPaisa && !pricingNote) throw new Error("Record the agreed additional charge reason.");
        chargeableKg = boxWeights(storedBoxes(r), rate.divisor).chargeableKg;
        const p = priceManagedShipment(r, rate);
        steps = p.steps; stepKg = rate.stepKg; pricePerStepPaisa = rate.pricePerStepPaisa; taxBasisPoints = rate.taxBasisPoints;
        amountPaisa = p.amountPaisa + insurancePaisa + extrasPaisa;
      }
      const taxPaisa = Math.round(amountPaisa * taxBasisPoints / 10000);
      if (amountPaisa <= 0 || !Number.isSafeInteger(amountPaisa + taxPaisa) || amountPaisa + taxPaisa > 2147483647)
        throw new Error("Invalid invoice total.");
      const destination = r.deliveryLocation;
      if (!destination) throw new Error("A saved delivery location is required.");
      const deliveryAddress = [destination.address, destination.city, destination.state, destination.pincode].filter(Boolean).join(", ");
      const reference = `REQ-${r.id}`;
      await tx.managedInvoice.create({ data: { number: `DRAFT-${randomBytes(8).toString("hex").toUpperCase()}`, customerId: c.id,
        subtotalPaisa: amountPaisa, taxPaisa, totalPaisa: amountPaisa + taxPaisa, paymentDays: 0,
        taxDetails: { prepaid: true, shipmentSnapshots: [{ awb: reference, bookedDate: invoiceLocalDate(new Date()), destination: deliveryAddress }] },
        billTo: { name: c.billingName, address: c.billingAddress, gstin: c.gstin, state: c.billingState, email: c.billingEmail, phone: c.phone },
        seller: { name: "AN Logistics", subtitle: "a unit of AN Group" },
        lines: { create: { bookingRequestId: r.id, awb: reference, chargeableKg, steps, stepKg, pricePerStepPaisa,
          taxBasisPoints, amountPaisa, taxPaisa, insurancePaisa, extrasPaisa, pricingNote: pricingNote || null, deliveryAddress } },
      } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    refresh(); revalidatePath("/biz-flow-partners"); return { ok: true, message: "Prepayment draft created. Prepare and issue it from Invoices." };
  } catch (error) { return result(error); }
}
export async function sendManagedInvoiceAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const invoiceId = id.parse(form.get("invoiceId")), channel = z.enum(["EMAIL", "TELEGRAM"]).parse(form.get("channel"));
    const invoice = await prisma.managedInvoice.findFirst({ where: { id: invoiceId, status: { in: ["ISSUED", "PAID"] },
      customer: { isActive: true, managedOperations: true } }, select: { customerId: true, number: true, invoicePdfDriveFileId: true } });
    if (!invoice) throw new Error("Issued invoice not found.");
    const file = form.get("invoicePdf");
    let pdfId = invoice.invoicePdfDriveFileId;
    if (file instanceof File && file.size) {
      if (pdfId) throw new Error("An invoice PDF is already saved. Send the existing PDF or have Accounts review the correction.");
      if (file.size > 4 * 1024 * 1024 || file.type !== "application/pdf" || form.get("verifiedPdf") !== "yes")
        throw new Error("Confirm the matching invoice PDF, up to 4 MB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (Buffer.from(bytes.subarray(0, 5)).toString() !== "%PDF-") throw new Error("Invalid PDF.");
      pdfId = await storeShipmentDocument(invoice.number + ".pdf", "application/pdf", bytes.buffer);
      const saved = await prisma.managedInvoice.updateMany({ where: { id: invoiceId, invoicePdfDriveFileId: null, status: { in: ["ISSUED", "PAID"] } }, data: { invoicePdfDriveFileId: pdfId } });
      if (!saved.count) throw new Error("Invoice changed. Refresh before sending.");
    }
    const notification = await prisma.managedNotification.create({ data: { customerId: invoice.customerId,
      eventKey: `${pdfId ? "invoice-pdf" : "invoice"}:${invoiceId}:${randomBytes(12).toString("hex")}`, channel, audience: "CUSTOMER", message: "An invoice is available." }, select: { id: true } });
    await dispatchManagedNotifications(1, notification.id);
    const result = await prisma.managedNotification.findUnique({ where: { id: notification.id }, select: { status: true } });
    refresh();
    return result?.status === "SENT" ? { ok: true, message: pdfId ? "Invoice PDF and link sent." : "Invoice link sent." }
      : { ok: false, error: "Delivery was not confirmed. Check the notification queue before retrying." };
  } catch (error) { return result(error); }
}
const directBillingReview = z.object({
  declaredValuePaisa: z.number().int().positive().max(1000000000),
  insuranceRequired: z.boolean(), insurancePaisa: z.number().int().nonnegative(),
  extrasPaisa: z.number().int().nonnegative().max(100000000),
  reason: z.string().max(300), reviewedAt: z.string(),
  rate: z.object({ stepKg: z.number().positive(), divisor: z.number().int().positive(),
    pricePerStepPaisa: z.number().int().nonnegative(), taxBasisPoints: z.number().int().min(0).max(10000) }),
});

export async function reviewDirectShipmentBillingAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const customerId = id.parse(form.get("customerId")), awb = z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,80}$/).parse(form.get("awb"));
    const money = (key: string) => {
      const value = z.string().regex(/^\d{1,7}(?:\.\d{1,2})?$/).parse(form.get(key));
      return Math.round(Number(value) * 100);
    };
    const declaredValuePaisa = money("declaredValue"), extrasPaisa = money("extras");
    const insurance = z.enum(["yes", "no"]).parse(form.get("insuranceRequired"));
    const reason = z.string().trim().max(300).parse(form.get("reason") || "");
    if (!declaredValuePaisa || (extrasPaisa && !reason) || form.get("verified") !== "yes")
      throw new Error("Confirm the declared value, insurance, agreed charges and billing rate.");
    await prisma.$transaction(async tx => {
      const customer = await tx.customer.findFirst({ where: { id: customerId, managedOperations: true, isActive: true },
        include: { managedRate: true, bizFlowConnection: true } });
        if (!customer?.managedRate) throw new Error("Save direct-client billing terms first.");
        const shipment = await tx.managedShipment.findFirst({ where: { customerId, awb, invoiceLine: null }, include: { requests: { include: { bizFlowRequest: true } } } });
      if (!shipment) throw new Error("Unbilled shipment not found.");
        if (customer.bizFlowConnection && (!customer.managedBillingCutoverAt || shipment.bookedAt >= customer.managedBillingCutoverAt ||
            shipment.requests.some(r => r.bizFlowRequest?.partnerRef === customer.bizFlowConnection?.partnerRef)))
          throw new Error("My Biz Flow shipments use approved MLB quotes.");
      const rate = customer.managedRate;
      priceManagedShipment(shipment, rate);
      const review = directBillingReview.parse({ declaredValuePaisa, insuranceRequired: insurance === "yes",
        insurancePaisa: insurance === "yes" ? Math.round(declaredValuePaisa / 40) : 0, extrasPaisa, reason,
        reviewedAt: new Date().toISOString(), rate: { stepKg: rate.stepKg, divisor: rate.divisor,
          pricePerStepPaisa: rate.pricePerStepPaisa, taxBasisPoints: rate.taxBasisPoints } });
      const courierBill = getManagedCourierBill(shipment.billingReview);
      await tx.managedShipment.update({ where: { id: shipment.id }, data: { billingReview: {
        ...review, ...(courierBill ? { courierBill } : {}),
      } as unknown as Prisma.InputJsonObject } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    refresh(); return { ok: true, message: "Shipment billing review saved." };
  } catch (error) { return result(error); }
}
export async function saveManagedRateAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const d = z.object({
      customerId: id, billingName: z.string().trim().min(1).max(160), billingAddress: z.string().trim().min(1).max(500),
      billingEmail: z.string().trim().email().max(254), billingStateCode: z.string().refine(validGstState),
      gstin: z.string().trim().toUpperCase().refine(v => !v || validGstin(v)),
      stepKg: z.coerce.number().min(0.01).max(100).multipleOf(0.01), divisor: z.coerce.number().int().min(1).max(1000000),
      priceRupees: z.string().regex(/^\d{1,7}(?:\.\d{1,2})?$/), taxPercent: z.coerce.number().min(0).max(100).multipleOf(0.01),
      paymentDays: z.coerce.number().int().min(0).max(365),
    }).parse(Object.fromEntries(form));
    if (d.gstin && (!validGstin(d.gstin) || d.gstin.slice(0, 2) !== d.billingStateCode)) throw new Error("GSTIN must be valid and match the billing state code.");
    const customer = await prisma.customer.findFirst({ where: { id: d.customerId, managedOperations: true, isActive: true }, include: { bizFlowConnection: true } });
    if (!customer) throw new Error("Managed client not found.");
    if (customer.bizFlowConnection) throw new Error("My Biz Flow clients use approved MLB shipment quotes.");
    const pricePerStepPaisa = Math.round(Number(d.priceRupees) * 100);
    if (pricePerStepPaisa > 2147483647) throw new Error("Rate exceeds supported limit.");
    const rate = { stepKg: d.stepKg, divisor: d.divisor, pricePerStepPaisa, taxBasisPoints: Math.round(d.taxPercent * 100), paymentDays: d.paymentDays };
    await prisma.$transaction([
      prisma.customer.update({ where: { id: d.customerId }, data: { billingName: d.billingName, billingAddress: d.billingAddress,
        billingEmail: d.billingEmail, billingState: GST_STATES[d.billingStateCode], gstin: d.gstin || null } }),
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
      const cutover = customer.managedBillingCycle === "PER_SHIPMENT" ? customer.managedBillingCutoverAt : null;
      if (customer.managedBillingCycle === "PER_SHIPMENT" && !cutover) throw new Error("Instant clients are invoiced per booking request. Use the prepayment action.");
      if (customer.managedBillingCycle !== "PER_SHIPMENT") validateManagedPeriod(customer.managedBillingCycle, d.from, d.to);
      const shipments = await tx.managedShipment.findMany({ where: { customerId: d.customerId, status: { in: customer.bizFlowConnection ? ["DELIVERED", "RTO"] : ["DELIVERED"] }, statusAt: { gte: start, lt: end }, invoiceLine: null,
        ...(cutover ? { OR: [{ bookedAt: { lt: cutover } }, { requests: { some: { createdAt: { lt: cutover } } } }] } : {}) },
        include: { requests: { include: { bizFlowRequest: true } } } });
      if (!shipments.length) throw new Error("No unbilled delivered shipments in this delivery date range.");
      const rate = customer.managedRate, biz = customer.bizFlowConnection;
      if (biz ? biz.paymentDays == null : !rate) throw new Error("Billing terms are missing.");
      const lines = shipments.map(s => {
        const bill = getManagedCourierBill(s.billingReview);
        if (bill && bill.status !== "APPROVED") throw new Error(`Approve the courier bill for AWB ${s.awb} first.`);
        if (!bill && customer.managedBillingCycle !== "PER_SHIPMENT")
          throw new Error(`Import and approve the courier bill for AWB ${s.awb} first.`);
        const surcharge = bill?.approvedSurchargePaisa ?? 0;
        const legacyDirect = !!cutover && !!biz && !s.requests.some(r => r.bizFlowRequest?.partnerRef === biz.partnerRef);
        if (!biz || legacyDirect) {
          const parsed = directBillingReview.safeParse(s.billingReview);
          if (!parsed.success) throw new Error(`Review billing, insurance and charges for AWB ${s.awb} first.`);
          const review = parsed.data, bookedPrice = priceManagedShipment(s, review.rate);
          const steps = bill ? approvedBillWeight(bill, review.rate.stepKg) : bookedPrice.steps;
          const price = { steps, chargeableKg: Number((steps * review.rate.stepKg).toFixed(6)), amountPaisa: steps * review.rate.pricePerStepPaisa };
          const amountPaisa = price.amountPaisa + review.insurancePaisa + review.extrasPaisa + surcharge;
          return { shipmentId: s.id, awb: s.awb, ...price, amountPaisa, insurancePaisa: review.insurancePaisa,
            extrasPaisa: review.extrasPaisa + surcharge, pricingNote: review.reason || null,
            taxPaisa: Math.round(amountPaisa * review.rate.taxBasisPoints / 10000), stepKg: review.rate.stepKg,
            pricePerStepPaisa: review.rate.pricePerStepPaisa, taxBasisPoints: review.rate.taxBasisPoints };
        }
        const quote = s.requests.find(r => r.bizFlowRequest?.partnerRef === biz.partnerRef)?.bizFlowRequest;
        if (!quote || quote.approvedAmountPaisa == null || quote.approvedInsurancePaisa == null || quote.approvedTaxBasisPoints == null || !quote.approvedDivisor || !quote.approvedChargeableKg || !quote.quoteApprovedAt)
          throw new Error(`Approve the MLB quote for AWB ${s.awb} first.`);
        if ((s.status === "RTO" && !quote.approvedRtoPaisa) || (s.status === "DELIVERED" && quote.approvedRtoPaisa)) throw new Error(`Reapprove the return charge for AWB ${s.awb}.`);
        const kg = boxWeights(storedBoxes(s), quote.approvedDivisor).chargeableKg;
        if (kg !== quote.approvedChargeableKg) throw new Error(`Measurements changed. Reapprove the quote for AWB ${s.awb}.`);
        const agreedBilledWeight = bill?.quoteApprovedAt === quote.quoteApprovedAt.toISOString() && bill.quoteBilledWeightKg === bill.billedWeightKg;
        if (bill && Math.abs(bill.billedWeightKg - kg) > 0.000001 && !agreedBilledWeight)
          throw new Error(`Courier weight differs from the approved MLB quote for AWB ${s.awb}. Resolve the quote before invoicing.`);
        const amountPaisa = quote.approvedAmountPaisa + surcharge;
        const billedKg = agreedBilledWeight ? bill!.billedWeightKg : kg;
        return { shipmentId: s.id, awb: s.awb, chargeableKg: billedKg, steps: 1, stepKg: billedKg, pricePerStepPaisa: quote.approvedAmountPaisa,
          taxBasisPoints: quote.approvedTaxBasisPoints, amountPaisa,
          insurancePaisa: quote.approvedInsurancePaisa ?? 0,
          extrasPaisa: (quote.approvedExtrasPaisa ?? 0) + surcharge,
          taxPaisa: Math.round(amountPaisa * quote.approvedTaxBasisPoints / 10000), pricingNote: quote.quoteNote };
      });
      const subtotalPaisa = lines.reduce((a, l) => a + l.amountPaisa, 0), taxPaisa = lines.reduce((a, l) => a + l.taxPaisa, 0);
      if (subtotalPaisa + taxPaisa > 2147483647) throw new Error("Invoice exceeds supported limit.");
      await tx.managedInvoice.create({ data: {
        number: `DRAFT-${randomBytes(8).toString("hex").toUpperCase()}`, customerId: d.customerId,
        subtotalPaisa, taxPaisa, totalPaisa: subtotalPaisa + taxPaisa, paymentDays: biz ? biz.paymentDays! : rate!.paymentDays,
        taxDetails: { billingFrom: d.from, billingTo: d.to, shipmentSnapshots: shipments.map(s => ({
          awb: s.awb, bookedDate: invoiceLocalDate(s.bookedAt), destination: s.destination,
          courierSurchargePaisa: getManagedCourierBill(s.billingReview)?.approvedSurchargePaisa ?? 0,
        })) },
        billTo: { name: customer.billingName, address: customer.billingAddress, gstin: customer.gstin, state: customer.billingState, email: customer.billingEmail, phone: customer.phone },
        seller: { name: "AN Logistics", subtitle: "a unit of AN Group" },
        lines: { create: lines.map((line, index) => {
          const snapshot = shipments[index].deliverySnapshot as Record<string, unknown> | null;
          const deliveryAddress = snapshot && typeof snapshot.address === "string"
            ? [snapshot.address, snapshot.city, snapshot.state, snapshot.pincode].filter(Boolean).join(", ") : null;
          return { ...line, deliveryAddress };
        }) },
      } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
    refresh(); return { ok: true, message: "Draft invoice created. Review before issuing." };
  } catch (error) { return result(error); }
}
async function issueManagedInvoice(invoiceId: string, form: FormData, signedQrDriveFileId: string | null) {
  const business = await getAccountingInvoiceBusiness();
  const candidate = await prisma.$transaction(async tx => {
    const invoice = await tx.managedInvoice.findUnique({ where: { id: invoiceId }, include: { lines: true } });
    if (!invoice || invoice.status !== "REVIEW" || form.get("verified") !== "yes") throw new Error("Verify the prepared invoice before issuing.");
    const details = invoice.taxDetails as Record<string, unknown> | null;
    if (!details) throw new Error("Invoice particulars are missing.");
    const seller = invoice.seller as Record<string, unknown>;
    if (!business.gstin || business.gstin.toUpperCase() !== String(seller.gstin ?? "").toUpperCase())
      throw new Error("Accounting seller does not match the prepared invoice.");
    const retry = details.issuePending === true;
    if (invoice.accountingSyncStarted && !retry) throw new Error("Accounting reconciliation is required before issuing.");
    if (retry) {
      const enteredIrn = String(form.get("irn") ?? "").trim().toLowerCase();
      if ((enteredIrn && enteredIrn !== details.irn) || signedQrDriveFileId) throw new Error("The pending invoice particulars are frozen. Retry with the original details.");
    } else {
      const irn = String(form.get("irn") ?? "").trim().toLowerCase();
      if ((details.eInvoice === "required" || irn) && !/^[a-f0-9]{64}$/.test(irn)) throw new Error("Enter a valid IRN.");
      if (details.eInvoice === "required" && !signedQrDriveFileId) throw new Error("Upload the signed QR obtained from the e-invoice portal.");
      const issuedAt = new Date(String(details.preparedAt));
      if (!Number.isFinite(issuedAt.getTime()) || invoiceLocalDate(issuedAt) !== invoiceLocalDate(new Date()) ||
          details.financialYear !== invoiceFinancialYear(issuedAt)) throw new Error("Void this preparation and prepare again for today's date.");
      const staged = await tx.managedInvoice.updateMany({ where: { id: invoiceId, status: "REVIEW", accountingSyncStarted: false },
        data: { accountingSyncStarted: true, taxDetails: { ...details, issuePending: true, irn: irn || null, signedQrDriveFileId } as Prisma.InputJsonValue } });
      if (!staged.count) throw new Error("Invoice changed. Reload before issuing.");
    }
    const issuedAt = new Date(String(details.preparedAt));
    if (!Number.isFinite(issuedAt.getTime())) throw new Error("Invalid prepared date.");
    return { ...invoice, status: "ISSUED", issuedAt, dueAt: new Date(issuedAt.getTime() + invoice.paymentDays * 86400000),
      taxDetails: { ...details, irn: retry ? details.irn : String(form.get("irn") ?? "").trim().toLowerCase() || null } as Prisma.JsonObject };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  try {
    // Accounting uses the stable invoice number as its idempotency key.
    if (candidate.issuedAt && invoiceLocalDate(candidate.issuedAt) !== invoiceLocalDate(new Date()))
      await recoverPendingAccountingLink(candidate);
    else await publishAnyPay(candidate, { pendingIssue: true });
  } catch {
    throw new Error("Accounting publication was not confirmed. The invoice remains in review. Retry the same invoice after checking Accounting.");
  }
  await prisma.$transaction(async tx => {
    const current = await tx.managedInvoice.findUnique({ where: { id: invoiceId } });
    if (!current || current.status !== "REVIEW" || !current.accountingInvoiceId) throw new Error("Accounting link requires reconciliation.");
    const details = current.taxDetails as Record<string, unknown>;
    const issued = await tx.managedInvoice.updateMany({ where: { id: invoiceId, status: "REVIEW", accountingSyncStarted: true, accountingInvoiceId: current.accountingInvoiceId },
      data: { status: "ISSUED", issuedAt: candidate.issuedAt, dueAt: candidate.dueAt,
        taxDetails: { ...details, issuePending: false } as Prisma.InputJsonValue } });
    if (!issued.count) throw new Error("Invoice changed. Reconcile Accounting before retrying.");
    await queueManagedEvent(tx, current.customerId, `invoice:${invoiceId}`, "INVOICE");
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  try { await syncAnyPay(invoiceId); } catch { /* Issued and linked; payment sync can be retried. */ }
}

export async function changeManagedInvoiceAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const d = z.object({ invoiceId: id, operation: z.enum(["PREPARE", "ISSUE", "VOID", "PAID", "DELETE", "REJECT_CLAIM"]), paymentRef: z.string().trim().max(120).optional() }).parse(Object.fromEntries(form));
    let signedQrDriveFileId: string | null = null;
    const qrFile = form.get("signedQr");
    if (d.operation === "ISSUE" && qrFile instanceof File && qrFile.size) {
      const invoice = await prisma.managedInvoice.findUnique({ where: { id: d.invoiceId }, select: { status: true } });
      if (invoice?.status !== "REVIEW") throw new Error("Invoice is not ready to issue.");
      if (qrFile.type !== "image/png" || qrFile.size > 150000) throw new Error("Upload the signed QR as a PNG under 150 KB.");
      const bytes = Buffer.from(await qrFile.arrayBuffer());
      if (!bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new Error("Invalid PNG file.");
      signedQrDriveFileId = await storeShipmentDocument("invoice-" + d.invoiceId + "-signed-qr.png", "image/png", Uint8Array.from(bytes).buffer);
    }
    if (d.operation === "ISSUE") {
      await issueManagedInvoice(d.invoiceId, form, signedQrDriveFileId);
      refresh(); return { ok: true, message: "Invoice issued and linked to Accounting." };
    }
    const business = d.operation === "PREPARE" ? await getAccountingInvoiceBusiness() : null;
    const accountingSeller = business ? { ...sellerInvoiceDetails(business), email: COMPANY_PROFILE.email, phone: COMPANY_PROFILE.phone,
      bankDetails: business.invoiceBankDetails ?? null } : null;
    await prisma.$transaction(async tx => {
      const invoice = await tx.managedInvoice.findUnique({ where: { id: d.invoiceId }, include: { customer: { include: { bizFlowConnection: true } } } });
      if (!invoice) throw new Error("Invoice not found.");
      if (d.operation === "REJECT_CLAIM" && invoice.status === "ISSUED" && invoice.paymentClaimRef) {
        if (form.get("confirmed") !== "yes") throw new Error("Confirm the reference could not be verified.");
        await tx.managedInvoice.update({ where: { id: invoice.id }, data: { paymentClaimRef: null, paymentClaimMethod: null, paymentClaimAt: null } });
        return;
      }
      if (d.operation === "DELETE" && invoice.status === "DRAFT") { await tx.managedInvoice.delete({ where: { id: invoice.id } }); return; }
      if (d.operation === "VOID" && invoice.status === "REVIEW" && !invoice.accountingSyncStarted && form.get("verified") === "yes") {
        const lines = await tx.managedInvoiceLine.findMany({ where: { invoiceId: invoice.id } });
        await tx.managedInvoice.update({ where: { id: invoice.id }, data: { status: "VOID",
          taxDetails: { ...(invoice.taxDetails as Record<string, unknown>), voidLines: lines } as Prisma.InputJsonValue } });
        await tx.managedInvoiceLine.deleteMany({ where: { invoiceId: invoice.id } }); return;
      }
      if (d.operation === "PREPARE" && invoice.status === "DRAFT") {
        const review = invoiceReviewSchema.parse(Object.fromEntries(form)), seller = accountingSeller!;
        const eInvoice = z.enum(["required", "not-required"]).parse(form.get("eInvoice") || "not-required");
        const buyer = invoice.billTo as Record<string, unknown>;
        const billingEmail = z.string().trim().email().max(254).parse(form.get("billingEmail"));
        if (!buyer.name || !buyer.address || (buyer.gstin && (!validGstin(String(buyer.gstin)) || String(buyer.gstin).slice(0, 2) !== review.billingStateCode)))
          throw new Error("Buyer billing details or GST state code do not match.");
        const lines = await tx.managedInvoiceLine.findMany({ where: { invoiceId: invoice.id } });
        for (const line of lines) {
          if (line.deliveryAddress) continue;
          const address = z.string().trim().min(10).max(500).parse(form.get(`delivery:${line.id}`));
          await tx.managedInvoiceLine.update({ where: { id: line.id }, data: { deliveryAddress: address } });
        }
        if (form.get("verified") !== "yes" || form.get("forwardCharge") !== "yes") throw new Error("Confirm invoice particulars and forward-charge treatment.");
        const reservation = await reserveAccountingInvoiceNumber(invoice.id, buyer.gstin ? String(buyer.gstin) : null, seller.gstin);
        const preparedAt = new Date(reservation.reservedAt);
        const fy = invoiceFinancialYear(preparedAt);
        if (reservation.financialYearLabel.slice(2) !== fy || invoiceFinancialYear(new Date()) !== fy)
          throw new Error("Accounting financial year differs or reservation has expired. Create a new draft.");
        const number = reservation.invoiceNumber;
        await tx.managedInvoice.update({ where: { id: invoice.id }, data: { number, status: "REVIEW", seller,
          billTo: { ...buyer, email: billingEmail, state: GST_STATES[review.billingStateCode], stateCode: review.billingStateCode } as Prisma.InputJsonValue,
          taxDetails: { ...(invoice.taxDetails as Record<string, Prisma.InputJsonValue> | null), ...review, eInvoice, reverseCharge: false, financialYear: fy, preparedAt: preparedAt.toISOString() } } });
        return;
      }
      if (d.operation === "PAID" && invoice.status === "ISSUED" && d.paymentRef) {
        if (invoice.accountingSyncStarted) throw new Error("Verify this payment in Accounting and sync ANy Pay instead.");
        const prepaid = await tx.managedInvoiceLine.count({ where: { invoiceId: invoice.id, bookingRequestId: { not: null } } });
        if ((invoice.customer.bizFlowConnection || prepaid) && form.get("bankVerified") !== "yes") throw new Error("Verify the full payment in the bank statement first.");
        const changed = await tx.managedInvoice.updateMany({ where: { id: invoice.id, status: "ISSUED", accountingSyncStarted: false }, data: { status: "PAID", paidAt: new Date(), paymentRef: d.paymentRef } });
        if (!changed.count) throw new Error("Invoice was already changed.");
        await queueManagedEvent(tx, invoice.customerId, `payment:${invoice.id}`, "PAYMENT");
        return;
      }
      throw new Error("Invalid invoice status or missing payment reference.");
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });
    refresh(); return { ok: true, message: "Invoice updated." };
  } catch (error) { return result(error); }
}

export async function manageAnyPayAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const invoiceId = id.parse(form.get("invoiceId"));
    if (form.get("operation") === "SYNC") {
      await syncAnyPay(invoiceId);
    } else {
      if (form.get("verified") !== "yes") throw new Error("Confirm the seller business.");
      const started = await prisma.managedInvoice.updateMany({ where: { id: invoiceId, status: "ISSUED", paymentClaimRef: null },
        data: { accountingSyncStarted: true } });
      if (!started.count) throw new Error("Invoice is not available for ANy Pay.");
      const invoice = await prisma.managedInvoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lines: true } });
      await publishAnyPay(invoice);
      await syncAnyPay(invoiceId);
    }
    refresh(); return { ok: true, message: "ANy Pay updated." };
  } catch (error) { return result(error); }
}
