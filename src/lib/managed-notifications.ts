import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getEmailConfig, getTelegramConfig } from "@/lib/integration-settings";
import { sendEmailWithResult } from "@/lib/email";
import { sendRawTelegramMessage } from "@/lib/telegram";
import { managedPublicUrl } from "@/lib/managed-notification-utils";

type Event = "REQUESTED" | "CONFIRMED" | "DOCUMENT" | "TRACKING" | "INVOICE";
const messages: Record<Event, string> = {
  REQUESTED: "A booking request was received.",
  CONFIRMED: "Your booking has been confirmed.",
  DOCUMENT: "A shipment document is available.",
  TRACKING: "A shipment tracking update is available.",
  INVOICE: "An invoice is available.",
};
export async function queueManagedEvent(tx: Prisma.TransactionClient, customerId: string, key: string, event: Event) {
  const channels = event === "REQUESTED"
    ? [{ channel: "TELEGRAM", audience: "OPS" }]
    : [{ channel: "EMAIL", audience: "CUSTOMER" }, { channel: "TELEGRAM", audience: "CUSTOMER" }];
  await tx.managedNotification.createMany({
    data: channels.map(c => ({ customerId, eventKey: key, ...c, message: messages[event] })),
    skipDuplicates: true,
  });
}

// A claimed message is never automatically retried after an ambiguous provider response.
export async function dispatchManagedNotifications(limit = 25) {
  const origin = managedPublicUrl();
  if (!origin) throw new Error("Configure a valid HTTPS MANAGED_PUBLIC_URL first.");
  const pending = await prisma.managedNotification.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: Math.min(limit, 100), include: { customer: { include: { managedTelegram: true } } } });
  let sent = 0, skipped = 0;
  for (const item of pending) {
    const claimed = await prisma.managedNotification.updateMany({ where: { id: item.id, status: "PENDING" }, data: { status: "SENDING", claimedAt: new Date(), attempts: { increment: 1 } } });
    if (!claimed.count) continue;
    let status = "FAILED", lastError: string | null = null;
    try {
      if (!item.customer.isActive || !item.customer.managedOperations) lastError = "Customer is inactive.";
      else if (item.channel === "EMAIL" && item.audience === "CUSTOMER") {
        const to = item.customer.billingEmail || item.customer.email;
        const config = await getEmailConfig();
        if (!to || !config.resendApiKey || !config.emailFrom) lastError = "Customer email or email provider is not configured.";
        else {
          const result = await sendEmailWithResult({ to, subject: "AN Logistics portal update", html: `<p>${item.message}</p><p><a href="${origin}/portal/managed">Open customer portal</a></p>`, idempotencyKey: `managed-${item.id}` });
          if (result.ok) status = "SENT";
          else { status = /unconfirmed|HTTP 5\d\d/i.test(result.error) ? "UNCERTAIN" : "FAILED"; lastError = result.error; }
        }
      } else if (item.channel === "TELEGRAM") {
        const config = await getTelegramConfig();
        const chat = item.audience === "OPS" ? config.opsGroupChatId : item.customer.managedTelegram?.chatId;
        if (!config.botToken || !chat) lastError = "Telegram bot or destination is not configured.";
        else {
          const path = item.audience === "OPS" ? `/client-operations?customer=${encodeURIComponent(item.customerId)}` : "/portal/managed";
          const ok = await sendRawTelegramMessage(chat, `${item.message}\n${origin}${path}`);
          status = ok ? "SENT" : "UNCERTAIN";
          if (!ok) lastError = "Telegram delivery unconfirmed. Check the chat before retrying.";
        }
      } else lastError = "Unsupported notification destination.";
    } catch { status = "UNCERTAIN"; lastError = "Delivery could not be confirmed. Check the provider before retrying."; }
    await prisma.managedNotification.update({ where: { id: item.id }, data: { status, lastError, ...(status === "SENT" ? { sentAt: new Date() } : {}) } });
    if (status === "SENT") sent++; else skipped++;
  }
  return { sent, skipped };
}
