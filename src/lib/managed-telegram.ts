import { prisma } from "@/lib/prisma";
import { hashManagedToken, managedPublicUrl } from "@/lib/managed-notification-utils";
import { sendRawTelegramMessage } from "@/lib/telegram";

export async function handleManagedTelegram(chatId: string, chatType: string, title: string | undefined, text: string) {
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
          if (legacy || tenant) return false;
          const result = await tx.managedTelegramLink.updateMany({
            where: { pendingHash: hash, pendingKind: kind, expiresAt: { gt: new Date() }, customer: { isActive: true, managedOperations: true } },
            data: { chatId, chatTitle: title?.slice(0, 120) ?? null, pendingHash: null, pendingKind: null, expiresAt: null },
          });
          return result.count === 1;
        });
      } catch { linked = false; }
    }
    await sendRawTelegramMessage(chatId, linked ? "Linked to your customer portal. Use /shipments or /documents for the secure portal." : "This link is unavailable. Generate a new link from your customer portal.");
    return true;
  }
  if (text === "/shipments" || text === "/documents") {
    const link = await prisma.managedTelegramLink.findUnique({ where: { chatId }, include: { customer: true } });
    if (link?.customer.isActive && link.customer.managedOperations) {
      const origin = managedPublicUrl();
      await sendRawTelegramMessage(chatId, origin ? `Sign in to view your shipments and documents: ${origin}/portal/managed` : "Open your customer portal to view shipments and documents.");
      return true;
    }
  }
  return false;
}
