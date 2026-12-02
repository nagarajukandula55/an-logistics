import crypto from "crypto";
import type { Order, OrderStatusEvent } from "@prisma/client";
import { TelegramNotificationEvent } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { escapeTelegramHtml, notifyCustomerTelegram, notifyOpsTelegram, notifyTenantTelegram } from "@/lib/telegram";

// Pushes an order status change to the owning tenant: their registered
// webhook (Tenant.webhookUrl, HMAC-signed with Tenant.webhookSecret) and/or
// their connected Telegram group (Tenant.telegramEnabled) — a client can
// use either, both, or neither; each is independently best-effort and
// doesn't block the other. A failed webhook delivery doesn't roll back the
// status change, since the tenant can always poll
// GET /api/v1/shipments/:trackingCode to reconcile.
export async function notifyTenantOnStatusChange(order: Order, event: OrderStatusEvent) {
  if (!order.tenantId) return;
  const tenant = await prisma.tenant.findUnique({ where: { id: order.tenantId } });
  if (!tenant) return;

  const statusText = event.status.replace(/_/g, " ").toLowerCase();
  const telegramLines = [`<b>${escapeTelegramHtml(order.trackingCode)}</b> is now ${escapeTelegramHtml(statusText)}.`];
  if (event.note) telegramLines.push(escapeTelegramHtml(event.note));
  await notifyTenantTelegram(tenant.id, telegramLines.join("\n"));

  if (!tenant.webhookUrl || !tenant.webhookSecret) return;

  const payload = JSON.stringify({
    trackingCode: order.trackingCode,
    externalOrderId: order.id,
    status: event.status,
    note: event.note,
    providerRef: order.providerRef,
    timestamp: event.createdAt,
  });
  const signature = crypto.createHmac("sha256", tenant.webhookSecret).update(payload).digest("hex");

  let lastFailure = "No response";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(tenant.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-AN-Logistics-Signature": signature },
        body: payload,
      });
      if (res.ok) return;
      lastFailure = `HTTP ${res.status}`;
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : "Request failed";
    }
  }
  console.error(`[notifications] tenant webhook delivery failed for shipment ${order.trackingCode}: ${lastFailure}`);
}

/**
 * Notifies the order's Customer over Telegram, if they've linked one (see
 * src/app/api/telegram/webhook/route.ts). Call this alongside
 * notifyTenantOnStatusChange at every status-change site — same
 * best-effort, non-blocking contract (always .catch(() => {})'d by callers).
 */
export async function notifyCustomerOnStatusChange(order: Order, event: OrderStatusEvent) {
  const statusText = event.status.replace(/_/g, " ").toLowerCase();
  const lines = [`<b>${escapeTelegramHtml(order.trackingCode)}</b> is now ${escapeTelegramHtml(statusText)}.`];
  if (event.note) lines.push(escapeTelegramHtml(event.note));
  await notifyCustomerTelegram(order.customerId, lines.join("\n"));
}

/**
 * Posts an order status change to the ops Telegram group configured for
 * ORDER_STATUS_CHANGE (Settings -> Telegram notifications), if any. Same
 * call-alongside-the-others contract as notifyCustomerOnStatusChange.
 */
export async function notifyOpsOnStatusChange(order: Order, event: OrderStatusEvent) {
  const statusText = event.status.replace(/_/g, " ").toLowerCase();
  const customer = await prisma.customer.findUnique({ where: { id: order.customerId }, select: { name: true } });
  const lines = [
    `<b>${escapeTelegramHtml(order.trackingCode)}</b> is now ${escapeTelegramHtml(statusText)}.`,
    `Customer: ${escapeTelegramHtml(customer?.name || "Unknown")}`,
    `Booking state: ${order.bookingState}`,
    `Pickup: ${order.pickupPincode || "Not supplied"} → Delivery: ${order.deliveryPincode || "Not supplied"}`,
    `Agreed charge: ${order.chargedAmount == null ? "Pending agreed-rate resolution" : `Rs. ${order.chargedAmount.toFixed(2)}`}`,
  ];
  lines.splice(4, 0, `Pickup address: ${escapeTelegramHtml(order.pickupAddress)}`, `Delivery address: ${escapeTelegramHtml(order.deliveryAddress)}`, `Package: ${escapeTelegramHtml(order.packageDescription || "Not supplied")} | Weight: ${order.weightKg == null ? "Not supplied" : `${order.weightKg} kg`}`);
  if (order.providerRef) lines.push(`Courier docket: ${escapeTelegramHtml(order.providerRef)}`);
  if (event.note) lines.push(escapeTelegramHtml(event.note));
  await notifyOpsTelegram(TelegramNotificationEvent.ORDER_STATUS_CHANGE, lines.join("\n"));
}

/** Await all configured shipment notification channels before returning from
 * a serverless request. Delivery failures remain non-fatal to the shipment
 * mutation, but are recorded so they are visible in production logs. */
export async function dispatchOrderStatusNotifications(order: Order, event: OrderStatusEvent) {
  const results = await Promise.allSettled([
    notifyTenantOnStatusChange(order, event),
    notifyCustomerOnStatusChange(order, event),
    notifyOpsOnStatusChange(order, event),
  ]);
  for (const [index, result] of results.entries()) {
    if (result.status === "rejected") {
      console.error(`[notifications] shipment ${order.trackingCode} channel ${index + 1} failed:`, result.reason);
    }
  }
}
