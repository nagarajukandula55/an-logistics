"use server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { getBizDirectoryPartner } from "@/lib/biz-flow-directory";
import { activationSchema } from "@/lib/biz-flow-integration";
import { GST_STATES } from "@/lib/gst-state-codes";
import { validGstin } from "@/lib/invoice-particulars";
import { preparePortalInvite, deliverPortalInvite } from "@/lib/portal-invites";

export async function importBizFlowPartnerAction(_: { ok: boolean; message?: string }, form: FormData) {
  const { tenantId } = await requireOnboardingAdmin();
  try {
    const partnerId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/).parse(form.get("partnerId"));
    if (form.get("verified") !== "yes") throw new Error("Verify the business, primary location and commercial terms first.");
    const numberField = z.string().trim().min(1).transform(Number);
    const terms = z.object({ taxPercent: numberField.pipe(z.number().min(0).max(100).multipleOf(0.01)),
      paymentDays: numberField.pipe(z.number().int().min(0).max(365)) }).parse(Object.fromEntries(form));
    // Read the selected profile again from My Biz Flow on the server.
    const p = await getBizDirectoryPartner(partnerId);
    const stateCode = Object.entries(GST_STATES).find(([, state]) => state.toLowerCase() === p.state.trim().toLowerCase())?.[0];
    if (!stateCode) throw new Error("The My Biz Flow business state needs to match a GST state name.");
    const location = { code: "PRIMARY", name: "Business address", address: p.addressLine, city: p.city,
      state: p.state, pincode: p.pincode, pickupEnabled: true, deliveryEnabled: true, contactName: "", contactPhone: p.businessContact };
    const d = activationSchema.parse({ partnerRef: p.id, businessName: p.businessName, contactEmail: p.businessEmail,
      billingEmail: p.businessEmail, contactPhone: p.businessContact, billingAddress: [p.addressLine, p.city, p.state, p.pincode].join(", "),
      billingStateCode: stateCode, gstin: p.gstin ?? "", locations: [location] });
    if (d.gstin && !validGstin(d.gstin)) throw new Error("The My Biz Flow GSTIN is invalid. Correct the profile first.");
    const result = await prisma.$transaction(async tx => {
      const connection = await tx.bizFlowConnection.findUnique({ where: { partnerRef: p.id } });
      if (connection) throw new Error("This partner already has a Logistics connection. Manage it in the partner list below.");
      const duplicate = await tx.customer.findFirst({ where: { tenantId, OR: [
        { sourceSystem: "MY_BIZ_FLOW", sourceReference: p.id },
        { email: { equals: p.businessEmail, mode: "insensitive" } },
        ...(d.gstin ? [{ gstin: d.gstin }] : []),
      ] }, select: { logisticsId: true } });
      if (duplicate) throw new Error("A matching Logistics client already exists (" + duplicate.logisticsId + "). Review the existing account before linking.");
      const customer = await tx.customer.create({ data: { tenantId, name: d.businessName, billingName: d.businessName,
        billingAddress: d.billingAddress, billingState: GST_STATES[stateCode], email: d.contactEmail, billingEmail: d.contactEmail,
        phone: d.contactPhone, gstin: d.gstin || null, kind: "BUSINESS", isActive: true, managedOperations: true, managedBillingCycle: "PER_SHIPMENT",
        sourceSystem: "MY_BIZ_FLOW", sourceReference: p.id } });
      await tx.customerLocation.create({ data: { customerId: customer.id, ...location } });
      await tx.bizFlowConnection.create({ data: { partnerRef: p.id, customerId: customer.id, status: "ACTIVE",
        businessName: d.businessName, contactEmail: d.contactEmail, billingEmail: d.contactEmail, contactPhone: d.contactPhone,
        billingAddress: d.billingAddress, billingStateCode: stateCode, gstin: d.gstin || null, locations: [location],
        taxBasisPoints: Math.round(terms.taxPercent * 100), paymentDays: terms.paymentDays } });
      const invite = await preparePortalInvite(tx, customer.id, d.contactEmail);
      return { invite, logisticsId: customer.logisticsId };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const delivery = await deliverPortalInvite(result.invite);
    revalidatePath("/biz-flow-partners"); revalidatePath("/client-operations");
    return { ok: true, message: "Linked " + result.logisticsId + ". Portal invitation · " + delivery + "." };
  } catch (error) {
    return { ok: false, message: error instanceof Error && !error.name.startsWith("Prisma") ? error.message : "Import failed. Check the partner profile and retry." };
  }
}
