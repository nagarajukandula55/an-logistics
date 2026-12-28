import { prisma } from "@/lib/prisma";
import { getTelegramConfig } from "@/lib/integration-settings";
import { managedToken } from "@/lib/managed-notification-utils";

export async function createManagedLinkForCustomer(customerId: string, kind: "personal" | "group", locationId?: string) {
  if (kind !== "personal" && kind !== "group") throw new Error("Invalid chat type.");
  const customer = await prisma.customer.findFirst({ where: { id: customerId, managedOperations: true, isActive: true } });
  const config = await getTelegramConfig();
  if (!customer || !config.botToken || !config.webhookSecret || !/^[a-zA-Z0-9_]{5,32}$/.test(config.botUsername))
    throw new Error("Telegram is not configured. Contact operations.");
  if (locationId && !await prisma.customerLocation.findFirst({ where: { id: locationId, customerId }, select: { id: true } }))
    throw new Error("Location not found for this account.");
  const { token, hash } = managedToken();
  const fields = { pendingHash: hash, pendingKind: kind, expiresAt: new Date(Date.now() + 15 * 60 * 1000) };
  if (locationId) await prisma.managedLocationTelegramLink.upsert({ where: { locationId }, create: { locationId, ...fields }, update: fields });
  else await prisma.managedTelegramLink.upsert({ where: { customerId }, create: { customerId, ...fields }, update: fields });
  return { url: `https://t.me/${config.botUsername}?${kind === "group" ? "startgroup" : "start"}=${locationId ? "managedloc" : "managed"}_${token}` };
}
