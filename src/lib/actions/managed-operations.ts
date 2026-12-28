"use server";

import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { Prisma, UserRole } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { GST_STATES, validGstState } from "@/lib/gst-state-codes";
import { validGstin } from "@/lib/invoice-particulars";
import { requireOnboardingAdmin } from "@/lib/onboarding";
import { requireManagedOperations } from "@/lib/managed-access";
import { requireCustomerSession } from "@/lib/customer-session";
import { importDate, readManagedImport, mapManagedColumns } from "@/lib/managed-import";
import { dispatchManagedNotifications, queueManagedEvent } from "@/lib/managed-notifications";
import { bookingMetaSchema, parseBookingMetaForm, parseShipmentContentsForm, insurancePremiumPaisa, isLocationId } from "@/lib/biz-flow-integration";
import { preparePortalInvite, deliverPortalInvite } from "@/lib/portal-invites";
import { storeShipmentDocument } from "@/lib/managed-document-storage";
import { boxColumns, importBoxes, parseFormBoxes, storedBoxes } from "@/lib/shipment-boxes";
import { syncAnyPay } from "@/lib/any-pay-accounting";
import { isInstantRequest } from "@/lib/managed-billing-mode";

export type ManagedState = { ok: boolean; message?: string; error?: string; count?: number; skipped?: number };
const id = z.string().min(1);
const text = (max: number) => z.string().trim().min(1).max(max);
const locationCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,32}$/);
const pin = z.string().regex(/^[1-9]\d{5}$/, "Enter a valid six-digit pincode.");
const optionalText = (max: number) => z.string().trim().max(max).optional().transform(v => v || null);
function locationSnapshot(location: { code: string; name: string; address: string; city: string; state?: string | null; pincode: string; contactName: string | null; contactPhone: string | null }) {
  const { code, name, address, city, state, pincode, contactName, contactPhone } = location;
  return { code, name, address, city, state: state ?? null, pincode, contactName, contactPhone };
}
function sameAddress(a: unknown, b: unknown) {
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  return ["code", "address", "city", "pincode", "contactName", "contactPhone"].every(key => (left[key] ?? null) === (right[key] ?? null));
}
function refresh() { revalidatePath("/client-operations"); revalidatePath("/booking-requests"); revalidatePath("/portal/managed"); }
function failure(error: unknown): ManagedState {
  if (error instanceof Error && error.name.startsWith("Prisma")) return { ok: false, error: "The database request failed. Check the records and try again." };
  return { ok: false, error: error instanceof Error ? error.message : "Unable to complete the request." };
}

async function deliverDocumentNotification(notificationId: string, delivery: string): Promise<ManagedState> {
  try {
    await dispatchManagedNotifications(1, notificationId);
    const notification = await prisma.managedNotification.findUnique({ where: { id: notificationId }, select: { status: true, lastError: true } });
    refresh();
    return notification?.status === "SENT" ? { ok: true, message: `Document sent by ${delivery.toLowerCase()}.` }
      : { ok: true, error: `Document saved. Delivery ${notification?.status ?? "unconfirmed"}: ${notification?.lastError ?? "Check the notification queue before retrying."}` };
  } catch {
    refresh();
    return { ok: true, message: "Document saved. Delivery is pending or unconfirmed. Check the notification queue before retrying." };
  }
}

export async function saveManagedCustomerAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  const { tenantId } = await requireOnboardingAdmin();
  try {
    const existing = String(form.get("existingId") || "");
    let invite = null;
    if (existing) {
      const customer = await prisma.customer.findUnique({ where: { id: existing } });
      if (!customer?.tenantId || !customer.isActive) throw new Error("Select an active customer with a tenant.");
      const details = managedBillingOnboarding(form);
      invite = await prisma.$transaction(async tx => {
        await tx.customer.update({ where: { id: existing }, data: { ...details, managedOperations: true } });
        return preparePortalInvite(tx, existing, details.email);
      });
    } else {
      const name = text(160).parse(form.get("name"));
      const sourceSystem = String(form.get("sourceSystem") || "DIRECT").trim().toUpperCase();
      const sourceReference = String(form.get("sourceReference") || "").trim();
      if (!/^[A-Z0-9_-]{1,40}$/.test(sourceSystem) || sourceSystem === "MY_BIZ_FLOW" ||
          (sourceSystem === "DIRECT" ? !!sourceReference : !/^[A-Za-z0-9_-]{1,80}$/.test(sourceReference)))
        throw new Error("Use DIRECT without a reference, or enter a valid external system and reference.");
      const details = managedBillingOnboarding(form, name);
      invite = await prisma.$transaction(async tx => {
        const customer = await tx.customer.create({ data: { name, ...details, tenantId, kind: "BUSINESS", managedOperations: true,
          sourceSystem, sourceReference: sourceReference || null } });
        return preparePortalInvite(tx, customer.id, details.email);
      });
    }
    const delivery = await deliverPortalInvite(invite);
    refresh(); return { ok: true, message: `Managed client enabled. Portal invitation · ${delivery}.` };
  } catch (error) { return failure(error); }
}

function managedBillingOnboarding(form: FormData, defaultName?: string) {
  const billingName = defaultName ?? text(160).parse(form.get("billingName"));
  const email = z.string().trim().email().max(254).parse(form.get("email"));
  const billingAddress = text(500).parse(form.get("billingAddress"));
  const billingEmail = z.string().trim().email().max(254).parse(form.get("billingEmail"));
  const phone = optionalText(30).parse(form.get("phone"));
  const code = z.string().refine(validGstState).parse(form.get("billingStateCode"));
  const gstin = String(form.get("gstin") ?? "").trim().toUpperCase();
  const registration = z.enum(["registered", "unregistered"]).parse(form.get("registrationType"));
  if ((registration === "registered" && (!validGstin(gstin) || gstin.slice(0, 2) !== code)) || (registration === "unregistered" && gstin))
    throw new Error("Confirm GST registration and matching state code.");
  return { billingName, email, phone, billingEmail, billingAddress, billingState: GST_STATES[code], gstin: gstin || null };
}

export async function updateManagedClientAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const customerId = id.parse(form.get("customerId"));
    const details = managedBillingOnboarding(form);
    await prisma.$transaction(async tx => {
      const customer = await tx.customer.findFirst({ where: { id: customerId, managedOperations: true, isActive: true }, include: { bizFlowConnection: true } });
      if (!customer) throw new Error("Managed client not found.");
      await tx.customer.update({ where: { id: customerId }, data: details });
      if (customer.bizFlowConnection) {
        await tx.bizFlowConnection.update({ where: { partnerRef: customer.bizFlowConnection.partnerRef }, data: {
          businessName: details.billingName, billingAddress: details.billingAddress,
          billingStateCode: Object.entries(GST_STATES).find(([, name]) => name === details.billingState)?.[0],
          gstin: details.gstin, contactEmail: details.email, billingEmail: details.billingEmail, contactPhone: details.phone ?? customer.bizFlowConnection.contactPhone,
        } });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    refresh(); revalidatePath("/biz-flow-partners");
    return { ok: true, message: "Client details saved. Existing invoices retain their original particulars." };
  } catch (error) { return failure(error); }
}

export async function saveLocationAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const data = z.object({ customerId: id, code: locationCode, name: text(100), address: text(500), city: text(100), state: optionalText(100), pincode: pin, usage: z.enum(["PICKUP", "DELIVERY", "BOTH"]), contactName: optionalText(100), contactPhone: optionalText(30) }).parse(Object.fromEntries(form));
    if (isLocationId(data.code)) throw new Error("Use a location code different from the generated location ID.");
    if (!await prisma.customer.findFirst({ where: { id: data.customerId, managedOperations: true, isActive: true } })) throw new Error("Managed client not found.");
    const { usage, ...fields } = data;
    const values = { ...fields, pickupEnabled: usage !== "DELIVERY", deliveryEnabled: usage !== "PICKUP" };
    await prisma.customerLocation.upsert({ where: { customerId_code: { customerId: data.customerId, code: data.code } }, create: values, update: values });
    refresh(); return { ok: true, message: "Location saved." };
  } catch (error) { return failure(error); }
}

export async function provisionManagedLoginAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const customerId = id.parse(form.get("customerId"));
    const email = z.string().trim().email().transform(v => v.toLowerCase()).parse(form.get("email"));
    const customer = await prisma.customer.findFirst({ where: { id: customerId, managedOperations: true, isActive: true } });
    if (!customer?.tenantId) throw new Error("Managed client with tenant not found.");
    const existing = await prisma.user.findUnique({ where: { email } });
    const primary = await prisma.user.findUnique({ where: { portalLoginId: customer.logisticsId } });
    if (existing) {
      if (existing.customerId !== customerId || existing.role !== "CUSTOMER" || !existing.isActive)
        throw new Error("This email belongs to a different or inactive login.");
      if (primary && primary.id !== existing.id) throw new Error("The Logistics ID already has a primary login. Use the email for this additional user.");
      await prisma.user.update({ where: { id: existing.id }, data: { portalLoginId: customer.logisticsId } });
      refresh(); return { ok: true, message: `Existing login linked to ${customer.logisticsId}. The password is unchanged.` };
    }
    const invite = await prisma.$transaction(async tx => {
      if (!primary) return preparePortalInvite(tx, customerId, email);
      const password = randomBytes(18).toString("base64url");
      const user = await tx.user.create({ data: { name: customer.name, email, passwordHash: await bcrypt.hash(password, 12), role: UserRole.CUSTOMER,
        tenantId: customer.tenantId, customerId, isBusinessOwner: false, mustChangePassword: true, portalInviteStatus: "PENDING" } });
      return { userId: user.id, email, login: email, password };
    });
    const delivery = await deliverPortalInvite(invite);
    refresh(); return { ok: true, message: `Portal invitation · ${delivery}.` };
  } catch (error) { return failure(error); }
}

export async function resendPortalInviteAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireOnboardingAdmin();
  try {
    const customerId = id.parse(form.get("customerId")), userId = id.parse(form.get("userId"));
    if (form.get("checked") !== "yes") throw new Error("Check the email provider before resending.");
    const invite = await prisma.$transaction(async tx => {
      const user = await tx.user.findFirst({ where: { id: userId, customerId, role: "CUSTOMER", isActive: true, mustChangePassword: true,
        portalInviteStatus: { in: ["PENDING", "FAILED", "UNCERTAIN", "SENT"] } }, include: { customer: true } });
      if (!user?.customer?.isActive) throw new Error("An unused portal invitation was not found.");
      const password = randomBytes(18).toString("base64url");
      const changed = await tx.user.updateMany({ where: { id: user.id, mustChangePassword: true }, data: { passwordHash: await bcrypt.hash(password, 12), portalInviteStatus: "PENDING", portalInviteSentAt: null } });
      if (!changed.count) throw new Error("Password was already changed.");
      return { userId: user.id, email: user.email, login: user.portalLoginId || user.email, password };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const delivery = await deliverPortalInvite(invite);
    refresh(); return { ok: true, message: `Replacement invitation · ${delivery}. Previous temporary password is invalid.` };
  } catch (error) { return failure(error); }
}

const statuses = ["BOOKED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "RTO", "FAILED", "CANCELLED"] as const;
function normalizeStatus(value: string) {
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, string> = { SHIPPED: "IN_TRANSIT", DISPATCHED: "IN_TRANSIT", PICKUP: "PICKED_UP", RETURNED: "RTO", RTO_INITIATED: "RTO", DELIVERY_FAILED: "FAILED" };
  const status = aliases[normalized] ?? normalized;
  return statuses.some(s => s === status) ? status : null;
}
const awbSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,80}$/, "Invalid AWB.");

async function runImport(form: FormData, commit: boolean): Promise<ManagedState> {
  await requireManagedOperations();
  try {
    const customerId = id.parse(form.get("customerId"));
    const kind = z.enum(["bookings", "tracking"]).parse(form.get("kind"));
    const file = form.get("file");
    if (!(file instanceof File) || file.size > 4 * 1024 * 1024) throw new Error("Select an XLSX or CSV file up to 4 MB.");
    const rows = mapManagedColumns(readManagedImport(file.name, Buffer.from(await file.arrayBuffer())), kind, typeof form.get("mapping") === "string" ? String(form.get("mapping")) : null);
    const customer = await prisma.customer.findFirst({ where: { id: customerId, managedOperations: true, isActive: true } });
    if (!customer) throw new Error("Managed client not found.");
    const locations = await prisma.customerLocation.findMany({ where: { customerId } });
    const locationMap = new Map(locations.flatMap(l => [[l.code, l] as const, [l.locationId, l] as const]));
    const awbs = [...new Set(rows.map(row => (row.awb || "").trim().toUpperCase()))];
    const shipments = await prisma.managedShipment.findMany({ where: { customerId, awb: { in: awbs } }, select: { id: true, awb: true, locationId: true, deliveryLocationId: true } });
    const shipmentMap = new Map(shipments.map(s => [s.awb, s]));
    const seen = new Set<string>();
    const parsed = rows.map((row, index) => {
      try {
        const awb = awbSchema.parse(row.awb ?? "");
        if (kind === "bookings") {
          const pickup = locationMap.get(locationCode.parse(row.location_code ?? ""));
          const delivery = locationMap.get(locationCode.parse(row.delivery_location_code ?? ""));
          if (!pickup?.pickupEnabled || !delivery?.deliveryEnabled) throw new Error("Location codes must be enabled for their pickup or delivery role.");
          const locationId = pickup.id;
          const bookedAt = importDate(row.booking_date ?? "");
          if (!locationId || !bookedAt) throw new Error("Valid location_code and booking_date are required.");
          const recipientName = text(160).parse(row.recipient_name ?? "");
          const measurements = boxColumns(importBoxes(row));
          const destination = [delivery.address, delivery.city, delivery.pincode].join(", ");
          const reference = (row.reference || "").slice(0, 120) || null;
          if (seen.has(awb)) throw new Error("Duplicate AWB in file.");
          if (shipmentMap.has(awb) && shipmentMap.get(awb)?.locationId !== locationId) throw new Error("AWB belongs to another location.");
          if (shipmentMap.has(awb) && shipmentMap.get(awb)?.deliveryLocationId !== delivery.id) throw new Error("AWB has a different delivery location.");
          seen.add(awb);
          return { awb, locationId, deliveryLocationId: delivery.id, pickupSnapshot: locationSnapshot(pickup), deliverySnapshot: locationSnapshot(delivery), ...measurements, bookedAt, recipientName, destination, reference, status: null, eventAt: null, note: null };
        }
        if (!shipmentMap.has(awb)) throw new Error("AWB not found for this client. Import bookings first.");
        const status = normalizeStatus(row.status ?? ""), eventAt = importDate(row.event_at ?? "");
        if (!status || !eventAt) throw new Error("Valid status and event_at are required.");
        const key = `${awb}|${status}|${eventAt.toISOString()}`;
        if (seen.has(key)) throw new Error("Duplicate tracking event in file.");
        seen.add(key);
        return { awb, locationId: shipmentMap.get(awb)!.locationId, deliveryLocationId: shipmentMap.get(awb)!.deliveryLocationId, pickupSnapshot: null, deliverySnapshot: null, boxes: null, weightKg: null, lengthCm: null, breadthCm: null, heightCm: null, bookedAt: null, recipientName: "", destination: "", reference: null, status, eventAt, note: (row.note || "").slice(0, 500) || null };
      } catch (error) { throw new Error(`Row ${index + 2}: ${error instanceof Error ? error.message : "Invalid row"}`); }
    });
    if (!commit) return { ok: true, count: parsed.length, message: `${parsed.length} rows validated. Confirm to import.` };
    let count = 0, skipped = 0;
    await prisma.$transaction(async tx => {
      const changedTracking = new Map<string, { status: string; eventAt: Date }>();
      for (const row of parsed) {
        if (kind === "bookings" && row.bookedAt) {
          const existing = await tx.managedShipment.findUnique({ where: { customerId_awb: { customerId, awb: row.awb } } });
          if (existing) { if (existing.locationId !== row.locationId || existing.deliveryLocationId !== row.deliveryLocationId) throw new Error("AWB location conflict."); skipped++; continue; }
          await tx.managedShipment.create({ data: { customerId, locationId: row.locationId, deliveryLocationId: row.deliveryLocationId, pickupSnapshot: row.pickupSnapshot ?? undefined, deliverySnapshot: row.deliverySnapshot ?? undefined, boxes: row.boxes ?? undefined, weightKg: row.weightKg, lengthCm: row.lengthCm, breadthCm: row.breadthCm, heightCm: row.heightCm, awb: row.awb, bookedAt: row.bookedAt, recipientName: row.recipientName, destination: row.destination, reference: row.reference } });
          count++;
        } else if (row.status && row.eventAt) {
          const shipment = await tx.managedShipment.findUnique({ where: { customerId_awb: { customerId, awb: row.awb } }, select: { id: true } });
          if (!shipment) throw new Error("Shipment no longer exists.");
          const inserted = await tx.managedTrackingEvent.createMany({ data: [{ shipmentId: shipment.id, status: row.status, eventAt: row.eventAt, note: row.note }], skipDuplicates: true });
          if (!inserted.count) { skipped++; continue; }
          const latest = await tx.managedShipment.updateMany({ where: { id: shipment.id, OR: [{ statusAt: null }, { statusAt: { lt: row.eventAt } }] }, data: { status: row.status, statusAt: row.eventAt } });
          if (latest.count) changedTracking.set(shipment.id, { status: row.status, eventAt: row.eventAt });
          count++;
        }
      }
      if (changedTracking.size === 1) {
        const [shipmentId, latest] = [...changedTracking.entries()][0];
        await queueManagedEvent(tx, customerId, `tracking:${shipmentId}:${latest.status}:${latest.eventAt.toISOString()}`, "TRACKING");
      } else if (changedTracking.size > 1) {
        await queueManagedEvent(tx, customerId, `tracking-batch:${randomBytes(12).toString("hex")}`, "TRACKING", `Tracking updated for ${changedTracking.size} shipments. Open the portal for details.`);
      }
      if (changedTracking.size) {
        const shipments = await tx.managedShipment.findMany({ where: { customerId, id: { in: [...changedTracking.keys()] } },
          select: { id: true, awb: true, locationId: true, deliveryLocationId: true } });
        const locationIds = [...new Set(shipments.flatMap(s => [s.locationId, s.deliveryLocationId].filter((v): v is string => !!v)))];
        const links = await tx.managedLocationTelegramLink.findMany({ where: { locationId: { in: locationIds }, chatId: { not: null }, location: { customerId } }, select: { locationId: true } });
        const batch = randomBytes(12).toString("hex");
        for (const link of links) {
          const relevant = shipments.filter(s => s.locationId === link.locationId || s.deliveryLocationId === link.locationId);
          const message = relevant.length === 1
            ? `AWB ${relevant[0].awb} · ${changedTracking.get(relevant[0].id)?.status.replaceAll("_", " ") ?? "Tracking updated"}.`
            : `Tracking updated for ${relevant.length} shipments at your location.`;
          await tx.managedNotification.createMany({ data: [{ customerId, telegramLocationId: link.locationId,
            eventKey: `tracking-location:${batch}:${link.locationId}`, channel: "TELEGRAM", audience: "CUSTOMER", message }], skipDuplicates: true });
        }
      }
    }, { timeout: 120000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    refresh(); return { ok: true, count, skipped, message: `Imported ${count}; skipped ${skipped} existing records.` };
  } catch (error) { return failure(error); }
}

export async function previewManagedImportAction(form: FormData): Promise<ManagedState> { return runImport(form, false); }
export async function commitManagedImportAction(form: FormData): Promise<ManagedState> { return runImport(form, true); }
export async function inspectManagedImportAction(form: FormData): Promise<{ headers: string[]; error?: string }> {
  await requireManagedOperations();
  try {
    const file = form.get("file");
    if (!(file instanceof File) || file.size > 4 * 1024 * 1024) throw new Error("Select an XLSX or CSV file up to 4 MB.");
    const rows = readManagedImport(file.name, Buffer.from(await file.arrayBuffer()));
    return { headers: Object.keys(rows[0]) };
  } catch (e) { return { headers: [], error: e instanceof Error ? e.message : "Unable to read file." }; }
}

export async function requestManagedBookingAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  const { customerId } = await requireCustomerSession();
  try {
    const data = z.object({ locationId: id, deliveryLocationId: id, details: z.string().trim().min(10).max(5000) }).parse(Object.fromEntries(form));
    const measurements = boxColumns(parseFormBoxes(form));
    if (form.get("restrictedGoodsClear") !== "yes") throw new Error("Confirm the package contains no prohibited goods.");
    const contents = parseShipmentContentsForm(form), bookingMeta = parseBookingMetaForm(form);
    const [pickup, delivery] = await Promise.all([
      prisma.customerLocation.findFirst({ where: { id: data.locationId, customerId, pickupEnabled: true, customer: { managedOperations: true, isActive: true } } }),
      prisma.customerLocation.findFirst({ where: { id: data.deliveryLocationId, customerId, deliveryEnabled: true, customer: { managedOperations: true, isActive: true } } }),
    ]);
    if (!pickup || !delivery) throw new Error("Choose saved pickup and delivery locations for your account.");
    await prisma.$transaction(async tx => {
      const request = await tx.managedBookingRequest.create({ data: { customerId, ...data, ...measurements, ...contents, bookingMeta, restrictedGoodsClear: true,
        insurancePremiumPaisa: insurancePremiumPaisa(contents.declaredValuePaisa, contents.insuranceRequired), pickupSnapshot: locationSnapshot(pickup), deliverySnapshot: locationSnapshot(delivery) } });
      await queueManagedEvent(tx, customerId, `request:${request.id}`, "REQUESTED");
    });
    refresh(); return { ok: true, message: "Booking request sent to operations. Your team can share confirmation and documents here." };
  } catch (error) { return failure(error); }
}

export async function reviewManagedGoodsAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireManagedOperations();
  try {
    const requestId = id.parse(form.get("requestId"));
    if (form.get("reviewed") !== "yes") throw new Error("Confirm the contents and carrier restrictions first.");
    const request = await prisma.managedBookingRequest.findUnique({ where: { id: requestId }, select: { bookingMeta: true } });
    if (!bookingMetaSchema.safeParse(request?.bookingMeta).success) throw new Error("Complete pickup and delivery contact details before review.");
    const changed = await prisma.managedBookingRequest.updateMany({ where: { id: requestId, status: "REQUESTED",
      restrictedGoodsClear: true }, data: { goodsReviewedAt: new Date() } });
    if (!changed.count) throw new Error("A declared request is required.");
    refresh(); revalidatePath("/biz-flow-partners");
    return { ok: true, message: "Contents review recorded." };
  } catch (error) { return failure(error); }
}

export async function confirmManagedRequestAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireManagedOperations();
  try {
    const requestId = id.parse(form.get("requestId")), awb = awbSchema.parse(form.get("awb"));
    const payment = await prisma.managedInvoiceLine.findUnique({ where: { bookingRequestId: requestId }, include: { invoice: true } });
    if (payment?.invoice.status === "ISSUED" && payment.invoice.accountingInvoiceId) await syncAnyPay(payment.invoiceId);
    await prisma.$transaction(async tx => {
      const request = await tx.managedBookingRequest.findUnique({ where: { id: requestId }, include: { bizFlowRequest: true,
        customer: { select: { managedBillingCycle: true, managedBillingCutoverAt: true } }, prepaymentLine: { include: { invoice: true } } } });
      if (!request || request.status !== "REQUESTED") throw new Error("Open request not found.");
      if (request.customer && isInstantRequest(request.customer, request.createdAt) && request.prepaymentLine?.invoice.status !== "PAID")
        throw new Error("Verified payment is required before booking confirmation.");
      if (!request.restrictedGoodsClear || !request.goodsReviewedAt) throw new Error("Confirm the prohibited-goods declaration and review the shipment contents before booking.");
      const shipment = await tx.managedShipment.findUnique({ where: { customerId_awb: { customerId: request.customerId, awb } } });
      if (!shipment || shipment.locationId !== request.locationId) throw new Error("Import an AWB for the same client and location first.");
        if (request.boxes != null) {
          const canonical = (v: Parameters<typeof storedBoxes>[0]) => JSON.stringify(storedBoxes(v).map(b => JSON.stringify(b)).sort());
          if (canonical(request) !== canonical(shipment)) throw new Error("Imported box measurements differ from the request. Correct the unbilled shipment measurements before confirming.");
        }
      if (request.deliveryLocationId && shipment.deliveryLocationId !== request.deliveryLocationId) throw new Error("Import the AWB with the request's delivery location code first.");
      if ((request.pickupSnapshot && !sameAddress(request.pickupSnapshot, shipment.pickupSnapshot)) || (request.deliverySnapshot && !sameAddress(request.deliverySnapshot, shipment.deliverySnapshot))) throw new Error("The saved addresses changed since this request. Review the booking addresses before confirming.");
      const updated = await tx.managedBookingRequest.updateMany({ where: { id: requestId, status: "REQUESTED" }, data: { status: "CONFIRMED", shipmentId: shipment.id } });
      if (!updated.count) throw new Error("Request was already confirmed.");
        if (request.prepaymentLine) await tx.managedInvoiceLine.update({ where: { id: request.prepaymentLine.id }, data: { shipmentId: shipment.id } });
      await queueManagedEvent(tx, request.customerId, `confirmed:${request.id}`, "CONFIRMED");
    });
    refresh(); return { ok: true, message: "Booking confirmed for the customer." };
  } catch (error) { return failure(error); }
}

async function documentTelegramLocation(delivery: string, target: FormDataEntryValue | null, shipment: { locationId: string; deliveryLocationId: string | null }, customerId: string) {
  if (delivery !== "TELEGRAM") return null;
  const choice = z.enum(["MAIN", "PICKUP", "DELIVERY"]).parse(target || "MAIN");
  if (choice === "MAIN") return null;
  const locationId = choice === "PICKUP" ? shipment.locationId : shipment.deliveryLocationId;
  if (!locationId || !await prisma.managedLocationTelegramLink.findFirst({ where: { locationId, chatId: { not: null }, location: { customerId } }, select: { locationId: true } }))
    throw new Error("This shipment location has no linked Telegram chat.");
  return locationId;
}

export async function uploadManagedDocumentAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireManagedOperations();
  try {
    const customerId = id.parse(form.get("customerId")), awb = awbSchema.parse(form.get("awb"));
    const file = form.get("file");
    const delivery = z.enum(["QUEUE", "EMAIL", "TELEGRAM"]).parse(form.get("delivery") || "QUEUE");
    if (!(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024) throw new Error("Choose a document up to 4 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const mimeType = bytes.subarray(0, 5).toString() === "%PDF-" ? "application/pdf" : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "image/jpeg" : bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? "image/png" : null;
    if (!mimeType) throw new Error("Only PDF, JPEG and PNG documents are supported.");
    const shipment = await prisma.managedShipment.findFirst({ where: { awb, customerId, customer: { managedOperations: true } }, select: { id: true, locationId: true, deliveryLocationId: true } });
    if (!shipment) throw new Error("Shipment not found for this client.");
    const telegramLocationId = await documentTelegramLocation(delivery, form.get("telegramTarget"), shipment, customerId);
    const name = file.name.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 120) || "document";
    const driveFileId = await storeShipmentDocument(name, mimeType, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const notificationId = await prisma.$transaction(async tx => {
      const doc = await tx.managedShipmentDocument.create({ data: { shipmentId: shipment.id, name, mimeType, driveFileId } });
      if (delivery !== "QUEUE") {
        const notification = await tx.managedNotification.create({ data: { customerId, eventKey: `document-attachment:${doc.id}`,
          channel: delivery, audience: "CUSTOMER", telegramLocationId, message: "A shipment document is available." }, select: { id: true } });
        return notification.id;
      }
      await queueManagedEvent(tx, customerId, `document:${doc.id}`, "DOCUMENT");
      return null;
    });
    if (notificationId) {
      return deliverDocumentNotification(notificationId, delivery);
    }
    refresh(); return { ok: true, message: "Document shared with the customer." };
  } catch (error) { return failure(error); }
}

export async function sendSavedManagedDocumentAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireManagedOperations();
  try {
    const customerId = id.parse(form.get("customerId")), documentId = id.parse(form.get("documentId"));
    const delivery = z.enum(["EMAIL", "TELEGRAM"]).parse(form.get("delivery"));
    const doc = await prisma.managedShipmentDocument.findFirst({ where: { id: documentId,
      shipment: { customerId, customer: { managedOperations: true, isActive: true } } }, select: { id: true, shipment: { select: { locationId: true, deliveryLocationId: true } } } });
    if (!doc) throw new Error("Document not found for this client.");
    const telegramLocationId = await documentTelegramLocation(delivery, form.get("telegramTarget"), doc.shipment, customerId);
    const notification = await prisma.managedNotification.create({ data: { customerId, eventKey: `document-attachment:${doc.id}:${randomBytes(12).toString("hex")}`,
      channel: delivery, audience: "CUSTOMER", telegramLocationId, message: "A shipment document is available." }, select: { id: true } });
    return deliverDocumentNotification(notification.id, delivery);
  } catch (error) { return failure(error); }
}

export async function correctManagedMeasurementsAction(_: ManagedState, form: FormData): Promise<ManagedState> {
  await requireManagedOperations();
  try {
    const customerId = id.parse(form.get("customerId")), awb = awbSchema.parse(form.get("awb"));
    const measurements = boxColumns(parseFormBoxes(form));
    await prisma.$transaction(async tx => {
      const shipment = await tx.managedShipment.findFirst({ where: { customerId, awb, customer: { managedOperations: true, isActive: true } }, include: { invoiceLine: true } });
      if (!shipment || shipment.invoiceLine) throw new Error("Shipment not found or already included in an invoice.");
      await tx.managedShipment.update({ where: { id: shipment.id }, data: { ...measurements, billingReview: Prisma.DbNull } });
        await tx.bizFlowRequest.updateMany({ where: { request: { shipmentId: shipment.id } }, data: {
          approvedAmountPaisa: null, approvedInsurancePaisa: null, approvedExtrasPaisa: null, approvedRtoPaisa: null,
          approvedTaxBasisPoints: null, approvedChargeableKg: null, approvedDivisor: null, quoteApprovedAt: null, quoteNote: null,
        } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    refresh(); return { ok: true, message: "Package measurements updated." };
  } catch (error) { return failure(error); }
}
