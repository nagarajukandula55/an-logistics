import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getEmailConfig, getTelegramConfig } from "@/lib/integration-settings";
import { sendEmailWithResult } from "@/lib/email";
import { sendRawTelegramMessage, sendTelegramDocumentBytes } from "@/lib/telegram";
import { managedPublicUrl } from "@/lib/managed-notification-utils";
import { escapeNotificationHtml, managedNotificationContent } from "@/lib/managed-notification-content";

type Event = "REQUESTED" | "CONFIRMED" | "QUOTE" | "DOCUMENT" | "TRACKING" | "INVOICE";
const messages: Record<Event, string> = {
  REQUESTED: "A booking request was received.",
  CONFIRMED: "Your booking has been confirmed.",
  QUOTE: "Your shipment price has been approved.",
  DOCUMENT: "A shipment document is available.",
  TRACKING: "A shipment tracking update is available.",
  INVOICE: "An invoice is available.",
};
export async function queueManagedEvent(tx: Prisma.TransactionClient, customerId: string, key: string, event: Event, message = messages[event]) {
  const channels = event === "REQUESTED"
    ? [{ channel: "TELEGRAM", audience: "OPS" }, { channel: "EMAIL", audience: "OPS" }]
    : [{ channel: "EMAIL", audience: "CUSTOMER" }, { channel: "TELEGRAM", audience: "CUSTOMER" }];
  await tx.managedNotification.createMany({
    data: channels.map(c => ({ customerId, eventKey: key, ...c, message })),
    skipDuplicates: true,
  });
}

// A claimed message is never automatically retried after an ambiguous provider response.
export async function dispatchManagedNotifications(limit = 25, notificationId?: string) {
  const origin = managedPublicUrl();
  if (!origin) throw new Error("Configure a valid HTTPS MANAGED_PUBLIC_URL first.");
  const pending = await prisma.managedNotification.findMany({ where: { status: "PENDING", ...(notificationId ? { id: notificationId } : {}) }, orderBy: { createdAt: "asc" }, take: Math.min(limit, 100), include: { customer: { include: { managedTelegram: true } } } });
  let sent = 0, skipped = 0;
  for (const item of pending) {
    const claimed = await prisma.managedNotification.updateMany({ where: { id: item.id, status: "PENDING" }, data: { status: "SENDING", claimedAt: new Date(), attempts: { increment: 1 } } });
    if (!claimed.count) continue;
    let status = "FAILED", lastError: string | null = null;
    try {
      const content = await managedNotificationContent(item, origin);
      const attachmentId = item.eventKey.startsWith("document-attachment:") ? item.eventKey.split(":")[1] : null;
      const attachment = attachmentId ? await prisma.managedShipmentDocument.findFirst({ where: { id: attachmentId, shipment: { customerId: item.customerId } }, select: { name: true, mimeType: true, bytes: true } }) : null;
      if (!item.customer.isActive || !item.customer.managedOperations) lastError = "Customer is inactive.";
      else if (attachmentId && !attachment) lastError = "Document not found for this customer.";
      else if (item.channel === "EMAIL" && ["CUSTOMER", "OPS"].includes(item.audience)) {
        const to = item.audience === "OPS" ? process.env.MANAGED_OPS_EMAIL || process.env.AGREEMENTS_NOTIFY_EMAIL : item.customer.email || item.customer.billingEmail;
        const config = await getEmailConfig();
        if (!to || !config.resendApiKey || !config.emailFrom) lastError = "Customer email or email provider is not configured.";
        else {
          const result = await sendEmailWithResult({ to, subject: content.subject, html: `<p>${escapeNotificationHtml(content.message)}</p><p><a href="${escapeNotificationHtml(content.url)}">Open ${item.audience === "OPS" ? "operations" : "portal"}</a></p>`,
            ...(attachment ? { attachments: [{ filename: attachment.name, content: Buffer.from(attachment.bytes), contentType: attachment.mimeType }] } : {}), idempotencyKey: `managed-${item.id}` });
          if (result.ok) status = "SENT";
          else { status = /unconfirmed|HTTP 5\d\d/i.test(result.error) ? "UNCERTAIN" : "FAILED"; lastError = result.error; }
        }
      } else if (item.channel === "TELEGRAM") {
        const config = await getTelegramConfig();
        const chat = item.audience === "OPS" ? config.opsGroupChatId : item.customer.managedTelegram?.chatId;
        if (!config.botToken || !chat) lastError = "Telegram bot or destination is not configured.";
        else {
          const ok = attachment
            ? await sendTelegramDocumentBytes(chat, new Uint8Array(attachment.bytes).buffer, attachment.name, attachment.mimeType)
            : await sendRawTelegramMessage(chat, `${escapeNotificationHtml(content.message)}\n${escapeNotificationHtml(content.url)}`);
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
