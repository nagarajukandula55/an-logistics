"use server";

import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { getMarketplaceTenantId } from "@/lib/marketplace-tenant";

const contactSchema = z.object({
  quotationId: z.string().min(1),
  name: z.string().trim().min(2).max(160),
  kind: z.enum(["BUSINESS", "INDIVIDUAL"]),
  phone: z.string().trim().regex(/^(?:\+91)?[6-9]\d{9}$/, "Enter a valid Indian mobile number"),
  address: z.string().trim().min(10).max(500),
  billingState: z.string().trim().min(2).max(100),
  billingEmail: z.email(),
  existingCustomerId: z.string().optional(),
});

function refreshWorkflow() {
  revalidatePath("/quotations");
  revalidatePath("/agreements");
  revalidatePath("/pricing");
}

async function linkCustomer(formData: FormData) {
  await requireOnboardingAdmin();
  const input = contactSchema.parse(Object.fromEntries(formData));
  const quote = await prisma.quotation.findUnique({ where: { id: input.quotationId } });
  if (!quote || quote.applicationId || quote.status !== "SENT" || !quote.recipientEmail || quote.customerId) throw new Error("Choose a sent direct proposal without a linked customer.");
  if (quote.recipientEmail.toLowerCase() !== input.billingEmail.toLowerCase()) throw new Error("Use the proposal recipient email. Edit or reissue the proposal if the contact changed.");
  const tenantId = await getMarketplaceTenantId();
  const customerId = await prisma.$transaction(async tx => {
    let customer: { id: string };
    if (input.existingCustomerId) {
      const existing = await tx.customer.findUnique({ where: { id: input.existingCustomerId } });
      if (!existing || existing.isActive || existing.email?.toLowerCase() !== quote.recipientEmail!.toLowerCase()) throw new Error("Choose an inactive customer whose email matches the proposal recipient.");
      customer = await tx.customer.update({ where: { id: existing.id }, data: {
        name: input.name, billingName: input.name, phone: input.phone, address: input.address,
        billingAddress: input.address, billingEmail: input.billingEmail, billingState: input.billingState,
        tenantId: existing.tenantId ?? tenantId, billingCycle: "FORTNIGHTLY", kind: input.kind,
      } });
    } else {
      if (await tx.customer.findFirst({ where: { email: { equals: quote.recipientEmail!, mode: "insensitive" } } })) throw new Error("A customer with this email already exists. Select that customer instead.");
      customer = await tx.customer.create({ data: {
        name: input.name, billingName: input.name, email: quote.recipientEmail, billingEmail: input.billingEmail,
        phone: input.phone, address: input.address, billingAddress: input.address, billingState: input.billingState,
        tenantId, kind: input.kind, accountType: "CLIENT", billingCycle: "FORTNIGHTLY", isActive: false,
      } });
    }
    const linked = await tx.quotation.updateMany({ where: { id: quote.id, customerId: null, status: "SENT" }, data: { customerId: customer.id } });
    if (!linked.count) throw new Error("This proposal was already linked. Reload the page.");
    return customer.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  refreshWorkflow();
  return { customerId };
}

const finalSlab = z.object({
  zone: z.enum(["LOCAL", "REGIONAL", "NATIONAL"]),
  minWeightKg: z.number().finite().nonnegative(),
  maxWeightKg: z.number().finite().positive(),
  price: z.number().finite().positive(),
}).refine(s => s.maxWeightKg > s.minWeightKg, "Weight band must end above its start");

async function confirmRates(formData: FormData) {
  const admin = await requireOnboardingAdmin();
  if (formData.get("confirmed") !== "on") throw new Error("Confirm that you discussed and agreed these final billing rates with the customer.");
  const id = z.string().min(1).parse(formData.get("quotationId"));
  const title = z.string().trim().min(3).max(160).parse(formData.get("cardName"));
  const effectiveFrom = z.iso.date().parse(formData.get("effectiveFrom"));
  const slabs = z.array(finalSlab).min(1).max(100).parse(JSON.parse(String(formData.get("slabsJson") ?? "[]")));
  for (const zone of new Set(slabs.map(s => s.zone))) {
    const ordered = slabs.filter(s => s.zone === zone).sort((a, b) => a.minWeightKg - b.minWeightKg);
    if (ordered[0].minWeightKg !== 0 || ordered.some((s, i) => i && s.minWeightKg !== ordered[i - 1].maxWeightKg)) throw new Error(`${zone} weight bands must start at 0 and have no gaps or overlaps.`);
  }
  const cardId = await prisma.$transaction(async tx => {
    const quote = await tx.quotation.findUnique({ where: { id }, include: { customer: true } });
    if (!quote || quote.applicationId || !quote.customer || quote.status !== "SENT") throw new Error("Link a customer to a sent direct proposal before finalizing rates.");
    if (await tx.agreement.count({ where: { customerId: quote.customer.id, status: { in: ["SENT", "SENDING", "SIGNED"] } } })) throw new Error("An agreement is already in progress for this customer. Create a reviewed amendment instead.");
    const card = await tx.sellRateCard.create({ data: {
      name: title, customerId: quote.customer.id, tenantId: quote.customer.tenantId, sourceQuotationId: quote.id, audience: "CLIENT", isActive: false,
      isFinalized: true, finalizedAt: new Date(), finalizedBy: admin.session.user.email ?? admin.session.user.id,
      effectiveFrom: new Date(`${effectiveFrom}T00:00:00+05:30`), slabs: { create: slabs },
    } });
    const updated = await tx.quotation.updateMany({ where: { id, status: "SENT", customerId: quote.customer.id }, data: { status: "ACCEPTED", acceptedAt: new Date() } });
    if (!updated.count) throw new Error("The proposal changed. Reload before finalizing rates.");
    return card.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  refreshWorkflow();
  return { cardId };
}

async function activateCustomer(id: string, courierIds: string[]) {
  await requireOnboardingAdmin();
  const uniqueIds = [...new Set(courierIds)];
  if (!uniqueIds.length) throw new Error("Choose at least one active courier.");
  const password = randomBytes(18).toString("base64url");
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.$transaction(async tx => {
    const quote = await tx.quotation.findUnique({ where: { id }, include: { customer: { include: { agreements: true } } } });
    if (!quote || quote.applicationId || quote.status !== "ACCEPTED" || !quote.customer || !quote.recipientEmail) throw new Error("A confirmed direct proposal and linked customer are required.");
    if (quote.customer.isActive) throw new Error("Customer is already active.");
    if (!quote.customer.agreements.some(a => a.sourceQuotationId === quote.id && a.status === "SIGNED" && a.sellRateCardId && (!a.renewalDate || a.renewalDate > new Date()))) throw new Error("A signed agreement for this proposal with final rates is required before activation.");
    if (await tx.courierPartner.count({ where: { id: { in: uniqueIds }, status: "ACTIVE" } }) !== uniqueIds.length) throw new Error("Select active couriers only.");
    if (await tx.user.findUnique({ where: { email: quote.recipientEmail } })) throw new Error("This email already has a login. Resolve the account before activation.");
    await tx.customerCourier.createMany({ data: uniqueIds.map(courierPartnerId => ({ customerId: quote.customer!.id, courierPartnerId })), skipDuplicates: true });
    await tx.user.create({ data: { name: quote.recipientName || quote.customer.name, email: quote.recipientEmail, passwordHash, role: "CUSTOMER", customerId: quote.customer.id, tenantId: quote.customer.tenantId, isBusinessOwner: true, mustChangePassword: true } });
    await tx.customer.update({ where: { id: quote.customer.id }, data: { isActive: true, billingCycle: "FORTNIGHTLY" } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  refreshWorkflow();
  return { password };
}

function workflowError(error: unknown) {
  if (error instanceof z.ZodError) return error.issues[0]?.message || "Check the form fields.";
  if (error instanceof Error && !error.name.includes("Prisma") && error.message.length < 250) return error.message;
  console.error("[proposal-workflow] Unexpected error:", error);
  return "Could not save this step. Check server logs and try again.";
}

export async function linkDirectProposalCustomerAction(formData: FormData) {
  try { return { ok: true as const, ...await linkCustomer(formData) }; }
  catch (error) { return { ok: false as const, error: workflowError(error) }; }
}

export async function confirmDirectProposalRatesAction(formData: FormData) {
  try { return { ok: true as const, ...await confirmRates(formData) }; }
  catch (error) { return { ok: false as const, error: workflowError(error) }; }
}

export async function activateDirectProposalCustomerAction(id: string, courierIds: string[]) {
  try { return { ok: true as const, ...await activateCustomer(id, courierIds) }; }
  catch (error) { return { ok: false as const, error: workflowError(error) }; }
}
