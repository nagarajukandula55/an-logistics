"use server";
import { requireCustomerSession } from "@/lib/customer-session";
import { prisma } from "@/lib/prisma";
import { createManagedLinkForCustomer } from "@/lib/managed-telegram-link";
import { revalidatePath } from "next/cache";

export async function createManagedTelegramLink(kind: "personal" | "group") {
  const { customerId } = await requireCustomerSession();
  return createManagedLinkForCustomer(customerId, kind);
}
export async function disconnectManagedTelegram() {
  const { customerId } = await requireCustomerSession();
  await prisma.managedTelegramLink.deleteMany({ where: { customerId } });
  revalidatePath("/portal/managed");
}
