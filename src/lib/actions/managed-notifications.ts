"use server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { dispatchManagedNotifications } from "@/lib/managed-notifications";
import { revalidatePath } from "next/cache";
import type { ManagedState } from "@/lib/actions/managed-operations";

export async function dispatchManagedAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    if (form.get("confirm") !== "yes") throw new Error("Confirm external delivery first.");
    const { sent, skipped } = await dispatchManagedNotifications();
    revalidatePath("/client-operations");
    return { ok: true, message: `Sent ${sent}; failed or unconfirmed ${skipped}.` };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Dispatch failed." }; }
}
export async function resolveManagedNotificationAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const d = z.object({ id: z.string().min(1), operation: z.enum(["RETRY", "SENT"]) }).parse(Object.fromEntries(form));
    if (form.get("verified") !== "yes") throw new Error("Verify provider delivery before resolving.");
    const changed = await prisma.managedNotification.updateMany({
      where: { id: d.id, OR: [{ status: { in: ["FAILED", "UNCERTAIN"] } }, { status: "SENDING", claimedAt: { lt: new Date(Date.now() - 600000) } }] },
      data: { status: d.operation === "RETRY" ? "PENDING" : "SENT", lastError: null, claimedAt: null, sentAt: d.operation === "SENT" ? new Date() : null },
    });
    if (!changed.count) throw new Error("Notification cannot be changed.");
    revalidatePath("/client-operations"); return { ok: true, message: "Notification resolved." };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Resolution failed." }; }
}
