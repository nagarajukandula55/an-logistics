import "server-only";
import type { ManagedInvoice, ManagedInvoiceLine } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { rupeesToPaise as paise, validCheckoutUrl } from "@/lib/any-pay-validation";
import { GST_STATES } from "@/lib/gst-state-codes";
import { queueManagedEvent } from "@/lib/managed-notifications";

function config() {
  const key = process.env.AN_ACCOUNTING_API_KEY?.trim();
  const businessId = process.env.AN_ACCOUNTING_BUSINESS_ID?.trim();
  let origin: string;
  try {
    const url = new URL(process.env.AN_ACCOUNTING_URL || "");
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error();
    origin = url.origin;
  } catch { throw new Error("Accounting URL is not configured."); }
  if (!key || !businessId) throw new Error("Accounting API key and business ID are required.");
  return { key, businessId, origin };
}

async function call(path: string, body?: unknown) {
  const { key, origin } = config();
  const res = await fetch(new URL(path, origin), { method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Accounting request failed (${res.status}). Check the business, UPI setup and invoice totals.`);
  return res.json() as Promise<unknown>;
}

const identity = z.object({ id: z.string(), gstin: z.string().nullable(), state: z.string(), anyPayConfigured: z.boolean() });
const invoiceBusiness = identity.extend({ name: z.string(), legalName: z.string().nullable(), addressLine1: z.string().nullable(),
  addressLine2: z.string().nullable(), city: z.string().nullable(), pincode: z.string().nullable(),
  invoiceBankDetails: z.object({ bankName: z.string(), accountHolderName: z.string().nullable(), accountNumber: z.string(), ifsc: z.string().nullable() }).nullable().optional() });
export async function getAccountingInvoiceBusiness() {
  const { businessId } = config();
  const business = invoiceBusiness.parse(await call("/api/external/business"));
  if (business.id !== businessId) throw new Error("Accounting API key does not match the configured seller business.");
  return business;
}
const reservationSchema = z.object({ businessId: z.string(), gstin: z.string(), invoiceNumber: z.string().min(1),
  financialYearLabel: z.string(), reservedAt: z.string().datetime() });
export async function reserveAccountingInvoiceNumber(invoiceId: string, customerGstin: string | null, sellerGstin: string) {
  const { businessId } = config();
  const reservation = reservationSchema.parse(await call("/api/external/invoice-number", {
    source: "an-logistics", requestId: invoiceId, customerGstin: customerGstin?.toUpperCase() || null,
  }));
  if (reservation.businessId !== businessId || reservation.gstin.toUpperCase() !== sellerGstin.toUpperCase())
    throw new Error("Accounting reservation belongs to a different seller.");
  return reservation;
}
const checkout = z.object({ invoiceId: z.string().regex(/^[A-Za-z0-9_-]+$/), invoiceNumber: z.string(),
  grandTotal: z.string(), checkoutUrl: z.string().optional(), status: z.string() });
const status = z.object({ invoiceId: z.string(), invoiceNumber: z.string(), grandTotal: z.string(), status: z.string(),
  payments: z.array(z.object({ amount: z.string(), reference: z.string().nullable(), method: z.string() })) });
const fields = (v: unknown) => v && typeof v === "object" ? v as Record<string, unknown> : {};

export async function publishAnyPay(invoice: ManagedInvoice & { lines: ManagedInvoiceLine[] }, options?: { pendingIssue: boolean }) {
  if (invoice.status !== "ISSUED" || invoice.paymentClaimRef) throw new Error("Only an issued invoice without a payment claim can be linked.");
  const { businessId, origin } = config();
  const business = identity.parse(await call("/api/external/business"));
  const seller = fields(invoice.seller), buyer = fields(invoice.billTo);
  const details = fields(invoice.taxDetails);
  const billingState = GST_STATES[String(details.billingStateCode ?? "")];
  if (details.billingStateCode !== details.placeOfSupplyCode) throw new Error("Accounting checkout requires the buyer state and place of supply to match. Contact Accounts for this invoice.");
  if (business.id !== businessId || !business.gstin || business.gstin.toUpperCase() !== String(seller.gstin ?? "").toUpperCase())
    throw new Error("Accounting business does not match the invoice seller GSTIN.");
  if (business.state.trim().toLowerCase() !== GST_STATES[String(seller.stateCode ?? "")]?.toLowerCase())
    throw new Error("Accounting business state must match the seller GSTIN state.");
  if (!invoice.issuedAt || !invoice.dueAt || !billingState || !buyer.name || !buyer.address || invoice.totalPaisa <= 0)
    throw new Error("Invoice dates, buyer billing details and state are required.");
  const result = checkout.parse(await call("/api/external/sales", {
    externalOrderId: `an-logistics:${invoice.number}`, externalSource: "an-logistics", logisticsInvoiceNumber: invoice.number,
    expectedTotalPaisa: invoice.totalPaisa, issuedAt: invoice.issuedAt.toISOString(), dueAt: invoice.dueAt.toISOString(),
    ...(typeof details.irn === "string" ? { logisticsIrn: details.irn } : {}),
    customer: { name: String(buyer.name), billingAddress: String(buyer.address), state: billingState, ...(buyer.gstin ? { gstin: String(buyer.gstin) } : {}) },
    lines: invoice.lines.map(l => ({ description: `Logistics ${l.bookingRequestId ? "request" : "AWB"} ${l.awb}`, quantity: 1, rate: l.amountPaisa / 100,
      gstRatePercent: l.taxBasisPoints / 100, hsnCode: String(details.sacCode), priceMode: "EXCLUSIVE" })), checkoutRequested: business.anyPayConfigured,
  }));
  if (result.invoiceNumber !== invoice.number || paise(result.grandTotal) !== invoice.totalPaisa)
    throw new Error("Accounting invoice does not match the logistics invoice.");
  if (result.checkoutUrl && !validCheckoutUrl(result.checkoutUrl, origin, result.invoiceId)) throw new Error("Invalid ANy Pay checkout link.");
  const linked = await prisma.managedInvoice.updateMany({ where: { id: invoice.id, status: options?.pendingIssue ? "REVIEW" : "ISSUED",
    ...(options?.pendingIssue ? { accountingSyncStarted: true } : {}), paymentClaimRef: null,
    OR: [{ accountingInvoiceId: null }, { accountingInvoiceId: result.invoiceId }] },
    data: { accountingInvoiceId: result.invoiceId, accountingCheckoutUrl: result.checkoutUrl ?? null } });
  if (!linked.count) throw new Error("Invoice changed while linking. Reconcile with Accounting.");
}

export async function syncAnyPay(invoiceId: string) {
  const invoice = await prisma.managedInvoice.findUnique({ where: { id: invoiceId } });
  if (!invoice?.accountingInvoiceId || invoice.status !== "ISSUED") return;
  const { businessId } = config();
  const business = identity.parse(await call("/api/external/business"));
  if (business.id !== businessId || business.gstin?.toUpperCase() !== String(fields(invoice.seller).gstin ?? "").toUpperCase())
    throw new Error("Accounting business does not match this invoice.");
  const result = status.parse(await call(`/api/external/sales/status?externalOrderId=${encodeURIComponent(`an-logistics:${invoice.number}`)}`));
  if (result.invoiceId !== invoice.accountingInvoiceId || result.invoiceNumber !== invoice.number || paise(result.grandTotal) !== invoice.totalPaisa)
    throw new Error("Accounting invoice does not match this invoice.");
  await prisma.managedInvoice.updateMany({ where: { id: invoice.id, accountingInvoiceId: result.invoiceId }, data: { accountingCheckedAt: new Date() } });
  if (result.status !== "PAID") return;
  const sum = result.payments.reduce((a, p) => a + paise(p.amount), 0);
  if (sum !== invoice.totalPaisa || !result.payments.length) throw new Error("Accounting payment total requires review.");
  await prisma.$transaction(async tx => {
    const changed = await tx.managedInvoice.updateMany({ where: { id: invoice.id, status: "ISSUED", accountingInvoiceId: result.invoiceId },
      data: { status: "PAID", paidAt: new Date(), paymentRef: result.payments.map(p => p.reference || "Accounting verified").join(", ") } });
    if (changed.count) await queueManagedEvent(tx, invoice.customerId, `payment:${invoice.id}`, "PAYMENT");
  });
}

// A delayed retry must only recover an existing invoice. It must never create
// a newly backdated Accounting invoice after the prepared date has passed.
export async function recoverPendingAccountingLink(invoice: ManagedInvoice) {
  const { businessId } = config();
  const business = identity.parse(await call("/api/external/business"));
  if (business.id !== businessId || !business.gstin || business.gstin.toUpperCase() !== String(fields(invoice.seller).gstin ?? "").toUpperCase())
    throw new Error("Accounting seller mismatch.");
  const existing = status.parse(await call(`/api/external/sales/status?externalOrderId=${encodeURIComponent(`an-logistics:${invoice.number}`)}`));
  if (existing.invoiceNumber !== invoice.number || paise(existing.grandTotal) !== invoice.totalPaisa || !["SENT", "OVERDUE", "PAID"].includes(existing.status))
    throw new Error("The existing Accounting invoice needs reconciliation.");
  const linked = await prisma.managedInvoice.updateMany({ where: { id: invoice.id, status: "REVIEW", accountingSyncStarted: true,
    OR: [{ accountingInvoiceId: null }, { accountingInvoiceId: existing.invoiceId }] }, data: { accountingInvoiceId: existing.invoiceId } });
  if (!linked.count) throw new Error("Invoice changed during reconciliation.");
}
