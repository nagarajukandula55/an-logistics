"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { generateTrackingCode } from "@/lib/tracking-code";
import { OrderStatus, TelegramNotificationEvent } from "@prisma/client";
import { optionalPincodeSchema } from "@/lib/validation";
import { requireTenantSession } from "@/lib/tenant";
import { dispatchOrderStatusNotifications } from "@/lib/webhooks";
import { calculateVolumetricWeight } from "@/lib/volumetric-weight";
import { getSignedCustomerSellPrice, hasSignedCustomerRateAgreement } from "@/lib/sell-pricing";
import { determineZone } from "@/lib/zone";
import { escapeTelegramHtml, notifyOpsTelegram } from "@/lib/telegram";
import { isGoogleDriveConfigured } from "@/lib/google-drive";
import { importBytesAsManagedFile } from "@/lib/managed-files";
import { ORDER_NEXT_STATUS } from "@/lib/order-status-transitions";

const createOrderSchema = z.object({
  tenantId: z.string().optional(),
  customerId: z.string().min(1, "Select or create a customer"),
  shipmentType: z.enum(["DOC", "NON_DOC"]),
  pickupAddress: z.string().min(1, "Pickup address is required"),
  pickupContactName: z.string().min(1, "Pickup contact name is required"),
  pickupContactPhone: z.string().min(1, "Pickup contact phone is required"),
  pickupPincode: optionalPincodeSchema,
  deliveryAddress: z.string().min(1, "Delivery address is required"),
  deliveryContactName: z.string().min(1, "Delivery contact name is required"),
  deliveryContactPhone: z.string().min(1, "Delivery contact phone is required"),
  deliveryPincode: optionalPincodeSchema,
  weightKg: z.coerce.number().positive().optional().or(z.literal("").transform(() => undefined)),
  lengthCm: z.coerce.number().positive().max(500).optional().or(z.literal("").transform(() => undefined)),
  widthCm: z.coerce.number().positive().max(500).optional().or(z.literal("").transform(() => undefined)),
  heightCm: z.coerce.number().positive().max(500).optional().or(z.literal("").transform(() => undefined)),
  packageDescription: z.string().optional(),
  codAmount: z.coerce.number().nonnegative().optional().or(z.literal("").transform(() => undefined)),
});

export type CreateOrderState = {
  ok: boolean;
  errors?: Record<string, string[]>;
  message?: string;
};

export async function searchOrderOptions(kind: "tenants" | "customers", query: string, page: number, selectedTenantId?: string) {
  const { tenantId, isStaff } = await requireTenantSession();
  const q = String(query ?? "").trim().slice(0, 100);
  const index = Number.isSafeInteger(page) && page >= 0 ? Math.min(page, 100000) : 0;
  const paging = { skip: index * 25, take: 26 };
  if (kind === "tenants") {
    if (!isStaff) throw new Error("Internal access required.");
    const rows = await prisma.tenant.findMany({ where: q ? { name: { contains: q, mode: "insensitive" } } : {},
      orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true }, ...paging });
    return { rows: rows.slice(0, 25), hasNext: rows.length > 25 };
  }
  const scope = isStaff && selectedTenantId ? selectedTenantId : tenantId;
  const rows = await prisma.customer.findMany({ where: { tenantId: scope, isActive: true,
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] } : {}) },
    orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, phone: true, tenantId: true }, ...paging });
  return { rows: rows.slice(0, 25), hasNext: rows.length > 25 };
}

export async function createOrderAction(_prev: CreateOrderState, formData: FormData): Promise<CreateOrderState> {
  const { tenantId, isStaff } = await requireTenantSession();

  const raw = Object.fromEntries(formData.entries());
  const parsed = createOrderSchema.safeParse(raw);

  if (!parsed.success) {
    return { ok: false, errors: parsed.error.flatten().fieldErrors };
  }

  const data = parsed.data;
  const weight = data.weightKg ? calculateVolumetricWeight({ actualWeightKg: data.weightKg, lengthCm: data.shipmentType === "NON_DOC" ? data.lengthCm : undefined, widthCm: data.shipmentType === "NON_DOC" ? data.widthCm : undefined, heightCm: data.shipmentType === "NON_DOC" ? data.heightCm : undefined }) : null;
  // Staff (INTERNAL-tenant) users pick which tenant a new order belongs to;
  // a CLIENT-tenant user's orders always go under their own tenant.
  const effectiveTenantId = isStaff && data.tenantId ? data.tenantId : tenantId;
  const customer = await prisma.customer.findFirst({
    where: { id: data.customerId, tenantId: effectiveTenantId },
    select: { id: true },
  });
  if (!customer) return { ok: false, message: "Customer not found for the selected tenant." };

  let chargedAmount: number | null = null;
  // Admin/staff orders are an explicit operational bypass: do not require the
  // customer's signed agreement or wallet pricing gate. Customer portal
  // bookings continue to enforce both in customer-booking.ts.
  if (!isStaff) {
    const signedRate = data.pickupPincode && data.deliveryPincode && weight
      ? await getSignedCustomerSellPrice(data.customerId, determineZone(data.pickupPincode, data.deliveryPincode), weight.chargeableWeightKg, data.shipmentType)
      : null;
    if (!await hasSignedCustomerRateAgreement(data.customerId) && await prisma.quotation.findFirst({ where: { customerId: data.customerId, applicationId: null, status: "ACCEPTED" }, select: { id: true } })) {
      return { ok: false, message: "A signed, current rate agreement is required before creating a shipment for this customer." };
    }
    if (await hasSignedCustomerRateAgreement(data.customerId)) {
      if (!data.pickupPincode || !data.deliveryPincode || !weight) {
        return { ok: false, message: "Pickup pincode, delivery pincode, and package weight are required for a customer with a signed rate agreement." };
      }
      if (!signedRate || signedRate.price <= 0) {
        return { ok: false, message: "The customer's signed rate card has no matching zone and weight slab for this shipment." };
      }
      chargedAmount = signedRate.price;
    }
  }

  let order;
  try {
    order = await prisma.order.create({
    data: {
      trackingCode: generateTrackingCode(),
      tenantId: effectiveTenantId,
      customerId: data.customerId,
      pickupAddress: data.pickupAddress,
      pickupContactName: data.pickupContactName,
      pickupContactPhone: data.pickupContactPhone,
      pickupPincode: data.pickupPincode || null,
      deliveryAddress: data.deliveryAddress,
      deliveryContactName: data.deliveryContactName,
      deliveryContactPhone: data.deliveryContactPhone,
      deliveryPincode: data.deliveryPincode || null,
      weightKg: data.weightKg ?? null,
      shipmentDetails: weight ? { shipmentType: data.shipmentType, actualWeightKg: data.weightKg, volumetricWeightKg: weight.volumetricWeightKg, chargeableWeightKg: weight.chargeableWeightKg, volumetricDivisor: weight.divisor, ...(data.lengthCm != null ? { lengthCm: data.lengthCm } : {}), ...(data.widthCm != null ? { widthCm: data.widthCm } : {}), ...(data.heightCm != null ? { heightCm: data.heightCm } : {}) } : { shipmentType: data.shipmentType },
      packageDescription: data.packageDescription || null,
      chargedAmount,
      codAmount: data.codAmount ?? null,
      status: OrderStatus.CREATED,
      statusEvents: {
        create: { status: OrderStatus.CREATED, note: "Order created" },
      },
    },
    });
  } catch (error) {
    console.error("Admin order creation failed", error);
    return { ok: false, message: error instanceof Error ? error.message : "Could not create order" };
  }

  revalidatePath("/orders");
  redirect(`/orders/${order.id}`);
}

const createCustomerSchema = z.object({
  name: z.string().min(1),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  address: z.string().optional(),
  tenantId: z.string().optional(),
});

export async function createCustomerAction(formData: FormData) {
  const { tenantId, isStaff } = await requireTenantSession();

  const parsed = createCustomerSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join(", "));
  }
  const effectiveTenantId = isStaff && parsed.data.tenantId ? parsed.data.tenantId : tenantId;

  const customer = await prisma.customer.create({
    data: {
      tenantId: effectiveTenantId,
      name: parsed.data.name,
      phone: parsed.data.phone || null,
      email: parsed.data.email || null,
      address: parsed.data.address || null,
    },
  });

  revalidatePath("/orders/new");
  return customer;
}

const assignSchema = z.object({
  orderId: z.string().min(1),
  driverId: z.string().min(1, "Select a driver"),
  vehicleId: z.string().min(1, "Select a vehicle"),
});

export async function assignDriverVehicleAction(formData: FormData) {
  const { tenantId, isStaff } = await requireTenantSession();

  const parsed = assignSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join(", "));
  }
  const { orderId, driverId, vehicleId } = parsed.data;

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || (!isStaff && order.tenantId !== tenantId)) throw new Error("Order not found");
  if (order.status !== OrderStatus.CREATED || order.driverId || order.courierPartnerId) throw new Error("Only an unassigned, created order can be dispatched.");

  const [driver, vehicle] = await Promise.all([
    prisma.driver.findUnique({ where: { id: driverId }, include: { user: { select: { isActive: true } } } }),
    prisma.vehicle.findUnique({ where: { id: vehicleId } }),
  ]);
  if (!driver || !vehicle || driver.tenantId !== order.tenantId || vehicle.tenantId !== order.tenantId) throw new Error("Driver and vehicle must belong to the shipment's tenant.");
  if (!driver.user.isActive || driver.status !== "AVAILABLE" || vehicle.status !== "AVAILABLE") throw new Error("Driver and vehicle must both be available.");

  await prisma.$transaction([
    prisma.order.update({
      where: { id: orderId, status: OrderStatus.CREATED, driverId: null, courierPartnerId: null },
      data: {
        driverId,
        vehicleId,
        status: OrderStatus.ASSIGNED,
        statusEvents: {
          create: { status: OrderStatus.ASSIGNED, note: "Driver and vehicle assigned" },
        },
      },
    }),
    prisma.driver.update({ where: { id: driverId, status: "AVAILABLE", tenantId: order.tenantId }, data: { status: "ON_TRIP", vehicleId } }),
    prisma.vehicle.update({ where: { id: vehicleId, status: "AVAILABLE", tenantId: order.tenantId }, data: { status: "ON_TRIP" } }),
  ]);

  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
  revalidatePath("/dispatch");
  revalidatePath("/drivers");
  revalidatePath("/vehicles");
}

const advanceSchema = z.object({
  orderId: z.string().min(1),
  status: z.enum(Object.values(OrderStatus) as [string, ...string[]]),
  note: z.string().optional(),
});

export async function advanceOrderStatusAction(formData: FormData) {
  const { tenantId, isStaff } = await requireTenantSession();

  const parsed = advanceSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join(", "));
  }
  const { orderId, note } = parsed.data;
  const status = parsed.data.status as OrderStatus;

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || (!isStaff && order.tenantId !== tenantId)) throw new Error("Order not found");

  const allowed = ORDER_NEXT_STATUS[order.status] ?? [];
  if (!allowed.includes(status)) {
    throw new Error(`Cannot move order from ${order.status} to ${status}`);
  }

  if (status === OrderStatus.CANCELLED) {
    const debit = await prisma.walletTransaction.findFirst({ where: { orderId, type: "DEBIT" }, select: { id: true } });
    if (order.courierPartnerId || order.providerRef || order.bookingState || (order.walletDebitAmount ?? 0) > 0 || debit) {
      throw new Error("This shipment has a courier booking or wallet charge. Reconcile the courier cancellation and customer refund before closing it.");
    }
  }

  if (status === OrderStatus.PICKED_UP && order.courierPartnerId && order.bookingState !== "CONFIRMED") {
    throw new Error("Confirm the courier booking and docket before marking this shipment picked up.");
  }

  const isTerminal = status === OrderStatus.DELIVERED || status === OrderStatus.FAILED || status === OrderStatus.CANCELLED;

  const [, event] = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({
      where: { id: orderId, status: order.status, courierPartnerId: order.courierPartnerId, bookingState: order.bookingState },
      data: {
        status,
        statusEvents: { create: { status, note: note || null } },
      },
      include: { statusEvents: { orderBy: { createdAt: "desc" }, take: 1 } },
    });

    if (isTerminal && order.driverId) {
      await tx.driver.update({ where: { id: order.driverId }, data: { status: "AVAILABLE" } });
    }
    if (isTerminal && order.vehicleId) {
      await tx.vehicle.update({ where: { id: order.vehicleId }, data: { status: "AVAILABLE" } });
    }
    return [updated, updated.statusEvents[0]] as const;
  });
  await dispatchOrderStatusNotifications(order, event);

  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
  revalidatePath("/dispatch");
  revalidatePath("/drivers");
  revalidatePath("/vehicles");
}

const manualBookingSchema = z.object({
  orderId: z.string().min(1),
  providerRef: z.string().trim().min(1, "Enter the courier docket or booking number").max(120),
  labelUrl: z.string().trim().url("Enter a valid document URL").refine(value => value.startsWith("https://"), "Use a secure HTTPS document URL").optional().or(z.literal("")),
  note: z.string().trim().max(500).optional(),
});

export async function completeManualCourierBookingAction(formData: FormData) {
  const { isStaff } = await requireTenantSession();
  if (!isStaff) throw new Error("Only operations staff can complete a manual courier booking");
  const parsed = manualBookingSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid booking details");
  const { orderId, providerRef, labelUrl, note } = parsed.data;
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { courierPartner: true } });
  if (!order || !order.courierPartnerId) throw new Error("Order or courier assignment not found");
  const legacyManualAssignment = order.bookingState === null && order.status === OrderStatus.ASSIGNED && order.courierPartner?.integrationType === "MANUAL";
  if ((order.status !== OrderStatus.CREATED && order.status !== OrderStatus.ASSIGNED) || (!legacyManualAssignment && !["MANUAL_REVIEW", "RECONCILIATION_REQUIRED"].includes(order.bookingState ?? ""))) {
    throw new Error("This shipment is not awaiting manual courier booking review.");
  }
  const event = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({
      where: { id: orderId, status: order.status, bookingState: order.bookingState, courierPartnerId: order.courierPartnerId },
      data: {
        providerRef,
        providerLabelUrl: labelUrl || null,
        bookingState: "CONFIRMED",
        statusEvents: { create: { status: order.status, note: note || `Manual courier booking confirmed: ${providerRef}` } },
      },
      include: { statusEvents: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    return updated.statusEvents[0];
  });
  const partnerDocumentUrl = labelUrl || null;
  const updatedOrder = { ...order, providerRef, providerLabelUrl: partnerDocumentUrl, bookingState: "CONFIRMED" };
  await dispatchOrderStatusNotifications(updatedOrder, event);
  await notifyOpsTelegram(TelegramNotificationEvent.AGENT_ALERT, `<b>Manual courier booking completed</b>\n${escapeTelegramHtml(order.trackingCode)}\nDocket: ${escapeTelegramHtml(providerRef)}${labelUrl ? `\nDocument: ${escapeTelegramHtml(labelUrl)}` : "\nDocument: not attached"}`).catch((error) => console.error("[notifications] manual booking alert failed:", error));
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
}

const podSchema = z.object({
  orderId: z.string().min(1),
  signedByName: z.string().min(1, "Signee name is required"),
  notes: z.string().optional(),
});

export async function capturePodAction(formData: FormData) {
  const { tenantId, isStaff } = await requireTenantSession();

  const parsed = podSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join(", "));
  }
  const { orderId, signedByName, notes } = parsed.data;
  const photo = formData.get("photo");

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || (!isStaff && order.tenantId !== tenantId)) throw new Error("Order not found");

  if (order.status !== OrderStatus.OUT_FOR_DELIVERY) throw new Error("Proof of delivery is only available when the shipment is out for delivery.");

  let photoUrl: string | null = null;
  if (photo instanceof File && photo.size > 0 && isGoogleDriveConfigured()) {
    if (photo.size > 25 * 1024 * 1024) throw new Error("POD photo is larger than the 25 MB limit");
    const managed = await importBytesAsManagedFile({ name: `${order.trackingCode}-proof-of-delivery`, mimeType: photo.type || "application/octet-stream", bytes: await photo.arrayBuffer(), category: "PROOF_OF_DELIVERY", orderId, customerId: order.customerId });
    photoUrl = `/api/files/${managed.id}`;
  }
  const event = await prisma.$transaction(async (tx) => {
    await tx.proofOfDelivery.upsert({
      where: { orderId },
      create: { orderId, signedByName, notes: notes || null, photoUrl },
      update: { signedByName, notes: notes || null, photoUrl: photoUrl ?? undefined },
    });

    const updated = await tx.order.update({
      where: { id: orderId, status: OrderStatus.OUT_FOR_DELIVERY },
      data: {
        status: OrderStatus.DELIVERED,
        statusEvents: { create: { status: OrderStatus.DELIVERED, note: `Delivered — signed by ${signedByName}` } },
      },
      include: { statusEvents: { orderBy: { createdAt: "desc" }, take: 1 } },
    });

    if (order.driverId) await tx.driver.update({ where: { id: order.driverId }, data: { status: "AVAILABLE" } });
    if (order.vehicleId) await tx.vehicle.update({ where: { id: order.vehicleId }, data: { status: "AVAILABLE" } });
    return updated.statusEvents[0];
  });
  await dispatchOrderStatusNotifications(order, event);

  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
  revalidatePath("/dispatch");
  revalidatePath("/drivers");
  revalidatePath("/vehicles");
}

