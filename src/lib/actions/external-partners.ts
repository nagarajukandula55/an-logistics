"use server";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { parseExternalPartner } from "@/lib/external-partners";
import { GST_STATES } from "@/lib/gst-state-codes";
import type { ManagedState } from "@/lib/actions/managed-operations";
import { preparePortalInvite, deliverPortalInvite } from "@/lib/portal-invites";

export async function approveExternalPartnerAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  const { tenantId } = await requireOnboardingAdmin();
  try {
    if (form.get("verified") !== "yes") throw new Error("Verify the business and any requested link first.");
    const invite = await prisma.$transaction(async tx => {
      const registration = await tx.externalPartnerRegistration.findUnique({ where: { id: String(form.get("id") ?? "") } });
      if (!registration || registration.status !== "PENDING") throw new Error("Pending registration not found.");
      const d = parseExternalPartner(registration.submittedData);
      let customerId = registration.customerId;
      if (registration.requestedLogisticsId) {
        const target = await tx.customer.findUnique({ where: { logisticsId: registration.requestedLogisticsId }, include: { locations: true } });
        if (!target?.isActive || !target.managedOperations || (target.gstin ?? "") !== d.gstin || !target.billingName || !target.billingAddress ||
            !target.billingEmail || !target.locations.some(l => l.pickupEnabled) || !target.locations.some(l => l.deliveryEnabled))
          throw new Error("Verify and complete the existing Logistics record before linking.");
        customerId = target.id;
      } else {
        if (!customerId) throw new Error("Logistics record missing.");
        await tx.customer.update({ where: { id: customerId }, data: { tenantId, isActive: true, managedOperations: true,
          billingState: GST_STATES[d.billingStateCode] } });
      }
      await tx.externalPartnerRegistration.update({ where: { id: registration.id }, data: { customerId, status: "ACTIVE" } });
      const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId! } });
      return preparePortalInvite(tx, customer.id, customer.email || d.contactEmail);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const delivery = await deliverPortalInvite(invite);
    revalidatePath("/client-operations");
    return { ok: true, message: `Partner approved. Portal invitation · ${delivery}.` };
  } catch (e) { return { ok: false, error: e instanceof Error && !e.name.startsWith("Prisma") ? e.message : "Approval failed." }; }
}
