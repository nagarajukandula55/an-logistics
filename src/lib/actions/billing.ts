"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireTenantSession } from "@/lib/tenant";
import { InvoiceStatus, OrderStatus, SettlementStatus, TelegramNotificationEvent } from "@prisma/client";
import { syncInvoiceToAccounting, syncSettlementToAccounting } from "@/lib/accounting-sync";
import { escapeTelegramHtml, notifyOpsTelegram } from "@/lib/telegram";
import { parseBillingPeriod, isCompleteFortnight } from "@/lib/billing-period";
import { getCourierBillingReview } from "@/lib/courier-billing-review";

export type ActionState = { ok: boolean; error?: string };

async function requireAdmin() {
  const { session } = await requireTenantSession();
  if (session.user.role !== "ADMIN") throw new Error("Only admins can manage billing");
  return session;
}

function periodInvoiceNumber(prefix: string, existingCount: number) {
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(existingCount + 1).padStart(4, "0")}`;
}

// ---------- Invoices (us billing a CLIENT tenant) ----------

const generateInvoiceSchema = z.object({
  tenantId: z.string().min(1),
  periodStart: z.string().optional().default(""),
  periodEnd: z.string().optional().default(""),
});

/**
 * Bills a tenant for platform usage over a period: one line item per
 * DELIVERED order in range with a non-null platformFeeAmount. Orders
 * already claimed by a prior invoice (via InvoiceLineItem.orderId) are
 * excluded so re-running generation for an overlapping period doesn't
 * double-bill.
 */
export async function generateInvoiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();

  const parsed = generateInvoiceSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const { tenantId, periodStart, periodEnd } = parsed.data;

  const period = parseBillingPeriod(periodStart, periodEnd);
  if (!period) return { ok: false, error: "Choose a valid start and end date" };
  const { from, to } = period;

  const alreadyInvoicedOrderIds = (
    await prisma.invoiceLineItem.findMany({ where: { orderId: { not: null } }, select: { orderId: true } })
  ).map((l) => l.orderId!);

  const orders = await prisma.order.findMany({
    where: {
      tenantId,
      status: OrderStatus.DELIVERED,
      platformFeeAmount: { not: null },
      createdAt: { gte: from, lte: to },
      id: { notIn: alreadyInvoicedOrderIds },
    },
    orderBy: { createdAt: "asc" },
  });

  if (orders.length === 0) {
    return { ok: false, error: "No unbilled delivered orders with a platform fee in this period" };
  }

  const subtotal = orders.reduce((sum, o) => sum + (o.platformFeeAmount ?? 0), 0);
  const existingCount = await prisma.invoice.count({ where: { tenantId } });

  const invoice = await prisma.invoice.create({
    data: {
      invoiceNumber: periodInvoiceNumber("INV", existingCount),
      tenantId,
      periodStart: from,
      periodEnd: to,
      status: InvoiceStatus.DRAFT,
      subtotal,
      totalAmount: subtotal,
      lineItems: {
        create: orders.map((o) => ({
          orderId: o.id,
          description: `Platform fee — order ${o.trackingCode}`,
          quantity: 1,
          unitPrice: o.platformFeeAmount!,
          amount: o.platformFeeAmount!,
        })),
      },
    },
  });

  await notifyOpsTelegram(TelegramNotificationEvent.AGENT_ALERT, `<b>Platform invoice created</b>\n${invoice.invoiceNumber}\nTenant: ${tenantId}\nAmount: Rs. ${invoice.totalAmount.toFixed(2)}`).catch((error) => console.error("[notifications] platform invoice alert failed:", error));

  revalidatePath("/billing/invoices");
  return { ok: true };
}

const generateCustomerInvoiceSchema = z.object({
  customerId: z.string().min(1),
  periodStart: z.string().min(1),
  periodEnd: z.string().min(1),
  billingMode: z.enum(["PER_SHIPMENT", "FORTNIGHTLY", "MONTHLY"]).default("MONTHLY"),
  orderId: z.string().optional(),
});

/** Creates the invoice the customer/reseller sees. For resellers this uses
 * customerPrice (the agreed wholesale price plus their configured margin);
 * our wallet settlement remains recorded separately at agreedPriceAmount. */
export async function generateCustomerInvoiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = generateCustomerInvoiceSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  if (parsed.data.billingMode !== "PER_SHIPMENT" && (!parsed.data.periodStart || !parsed.data.periodEnd)) return { ok: false, error: "Choose the billing period" };
  const period = parseBillingPeriod(parsed.data.periodStart || new Date().toISOString(), parsed.data.periodEnd || parsed.data.periodStart || new Date().toISOString());
  if (!period) return { ok: false, error: "Choose a valid start and end date" };
  const { from, to } = period;
  const customer = await prisma.customer.findUnique({ where: { id: parsed.data.customerId }, select: { tenantId: true, name: true, paymentTermsDays: true, billingCycle: true, taxRatePercent: true } });
  if (!customer?.tenantId) return { ok: false, error: "Customer is not attached to a tenant" };
  const signedAgreement = await prisma.agreement.findFirst({ where: { customerId: parsed.data.customerId, status: "SIGNED", sellRateCardId: { not: null }, OR: [{ renewalDate: null }, { renewalDate: { gt: new Date() } }] }, select: { id: true } });
  if ((signedAgreement || customer.billingCycle === "FORTNIGHTLY") && (parsed.data.billingMode !== "FORTNIGHTLY" || !isCompleteFortnight(parsed.data.periodStart, parsed.data.periodEnd))) return { ok: false, error: "Fortnightly commercial accounts must be invoiced for a complete fortnight: 1-15 or 16-month end." };
  const invoiced = (await prisma.invoiceLineItem.findMany({ where: { order: { customerId: parsed.data.customerId }, invoice: { customerId: parsed.data.customerId } }, select: { orderId: true } })).map((line) => line.orderId).filter(Boolean) as string[];
  if (parsed.data.billingMode === "PER_SHIPMENT" && parsed.data.orderId && invoiced.includes(parsed.data.orderId)) return { ok: false, error: "That shipment has already been invoiced" };
  const orders = parsed.data.billingMode === "PER_SHIPMENT"
    ? await prisma.order.findMany({ where: { id: parsed.data.orderId || "", customerId: parsed.data.customerId, status: OrderStatus.DELIVERED, chargedAmount: { not: null } } })
    : await prisma.order.findMany({ where: { customerId: parsed.data.customerId, status: OrderStatus.DELIVERED, createdAt: { gte: from, lte: to }, id: { notIn: invoiced } }, orderBy: { createdAt: "asc" } });
  if (parsed.data.billingMode === "PER_SHIPMENT" && !parsed.data.orderId) return { ok: false, error: "Select the shipment to invoice" };
  if (!orders.length) return { ok: false, error: "No unbilled delivered orders for this account" };
  const pending = orders.find(order => order.courierPartnerId && parsed.data.billingMode !== "PER_SHIPMENT" && getCourierBillingReview(order.shipmentDetails)?.status !== "APPROVED");
  if (pending) return { ok: false, error: `Review and approve the courier bill for ${pending.trackingCode} before raising this invoice.` };
  const amountFor = (order: typeof orders[number]) => {
    const review = getCourierBillingReview(order.shipmentDetails);
    return review?.status === "APPROVED" && review.approvedCustomerAmount != null ? review.approvedCustomerAmount : order.chargedAmount ?? 0;
  };
  const subtotal = orders.reduce((sum, order) => sum + amountFor(order), 0);
  const taxAmount = orders.reduce((sum, order) => sum + Math.round(amountFor(order) * (customer.taxRatePercent / 100) * 100) / 100, 0);
  const count = await prisma.invoice.count({ where: { customerId: parsed.data.customerId } });
  const issuedAt = new Date();
  const dueAt = new Date(issuedAt);
  dueAt.setDate(dueAt.getDate() + (customer.paymentTermsDays || 0));
  const customerInvoiceNumber = periodInvoiceNumber("CINV", count);
  await prisma.invoice.create({ data: { invoiceNumber: periodInvoiceNumber("CINV", count), tenantId: customer.tenantId, customerId: parsed.data.customerId, periodStart: parsed.data.billingMode === "PER_SHIPMENT" ? orders[0].createdAt : from, periodEnd: parsed.data.billingMode === "PER_SHIPMENT" ? orders[0].createdAt : to, status: InvoiceStatus.SENT, subtotal, taxAmount, totalAmount: subtotal + taxAmount, issuedAt, dueAt, notes: `AN Logistics B2B invoice · ${parsed.data.billingMode.replace("_", " ").toLowerCase()} billing`, lineItems: { create: orders.map((order) => ({ orderId: order.id, description: `AN Logistics shipment ${order.trackingCode}${getCourierBillingReview(order.shipmentDetails)?.status === "APPROVED" ? ` · courier billed ${getCourierBillingReview(order.shipmentDetails)?.billedWeightKg} kg` : ""}`, quantity: 1, unitPrice: amountFor(order), amount: amountFor(order) })) } } });
  await notifyOpsTelegram(TelegramNotificationEvent.AGENT_ALERT, `<b>Customer invoice issued</b>\n${customerInvoiceNumber}\nCustomer: ${escapeTelegramHtml(customer.name)}\nAmount: Rs. ${(subtotal + taxAmount).toFixed(2)}\nStatus: SENT`).catch((error) => console.error("[notifications] customer invoice alert failed:", error));
  revalidatePath("/billing/invoices");
  return { ok: true };
}

const invoiceStatusSchema = z.object({ invoiceId: z.string().min(1), status: z.nativeEnum(InvoiceStatus) });

export async function updateInvoiceStatusAction(formData: FormData) {
  await requireAdmin();
  const parsed = invoiceStatusSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");

  const { invoiceId, status } = parsed.data;
  await prisma.invoice.update({
    where: { id: invoiceId },
    data: {
      status,
      issuedAt: status === InvoiceStatus.SENT ? new Date() : undefined,
      paidAt: status === InvoiceStatus.PAID ? new Date() : undefined,
    },
  });
  revalidatePath(`/billing/invoices/${invoiceId}`);
  revalidatePath("/billing/invoices");
  await notifyOpsTelegram(TelegramNotificationEvent.AGENT_ALERT, `<b>Invoice status changed</b>\nInvoice: ${invoiceId}\nStatus: ${status}`).catch((error) => console.error("[notifications] invoice status alert failed:", error));

  if (status === InvoiceStatus.PAID) {
    // Fire-and-forget: this app's own PAID transition already committed
    // above, so a sync failure here shouldn't undo it or block the caller.
    void syncInvoiceToAccounting(invoiceId);
  }
}

// ---------- Settlements (us reconciling payouts with a CourierPartner) ----------

const generateSettlementSchema = z.object({
  courierPartnerId: z.string().min(1),
  periodStart: z.string().min(1),
  periodEnd: z.string().min(1),
});

export async function generateSettlementAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();

  const parsed = generateSettlementSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const { courierPartnerId, periodStart, periodEnd } = parsed.data;

  const period = parseBillingPeriod(periodStart, periodEnd);
  if (!period) return { ok: false, error: "Choose a valid start and end date" };
  const { from, to } = period;

  const alreadySettledOrderIds = (
    await prisma.settlementLineItem.findMany({ select: { orderId: true } })
  ).map((l) => l.orderId);

  const orders = await prisma.order.findMany({
    where: {
      courierPartnerId,
      status: OrderStatus.DELIVERED,
      createdAt: { gte: from, lte: to },
      id: { notIn: alreadySettledOrderIds },
    },
    orderBy: { createdAt: "asc" },
  });

  if (orders.length === 0) {
    return { ok: false, error: "No unsettled delivered orders for this partner in this period" };
  }

  const partner = await prisma.courierPartner.findUnique({ where: { id: courierPartnerId } });
  if (!partner) return { ok: false, error: "Courier partner not found" };

  // Gross payout is what the courier is owed (codAmount minus our platform
  // fee, or codAmount itself if no fee was computed); commission deducted
  // is the sum of platform fees already taken on these orders.
  let grossPayoutAmount = 0;
  let commissionDeducted = 0;
  const lineItems = orders.map((o) => {
    const fee = o.platformFeeAmount ?? 0;
    const payout = Math.max((o.codAmount ?? 0) - fee, 0);
    grossPayoutAmount += payout;
    commissionDeducted += fee;
    return { orderId: o.id, payoutAmount: payout, commissionAmount: fee };
  });

  const existingCount = await prisma.settlement.count({ where: { courierPartnerId } });

  await prisma.settlement.create({
    data: {
      settlementNumber: periodInvoiceNumber("SET", existingCount),
      courierPartnerId,
      tenantId: partner.tenantId,
      periodStart: from,
      periodEnd: to,
      status: SettlementStatus.DRAFT,
      grossPayoutAmount,
      commissionDeducted,
      netAmount: grossPayoutAmount,
      lineItems: { create: lineItems },
    },
  });

  revalidatePath("/billing/settlements");
  await notifyOpsTelegram(TelegramNotificationEvent.AGENT_ALERT, `<b>Courier settlement prepared</b>\n${periodInvoiceNumber("SET", existingCount)}\nCourier: ${escapeTelegramHtml(partner.name)}\nNet amount: Rs. ${grossPayoutAmount.toFixed(2)}\nStatus: DRAFT`).catch((error) => console.error("[notifications] settlement prepared alert failed:", error));
  return { ok: true };
}

const settlementStatusSchema = z.object({ settlementId: z.string().min(1), status: z.nativeEnum(SettlementStatus) });

export async function updateSettlementStatusAction(formData: FormData) {
  await requireAdmin();
  const parsed = settlementStatusSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");

  const { settlementId, status } = parsed.data;
  await prisma.settlement.update({
    where: { id: settlementId },
    data: { status, paidAt: status === SettlementStatus.PAID ? new Date() : undefined },
  });
  revalidatePath(`/billing/settlements/${settlementId}`);
  revalidatePath("/billing/settlements");
  await notifyOpsTelegram(TelegramNotificationEvent.AGENT_ALERT, `<b>Settlement status changed</b>\nSettlement: ${settlementId}\nStatus: ${status}`).catch((error) => console.error("[notifications] settlement status alert failed:", error));

  if (status === SettlementStatus.PAID) {
    void syncSettlementToAccounting(settlementId);
  }
}
