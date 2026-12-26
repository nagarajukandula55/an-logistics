import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { externalSourceAllowed, parseExternalPartner } from "@/lib/external-partners";
import { readBizBody, partnerRefSchema } from "@/lib/biz-flow-integration";
import { GST_STATES } from "@/lib/gst-state-codes";

export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
type Context = { params: Promise<{ source: string }> };
export async function POST(req: Request, { params }: Context) {
  const { source } = await params;
  if (!externalSourceAllowed(source, req.headers.get("x-partner-integration-key"))) return reply({ error: "Unauthorized." }, 401);
  try {
    const d = parseExternalPartner(await readBizBody(req));
    const result = await prisma.$transaction(async tx => {
      const existing = await tx.externalPartnerRegistration.findUnique({ where: { sourceSystem_externalReference: { sourceSystem: source, externalReference: d.partnerRef } }, include: { customer: true } });
      if (existing) return { status: existing.status, logisticsId: existing.status === "ACTIVE" ? existing.customer?.logisticsId : existing.requestedLogisticsId ?? existing.customer?.logisticsId };
      const original = await tx.customer.findUnique({ where: { sourceSystem_sourceReference: { sourceSystem: source, sourceReference: d.partnerRef } } });
      const requested = d.logisticsId || original?.logisticsId || null;
      if (original && requested !== original.logisticsId) throw new Error("Reference conflict.");
      let customerId: string | null = null;
      if (requested) {
        const target = await tx.customer.findUnique({ where: { logisticsId: requested } });
        if (!target?.isActive || !target.managedOperations || (target.gstin ?? "") !== d.gstin) throw new Error("Link requires review.");
      } else {
        const customer = await tx.customer.create({ data: { name: d.businessName, billingName: d.businessName, billingAddress: d.billingAddress,
          billingState: GST_STATES[d.billingStateCode], billingEmail: d.billingEmail || d.contactEmail, email: d.contactEmail, phone: d.contactPhone,
          gstin: d.gstin || null, kind: "BUSINESS", isActive: false, sourceSystem: source, sourceReference: d.partnerRef } });
        customerId = customer.id;
        for (const l of d.locations) await tx.customerLocation.create({ data: { ...l, customerId, contactName: l.contactName || null, contactPhone: l.contactPhone || null } });
      }
      const registration = await tx.externalPartnerRegistration.create({ data: { sourceSystem: source, externalReference: d.partnerRef,
        requestedLogisticsId: requested, customerId, submittedData: JSON.parse(JSON.stringify(d)) as Prisma.InputJsonValue }, include: { customer: true } });
      return { status: registration.status, logisticsId: requested ?? registration.customer?.logisticsId };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return reply(result);
  } catch { return reply({ error: "Invalid registration or conflicting reference. Contact AN Logistics." }, 400); }
}
export async function GET(req: Request, { params }: Context) {
  const { source } = await params;
  if (!externalSourceAllowed(source, req.headers.get("x-partner-integration-key"))) return reply({ error: "Unauthorized." }, 401);
  const ref = partnerRefSchema.safeParse(new URL(req.url).searchParams.get("reference"));
  if (!ref.success) return reply({ error: "Invalid reference." }, 400);
  const registration = await prisma.externalPartnerRegistration.findUnique({ where: { sourceSystem_externalReference: { sourceSystem: source, externalReference: ref.data } },
    include: { customer: { include: { locations: true } } } });
  if (!registration) return reply({ error: "Not found." }, 404);
  const c = registration.customer;
  if (registration.status !== "ACTIVE" || !c?.isActive || !c.managedOperations)
    return reply({ status: registration.status, logisticsId: registration.requestedLogisticsId ?? c?.logisticsId ?? null });
  return reply({ status: "ACTIVE", logisticsId: c.logisticsId, billing: { name: c.billingName, address: c.billingAddress,
    state: c.billingState, email: c.billingEmail, gstin: c.gstin, phone: c.phone }, locations: c.locations.map(l => ({
      locationId: l.locationId, code: l.code, name: l.name, address: l.address, city: l.city, state: l.state, pincode: l.pincode,
      contactName: l.contactName, contactPhone: l.contactPhone, pickupEnabled: l.pickupEnabled, deliveryEnabled: l.deliveryEnabled,
    })) });
}
