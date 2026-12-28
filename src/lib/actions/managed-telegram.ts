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
export async function createLocationTelegramLink(locationId: string, kind: "personal" | "group") {
  const { customerId } = await requireCustomerSession();
  return createManagedLinkForCustomer(customerId, kind, locationId);
}
export async function disconnectLocationTelegram(locationId: string) {
  const { customerId } = await requireCustomerSession();
  await prisma.managedLocationTelegramLink.deleteMany({ where: { locationId, location: { customerId } } });
  revalidatePath("/portal/managed");
}
