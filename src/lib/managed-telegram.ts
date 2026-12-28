import { prisma } from "@/lib/prisma";
import { hashManagedToken, managedPublicUrl } from "@/lib/managed-notification-utils";
import { sendRawTelegramMessage, sendTelegramDocumentBytes } from "@/lib/telegram";
import { escapeNotificationHtml } from "@/lib/managed-notification-content";
import { readShipmentDocument } from "@/lib/managed-document-storage";

const help = "Commands\n/shipments — recent shipments\n/track AWB — tracking history\n/documents AWB — send shipment documents to this chat\n/requests — booking requests\n/invoices — recent invoices\n/book — open booking portal\n/help — commands\nSend a text message to contact operations.";

export async function handleManagedTelegram(chatId: string, chatType: string, title: string | undefined, text: string, messageId?: number) {
  const locationMatch = text.match(/^\/start(?:@\S+)?\s+managedloc_([A-Za-z0-9_-]{32})$/);
  if (locationMatch) {
    const kind = chatType === "private" ? "personal" : ["group", "supergroup"].includes(chatType) ? "group" : null;
    let linked = false;
    if (kind) {
      try {
        linked = await prisma.$transaction(async tx => {
          const [legacy, tenant, main, location] = await Promise.all([
            tx.telegramLink.findFirst({ where: { OR: [{ chatId }, { groupChatId: chatId }] } }),
            tx.tenant.findFirst({ where: { telegramGroupChatId: chatId } }),
            tx.managedTelegramLink.findUnique({ where: { chatId } }),
            tx.managedLocationTelegramLink.findUnique({ where: { chatId } }),
          ]);
          if (legacy || tenant || main || location) return false;
          const result = await tx.managedLocationTelegramLink.updateMany({
            where: { pendingHash: hashManagedToken(locationMatch[1]), pendingKind: kind, expiresAt: { gt: new Date() },
              location: { customer: { isActive: true, managedOperations: true } } },
            data: { chatId, chatTitle: title?.slice(0, 120) ?? null, pendingHash: null, pendingKind: null, expiresAt: null },
          });
          return result.count === 1;
        }, { isolationLevel: "Serializable" });
      } catch { linked = false; }
    }
    await sendRawTelegramMessage(chatId, linked ? `Location linked to AN Logistics.\n${help}` : "This link is unavailable or the chat is already linked. Generate a new link in the portal.");
    return true;
  }
  const match = text.match(/^\/start(?:@\S+)?\s+managed_([A-Za-z0-9_-]{32})$/);
  if (match) {
    const kind = chatType === "private" ? "personal" : ["group", "supergroup"].includes(chatType) ? "group" : null;
    const hash = hashManagedToken(match[1]);
    let linked = false;
    if (kind) {
      try {
        linked = await prisma.$transaction(async tx => {
          const legacy = await tx.telegramLink.findFirst({ where: { OR: [{ chatId }, { groupChatId: chatId }] } });
          const tenant = await tx.tenant.findFirst({ where: { telegramGroupChatId: chatId } });
          const location = await tx.managedLocationTelegramLink.findUnique({ where: { chatId } });
          if (legacy || tenant || location) return false;
          const result = await tx.managedTelegramLink.updateMany({
            where: { pendingHash: hash, pendingKind: kind, expiresAt: { gt: new Date() }, customer: { isActive: true, managedOperations: true } },
            data: { chatId, chatTitle: title?.slice(0, 120) ?? null, pendingHash: null, pendingKind: null, expiresAt: null },
          });
          return result.count === 1;
        });
      } catch { linked = false; }
    }
    await sendRawTelegramMessage(chatId, linked ? `Linked to your Logistics account.\n${help}` : "This link is unavailable. Generate a new link from the customer portal.");
    return true;
  }

  const link = await prisma.managedTelegramLink.findUnique({ where: { chatId }, include: { customer: true } });
  const locationLink = link ? null : await prisma.managedLocationTelegramLink.findUnique({ where: { chatId },
    include: { location: { include: { customer: true } } } });
  const customer = link?.customer ?? locationLink?.location.customer;
  if (!customer) return false;
  if (!customer.isActive || !customer.managedOperations) {
    await sendRawTelegramMessage(chatId, "This Logistics account is inactive. Contact operations.");
    return true;
  }
  const customerId = customer.id;
  const locationId = locationLink?.locationId;
  const scope = { customerId, ...(locationId ? { OR: [{ locationId }, { deliveryLocationId: locationId }] } : {}) };
  const [rawCommand, ...args] = text.trim().split(/\s+/);
  const command = rawCommand.toLowerCase().split("@")[0];
  const awb = (args[0] ?? "").toUpperCase();
  const validAwb = /^[A-Z0-9_-]{3,80}$/.test(awb);
  const escape = escapeNotificationHtml;
  if (["/start", "/help"].includes(command)) {
    await sendRawTelegramMessage(chatId, help);
  } else if (command === "/book") {
    const origin = managedPublicUrl();
    await sendRawTelegramMessage(chatId, origin ? `Request a booking: ${escape(origin)}/portal/managed` : "Open your Logistics portal to request a booking.");
  } else if (command === "/shipments") {
    const shipments = await prisma.managedShipment.findMany({ where: scope, orderBy: { bookedAt: "desc" }, take: 10, select: { awb: true, status: true } });
    await sendRawTelegramMessage(chatId, shipments.length ? shipments.map(s => `${escape(s.awb)} · ${escape(s.status.replaceAll("_", " "))}`).join("\n") : "No shipments found.");
  } else if (command === "/track" || command === "/documents" || command === "/document") {
    if (!validAwb) { await sendRawTelegramMessage(chatId, `Usage: ${command} AWB`); return true; }
    const shipment = await prisma.managedShipment.findFirst({ where: { ...scope, awb }, select: { id: true, awb: true, status: true } });
    if (!shipment) { await sendRawTelegramMessage(chatId, "Shipment not found for this account."); return true; }
    if (command === "/track") {
      const events = await prisma.managedTrackingEvent.findMany({ where: { shipmentId: shipment.id }, orderBy: { eventAt: "desc" }, take: 5 });
      await sendRawTelegramMessage(chatId, `${escape(shipment.awb)} · ${escape(shipment.status.replaceAll("_", " "))}` +
        events.map(e => `\n${escape(e.eventAt.toISOString().slice(0, 10))} · ${escape(e.status.replaceAll("_", " "))}`).join(""));
    } else {
      const docs = await prisma.managedShipmentDocument.findMany({ where: { shipmentId: shipment.id }, orderBy: { createdAt: "desc" }, take: 5 });
      if (!docs.length) await sendRawTelegramMessage(chatId, "No documents have been shared for this shipment.");
      for (const doc of docs) {
        let sent = false;
        try { sent = await sendTelegramDocumentBytes(chatId, await readShipmentDocument(doc), doc.name, doc.mimeType); } catch { /* Drive unavailable. */ }
        if (!sent) await sendRawTelegramMessage(chatId, "A document could not be delivered. Open the portal or contact operations.");
      }
    }
  } else if (command === "/requests") {
    const requests = await prisma.managedBookingRequest.findMany({ where: scope, orderBy: { createdAt: "desc" }, take: 5,
      select: { status: true, createdAt: true, shipment: { select: { awb: true } } } });
    await sendRawTelegramMessage(chatId, requests.length ? requests.map(r => `${r.createdAt.toISOString().slice(0, 10)} · ${escape(r.status)}${r.shipment ? ` · ${escape(r.shipment.awb)}` : ""}`).join("\n") : "No booking requests found.");
  } else if (command === "/invoices") {
    if (locationId) { await sendRawTelegramMessage(chatId, "Account invoices are available through your main account or portal."); return true; }
    const invoices = await prisma.managedInvoice.findMany({ where: { customerId, status: { in: ["ISSUED", "PAID"] } }, orderBy: { createdAt: "desc" }, take: 5,
      select: { number: true, status: true } });
    const origin = managedPublicUrl();
    await sendRawTelegramMessage(chatId, (invoices.length ? invoices.map(i => `${escape(i.number)} · ${escape(i.status)}`).join("\n") : "No issued invoices found.") +
      (origin ? `\nPortal: ${escape(origin)}/portal/managed` : ""));
  } else if (command.startsWith("/")) {
    await sendRawTelegramMessage(chatId, help);
  } else if (messageId != null && text.trim()) {
    const created = await prisma.$transaction(async tx => {
      const inserted = await tx.managedTelegramMessage.createMany({ data: [{ customerId, chatId, telegramMessageId: String(messageId), direction: "IN", text: text.slice(0, 2000), deliveryStatus: "RECEIVED" }], skipDuplicates: true });
      if (!inserted.count) return false;
      const row = await tx.managedTelegramMessage.findUniqueOrThrow({ where: { chatId_telegramMessageId: { chatId, telegramMessageId: String(messageId) } }, select: { id: true } });
      await tx.managedNotification.createMany({ data: ["EMAIL", "TELEGRAM"].map(channel => ({ customerId, eventKey: `telegram-inbound:${row.id}`, channel, audience: "OPS", message: "A customer sent a Telegram message." })), skipDuplicates: true });
      return true;
    });
    if (created) await sendRawTelegramMessage(chatId, "Your message was shared with AN Logistics operations.");
  }
  return true;
}
