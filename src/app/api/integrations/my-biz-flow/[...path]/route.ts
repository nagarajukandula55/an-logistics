import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { activationSchema, bizBookingSchema, bizFlowAuthorized, bizLocationSchema, bizLocationSnapshot, insurancePremiumPaisa, isLocationId, partnerRefSchema, readBizBody } from "@/lib/biz-flow-integration";
import { queueManagedEvent } from "@/lib/managed-notifications";
import { loadMlbMatrices, mlbPartnerCards } from "@/lib/biz-flow-mlb-pricing";
import { partnerPaymentInstructions, paymentClaimSchema } from "@/lib/biz-flow-payment";
import { syncAnyPay } from "@/lib/any-pay-accounting";
import { amountInWords, invoiceDisplayDetails } from "@/lib/invoice-particulars";
import { validGstin } from "@/lib/invoice-particulars";
import { GST_STATES } from "@/lib/gst-state-codes";
import { createManagedLinkForCustomer } from "@/lib/managed-telegram-link";
import { readShipmentDocument, hydrateInvoiceDriveAssets } from "@/lib/managed-document-storage";
import { downloadFileFromGoogleDrive } from "@/lib/google-drive";
import { boxColumns } from "@/lib/shipment-boxes";
import { syncPendingPrepayments } from "@/lib/prepayment-sync";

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
    if (path[0] === "telegram-link" || path[0] === "telegram-disconnect") {
      const input = body as { partnerRef?: unknown; kind?: unknown; locationId?: unknown };
      const partnerRef = partnerRefSchema.parse(input.partnerRef);
      if (path[0] === "telegram-link" && input.kind !== "personal" && input.kind !== "group") return bad();
      if (input.locationId != null && (typeof input.locationId !== "string" || !/^ANL[0-9]{4,8}-[0-9]{3,8}$/.test(input.locationId))) return bad();
      const connection = await prisma.bizFlowConnection.findUnique({ where: { partnerRef },
        include: { customer: { select: { isActive: true, managedOperations: true } } } });
      if (!connection?.customerId || connection.status !== "ACTIVE" || !connection.customer?.isActive || !connection.customer.managedOperations)
        return json({ error: "Service is not active." }, 409);
      const location = input.locationId ? await prisma.customerLocation.findFirst({ where: { customerId: connection.customerId, locationId: input.locationId }, select: { id: true } }) : null;
      if (input.locationId && !location) return json({ error: "Location not found." }, 404);
      if (path[0] === "telegram-disconnect") {
        if (location) await prisma.managedLocationTelegramLink.deleteMany({ where: { locationId: location.id } });
        else await prisma.managedTelegramLink.deleteMany({ where: { customerId: connection.customerId } });
        return json({ ok: true });
      }
      try { return json(await createManagedLinkForCustomer(connection.customerId, input.kind as "personal" | "group", location?.id)); }
      catch { return json({ error: "Telegram is unavailable. Contact AN Logistics." }, 503); }
    }
    if (path[0] === "activate") {
      const d = activationSchema.parse(body);
      if (d.gstin && !validGstin(d.gstin)) return bad();
      const { partnerRef, logisticsId, ...fields } = d;
      const result = await prisma.$transaction(async tx => {
        const existing = await tx.bizFlowConnection.findUnique({ where: { partnerRef } });
        if (existing && existing.status !== "PENDING") return existing.status;
        if (existing && (existing.requestedLogisticsId ?? "") !== logisticsId) throw new Error("Link target cannot change during review.");
        if (logisticsId) {
          const target = await tx.customer.findUnique({ where: { logisticsId }, include: { bizFlowConnection: true } });
          if (!target?.isActive || !target.managedOperations || (target.bizFlowConnection && target.bizFlowConnection.partnerRef !== partnerRef) ||
              (target.gstin ?? "") !== d.gstin) throw new Error("Existing partner could not be linked.");
        }
        let customerId = existing?.customerId ?? null;
        if (!logisticsId) {
          const customerData = { name: d.businessName, billingName: d.businessName, billingAddress: d.billingAddress,
            billingState: GST_STATES[d.billingStateCode], email: d.contactEmail, billingEmail: d.billingEmail || d.contactEmail,
            phone: d.contactPhone, gstin: d.gstin || null };
          if (!customerId) {
            const customer = await tx.customer.create({ data: { ...customerData, kind: "BUSINESS", isActive: false, managedBillingCycle: "PER_SHIPMENT",
              sourceSystem: "MY_BIZ_FLOW", sourceReference: partnerRef } });
            customerId = customer.id;
          } else {
            await tx.customer.update({ where: { id: customerId }, data: customerData });
          }
          for (const l of d.locations) {
            const values = { ...l, contactName: l.contactName || null, contactPhone: l.contactPhone || null };
            await tx.customerLocation.upsert({ where: { customerId_code: { customerId, code: l.code } },
              create: { customerId, ...values }, update: values });
          }
        }
        const connectionFields = { ...fields, billingEmail: fields.billingEmail || fields.contactEmail, gstin: fields.gstin || null, requestedLogisticsId: logisticsId || null, customerId };
        await tx.bizFlowConnection.upsert({ where: { partnerRef }, create: { partnerRef, ...connectionFields }, update: connectionFields });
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
    if (path[0] === "payment-claim") {
      const input = body as { partnerRef?: unknown };
      const partnerRef = partnerRefSchema.parse(input.partnerRef), d = paymentClaimSchema.parse(body);
      const instructions = await partnerPaymentInstructions();
      if (!instructions || (d.method === "UPI" && !instructions.upiId)) return json({ error: "Payment instructions are unavailable." }, 409);
      const connection = await prisma.bizFlowConnection.findUnique({ where: { partnerRef }, include: { customer: { select: { isActive: true } } } });
      if (connection?.status !== "ACTIVE" || !connection.customerId || !connection.customer?.isActive) return json({ error: "Service is not active." }, 409);
      const invoice = await prisma.managedInvoice.findFirst({ where: { id: d.invoiceId, customerId: connection.customerId, status: "ISSUED", accountingSyncStarted: false },
        select: { id: true, paymentClaimRef: true, paymentClaimMethod: true } });
      if (!invoice) return json({ error: "Invoice unavailable." }, 404);
      if (invoice.paymentClaimRef === d.reference && invoice.paymentClaimMethod === d.method) return json({ ok: true });
      const changed = await prisma.managedInvoice.updateMany({ where: { id: invoice.id, customerId: connection.customerId, status: "ISSUED", paymentClaimRef: null, accountingSyncStarted: false },
        data: { paymentClaimRef: d.reference, paymentClaimMethod: d.method, paymentClaimAt: new Date() } });
      return changed.count ? json({ ok: true }) : json({ error: "Payment reference already submitted." }, 409);
    }
    if (path[0] === "booking") {
      const d = bizBookingSchema.parse(body);
      const measurements = boxColumns(d.boxes ?? [{ weightKg: d.weightKg, lengthCm: d.lengthCm, breadthCm: d.breadthCm, heightCm: d.heightCm }]);
      const result = await prisma.$transaction(async tx => {
        const connection = await tx.bizFlowConnection.findUnique({ where: { partnerRef: d.partnerRef }, include: { customer: { select: { isActive: true } } } });
        if (!connection?.customerId || connection.status !== "ACTIVE" || !connection.customer?.isActive) return null;
        const existing = await tx.bizFlowRequest.findUnique({ where: { partnerRef_externalRef: { partnerRef: d.partnerRef, externalRef: d.externalRef } } });
        if (existing) return { requestId: existing.requestId, duplicate: true };
        const customerId = connection.customerId;
        const [pickup, delivery] = await Promise.all([
          tx.customerLocation.findFirst({ where: { customerId, ...(isLocationId(d.pickupCode) ? { locationId: d.pickupCode } : { code: d.pickupCode }), pickupEnabled: true } }),
          tx.customerLocation.findFirst({ where: { customerId, ...(isLocationId(d.deliveryCode) ? { locationId: d.deliveryCode } : { code: d.deliveryCode }), deliveryEnabled: true } }),
        ]);
        if (!pickup || !delivery) throw new Error("Invalid locations.");
        const request = await tx.managedBookingRequest.create({ data: { customerId, locationId: pickup.id, deliveryLocationId: delivery.id,
          pickupSnapshot: bizLocationSnapshot(pickup), deliverySnapshot: bizLocationSnapshot(delivery), details: d.details,
          packedItems: d.packedItems, declaredValuePaisa: d.declaredValuePaisa, insuranceRequired: d.insuranceRequired,
          restrictedGoodsClear: d.restrictedGoodsClear,
          bookingMeta: d.bookingMeta,
          insurancePremiumPaisa: insurancePremiumPaisa(d.declaredValuePaisa, d.insuranceRequired),
          ...measurements } });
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
  const connection = await prisma.bizFlowConnection.findUnique({ where: { partnerRef: parsed.data }, include: { customer: { select: {
    isActive: true, logisticsId: true, billingName: true, billingAddress: true, billingState: true, billingEmail: true, gstin: true, phone: true, managedBillingCycle: true,
  } } } });
  if (!connection) {
    if (path.length !== 1 || path[0] !== "overview") return json({ error: "Not found." }, 404);
    const pin = new URL(req.url).searchParams.get("previewPincode");
    const state = new URL(req.url).searchParams.get("previewState");
    return json({ status: "NOT_CONFIGURED", ...(pin && /^[1-9]\d{5}$/.test(pin) ? { pricing: mlbPartnerCards([{ code: "PRIMARY", pincode: pin, state: state && state.length <= 100 ? state : null, pickupEnabled: true }], {}, await loadMlbMatrices(prisma)) } : {}) });
  }
  if (connection.status === "ACTIVE" && !connection.customer?.isActive)
    return path.length === 1 && path[0] === "overview" ? json({ status: "DISABLED" }) : json({ error: "Forbidden." }, 403);
  if (path[0] === "invoice-pdf" && path.length === 2) {
    if (connection.status !== "ACTIVE" || !connection.customerId) return json({ error: "Forbidden." }, 403);
    const invoice = await prisma.managedInvoice.findFirst({ where: { id: path[1], customerId: connection.customerId, status: { in: ["ISSUED", "PAID"] } },
      select: { number: true, invoicePdfDriveFileId: true } });
    if (!invoice?.invoicePdfDriveFileId) return json({ error: "Not found." }, 404);
    try {
      const file = await downloadFileFromGoogleDrive(invoice.invoicePdfDriveFileId);
      return new Response(file.bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${invoice.number}.pdf"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    } catch { return json({ error: "Document storage is temporarily unavailable." }, 503); }
  }
  if (path[0] === "invoice" && path.length === 2) {
    if (connection.status !== "ACTIVE" || !connection.customerId) return json({ error: "Forbidden." }, 403);
    const owned = await prisma.managedInvoice.findFirst({ where: { id: path[1], customerId: connection.customerId }, select: { accountingInvoiceId: true } });
    if (owned?.accountingInvoiceId) {
      try { await syncAnyPay(path[1]); } catch { return json({ error: "Accounting verification is temporarily unavailable." }, 503); }
    }
    const invoice = await prisma.managedInvoice.findFirst({ where: { id: path[1], customerId: connection.customerId, status: { in: ["ISSUED", "PAID"] } },
      select: { number: true, status: true, issuedAt: true, dueAt: true, billTo: true, seller: true, subtotalPaisa: true, taxPaisa: true, totalPaisa: true, invoicePdfDriveFileId: true,
        paymentClaimRef: true, paymentClaimMethod: true, paymentRef: true, accountingCheckoutUrl: true, taxDetails: true, paymentDays: true,
        lines: { select: { awb: true, chargeableKg: true, stepKg: true, pricePerStepPaisa: true, taxBasisPoints: true, amountPaisa: true, taxPaisa: true, pricingNote: true, insurancePaisa: true, extrasPaisa: true, deliveryAddress: true } } } });
    if (!invoice) return json({ error: "Not found." }, 404);
    const { taxDetails, invoicePdfDriveFileId, ...publicInvoice } = invoice;
    let hydrated;
    try { hydrated = await hydrateInvoiceDriveAssets(taxDetails); }
    catch { return json({ error: "Invoice document storage is temporarily unavailable." }, 503); }
    const details = invoiceDisplayDetails(hydrated, invoice.seller, invoice.taxPaisa, invoice.lines);
    return json({ ...publicInvoice, hasPdf: Boolean(invoicePdfDriveFileId), invoiceDetails: details ? { ...details, amountInWords: amountInWords(invoice.totalPaisa) } : null, paymentInstructions: null });
  }
  if (path[0] === "document" && path.length === 2) {
    if (connection.status !== "ACTIVE" || !connection.customerId) return json({ error: "Forbidden." }, 403);
    const doc = await prisma.managedShipmentDocument.findFirst({ where: { id: path[1], shipment: { customerId: connection.customerId } } });
    if (!doc) return json({ error: "Not found." }, 404);
    try {
      return new Response(await readShipmentDocument(doc), { headers: { "Content-Type": doc.mimeType, "Content-Disposition": `attachment; filename="${doc.name.replace(/[^a-zA-Z0-9._ -]/g, "_")}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    } catch { return json({ error: "Document storage is temporarily unavailable." }, 503); }
  }
  if (path[0] === "agreement" && path.length === 2) {
    if (connection.status !== "ACTIVE" || !connection.customerId) return json({ error: "Forbidden." }, 403);
    const agreement = await prisma.managedAgreement.findFirst({ where: { id: path[1], customerId: connection.customerId, status: "SIGNED" },
      select: { id: true, signedDriveId: true } });
    if (!agreement?.signedDriveId) return json({ error: "Not found." }, 404);
    try {
      const file = await downloadFileFromGoogleDrive(agreement.signedDriveId);
      return new Response(file.bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="agreement-${agreement.id}.pdf"`, "Cache-Control": "no-store" } });
    } catch { return json({ error: "Document unavailable." }, 503); }
  }
  if (path.length !== 1 || path[0] !== "overview") return json({ error: "Not found." }, 404);
  if (connection.status !== "ACTIVE" || !connection.customerId) {
    const pending = activationSchema.safeParse({ ...connection, gstin: connection.gstin ?? "" });
    return json({ status: connection.status, ...(connection.status === "PENDING" ? { logisticsId: connection.customer?.logisticsId ?? connection.requestedLogisticsId ?? null } : {}),
      ...(connection.status === "PENDING" && pending.success ? { pricing: mlbPartnerCards(pending.data.locations, connection.mlbZoneOverrides, await loadMlbMatrices(prisma)) } : {}) });
  }
  if (connection.customer?.managedBillingCycle === "PER_SHIPMENT") await syncPendingPrepayments(connection.customerId);
  const awb = new URL(req.url).searchParams.get("awb")?.trim().toUpperCase();
  if (awb && !/^[A-Z0-9_-]{3,80}$/.test(awb)) return bad();
  const telegramLink = await prisma.managedTelegramLink.findUnique({ where: { customerId: connection.customerId }, select: { chatId: true } });
  const [locations, requests, invoices, shipments, agreements] = await Promise.all([
    prisma.customerLocation.findMany({ where: { customerId: connection.customerId }, orderBy: { code: "asc" }, include: { managedTelegram: { select: { chatId: true } } } }),
    prisma.bizFlowRequest.findMany({ where: { partnerRef: parsed.data }, orderBy: { createdAt: "desc" }, take: 100, include: {
      request: { include: { prepaymentLine: { include: { invoice: { select: { id: true, status: true, accountingCheckoutUrl: true } } } }, shipment: { include: { documents: { select: { id: true, name: true } } } } } },
    } }),
    prisma.managedInvoice.findMany({ where: { customerId: connection.customerId, status: { in: ["ISSUED", "PAID"] } }, select: { id: true, number: true, status: true, totalPaisa: true, dueAt: true }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.managedShipment.findMany({ where: { customerId: connection.customerId, ...(awb ? { awb } : {}) }, orderBy: { bookedAt: "desc" }, take: 100,
      select: { id: true, awb: true, bookedAt: true, status: true, destination: true, boxes: true, weightKg: true, lengthCm: true, breadthCm: true, heightCm: true,
        events: { orderBy: { eventAt: "desc" }, take: 100, select: { status: true, eventAt: true, note: true } },
        documents: { orderBy: { createdAt: "desc" }, select: { id: true, name: true } } } }),
    prisma.managedAgreement.findMany({ where: { customerId: connection.customerId, status: { in: ["SENT", "SIGNED"] } },
      select: { id: true, title: true, status: true, embeddedClient: true }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  const client = connection.customer;
  return json({ status: "ACTIVE", telegramLinked: Boolean(telegramLink?.chatId), logisticsId: client?.logisticsId, billing: client ? { name: client.billingName, address: client.billingAddress,
    state: client.billingState, email: client.billingEmail, gstin: client.gstin, phone: client.phone } : null,
    locations: locations.map(l => ({ ...bizLocationSnapshot(l), pickupEnabled: l.pickupEnabled, deliveryEnabled: l.deliveryEnabled, telegramLinked: Boolean(l.managedTelegram?.chatId) })),
    requests: requests.map(r => ({ id: r.requestId, status: r.request.status, createdAt: r.createdAt, awb: r.request.shipment?.awb ?? null,
      boxes: r.request.boxes, packedItems: r.request.packedItems, declaredValuePaisa: r.request.declaredValuePaisa, insuranceRequired: r.request.insuranceRequired,
      bookingMeta: r.request.bookingMeta,
      payment: r.request.prepaymentLine && ["ISSUED", "PAID"].includes(r.request.prepaymentLine.invoice.status)
        ? { id: r.request.prepaymentLine.invoice.id, status: r.request.prepaymentLine.invoice.status, checkoutUrl: r.request.prepaymentLine.invoice.accountingCheckoutUrl } : null,
      insurancePremiumPaisa: r.request.insurancePremiumPaisa, approvedAmountPaisa: r.approvedInsurancePaisa == null ? null : r.approvedAmountPaisa, approvedInsurancePaisa: r.approvedInsurancePaisa,
      approvedTaxBasisPoints: r.approvedTaxBasisPoints,
      approvedExtrasPaisa: r.approvedExtrasPaisa,
    tracking: r.request.shipment?.status ?? null, documents: r.request.shipment?.documents ?? [] })), invoices, shipments,
    agreements, rate: { taxBasisPoints: connection.taxBasisPoints, paymentDays: connection.paymentDays, billingCycle: client?.managedBillingCycle },
    pricing: mlbPartnerCards(locations, connection.mlbZoneOverrides, await loadMlbMatrices(prisma)) });
}
