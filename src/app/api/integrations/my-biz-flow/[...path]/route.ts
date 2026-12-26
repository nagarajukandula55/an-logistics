import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { activationSchema, bizBookingSchema, bizFlowAuthorized, bizLocationSchema, bizLocationSnapshot, partnerRefSchema, readBizBody } from "@/lib/biz-flow-integration";
import { queueManagedEvent } from "@/lib/managed-notifications";
import { loadMlbMatrices, mlbPartnerCards } from "@/lib/biz-flow-mlb-pricing";

export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
function authorized(req: Request) { return bizFlowAuthorized(req.headers.get("x-biz-flow-key")); }
function bad() { return json({ error: "Invalid request." }, 400); }
export async function POST(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  if (!authorized(req)) return json({ error: "Unauthorized." }, 401);
  const { path } = await params;
  try {
    const body = await readBizBody(req);
    if (path.length !== 1) return json({ error: "Not found." }, 404);
    if (path[0] === "activate") {
      const d = activationSchema.parse(body);
      const { partnerRef, ...fields } = d;
      const result = await prisma.$transaction(async tx => {
        const existing = await tx.bizFlowConnection.findUnique({ where: { partnerRef } });
        if (existing && existing.status !== "PENDING") return existing.status;
        await tx.bizFlowConnection.upsert({ where: { partnerRef }, create: { partnerRef, ...fields, gstin: fields.gstin || null }, update: { ...fields, gstin: fields.gstin || null } });
        return "PENDING";
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return json({ status: result });
    }
    if (path[0] === "location") {
      const input = body as { partnerRef?: unknown; location?: unknown };
      const partnerRef = partnerRefSchema.parse(input.partnerRef), location = bizLocationSchema.parse(input.location);
      const connection = await prisma.bizFlowConnection.findUnique({ where: { partnerRef }, include: { customer: { select: { isActive: true } } } });
      if (!connection?.customerId || connection.status !== "ACTIVE" || !connection.customer?.isActive) return json({ error: "Service is not active." }, 409);
      const fields = { ...location, contactName: location.contactName || null, contactPhone: location.contactPhone || null };
      await prisma.customerLocation.upsert({ where: { customerId_code: { customerId: connection.customerId, code: location.code } }, create: { customerId: connection.customerId, ...fields }, update: fields });
      return json({ ok: true });
    }
    if (path[0] === "booking") {
      const d = bizBookingSchema.parse(body);
      const result = await prisma.$transaction(async tx => {
        const connection = await tx.bizFlowConnection.findUnique({ where: { partnerRef: d.partnerRef }, include: { customer: { select: { isActive: true } } } });
        if (!connection?.customerId || connection.status !== "ACTIVE" || !connection.customer?.isActive) return null;
        const existing = await tx.bizFlowRequest.findUnique({ where: { partnerRef_externalRef: { partnerRef: d.partnerRef, externalRef: d.externalRef } } });
        if (existing) return { requestId: existing.requestId, duplicate: true };
        const customerId = connection.customerId;
        const [pickup, delivery] = await Promise.all([
          tx.customerLocation.findFirst({ where: { customerId, code: d.pickupCode, pickupEnabled: true } }),
          tx.customerLocation.findFirst({ where: { customerId, code: d.deliveryCode, deliveryEnabled: true } }),
        ]);
        if (!pickup || !delivery) throw new Error("Invalid locations.");
        const request = await tx.managedBookingRequest.create({ data: { customerId, locationId: pickup.id, deliveryLocationId: delivery.id,
          pickupSnapshot: bizLocationSnapshot(pickup), deliverySnapshot: bizLocationSnapshot(delivery), details: d.details,
          weightKg: d.weightKg, lengthCm: d.lengthCm, breadthCm: d.breadthCm, heightCm: d.heightCm } });
        await tx.bizFlowRequest.create({ data: { partnerRef: d.partnerRef, externalRef: d.externalRef, requestId: request.id } });
        await queueManagedEvent(tx, customerId, `request:${request.id}`, "REQUESTED");
        return { requestId: request.id, duplicate: false };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return result ? json(result) : json({ error: "Service is not active." }, 409);
    }
    return json({ error: "Not found." }, 404);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(e.code)) return json({ error: "Concurrent update. Retry the same request." }, 409);
    if (e instanceof Error && e.name.startsWith("Prisma")) return json({ error: "Service temporarily unavailable." }, 503);
    return bad();
  }
}
export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  if (!authorized(req)) return json({ error: "Unauthorized." }, 401);
  const { path } = await params;
  const parsed = partnerRefSchema.safeParse(new URL(req.url).searchParams.get("partnerRef"));
  if (!parsed.success) return bad();
  const connection = await prisma.bizFlowConnection.findUnique({ where: { partnerRef: parsed.data }, include: { customer: { select: { isActive: true } } } });
  if (!connection) {
    if (path.length !== 1 || path[0] !== "overview") return json({ error: "Not found." }, 404);
    const pin = new URL(req.url).searchParams.get("previewPincode");
    return json({ status: "NOT_CONFIGURED", ...(pin && /^[1-9]\d{5}$/.test(pin) ? { pricing: mlbPartnerCards([{ code: "PRIMARY", pincode: pin, pickupEnabled: true }], {}, await loadMlbMatrices(prisma)) } : {}) });
  }
  if (connection.status === "ACTIVE" && !connection.customer?.isActive) return json({ status: "DISABLED" });
  if (path[0] === "invoice" && path.length === 2) {
    if (connection.status !== "ACTIVE" || !connection.customerId) return json({ error: "Forbidden." }, 403);
    const invoice = await prisma.managedInvoice.findFirst({ where: { id: path[1], customerId: connection.customerId, status: { in: ["ISSUED", "PAID"] } },
      select: { number: true, status: true, issuedAt: true, dueAt: true, billTo: true, seller: true, subtotalPaisa: true, taxPaisa: true, totalPaisa: true,
        lines: { select: { awb: true, chargeableKg: true, stepKg: true, pricePerStepPaisa: true, taxBasisPoints: true, amountPaisa: true, taxPaisa: true, pricingNote: true } } } });
    return invoice ? json(invoice) : json({ error: "Not found." }, 404);
  }
  if (path[0] === "document" && path.length === 2) {
    if (connection.status !== "ACTIVE" || !connection.customerId) return json({ error: "Forbidden." }, 403);
    const doc = await prisma.managedShipmentDocument.findFirst({ where: { id: path[1], shipment: { customerId: connection.customerId, requests: { some: { bizFlowRequest: { partnerRef: parsed.data } } } } } });
    if (!doc) return json({ error: "Not found." }, 404);
    return new Response(new Uint8Array(doc.bytes), { headers: { "Content-Type": doc.mimeType, "Content-Disposition": `attachment; filename="${doc.name.replace(/[^a-zA-Z0-9._ -]/g, "_")}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  }
  if (path.length !== 1 || path[0] !== "overview") return json({ error: "Not found." }, 404);
  if (connection.status !== "ACTIVE" || !connection.customerId) {
    const pending = activationSchema.safeParse({ ...connection, gstin: connection.gstin ?? "" });
    return json({ status: connection.status, ...(connection.status === "PENDING" && pending.success ? { pricing: mlbPartnerCards(pending.data.locations, connection.mlbZoneOverrides, await loadMlbMatrices(prisma)) } : {}) });
  }
  const [locations, requests, invoices] = await Promise.all([
    prisma.customerLocation.findMany({ where: { customerId: connection.customerId }, orderBy: { code: "asc" } }),
    prisma.bizFlowRequest.findMany({ where: { partnerRef: parsed.data }, orderBy: { createdAt: "desc" }, take: 100, include: {
      request: { include: { shipment: { include: { documents: { select: { id: true, name: true } } } } } },
    } }),
    prisma.managedInvoice.findMany({ where: { customerId: connection.customerId, status: { in: ["ISSUED", "PAID"] } }, select: { id: true, number: true, status: true, totalPaisa: true, dueAt: true }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  return json({ status: "ACTIVE", locations: locations.map(l => ({ ...bizLocationSnapshot(l), pickupEnabled: l.pickupEnabled, deliveryEnabled: l.deliveryEnabled })),
    requests: requests.map(r => ({ id: r.requestId, status: r.request.status, createdAt: r.createdAt, awb: r.request.shipment?.awb ?? null,
      tracking: r.request.shipment?.status ?? null, documents: r.request.shipment?.documents ?? [] })), invoices,
    rate: { taxBasisPoints: connection.taxBasisPoints, paymentDays: connection.paymentDays },
    pricing: mlbPartnerCards(locations, connection.mlbZoneOverrides, await loadMlbMatrices(prisma)) });
}
