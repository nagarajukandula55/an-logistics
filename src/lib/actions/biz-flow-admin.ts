"use server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { activationSchema, partnerRefSchema } from "@/lib/biz-flow-integration";

export type BizAdminState = { ok: boolean; message?: string };
export async function manageBizFlowAction(_: BizAdminState, form: FormData): Promise<BizAdminState> {
  const { tenantId } = await requireOnboardingAdmin();
  try {
    const partnerRef = partnerRefSchema.parse(form.get("partnerRef"));
    const operation = z.enum(["APPROVE", "DISABLE", "ENABLE"]).parse(form.get("operation"));
    await prisma.$transaction(async tx => {
      const c = await tx.bizFlowConnection.findUnique({ where: { partnerRef } });
      if (!c) throw new Error("Partner not found.");
      if (operation === "APPROVE" && c.status === "PENDING") {
        const d = activationSchema.parse({ ...c, gstin: c.gstin ?? "", locations: c.locations });
        const rate = z.object({
          stepKg: z.coerce.number().min(0.01).max(100).multipleOf(0.01),
          divisor: z.coerce.number().int().min(1).max(1000000),
          priceRupees: z.string().regex(/^\d{1,7}(?:\.\d{1,2})?$/),
          taxPercent: z.coerce.number().min(0).max(100).multipleOf(0.01),
          paymentDays: z.coerce.number().int().min(0).max(365),
        }).parse(Object.fromEntries(form));
        if (form.get("verified") !== "yes") throw new Error("Confirm the commercial terms first.");
        const customer = await tx.customer.create({ data: { name: d.businessName, billingName: d.businessName, billingAddress: d.billingAddress,
          email: d.contactEmail, billingEmail: d.contactEmail, phone: d.contactPhone, gstin: d.gstin, tenantId, kind: "BUSINESS", managedOperations: true } });
        await tx.customerLocation.createMany({ data: d.locations.map(l => ({ ...l, customerId: customer.id, contactName: l.contactName || null, contactPhone: l.contactPhone || null })) });
        await tx.managedRate.create({ data: { customerId: customer.id, stepKg: rate.stepKg, divisor: rate.divisor, pricePerStepPaisa: Math.round(Number(rate.priceRupees) * 100), taxBasisPoints: Math.round(rate.taxPercent * 100), paymentDays: rate.paymentDays } });
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { status: "ACTIVE", customerId: customer.id } });
      } else if (operation === "DISABLE" && c.status === "ACTIVE") {
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { status: "DISABLED" } });
      } else if (operation === "ENABLE" && c.status === "DISABLED" && c.customerId) {
        await tx.bizFlowConnection.update({ where: { partnerRef }, data: { status: "ACTIVE" } });
      } else throw new Error("Invalid status change.");
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    revalidatePath("/biz-flow-partners"); revalidatePath("/client-operations");
    return { ok: true, message: "Partner service updated." };
  } catch (e) { return { ok: false, message: e instanceof Error && !e.name.startsWith("Prisma") ? e.message : "Update failed. Refresh and retry." }; }
}
