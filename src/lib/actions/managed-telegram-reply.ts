"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireManagedOperations } from "@/lib/managed-access";
import { sendRawTelegramMessage } from "@/lib/telegram";
import { escapeNotificationHtml } from "@/lib/managed-notification-content";
import type { ManagedState } from "@/lib/actions/managed-operations";

export async function replyToManagedTelegram(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireManagedOperations();
  try {
    const id = z.string().min(1).parse(form.get("messageId"));
    const text = z.string().trim().min(1).max(2000).parse(form.get("text"));
    const source = await prisma.managedTelegramMessage.findUnique({ where: { id }, select: { customerId: true, chatId: true, direction: true,
      customer: { select: { isActive: true, managedOperations: true, managedTelegram: { select: { chatId: true } } } } } });
    const locationLink = source && source.customer.managedTelegram?.chatId !== source.chatId
      ? await prisma.managedLocationTelegramLink.findFirst({ where: { chatId: source.chatId, location: { customerId: source.customerId } }, select: { locationId: true } }) : null;
    if (!source || source.direction !== "IN" || !source.customer.isActive || !source.customer.managedOperations || (source.customer.managedTelegram?.chatId !== source.chatId && !locationLink))
      throw new Error("This client chat is no longer linked. Ask the client to reconnect.");
    const reply = await prisma.managedTelegramMessage.create({ data: { customerId: source.customerId, chatId: source.chatId,
      direction: "OUT", text, deliveryStatus: "SENDING" }, select: { id: true } });
    let sent = false;
    try { sent = await sendRawTelegramMessage(source.chatId, escapeNotificationHtml(text)); } catch { /* Delivery is uncertain. */ }
    await prisma.managedTelegramMessage.update({ where: { id: reply.id }, data: { deliveryStatus: sent ? "SENT" : "UNCERTAIN" } });
    revalidatePath("/telegram-inbox");
    return sent ? { ok: true, message: "Reply sent." } : { ok: false, error: "Delivery unconfirmed. Check the Telegram chat before sending again." };
  } catch (error) {
    return { ok: false, error: error instanceof Error && !error.name.startsWith("Prisma") ? error.message : "Reply could not be confirmed. Check the inbox and Telegram before retrying." };
  }
}
