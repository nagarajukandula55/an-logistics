"use server";
import { requireCustomerSession } from "@/lib/customer-session";
import { prisma } from "@/lib/prisma";
import { getTelegramConfig } from "@/lib/integration-settings";
import { managedToken } from "@/lib/managed-notification-utils";
import { revalidatePath } from "next/cache";

export async function createManagedTelegramLink(kind: "personal" | "group") {
  const { customerId } = await requireCustomerSession();
  if (kind !== "personal" && kind !== "group") throw new Error("Invalid chat type.");
  const customer = await prisma.customer.findFirst({ where: { id: customerId, managedOperations: true, isActive: true } });
  const config = await getTelegramConfig();
  if (!customer || !config.botToken || !config.webhookSecret || !/^[a-zA-Z0-9_]{5,32}$/.test(config.botUsername)) throw new Error("Telegram is not configured. Contact operations.");
  const { token, hash } = managedToken();
  const fields = { pendingHash: hash, pendingKind: kind, expiresAt: new Date(Date.now() + 15 * 60 * 1000) };
  await prisma.managedTelegramLink.upsert({ where: { customerId }, create: { customerId, ...fields }, update: fields });
  return { url: `https://t.me/${config.botUsername}?${kind === "group" ? "startgroup" : "start"}=managed_${token}` };
}
export async function disconnectManagedTelegram() {
  const { customerId } = await requireCustomerSession();
  await prisma.managedTelegramLink.deleteMany({ where: { customerId } });
  revalidatePath("/portal/managed");
}
